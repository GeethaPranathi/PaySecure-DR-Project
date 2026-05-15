# Current-State Architecture Analysis: PaySecure Gateway

## 1. Executive Overview

PaySecure Gateway Private Limited currently processes ~3.2 million daily transactions with an aggregated daily value of ~500 crore INR. The current infrastructure is entirely concentrated in a single AWS region: `ap-south-1` (Mumbai). While it provides a functional baseline for serving 45,000 active merchants across India and satisfies initial scaling requirements up to 1,200 TPS at peak, the single-region limitation places the business at immense risk. Achieving the RBI’s stringent DR mandate of a 99.99% uptime with an RPO under 1 minute and RTO under 5 minutes requires a complete overhaul. Before designing the multi-region state, this document serves to map the existing infrastructure, trace the critical paths, delineate the security boundaries, and identify the single points of failure (SPOFs) that the future DR architecture must remediate.

## 2. Component Layout and Infrastructure Blueprint

The existing infrastructure resides entirely within a dedicated Virtual Private Cloud (VPC) in `ap-south-1`. The networking topology utilizes three Availability Zones (AZs): `ap-south-1a`, `ap-south-1b`, and `ap-south-1c`.

### 2.1 Networking and Perimeter Security
Traffic ingress is managed by an AWS Application Load Balancer (ALB) protected by AWS Web Application Firewall (WAF). The WAF acts as the first line of defense against volumetric attacks, SQL injection, and rate abuse. Behind the ALB, the network is aggressively segmented using private subnets, ensuring that no compute resources are directly accessible from the public internet. Connectivity to corporate offices and partner banking networks (such as acquiring banks and NPCI systems) is established via AWS Transit Gateway with IPsec VPNs. AWS PrivateLink is deployed to route traffic securely to managed AWS services like S3, KMS, and Secrets Manager without traversing the public internet, satisfying foundational cloud security posture requirements.

### 2.2 Compute Layer (EKS)
At the heart of the processing engine is Amazon Elastic Kubernetes Service (EKS). The cluster consists of 24 worker nodes distributed equally across the three AZs to ensure node-level and AZ-level fault tolerance. Within this cluster, Istio operates as the service mesh, managing intra-service traffic, enforcing mTLS for all pod-to-pod communications, and enabling distributed tracing.

The microservices architecture is composed of 12 distinct services, logically separated by business capability:
1. **payment-api**: The public-facing entry point that handles initial merchant requests.
2. **transaction-processor**: The core state machine that orchestrates the payment lifecycle.
3. **settlement-engine**: A batch and streaming service that reconciles transactions with bank settlement files.
4. **fraud-detection**: An inline scoring engine that evaluates transaction risk in real-time.
5. **notification-service**: Dispatches SMS and email alerts to customers.
6. **merchant-portal**: Serves the frontend web application for merchant configurations and reporting.
7. **reconciliation-worker**: Handles async reconciliation tasks for pending/failed transactions.
8. **audit-logger**: Secures non-repudiation logs into permanent storage.
9. **tokenisation-service**: A highly restricted service responsible for encrypting and vaulting cardholder data.
10. **webhook-dispatcher**: Pushes real-time transaction updates back to merchant systems.
11. **rate-limiter**: Operates in conjunction with Redis to enforce quota policies per merchant.
12. **health-monitor**: Aggregates internal telemetry for synthetic checks.

### 2.3 Data Persistence and Messaging
State management is tiered based on performance and consistency needs:
*   **Relational Persistence**: Amazon Aurora PostgreSQL (version 15.4) serves as the primary source of truth. The cluster is configured in a Multi-AZ deployment featuring one writer instance (`db.r6g.2xlarge`) and two reader replicas distributed across the three AZs. It holds the canonical transaction records and merchant configurations.
*   **NoSQL/Key-Value**: Amazon DynamoDB is utilized for ultra-low latency reads/writes related to idempotency keys and active user session management. It is provisioned with 10,000 RCU and 5,000 WCU.
*   **In-Memory Caching**: Amazon ElastiCache for Redis (Cluster Mode Enabled) stores rate-limiting counters, volatile fraud scoring models, and cached merchant configurations to reduce Aurora load.
*   **Event Streaming**: An Amazon Managed Streaming for Apache Kafka (MSK) cluster consisting of 6 brokers facilitates asynchronous processing. It decouples the transaction-processor from downstream workers like the webhook-dispatcher, audit-logger, and settlement-engine, buffering up to 50,000 messages per second during peak hours with a 7-day retention policy.

