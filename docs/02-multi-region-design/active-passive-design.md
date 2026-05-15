# Active-Passive Multi-Region Architecture Design

## 1. Executive Summary
To meet the Reserve Bank of India’s (RBI) stringent disaster recovery mandates—specifically an RTO of under 5 minutes and an RPO of under 1 minute—PaySecure Gateway must evolve from its current localized, single-region deployment into a highly resilient multi-region topology. The Active-Passive (Hot Standby) architecture represents a mature, industry-standard approach to achieving these goals while mitigating the extreme complexity and data consistency risks associated with concurrent bi-directional transaction processing. In this design, `ap-south-1` (Mumbai) continues to serve 100% of the production merchant traffic under normal operating conditions. Simultaneously, a fully provisioned but scaled-down mirror environment runs in `ap-south-2` (Hyderabad). Data is asynchronously replicated in near real-time across the regional boundary. In the event of a catastrophic regional failure in Mumbai, an automated orchestration engine triggers a structured failover sequence: promoting the secondary databases to writers, scaling the compute tier to 100% capacity, and shifting DNS routing to Hyderabad. This document provides a comprehensive technical breakdown of this architecture, its trigger mechanisms, standby procedures, and the quantitative justification for its selection.

## 2. Region Selection and Latency Calculations
The selection of the secondary disaster recovery region is dictated by a rigid set of constraints: the RBI’s strict data localization requirements (which mandate that payment data must reside solely in India for domestic transactions), and the NPCI's performance SLAs (which cap end-to-end UPI transaction latency at 300ms).

### 2.1 The Ap-South-2 (Hyderabad) Imperative
AWS currently operates two regions within the geographical boundaries of India: `ap-south-1` (Mumbai) and `ap-south-2` (Hyderabad). By designating `ap-south-2` as the primary DR region, PaySecure Gateway intrinsically satisfies the data sovereignty mandate. No cardholder data, transaction records, or merchant PII ever leaves Indian territory, eliminating the need for complex "process abroad and repatriate within 24 hours" compliance gymnastics.

### 2.2 Latency Physics and Replication Budgets
The physical distance between the AWS data centers in Mumbai and Hyderabad results in a round-trip time (RTT) of approximately 15ms to 25ms over the AWS global backbone.
*   **Current Baseline:** The existing P99 transaction latency for PaySecure is 180ms.
*   **NPCI Ceiling:** The maximum allowable latency for a UPI transaction is 300ms.
*   **Buffer Available:** PaySecure has a buffer of roughly 120ms before breaching the NPCI ceiling.

In an Active-Passive architecture utilizing asynchronous replication for Aurora Global Database, the cross-region latency does not directly impact the primary transaction write path. The 180ms P99 latency is maintained because the Aurora primary instance acknowledges the write immediately to the application locally before the storage layer replicates the blocks to Hyderabad. The 15-25ms RTT only affects the *replication lag*, ensuring that the RPO remains consistently under 1 second (well within the 1-minute regulatory mandate). 

## 3. Traffic Flow and Topology: Normal Operations
During business-as-usual (BAU) operations, the Active-Passive architecture functions as a highly optimized single-region system with a massive data exhaust piping into the secondary region.

### 3.1 Primary Region (`ap-south-1`)
*   **Ingress:** Amazon Route 53 routes 100% of client traffic (api.paysecure.in) to the Application Load Balancer in `ap-south-1`.
*   **Compute:** The EKS cluster in Mumbai runs at full capacity (24 worker nodes, ~180 pods), scaling elastically to handle the peak 1,200 TPS load.
*   **Data Persistence:** The Aurora PostgreSQL primary writer instance processes all INSERTs and UPDATEs. DynamoDB handles idempotent session state locally. ElastiCache Redis stores real-time fraud counters and rate limits.
*   **Messaging:** The MSK cluster ingests asynchronous events for settlement and audit logging.

