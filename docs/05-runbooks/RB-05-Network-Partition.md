# Scenario 5: Network Partition Between Regions Runbook

## 1. Scenario Identification
*   **ID:** RB-05
*   **Name:** Network Partition Between Regions (Split-Brain Prevention)
*   **Category:** Infrastructure
*   **Severity:** P1 - Critical
*   **Affected Components:** Cross-region connectivity, Aurora replication, DynamoDB Global Tables sync, MSK Replicator.

## 2. Detection Mechanism
*   **CloudWatch Alarm:** `PaySecure-InterRegion-Link-Down`
*   **Metrics:** 
    *   `AuroraGlobalDBReplicationLag` goes flat/undefined or spikes linearly.
    *   `NetworkPacketsIn` / `Out` between VPC peering or Transit Gateway drops to zero.
    *   Synthetic inter-region ping (via Lambda) fails.

## 3. Impact Assessment
*   **TPS Impact:** None initially. Primary region (`ap-south-1`) continues to process transactions normally.
*   **Revenue Impact:** None initially.
*   **Affected Entities:** DR Readiness is compromised.
*   **Regulatory Exposure:** High risk. If `ap-south-1` fails *during* the partition, a split-brain occurs or complete blackout results.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P1 incident; pages Network Admin and Incident Commander.
2.  **[Automated]** The Orchestration Lambda detects the partition. It immediately locks the DR region (`ap-south-2`) to prevent it from auto-promoting (to prevent split-brain).
3.  **[Network Admin - T+1m]** Validate whether the partition is a false positive or actual AWS backbone issue.
    ```bash
    # Execute from a bastion in ap-south-1 to a private IP in ap-south-2
    ping -c 4 10.2.x.x
    ```

## 5. Diagnostic Steps (2–5 minutes)
4.  **[Network Admin - T+3m]** Check Transit Gateway attachments and Route Tables.
    ```bash
    aws ec2 describe-transit-gateway-attachments --filters "Name=state,Values=available"
    ```
5.  **[Network Admin - T+4m]** Check AWS Personal Health Dashboard for global networking events.
    ```bash
    aws health describe-events --filter "Services=DirectConnect,TransitGateway"
    ```
6.  **[Decision Point]** Is `ap-south-1` completely isolated from the internet as well, or just from `ap-south-2`?
    *   *Isolated from Internet:* This is a Complete Region Failure (Scenario 1). Execute RB-01.
    *   *Only isolated from ap-south-2:* This is a true partition. Proceed to Step 7.

## 6. Fencing and Safety Procedure (5–15 minutes)
7.  **[Network Admin - T+5m]** Manually assert a "Fencing" lock on the `ap-south-2` Aurora cluster to ensure it cannot accept writes even if a rogue script attempts to promote it.
    ```bash
    aws rds modify-db-cluster --db-cluster-identifier paysecure-secondary --apply-immediately --enable-global-write-forwarding false
    ```
8.  **[Network Admin - T+6m]** Suspend the Route 53 health checks for the standby region to ensure no traffic can be routed there while partitioned.
    ```bash
    # Update Route53 record to remove evaluate target health or disable the HC
    aws route53 update-health-check --health-check-id HC-87654321-dddd-eeee-ffff-secondary --disabled
    ```
9.  **[Engineer - T+8m]** Monitor the primary database storage capacity. Since replication is severed, transaction logs will accumulate on the primary.
    ```bash
    aws cloudwatch get-metric-statistics --namespace AWS/RDS --metric-name FreeStorageSpace --dimensions Name=DBClusterIdentifier,Value=paysecure-primary --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%S) --end-time $(date -u +%Y-%m-%dT%H:%M:%S) --period 300 --statistics Minimum
    ```
10. **[Decision Point]** Is free storage space dropping dangerously fast?
    *   *Yes:* Expand Aurora cluster storage volume limits or detach the global cluster to flush logs.
    *   *No:* Wait for AWS to resolve the backbone issue.

## 7. Communication Protocol
11. **[Incident Commander]** Issue Engineering Notification.
    > *Subject: [P1] AWS Inter-Region Network Partition. Status: Primary operational, DR isolated. Impact: DR readiness severely compromised. Do NOT initiate manual failover.*
12. **[Incident Commander]** Open AWS Enterprise Support Ticket (Severity: Urgent).

## 8. Verification and Validation
13. **[Network Admin]** Continuously poll the inter-region connection.
    ```bash
    while true; do ping -c 1 10.2.x.x && break; sleep 10; done
    ```
14. **[Engineer]** Once connection is restored, verify that Aurora replication lag begins to decrease as the backlog syncs.

## 9. Resolution and Re-sync Procedure
15. **[Engineer]** Once network is restored, re-enable the `ap-south-2` Route 53 health check.
    ```bash
    aws route53 update-health-check --health-check-id HC-87654321-dddd-eeee-ffff-secondary --no-disabled
    ```
16. **[Engineer]** Verify DynamoDB Global Tables are caught up.
17. **[Data Engineer]** Check MSK Replicator. If it was paused for too long, it may need to be restarted manually to prevent offset mismatch.

## 10. Post-Incident Review
18. **[Network Admin]** Review AWS post-mortem regarding the backbone failure.
19. **[Architect]** Re-evaluate the maximum safe partition duration before the primary database runs out of transaction log space, and update alerting thresholds accordingly.
