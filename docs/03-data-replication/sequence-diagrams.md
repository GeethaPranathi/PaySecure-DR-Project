# Replication Sequence Diagrams

This document illustrates the data flow for writes and reads during normal operations (Business As Usual) and during a disaster recovery failover event.

## 1. Normal Write-Path (Primary Region: ap-south-1)
During normal operations, all writes occur in Mumbai and are asynchronously replicated to Hyderabad.

```mermaid
sequenceDiagram
    autonumber
    participant Client as Merchant Client
    participant ALB as ALB (Mumbai)
    participant API as Payment API (Mumbai)
    participant DDB as DynamoDB (Mumbai)
    participant DB as Aurora Writer (Mumbai)
    participant Rep as Aurora Reader (Hyderabad)
    participant MSK as MSK Kafka (Mumbai)
    participant MSK_Rep as MSK Replicator

    Client->>ALB: POST /v1/payments
    ALB->>API: Route Request
    API->>DDB: PutItem (Idempotency Key)
    DDB-->>API: Success
    API->>DB: INSERT INTO transactions
    DB-->>API: Commit Acknowledged
    API->>MSK: Produce Event (payment_created)
    MSK-->>API: Ack
    API-->>ALB: 200 OK
    ALB-->>Client: 200 OK

    %% Asynchronous Replication Happens Out-Of-Band
    rect rgb(240, 248, 255)
        Note over DB, Rep: Asynchronous Storage Replication (< 1s)
        DB-)Rep: Replicate Storage Blocks
    end
    rect rgb(240, 248, 255)
        Note over MSK, MSK_Rep: Asynchronous Event Replication
        MSK-)MSK_Rep: Read Topic
        MSK_Rep-)MSK: Write to hyd.transactions
    end
```

## 2. Normal Read-Path (Both Regions)
Reads are primarily served locally to avoid cross-region latency. The secondary region is strictly for internal reconciliation or read-heavy reporting batches.

```mermaid
sequenceDiagram
    participant API as API (Mumbai)
    participant DB_Mum as Aurora Writer (Mumbai)
    participant DB_Mum_Read as Aurora Reader (Mumbai)
    participant Worker as Reporting Worker (Hyderabad)
    participant DB_Hyd as Aurora Reader (Hyderabad)

    Note over API, DB_Mum_Read: Active Production Traffic
    API->>DB_Mum: Read (Strong Consistency)
    DB_Mum-->>API: Return Row
    API->>DB_Mum_Read: Read (Eventual Consistency)
    DB_Mum_Read-->>API: Return Row

    Note over Worker, DB_Hyd: Internal Reporting Traffic
    Worker->>DB_Hyd: Read (Eventual Consistency)
    DB_Hyd-->>Worker: Return Replicated Row
```

## 3. Failover Write-Path (Secondary Promoted: ap-south-2)
Following a complete failure in Mumbai, the orchestration engine promotes Hyderabad.

```mermaid
sequenceDiagram
    autonumber
    participant DNS as Route 53
    participant Orchestrator as Lambda Orchestrator
    participant DB_Hyd as Aurora (Hyderabad)
    participant Client as Merchant Client
    participant ALB_Hyd as ALB (Hyderabad)
    participant API_Hyd as Payment API (Hyderabad)

    Note over DNS, DB_Hyd: --- FAILOVER SEQUENCE TRIGGERED ---
    Orchestrator->>DB_Hyd: RemoveFromGlobalCluster
    DB_Hyd-->>Orchestrator: Success (Detached)
    Orchestrator->>DB_Hyd: Promote to Writer
    DB_Hyd-->>Orchestrator: Success (Promoted)
    Orchestrator->>DNS: Update Routing Policy to ALB_Hyd
    
    Note over Client, API_Hyd: --- FAILOVER COMPLETE ---
    Client->>DNS: Resolve api.paysecure.in
    DNS-->>Client: Return ALB_Hyd IP
    Client->>ALB_Hyd: POST /v1/payments
    ALB_Hyd->>API_Hyd: Route Request
    API_Hyd->>DB_Hyd: INSERT INTO transactions
    DB_Hyd-->>API_Hyd: Commit Acknowledged
    API_Hyd-->>Client: 200 OK
```

## 4. Failover Read-Path (Secondary Serving)
Once Hyderabad is promoted, all reads and writes become completely localized to Hyderabad.

```mermaid
sequenceDiagram
    participant Client as Merchant Client
    participant ALB_Hyd as ALB (Hyderabad)
    participant API_Hyd as Payment API (Hyderabad)
    participant DB_Hyd as Aurora Writer (Hyderabad)
    participant Cache as ElastiCache Redis (Hyderabad)

    Client->>ALB_Hyd: GET /v1/payments/123
    ALB_Hyd->>API_Hyd: Route Request
    API_Hyd->>Cache: GET txn_123
    alt Cache Miss
        Cache-->>API_Hyd: Null
        API_Hyd->>DB_Hyd: SELECT * FROM transactions WHERE id=123
        DB_Hyd-->>API_Hyd: Return Row
        API_Hyd->>Cache: SET txn_123
    else Cache Hit
        Cache-->>API_Hyd: Return Row
    end
    API_Hyd-->>ALB_Hyd: 200 OK
    ALB_Hyd-->>Client: 200 OK
```

## 5. Data Reconciliation After Failback
When Mumbai recovers, it cannot simply overwrite Hyderabad. The old Mumbai primary must be destroyed, and a new replica created from Hyderabad.

```mermaid
sequenceDiagram
    participant DB_Hyd as Aurora Writer (Hyderabad)
    participant DB_Mum_Old as Old Aurora Writer (Mumbai)
    participant SRE as Platform Engineer
    participant DB_Mum_New as New Aurora Reader (Mumbai)

    Note over DB_Mum_Old, DB_Hyd: Mumbai Region Restored (Stale State)
    SRE->>DB_Mum_Old: Terminate Stale Cluster (Prevent Split-Brain)
    SRE->>DB_Hyd: CreateGlobalCluster (Add Mumbai Region)
    Note over DB_Hyd, DB_Mum_New: Initializing Block-level Sync
    DB_Hyd-)DB_Mum_New: Sync all storage blocks (Minutes to Hours)
    DB_Hyd-)DB_Mum_New: Continuous Async Replication resumes
    Note over SRE, DB_Mum_New: Mumbai is now a fully synced passive replica. Ready for planned failback.
```
