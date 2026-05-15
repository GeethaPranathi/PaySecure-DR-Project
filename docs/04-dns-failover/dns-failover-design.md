# DNS Failover Architecture and Specification

## 1. Executive Summary
In the event of a primary region failure, the mechanism that physically redirects client traffic from the dead region to the standby region is Amazon Route 53. DNS failover forms the upper boundary of the Recovery Time Objective (RTO). Even if backend databases and compute clusters fail over in milliseconds, if the DNS records fail to update or if clients cache stale IP addresses, the system remains effectively down from the merchant’s perspective. This document specifies the exact configuration, timing logic, and failover triggers for PaySecure Gateway's DNS routing architecture to mathematically guarantee an RTO of less than 5 minutes.

## 2. Health Check Architecture
Route 53 does not route traffic based on a binary "alive or dead" assumption; it relies on continuous, distributed health checks. 

### 2.1 The Deep Health Check Endpoint
A superficial health check (e.g., a simple ping to an EC2 instance or a static HTML page) is insufficient and dangerous. It might report the region as "healthy" even if the backend database is unreachable, leading to a localized blackout where Route 53 continues to send traffic to a degraded region. 

PaySecure uses a "Deep" Health Check endpoint (`/health/deep`) exposed by the `payment-api` microservice. When this endpoint is invoked, the `payment-api` actively:
1. Executes a trivial `SELECT 1` query against the Aurora Writer instance.
2. Performs a read on the DynamoDB Idempotency table.
3. Checks connectivity to the local ElastiCache Redis cluster.
Only if all internal checks succeed within 2 seconds does the API return an HTTP 200 OK. If any critical dependency fails or times out, it returns an HTTP 503 Service Unavailable, signaling to Route 53 that the region is structurally impaired.

### 2.2 Health Check Configuration Parameters
To meet the aggressive RTO target, the Route 53 health checks are configured with the tightest possible parameters:
*   **Request Interval:** Fast (10 seconds). Standard checks execute every 30 seconds, which is too slow.
*   **Failure Threshold:** 3 consecutive failures.
*   **Detection Time:** 3 x 10 seconds = 30 seconds minimum detection time.

*Note on False Positives:* Configuring the threshold to `1` would result in a 10-second detection time, but internet micro-jitters could trigger constant, unnecessary failovers (flapping). A threshold of `3` strikes the optimal balance between rapid detection and stability.

## 3. TTL (Time-To-Live) Strategy
DNS TTL is the length of time that a DNS resolver (such as an ISP, a corporate proxy, or a merchant's local machine) caches the IP address before querying Route 53 again.

### 3.1 The 60-Second TTL Sweet Spot
*   **Standard TTLs:** Many legacy corporate environments use a TTL of 300 seconds (5 minutes) or even 3600 seconds (1 hour). If a failover occurs, clients with a 1-hour cache will experience an hour of downtime, regardless of PaySecure's internal RTO.
*   **PaySecure Configuration:** The TTL for `api.paysecure.in` is strictly set to **60 seconds**.
*   **Trade-off Analysis:** A 60-second TTL forces clients to resolve the DNS more frequently, generating more queries to Route 53 (and marginally increasing AWS DNS query costs). However, during a failover event, it ensures that within exactly 60 seconds of Route 53 updating the record, 99% of compliant clients will drop the dead Mumbai IPs and retrieve the active Hyderabad IPs.
*   *Note on Non-Compliant Clients:* Some legacy Java HTTP clients or older operating systems ignore TTLs entirely and cache IPs indefinitely until the JVM restarts. Merchant integration guidelines must explicitly mandate the disabling of infinite DNS caching (e.g., configuring `networkaddress.cache.ttl` in Java).

## 4. Failover Routing Policy
Route 53 uses an Active-Passive Failover Routing Policy. 
*   **Primary Record:** Points to the Application Load Balancer in `ap-south-1` (Mumbai). This record is tied to the Primary Health Check.
*   **Secondary Record:** Points to the Application Load Balancer in `ap-south-2` (Hyderabad). This record is tied to the Secondary Health Check.
*   **Evaluate Target Health:** Enabled on both alias records. This ensures that Route 53 evaluates the health of the ALBs themselves in addition to the deep health checks.

### 4.1 The Failover Trigger
When the Primary Health Check fails (after 30 seconds of unresponsiveness), Route 53 automatically withdraws the Mumbai record from DNS responses and begins exclusively returning the Hyderabad record.

Crucially, **Failback is NOT automated**. If Mumbai recovers an hour later and its health checks turn green, we do not want Route 53 abruptly shifting traffic back. An unorchestrated failback would result in massive split-brain data corruption, because the databases in Mumbai would be severely out of sync with Hyderabad. Therefore, the orchestration engine immediately disables the Mumbai health checks programmatically upon failover, forcing manual intervention by the platform engineering team for a controlled, planned failback during a maintenance window.

## 5. Failover Timing Analysis and RTO Proof
To prove compliance with the RBI mandate, the worst-case scenario timeline is mapped:

1.  **T=0s:** Mumbai Region experiences a complete power failure.
2.  **T=10s:** Route 53 health check 1 fails.
3.  **T=20s:** Route 53 health check 2 fails.
4.  **T=30s:** Route 53 health check 3 fails. Route 53 officially marks `ap-south-1` as DEAD.
5.  **T=31s:** Route 53 stops serving the Mumbai IP and begins serving the Hyderabad IP.
6.  **T=35s:** An orchestration Lambda (triggered by CloudWatch alarms tied to the health check) evaluates replication lag. Confirming it is under 1 minute, it issues the API call to promote the Aurora Global Database in Hyderabad.
7.  **T=80s:** Aurora Database promotion completes. The database is now ready for writes.
8.  **T=91s:** (T+31s + 60s TTL): The absolute worst-case TTL expires for clients that cached the Mumbai IP precisely at T=30s. Clients requery Route 53 and receive the Hyderabad IP.

**Total RTO Calculation:** The system is fully operational and receiving client traffic within **91 seconds** (1.5 minutes) of a catastrophic failure. This provides a 3.5-minute safety buffer against the 5-minute regulatory mandate, proving the architectural viability of the design.
