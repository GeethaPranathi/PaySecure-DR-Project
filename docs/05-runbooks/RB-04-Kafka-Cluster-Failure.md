# Scenario 4: Kafka Cluster Failure Runbook

## 1. Scenario Identification
*   **ID:** RB-04
*   **Name:** Kafka Cluster Failure
*   **Category:** Infrastructure
*   **Severity:** P2 - High (P1 if extended)
*   **Affected Components:** MSK (Kafka) cluster, settlement-engine, audit-logger, webhook-dispatcher.

## 2. Detection Mechanism
*   **CloudWatch Alarm:** `PaySecure-MSK-Offline`
*   **Metrics:** `ActiveControllerCount` = 0, or `OfflinePartitionsCount` > 0 for more than 2 minutes.
*   **App Logs:** `transaction-processor` emitting `TimeoutException` or `NetworkException` when attempting to produce to Kafka.

## 3. Impact Assessment
*   **TPS Impact:** Core payment API continues to function initially if asynchronous MSK writes are non-blocking or have fallbacks. However, settlements, webhooks, and audit logs will queue in memory or fail.
*   **Revenue Impact:** Zero immediate loss, but settlement delays affect merchant cash flows.
*   **Affected Entities:** All merchants expecting real-time webhooks or T+1 settlements.
*   **Regulatory Exposure:** Low initially, but missing audit logs could violate RBI non-repudiation requirements if not caught.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P2 incident; pages Platform Engineer and Data Engineer.
2.  **[Engineer - T+1m]** Validate the MSK cluster state via AWS CLI.
    ```bash
    aws kafka describe-cluster --cluster-arn arn:aws:kafka:ap-south-1:ACCOUNT:cluster/paysecure-msk/uuid --query 'ClusterInfo.State'
    ```
3.  **[Engineer - T+2m]** If the cluster is in `FAILED` or `MAINTENANCE` state and unresponsive, instruct `transaction-processor` to bypass Kafka and write events directly to the Aurora `fallback_events` table to prevent memory exhaustion.
    ```bash
    kubectl --context paysecure-primary -n paysecure set env deployment/transaction-processor EVENT_BUS_MODE=DATABASE_FALLBACK
    ```

## 5. Diagnostic Steps (2–5 minutes)
4.  **[Engineer - T+3m]** Check ZooKeeper / KRaft quorum health (if accessible).
    ```bash
    # Connecting to ZooKeeper nodes
    echo stat | nc zookeeper-node-1.paysecure.local 2181
    ```
5.  **[Engineer - T+4m]** Check MSK broker disk usage. Full disks are the most common cause of MSK broker failure.
    ```bash
    aws cloudwatch get-metric-statistics --namespace AWS/Kafka --metric-name KafkaDataLogsDiskUsed --dimensions Name=ClusterName,Value=paysecure-msk --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%S) --end-time $(date -u +%Y-%m-%dT%H:%M:%S) --period 300 --statistics Maximum
    ```
6.  **[Decision Point]** Is the failure caused by a full disk (`KafkaDataLogsDiskUsed` > 95%)?
    *   *Yes:* Expand broker storage dynamically. Proceed to Step 7.
    *   *No:* Broker hardware/infrastructure failure. Proceed to Step 9 (Failover to DR MSK).

## 6. Failover/Recovery Procedure (5–15 minutes)
7.  **[Engineer - T+5m]** (If Disk Full) Initiate storage expansion for the MSK cluster.
    ```bash
    aws kafka update-broker-storage --cluster-arn arn:aws:kafka:ap-south-1:ACCOUNT:cluster/paysecure-msk/uuid --current-version $VERSION --target-broker-ebs-volume-info '{"KafkaBrokerNodeId":"All","VolumeSizeGB":2000}'
    ```
8.  **[Engineer - T+6m]** *Wait for storage expansion (takes 10-30 minutes).* Keep application in DATABASE_FALLBACK mode.

9.  **[Engineer - T+5m]** (If Hardware/Unrecoverable Failure) We must shift event production to the `ap-south-2` MSK cluster. 
    ```bash
    kubectl --context paysecure-primary -n paysecure set env deployment/transaction-processor KAFKA_BOOTSTRAP_SERVERS=b-1.paysecure-dr.xxxx.c2.kafka.ap-south-2.amazonaws.com:9092
    ```
10. **[Engineer - T+7m]** Restart `transaction-processor` to apply new Kafka endpoints.
    ```bash
    kubectl --context paysecure-primary -n paysecure rollout restart deployment transaction-processor
    ```
11. **[Decision Point]** Are messages successfully publishing to the DR MSK cluster?
    *   *Yes:* Scale down local consumers and scale up DR consumers.
    *   *No:* Revert to DATABASE_FALLBACK.

## 7. Communication Protocol
12. **[Incident Commander]** Issue Engineering Notification.
    > *Subject: [P2] MSK Cluster Failure. Status: Mitigating. Impact: Webhooks delayed. API operating in database fallback mode.*
13. **[Merchant Support]** Issue Merchant Advisory.
    > *Subject: Notification Delay. Dear Merchant, transaction processing is normal, but webhooks and SMS receipts are experiencing delays of up to 30 minutes.*

## 8. Verification and Validation
14. **[Engineer]** Check the dead-letter queue and fallback tables for backlogged events.
    ```sql
    SELECT COUNT(*) FROM fallback_events WHERE status = 'UNPROCESSED';
    ```
15. **[Engineer]** Verify consumer group lag on the newly active Kafka cluster.
    ```bash
    kafka-consumer-groups.sh --bootstrap-server $DR_BOOTSTRAP --group settlement-processor --describe
    ```

## 9. Rollback Procedure
16. **[Engineer]** Once the primary MSK cluster is repaired (or rebuilt), revert the application configuration:
    ```bash
    kubectl --context paysecure-primary -n paysecure set env deployment/transaction-processor EVENT_BUS_MODE=KAFKA
    kubectl --context paysecure-primary -n paysecure set env deployment/transaction-processor KAFKA_BOOTSTRAP_SERVERS=$PRIMARY_BOOTSTRAP
    ```
17. **[Data Engineer]** Execute a batch script to read all rows from `fallback_events` and inject them back into the primary MSK cluster to ensure audit continuity.

## 10. Post-Incident Review
18. **[Engineer]** Analyze disk growth velocity to tune CloudWatch alarms. If disk filled up unexpectedly, lower the P2 alert threshold to 80% and P1 to 90%.
19. **[Architect]** Review the `transaction-processor` circuit breaker logic to ensure the fallback mechanism functions smoothly without manual intervention in the future.
