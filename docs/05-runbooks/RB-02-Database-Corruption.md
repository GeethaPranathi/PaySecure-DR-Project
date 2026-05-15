# Scenario 2: Database Corruption Runbook

## 1. Scenario Identification
*   **ID:** RB-02
*   **Name:** Database Corruption
*   **Category:** Data
*   **Severity:** P1 - Critical
*   **Affected Components:** Aurora PostgreSQL primary writer, all read replicas, settlement-engine.

## 2. Detection Mechanism
*   **CloudWatch/Custom Alarms:** 
    *   `PaySecure-Aurora-DataIntegrity-Check`
    *   `PaySecure-Settlement-Reconciliation-Failure`
*   **Metrics:** Sudden spike in `Deadlocks`, `SQL_Error_Rate` > 5% on Aurora writer, or anomalies detected by out-of-band reconciliation script.

## 3. Impact Assessment
*   **TPS Impact:** Low initial impact on overall TPS, but affects 100% of the corrupted subset (~4,800 transactions in last 15 minutes).
*   **Revenue Impact:** High risk of financial discrepancy and incorrect settlement.
*   **Affected Entities:** Specific merchants whose transactions occurred during the corruption window.
*   **Regulatory Exposure:** High. RBI notification mandatory for data loss or financial discrepancies impacting customer/merchant funds.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P1 incident; pages DBA on rotation and Incident Commander.
2.  **[DBA - T+1m]** Suspend `settlement-engine` immediately to prevent bad data from reaching acquiring banks.
    ```bash
    kubectl --context paysecure-primary -n paysecure scale deployment settlement-engine --replicas=0
    ```
3.  **[DBA - T+2m]** Suspend Aurora Global Database replication to `ap-south-2` to prevent corruption from propagating to the DR region (if not already replicated).
    ```bash
    aws rds stop-db-cluster --db-cluster-identifier paysecure-secondary
    ```

## 5. Diagnostic Steps (2–5 minutes)
4.  **[DBA - T+3m]** Query Aurora to determine the exact timestamp of the first corrupted record.
    ```sql
    -- Executed via secure bastion or RDS proxy
    SELECT txn_id, created_at, status FROM transactions WHERE status = 'CORRUPT_STATE' ORDER BY created_at ASC LIMIT 1;
    ```
5.  **[DBA - T+4m]** Check if corruption has reached the secondary region.
    ```sql
    -- Query against secondary reader endpoint
    SELECT COUNT(*) FROM transactions WHERE status = 'CORRUPT_STATE';
    ```
6.  **[Decision Point]** Has corruption replicated to Hyderabad (`ap-south-2`)?
    *   *No:* We have a clean replica. Promote Hyderabad and failover immediately.
    *   *Yes:* Failover is useless. We must perform Point-In-Time-Recovery (PITR). Proceed to Step 7.

## 6. Failover/Recovery Procedure (5–15 minutes)
7.  **[DBA - T+5m]** Initiate Point-In-Time-Recovery (PITR) to a timestamp 1 minute before the identified corruption event.
    ```bash
    aws rds restore-db-cluster-to-point-in-time \
      --source-db-cluster-identifier paysecure-primary \
      --db-cluster-identifier paysecure-recovery \
      --restore-to-time 2026-05-15T10:14:00Z \
      --restore-type full-copy
    ```
8.  **[DBA - T+6m]** *Wait for recovery to complete.* (Note: Restoring a large cluster takes time. Expected RTO for PITR is 15-30 minutes, breaching 5-min SLA but prioritizing data safety).
9.  **[Engineer - T+7m]** Route all new API traffic to a temporary holding queue (Kafka) while the database is down.
    ```bash
    kubectl --context paysecure-primary -n paysecure set env deployment/payment-api DB_MODE=QUEUED
    ```
10. **[DBA - T+15m]** Once `paysecure-recovery` is available, update Secrets Manager with the new database endpoint.
    ```bash
    aws secretsmanager update-secret --secret-id paysecure/db-credentials --secret-string '{"username":"...","password":"...","host":"paysecure-recovery.cluster-xxxx.ap-south-1.rds.amazonaws.com"}'
    ```
11. **[Decision Point]** Did Secrets Manager update successfully?
    *   *Yes:* Proceed to restart pods to pick up new config.
    *   *No:* Manually update Kubernetes ConfigMap/Secret and restart.

12. **[Engineer - T+16m]** Perform rolling restart of the `payment-api` and `transaction-processor`.
    ```bash
    kubectl --context paysecure-primary -n paysecure rollout restart deployment payment-api transaction-processor
    ```

## 7. Communication Protocol
13. **[Incident Commander]** Issue Engineering Notification.
    > *Subject: [P1] Database Corruption - Incident #124. Status: Investigating. Impact: Settlements paused, API queuing. ETA for PITR: 20 minutes.*
14. **[Incident Commander]** Issue Regulatory Notification Template for RBI.
    > *To: RBI DPSS. From: PaySecure. Nature: Database logic corruption affecting ~4,800 transactions. Impact: Temporary pause in processing. Remediation: Point-In-Time Recovery initiated.*

## 8. Verification and Validation
15. **[DBA]** Verify the recovered database does not contain corrupted records.
    ```sql
    SELECT COUNT(*) FROM transactions WHERE status = 'CORRUPT_STATE'; -- Must be 0
    ```
16. **[Engineer]** Re-enable `settlement-engine` and monitor log output for reconciliation anomalies.
    ```bash
    kubectl --context paysecure-primary -n paysecure scale deployment settlement-engine --replicas=4
    ```

## 9. Rollback Procedure
17. **[DBA]** The corrupted original database (`paysecure-primary`) is kept online but isolated for forensic analysis. If the PITR database exhibits worse behavior, traffic can be pointed back to the original cluster (after applying manual SQL surgical fixes).
    ```bash
    # Revert secret to old host and restart deployments
    ```

## 10. Post-Incident Review
18. **[Incident Commander]** Analyze the root cause of the software bug that introduced the corruption.
19. **[Data Engineering]** Design a script to manually parse MSK audit logs and replay the 15 minutes of "lost" transactions that occurred between the PITR timestamp and the isolation of the database, ensuring no legitimate payments are dropped.