### 3.2 Secondary Region (`ap-south-2` - The Hot Standby)
While Mumbai processes the active load, Hyderabad maintains a state of continuous readiness, categorized as a "Hot Standby":
*   **Compute Scalability:** The EKS cluster in Hyderabad is fully provisioned but scaled down. Core control plane components and Istio are running. Critical microservices (`payment-api`, `transaction-processor`) run with a minimal footprint (e.g., 2 pods instead of 20) to ensure the images are pulled, configurations are loaded, and the pods are actively passing health checks.
*   **Database Replicas:** The Aurora Global Database maintains a read-only replica cluster in Hyderabad. This cluster continuously applies the storage-level replication stream from Mumbai.
*   **Global Datastores:** DynamoDB Global Tables replicate idempotency keys seamlessly. ElastiCache Global Datastore maintains an asynchronous read-replica of the Redis cluster.
*   **MSK Replicator:** Kafka topics, including critical settlement events and consumer group offsets, are continuously mirrored from Mumbai to Hyderabad using MSK Replicator.

## 4. Failover Trigger Points and Decision Engine
To achieve an RTO of under 5 minutes, human intervention must be removed from the critical path of the failover decision. Relying on an on-call engineer to wake up, assess dashboards, and manually click "Failover" guarantees a breach of the 5-minute SLA.

### 4.1 Automated Detection Mechanisms
The failover sequence is initiated by a composite CloudWatch Alarm architecture evaluating three distinct failure vectors:
1.  **External DNS Health Checks:** Route 53 executes HTTPS health checks against a deep `/health/deep` endpoint on the `payment-api` every 10 seconds. If the endpoint fails to return a 200 OK within 2 seconds for 3 consecutive intervals (30 seconds), the check fails.
2.  **Internal Infrastructure Health:** CloudWatch monitors the Aurora primary instance status, EKS control plane availability, and intra-AZ network packet drop rates.
3.  **Application Telemetry:** If the aggregate 5xx HTTP error rate spikes above 5% for a continuous 60-second window, or if the P99 latency exceeds 2 seconds, an anomaly is flagged.

### 4.2 The Orchestration Lambda
When the composite alarm is breached, an AWS Lambda function (residing in `ap-south-2`) is triggered. This function acts as the automated decision engine. It evaluates the current replication lag; if the Aurora replication lag is under the 1-minute RPO threshold, the Lambda commits to the failover. If the lag exceeds 1 minute (indicating a potential data loss greater than the regulatory maximum), the Lambda halts the automated process and triggers an immediate P1 PagerDuty escalation for human override, prioritizing data integrity over availability.

## 5. Standby Warm-Up and Promotion Sequence
Once the failover is authorized, the orchestration engine executes the recovery sequence in a strictly deterministic order. The goal is to fully activate the Hyderabad region within 90 seconds.

### 5.1 Database Promotion (T+0 to T+45s)
The most critical and time-consuming step is severing the replication tether and promoting the databases.
*   **Aurora PostgreSQL:** The `RemoveFromGlobalCluster` API is invoked on the Hyderabad Aurora cluster. This detaches it from the Mumbai primary and promotes the local read-replica to an independent Writer instance. This operation typically completes in under 60 seconds.
*   **ElastiCache Redis:** The Hyderabad Redis cluster is promoted from a replica to a primary cluster, allowing write operations for rate limiting and fraud tracking to resume.
*   **MSK:** Consumer groups in Hyderabad are activated. Due to offset translation handled by MSK Replicator, the consumers resume reading from the exact point the Mumbai consumers failed.

### 5.2 Compute Scaling (T+15s to T+90s)
Simultaneously, the EKS cluster in `ap-south-2` is commanded to scale up.
*   The Horizontal Pod Autoscaler (HPA) minimums are programmatically overwritten to match production peak levels.
*   Kubernetes Cluster Autoscaler requests additional EC2 worker nodes from the Auto Scaling Group.
*   Because the Docker images are already cached on the nodes and the minimal pods are already running, the new pods spin up rapidly, attaching to the newly promoted Aurora Writer endpoint (injected via an updated Kubernetes ConfigMap/Secret).

