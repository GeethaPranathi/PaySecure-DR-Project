# Scenario 10: Data Centre Power Failure (Single AZ) Runbook

## 1. Scenario Identification
*   **ID:** RB-10
*   **Name:** Data Centre Power Failure (Single AZ)
*   **Category:** Infrastructure
*   **Severity:** P2 - High
*   **Affected Components:** ~33% of EKS compute capacity, 1 Aurora read replica, 2 MSK Kafka brokers in `ap-south-1a`.

## 2. Detection Mechanism
*   **CloudWatch Alarm:** `PaySecure-AZ-Degradation`
*   **Metrics:** 
    *   EC2 `StatusCheckFailed` spike for instances localized to `ap-south-1a`.
    *   EKS Node `NotReady` status for 1/3rd of the cluster.
    *   MSK `OfflinePartitionsCount` temporary spike.

## 3. Impact Assessment
*   **TPS Impact:** Temporary latency spikes and a minor drop in successful requests while EKS reschedules pods. Should recover automatically within 2-3 minutes.
*   **Revenue Impact:** Minimal, assuming capacity in remaining AZs is sufficient.
*   **Affected Entities:** In-flight transactions processing on the dead nodes at the exact moment of failure will fail and require merchant retries.
*   **Regulatory Exposure:** None. System handled the failure within the expected Multi-AZ design parameters.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P2 incident; pages Platform Engineer.
2.  **[Automated]** ALB stops routing traffic to targets in the dead AZ after health checks fail.
3.  **[Automated]** EKS marks nodes in the dead AZ as `NotReady` and begins evicting pods.
4.  **[Engineer - T+1m]** Validate the scope of the failure. Check AWS Personal Health Dashboard.
    ```bash
    aws health describe-events --filter "AvailabilityZones=ap-south-1a"
    ```

## 5. Diagnostic Steps (2–5 minutes)
5.  **[Engineer - T+3m]** Check if the Aurora Primary Writer was in the affected AZ.
    ```bash
    aws rds describe-db-clusters --db-cluster-identifier paysecure-primary --query 'DBClusterMembers[*].[DBInstanceIdentifier,IsClusterWriter,DBInstanceStatus]'
    ```
6.  **[Decision Point]** Was the Writer in the dead AZ?
    *   *Yes:* Aurora will automatically promote a reader in `ap-south-1b` or `1c`. This takes ~60 seconds. Expect DB connection timeouts during this window.
    *   *No:* Aurora continues uninterrupted.
7.  **[Engineer - T+4m]** Check EKS pod rescheduling status.
    ```bash
    kubectl --context paysecure-primary get pods -n paysecure --field-selector spec.nodeName=""
    # Pending pods indicate resource exhaustion in the remaining AZs.
    ```

## 6. Mitigation Procedure (5–15 minutes)
8.  **[Engineer - T+5m]** If the remaining two AZs do not have enough compute capacity to absorb the rescheduled pods, manually trigger the Cluster Autoscaler or explicitly increase the Auto Scaling Group (ASG) desired capacity.
    ```bash
    aws autoscaling set-desired-capacity --auto-scaling-group-name eks-worker-nodes-asg --desired-capacity 30 --honor-cooldown
    ```
9.  **[Decision Point]** Are MSK Kafka topics under-replicated due to the loss of 2 brokers?
    *   *Yes:* This is expected. `acks=all` will still succeed if `min.insync.replicas` is configured to 2 (assuming replication factor 3).
    *   *No:* Review Kafka topic configurations.

10. **[Engineer - T+10m]** Do NOT trigger a multi-region failover to Hyderabad (`ap-south-2`). The Multi-AZ architecture is designed specifically to handle this locally. A multi-region failover would cause unnecessary disruption.

## 7. Communication Protocol
11. **[Incident Commander]** Issue Engineering Notification.
    > *Subject: [P2] Single AZ Power Event in ap-south-1a. Status: Mitigating automatically. Impact: Pods rescheduling, minor latency. No manual failover required at this time.*
12. **[Merchant Support]** Issue Merchant Advisory.
    > *Subject: Temporary Latency. Dear Merchant, we are experiencing localized infrastructure degradation. High availability systems have taken over. No action required.*

## 8. Verification and Validation
13. **[Engineer]** Verify that the `payment-api` deployment has reached its desired replica count in the healthy AZs.
    ```bash
    kubectl --context paysecure-primary -n paysecure get deployment payment-api
    ```
14. **[Engineer]** Verify 5xx errors on the ALB have subsided to baseline levels.

## 9. Rollback Procedure
15. **[Engineer]** When AWS restores power to `ap-south-1a`, the Auto Scaling Group will bring up new instances in the AZ. The Cluster Autoscaler will gradually rebalance pods back into the AZ over time. No manual rollback is necessary.
16. **[Engineer]** Once the ASG is stable, scale down the manually inflated desired capacity from Step 8 back to its dynamic range.

## 10. Post-Incident Review
17. **[Architect]** Review the PodDisruptionBudgets (PDB) to ensure they functioned correctly and didn't block eviction.
18. **[Finance]** Calculate the capacity buffer margin. If the system struggled to run on 2 AZs, adjust baseline provisioning to ensure N+1 AZ redundancy is always maintained at peak load.
