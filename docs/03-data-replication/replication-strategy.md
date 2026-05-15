# Data Replication Strategy

## 1. Executive Summary
The foundation of PaySecure Gateway's disaster recovery architecture relies heavily on its data replication strategy. Recovering compute resources in a secondary region is a solved problem in cloud engineering; recovering strongly consistent, non-corrupted financial ledgers across geographical distances under extreme duress is the true challenge. The CAP theorem asserts that a distributed data store can only simultaneously provide two out of three guarantees: Consistency (C), Availability (A), and Partition Tolerance (P). Given that network partitions (P) are an inevitable reality across WAN links, PaySecure must strategically choose between Availability and Consistency for each individual component. 

This document defines the exact replication mechanisms, consistency models, and monitoring parameters for Aurora PostgreSQL, DynamoDB, ElastiCache Redis, Amazon MSK, and Amazon S3. For financial ledgers, PaySecure prioritizes Consistency (CP). For idempotency and transient caching, PaySecure leans towards Availability (AP). This bifurcated approach ensures that under partition conditions, the payment gateway halts cleanly rather than corrupting the settlement ledger, while transient subsystems degrade gracefully.

## 2. Amazon Aurora PostgreSQL (Primary Ledger)

Aurora PostgreSQL serves as the definitive source of truth for transactions, merchant configuration, and settlement batch status. Its integrity is non-negotiable.

### 2.1 Replication Mechanism & Justification
PaySecure utilizes **Aurora Global Database**. This mechanism performs asynchronous, storage-level replication at the physical block level rather than the logical SQL replication layer. It avoids the performance overhead of traditional PostgreSQL logical replication (pglogical) and prevents replication slots from blocking primary vacuuming processes. It typically maintains a replication lag of under 1 second, comfortably beating the regulatory RPO mandate of 1 minute.

### 2.2 Synchronous vs. Asynchronous Decision
*   **Decision:** Asynchronous Replication.
*   **Latency Impact Calculation:** The physical round-trip time (RTT) between `ap-south-1` (Mumbai) and `ap-south-2` (Hyderabad) is approximately 15-25ms. If synchronous replication were enforced (where the primary writer waits for an acknowledgement from the DR region before returning a commit to the application), the base latency of every database transaction would increase by a minimum of 25ms. For a complex payment orchestration involving 4 to 6 database updates, this injects 100ms to 150ms of pure replication penalty. Given the existing P99 latency of 180ms, adding 150ms pushes the total latency to 330ms, actively breaching the NPCI UPI end-to-end ceiling of 300ms. Therefore, asynchronous replication is a mathematical necessity to maintain business viability.

### 2.3 Consistency Model & CAP Theorem Stance
*   **Consistency Model:** Strong Consistency for local reads/writes in the primary region; Eventual Consistency for the DR region prior to failover.
*   **CAP Stance:** CP (Consistency and Partition Tolerance). If the primary region fails, the automated orchestrator will prioritize the evaluation of replication lag. If the lag exceeds the acceptable RPO (1 minute), the system sacrifices Availability (halting the automated failover) to preserve Consistency, triggering human intervention.

### 2.4 Failure Mode Analysis
*   **Failure Mode:** Replication Link Severed (Split-Brain).
*   **Behavior:** Aurora Global Database handles partitions gracefully. The primary region continues to accept writes (maintaining Availability locally). The secondary region simply falls behind.
*   **Resolution:** When the link is restored, block-level replication resumes automatically, catching up to the primary without manual intervention.

### 2.5 Monitoring Metrics & Thresholds
*   **Metric:** `AuroraGlobalDBReplicationLag`
*   **P1 Alert (Critical):** `> 500ms` for 2 consecutive 60-second checks.
*   **P2 Alert (Warning):** `> 200ms` for 5 consecutive 60-second checks.

## 3. Amazon DynamoDB (Session & Idempotency)

DynamoDB tracks active user sessions, rate-limit buckets, and most importantly, idempotency keys preventing duplicate processing of retried merchant requests.

### 3.1 Replication Mechanism & Justification
PaySecure utilizes **DynamoDB Global Tables**. Global Tables provide a fully managed, multi-active replication solution. It abstracts away the heavy lifting of building a custom cross-region replication queue.

### 3.2 Synchronous vs. Asynchronous Decision
*   **Decision:** Asynchronous (Native to Global Tables).
*   **Latency Impact:** Local writes complete in single-digit milliseconds. Replication occurs asynchronously in the background.

### 3.3 Conflict Resolution Strategy
Because Global Tables are multi-active, concurrent writes to the same Item in different regions can conflict.
*   **Strategy:** DynamoDB natively uses "Last Writer Wins" (LWW) based on timestamps. For idempotency keys, this is acceptable during failover. If a merchant retries a request in Hyderabad immediately after a Mumbai failure, the new write in Hyderabad will succeed. If the Mumbai write later arrives via delayed replication, the newer timestamp from Hyderabad will take precedence, ensuring the "processed" state remains dominant.