### 5.3 DNS Propagation (T+60s to T+120s)
Route 53 routing policies are updated. The primary record for `api.paysecure.in` is failed over to the `ap-south-2` ALB. Because the DNS TTL is aggressively configured to 60 seconds, internet service providers and merchant servers begin resolving the new IP addresses within one to two minutes.

**Total RTO Execution Time:** Detection (30s) + Promotion (60s) + DNS Propagation (60s) = ~150 seconds (2.5 minutes). This provides a comfortable buffer beneath the 5-minute regulatory mandate.

## 6. Tertiary Failover Analysis (Singapore Option)
A comprehensive DR strategy must account for the highly improbable scenario of a nation-wide AWS outage affecting both Mumbai and Hyderabad simultaneously. To address this, a tertiary failover option utilizing `ap-southeast-1` (Singapore) has been evaluated.

However, utilizing Singapore introduces severe compliance and performance roadblocks. Processing transactions in Singapore temporarily violates the strict interpretation of the RBI data localization mandate. Furthermore, the cross-region latency between Indian clients and Singapore adds roughly 60-80ms to the RTT. When added to the standard processing time, this pushes the P99 transaction latency dangerously close to the 300ms NPCI ceiling, risking mass transaction timeouts at the banking switch level. 

Therefore, the architectural decision is to restrict all real-time transaction processing to the Indian subcontinent. Singapore will be utilized strictly for cold backup storage (encrypted S3 Glacier backups) and non-PII operational log aggregation, rather than active compute failover.

## 7. Operational & Capacity Considerations
The transition to an Active-Passive multi-region architecture significantly alters the operational burden on PaySecure's 8-person platform engineering team.

### 7.1 Infrastructure as Code (IaC) Parity
To prevent configuration drift between Mumbai and Hyderabad, all infrastructure must be provisioned via Terraform. Any manual change executed in the AWS Console in Mumbai represents a catastrophic risk to the DR region's integrity. CI/CD pipelines (e.g., GitHub Actions or GitLab CI) must be reconfigured to execute deployments sequentially: first to the DR region (Hyderabad), running automated synthetic tests against the passive endpoints, and only then promoting the deployment to the active production region (Mumbai).

### 7.2 On-Call Sustainability
The Active-Passive model is highly sustainable for a small team. Because Hyderabad does not serve live traffic during normal operations, the team is not burdened with debugging complex cross-region race conditions, distributed deadlocks, or split-brain data corruption. Alerts originating from Hyderabad are generally restricted to replication lag warnings or localized infrastructure degradation, which rarely require immediate, 3:00 AM interventions unless accompanied by a primary region failure.

## 8. Final Recommendation & Business Justification
The Active-Passive multi-region architecture is the unequivocal recommendation for PaySecure Gateway.

From a regulatory standpoint, it guarantees compliance with the RBI's RPO (< 1 minute) and RTO (< 5 minutes) mandates through automated promotion and continuous storage-level replication. By confining the architecture to `ap-south-1` and `ap-south-2`, it structurally enforces data localization laws.

From a business continuity perspective, it ensures absolute strong data consistency. In the financial services sector, avoiding duplicate transactions, preventing double-spending, and ensuring millimeter-perfect settlement reconciliation is paramount. Active-Passive avoids the distributed consensus nightmares of Active-Active configurations.

Fiscally, the Active-Passive design requires a roughly 1.6x infrastructure cost multiplier (approx. 12.8 crore INR annually), compared to the 2.2x multiplier of an Active-Active setup. The 3.2 crore INR annual savings can be strategically reinvested into chaos engineering tools, enhanced security monitoring, and expanding the platform engineering team. It delivers enterprise-grade resilience tailored perfectly to the operational realities and regulatory boundaries of the Indian digital payments ecosystem.