### 2.4 Observability and Security Posture
The observability stack uses Prometheus and Grafana for metrics and dashboarding, while the ELK stack (Elasticsearch, Logstash, Kibana) centralizes logs. PagerDuty is tethered to CloudWatch for P1/P2 alerting. Jaeger traces requests passing through the Istio mesh. 

Crucially, a dedicated PCI DSS Compliance Boundary restricts the Cardholder Data Environment (CDE). The `tokenisation-service` operates in complete isolation within this boundary, governed by strict NetworkPolicies and specific AWS Security Groups. AWS KMS secures data at rest, while AWS Secrets Manager automates credential rotation.

## 3. Data Flow and Component Interactions

The lifecycle of a standard payment request maps directly across these components. 
1. **Ingress:** A payment request from a merchant hits the ALB and is inspected by the WAF. Upon clearance, it is routed to the `payment-api` pod.
2. **Idempotency Check:** The `payment-api` queries DynamoDB to verify the idempotency key. If it's a duplicate, the cached response is returned immediately.
3. **Card Data Processing:** If the request contains raw card details, it is immediately routed to the `tokenisation-service` inside the CDE. The `tokenisation-service` vaults the card using KMS encryption, returning a secure token.
4. **Fraud & Limits:** The `payment-api` passes the tokenized request to the `transaction-processor`. The processor simultaneously invokes the `rate-limiter` (backed by Redis) and the `fraud-detection` engine. 
5. **Persistence:** Once cleared, the `transaction-processor` persists a "PENDING" transaction state to the Aurora PostgreSQL writer instance.
6. **Bank Routing & Async Tasks:** The `transaction-processor` routes the request to the external bank network via Transit Gateway. Concurrently, it emits an event to the MSK cluster. 
7. **Downstream Execution:** Consumers subscribed to MSK topics act on the event: `audit-logger` writes to S3, `webhook-dispatcher` queues a callback for the merchant, and `notification-service` prepares a receipt.
8. **Settlement:** The `settlement-engine` periodically queries the read replicas of Aurora and processes batch events from MSK to finalize merchant payouts.

## 4. Failure Domains and Single Points of Failure (SPOFs)

While the current architecture leverages AWS Multi-AZ capabilities, providing resilience against a single data center outage within Mumbai, its failure domains are entirely tethered to the `ap-south-1` region. This presents several critical SPOFs and operational risks that violate the RBI's stringent uptime requirements:

### 4.1 Regional Compute & Network Failure
If `ap-south-1` experiences a catastrophic region-wide power event (as observed in April 2021) or a control plane failure preventing EKS orchestration, PaySecure Gateway goes entirely dark. There is no secondary ingress path. The Transit Gateway connecting PaySecure to banking partners is bound to Mumbai. Widespread DNS failures or ALB unreachability in the region would sever all merchant traffic instantaneously. Because there is no active or warm standby in `ap-south-2` (Hyderabad) or `ap-southeast-1` (Singapore), the RTO is practically governed by AWS's ability to restore the region, which historically can take 3 to 10 hours—massively violating the mandated 5-minute RTO.

### 4.2 Database and Stateful Bottlenecks
While Aurora PostgreSQL is Multi-AZ, it operates within the same regional failure domain. A region-wide Aurora storage failure or an irreversible data corruption event propagated to the read replicas would destroy the primary transactional ledger. Furthermore, a regional DynamoDB or MSK outage would paralyze the idempotency checks and asynchronous processing pipelines, resulting in cascading timeouts and duplicate transaction processing across the merchant base. The complete reliance on an isolated Regional KMS key structure means that if the region's KMS control plane degrades, no new cardholder data can be vaulted, and existing data cannot be decrypted for settlement, grinding the payment flow to a halt.

### 4.3 Deployment and Change Management Risks
Currently, CI/CD pipelines deploy directly to the `ap-south-1` EKS cluster. A malformed Kubernetes manifest, a misconfigured Istio routing rule, or a bad application deployment acts as a global SPOF for the entire business. A single configuration error in the `payment-api` can drop the success rate from 99.92% to zero globally, without a safe haven region to roll back traffic towards. 

In conclusion, the current architecture represents a robust, scalable, yet fragile deployment. It is highly optimized for local throughput and intra-region fault tolerance but fundamentally lacks the geographical redundancy, cross-region state replication, and split-brain conflict resolution required to operate as an RBI-compliant Tier-1 payment processor. Transitioning to a multi-region active-active or active-passive posture is not merely an infrastructure upgrade, but an existential regulatory necessity.
