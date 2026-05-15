# Scenario 1: Complete Primary Region Failure Runbook

## 1. Scenario Identification
*   **ID:** RB-01
*   **Name:** Complete Primary Region Failure
*   **Category:** Infrastructure
*   **Severity:** P1 - Critical
*   **Affected Components:** All `ap-south-1` infrastructure (EKS, Aurora, ElastiCache, DynamoDB, MSK, ALB).

## 2. Detection Mechanism
*   **CloudWatch Alarm:** `PaySecure-DR-Failover-Trigger` (Composite Alarm)
*   **Conditions:** `ALARM(HealthCheck_Primary_API_Failed)` AND `ALARM(PaySecure-Primary-High5xx)`
*   **Metrics:** 
    *   Route 53 Health Check: 3 consecutive failures at 10s intervals.
    *   `HTTPCode_Target_5XX_Count` > 50 in 60 seconds.

## 3. Impact Assessment
*   **TPS Impact:** 100% of traffic (approx. 250 TPS during business hours, up to 1,200 TPS peak) drops immediately.
*   **Revenue Impact:** ~37.5 lakh INR per hour.
*   **Affected Entities:** All 45,000 merchants.
*   **Regulatory Exposure:** High. RBI, NPCI, and CERT-In must be notified if downtime exceeds acceptable thresholds.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P1 incident and pages Primary On-Call Engineer and Incident Commander.
2.  **[Automated]** Route 53 shifts DNS routing to `ap-south-2` (Hyderabad).
3.  **[Automated]** Orchestration Lambda checks replication lag.
4.  **[Engineer - T+1m]** Acknowledge PagerDuty alert.
5.  **[Incident Commander - T+1m]** Open War Room bridge (Zoom/Teams).

## 5. Diagnostic Steps (2–5 minutes)
6.  **[Engineer]** Verify region failure is genuine (not a false positive).
    ```bash
    aws ec2 describe-regions --region ap-south-1 --query "Regions[?RegionName=='ap-south-1'].OptInStatus"
    ```
7.  **[Engineer]** Check Aurora Global Database replication lag to ensure data safety before proceeding if automation halted.
    ```bash
    aws cloudwatch get-metric-statistics --namespace AWS/RDS --metric-name AuroraGlobalDBReplicationLag --dimensions Name=DBClusterIdentifier,Value=paysecure-secondary --start-time $(date -u -d '5 minutes ago' +%Y-%m-%dT%H:%M:%S) --end-time $(date -u +%Y-%m-%dT%H:%M:%S) --period 60 --statistics Average
    ```
8.  **[Decision Point]** Is Replication Lag < 60 seconds?
    *   *Yes:* Proceed to Step 9 (Failover).
    *   *No:* Halt failover. Escalate to CTO & CRO. Data loss will exceed regulatory threshold.

## 6. Failover Procedure (5–15 minutes)
9.  **[Engineer - T+5m]** Manually execute Aurora Global DB detach if Orchestration Lambda failed.
    ```bash
    aws rds remove-from-global-cluster --global-cluster-identifier paysecure-global --db-cluster-identifier arn:aws:rds:ap-south-2:ACCOUNT:cluster:paysecure-secondary
    ```
10. **[Engineer - T+6m]** Promote Hyderabad ElastiCache Replica to Primary.
    ```bash
    aws elasticache failover-global-replication-group --global-replication-group-id paysecure-redis-global --primary-region ap-south-2 --primary-replication-group-id paysecure-redis-hyd
    ```
11. **[Engineer - T+7m]** Switch kubectl context to DR region.
    ```bash
    aws eks update-kubeconfig --name paysecure-dr --region ap-south-2 --alias paysecure-dr
    kubectl config use-context paysecure-dr
    ```
12. **[Engineer - T+8m]** Scale EKS deployments in DR region to production levels.
    ```bash
    kubectl --context paysecure-dr -n paysecure scale deployment payment-api --replicas=24
    kubectl --context paysecure-dr -n paysecure scale deployment transaction-processor --replicas=12
    ```
13. **[Decision Point]** Are pods failing to start due to capacity?
    *   *Yes:* Check Auto Scaling Group logs; consider falling back to fewer replicas to maintain partial service.
    *   *No:* Proceed.

## 7. Communication Protocol
14. **[Incident Commander - T+10m]** Issue Internal Engineering Notification.
    > *Subject: [P1] Complete Region Failure - Incident #123. Status: Mitigating. Impact: 100% traffic drop. Affected Components: ap-south-1. Current Actions: Promoting Hyderabad region. ETA: 5 minutes. Incident Commander: Jane Doe. War Room: [Link].*
15. **[Incident Commander - T+12m]** Issue Merchant Communication.
    > *Subject: PaySecure Service Advisory. Dear Merchant Partner, we are currently experiencing a core infrastructure degradation affecting all payment methods. Estimated restoration: 15 minutes.*

## 8. Verification and Validation
16. **[Engineer - T+13m]** Verify EKS nodes and pods in Hyderabad.
    ```bash
    kubectl --context paysecure-dr get nodes -o wide
    kubectl --context paysecure-dr -n paysecure get pods | grep -v Running
    ```
17. **[Engineer - T+14m]** Execute synthetic transaction test against `ap-south-2` ALB.
    ```bash
    curl -X POST https://standby-alb.paysecure.in/v1/payments/synthetic-health -H "Authorization: Bearer $TEST_TOKEN"
    ```
18. **[Decision Point]** Did synthetic transaction succeed?
    *   *Yes:* Declare failover successful.
    *   *No:* Troubleshoot API connectivity to promoted database.

## 9. Rollback Procedure
19. **[Engineer]** If failover induces worse corruption, rollback is not feasible to `ap-south-1` if the region is dead. If region revives, shift DNS back:
    ```bash
    aws route53 change-resource-record-sets --hosted-zone-id Z1234567890 --change-batch file://revert-dns.json
    ```
20. **[Engineer]** Terminate newly written data in `ap-south-2` and rebuild from `ap-south-1` backup once stable.

## 10. Post-Incident Review
21. **[Incident Commander]** Reconstruct timeline from CloudTrail and PagerDuty logs.
22. **[Compliance Officer]** Draft Regulatory Notification for RBI and CERT-In (mandatory within 6 hours).
    > *To: CERT-In. From: PaySecure. Incident Classification: P1. Nature: AWS Region Failure. Impact: 4 minutes downtime. Remediation: DR Failover activated.*
23. **[Engineering Manager]** Assign Action Items to prevent recurrence of failover latency.