### 3.4 Consistency Model & CAP Theorem Stance
*   **Consistency Model:** Eventual Consistency across regions. Strongly consistent reads can be requested, but they only reflect the strongly consistent state of the *local* region.
*   **CAP Stance:** AP (Availability and Partition Tolerance). DynamoDB prioritizes accepting the write over ensuring global consensus.

### 3.5 Monitoring Metrics & Thresholds
*   **Metric:** `ReplicationLatency`
*   **P1 Alert (Critical):** `> 1000ms` for 3 consecutive checks.
*   **P2 Alert (Warning):** `> 500ms` for 5 consecutive checks.

## 4. Amazon ElastiCache Redis (Transient Caching & Fraud Counters)

Redis is utilized for volatile, high-velocity data: transient merchant configurations, active fraud velocity counters, and rate-limiting quotas.

### 4.1 Replication Mechanism & Justification
PaySecure utilizes **ElastiCache Global Datastore**. This provides a fully managed, asynchronous replication stream from a primary Redis cluster in Mumbai to a secondary cluster in Hyderabad.

### 4.2 Synchronous vs. Asynchronous Decision
*   **Decision:** Asynchronous.
*   **Latency Impact:** Redis thrives on microsecond latency. Forcing synchronous replication across a WAN link would cripple Redis performance, negating its primary architectural benefit.

### 4.3 Consistency Model & CAP Theorem Stance
*   **Consistency Model:** Eventual Consistency.
*   **CAP Stance:** AP. In a DR scenario, the loss of 2 seconds of fraud velocity counters is an acceptable business risk compared to the total cessation of payment processing. 

### 4.4 Failure Mode Analysis
*   **Failure Mode:** Global Datastore replication failure.
*   **Behavior:** The secondary cluster becomes stale.
*   **Resolution:** Upon failover, the secondary cluster is promoted to primary. It will start with slightly stale counters. Rate limits will effectively reset for the few seconds of lost data. This is absorbed as a minor business anomaly.

### 4.5 Monitoring Metrics & Thresholds
*   **Metric:** `GlobalReplicationLag`
*   **P2 Alert (Warning):** `> 2000ms` for 3 consecutive checks.

## 5. Amazon MSK (Kafka Event Streaming)

MSK decouples the high-speed transaction processor from slower, async workers like the audit logger and settlement engine.

### 5.1 Replication Mechanism & Justification
PaySecure utilizes **MSK Replicator** (an AWS-managed evolution of MirrorMaker 2). It reliably replicates topics, consumer group offsets, and ACLs across regions.

### 5.2 Synchronous vs. Asynchronous Decision
*   **Decision:** Asynchronous.
*   **Latency Impact:** Kafka producers in Mumbai require `acks=all` across the local Mumbai cluster to ensure durability, but they do not wait for Hyderabad to acknowledge the message.

### 5.3 Data Consistency & Offset Translation
*   **Consistency Model:** Eventual Consistency.
*   **Offset Translation:** A major challenge in Kafka replication is that message offsets are not identical between clusters. MSK Replicator solves this by continuously translating offsets. When consumers in Hyderabad are activated during a failover, they use the translated offsets to resume processing exactly where the Mumbai consumers left off, ensuring exactly-once processing semantics for the `settlement-engine`.

### 5.4 Monitoring Metrics & Thresholds
*   **Metric:** `MaxOffsetLag`
*   **P2 Alert (Warning):** `> 10000` messages for 5 minutes.

## 6. Amazon S3 (Audit Logs & Secure Document Vault)

S3 stores immutable audit logs and encrypted merchant KYC documents.

### 6.1 Replication Mechanism & Justification
PaySecure utilizes **S3 Cross-Region Replication (CRR)**. CRR replicates objects asynchronously. Bucket versioning is strictly enforced to prevent accidental or malicious deletion of objects in the primary region from wiping the secondary region.

### 6.2 Data Consistency Model
*   **Consistency Model:** Eventual Consistency. The AWS SLA for CRR (with Replication Time Control enabled) guarantees 99.99% of objects replicate within 15 minutes. While this exceeds the 1-minute transaction RPO, S3 data represents non-critical path archival data, making the 15-minute SLA acceptable for regulatory audits.

### 6.3 Monitoring Metrics & Thresholds
*   **Metric:** `ReplicationLatency` (via S3 Replication Time Control metrics)
*   **P3 Alert (Informational):** `> 15 minutes` for any object.

## 7. Conclusion
This replication strategy perfectly aligns with the operational realities of PaySecure Gateway. By adopting asynchronous replication across all components, the architecture protects the highly sensitive 180ms transaction latency path. By enforcing Aurora Global Database promotion rules, it mathematically guarantees the 1-minute RPO. The careful balancing of CP semantics for financial ledgers and AP semantics for transient state ensures a rugged, compliant, and highly performant architecture.
