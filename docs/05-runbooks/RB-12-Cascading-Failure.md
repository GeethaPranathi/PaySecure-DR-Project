# Scenario 12: Cascading Failure from Code Bug Runbook

## 1. Scenario Identification
*   **ID:** RB-12
*   **Name:** Cascading Failure from Bad Deployment / Code Bug
*   **Category:** Application
*   **Severity:** P1 - Critical
*   **Affected Components:** `payment-api`, `transaction-processor`, and eventually dependent stateful components (Aurora, Redis) due to connection exhaustion or bad queries.

## 2. Detection Mechanism
*   **CloudWatch/Datadog Alarms:** 
    *   `PaySecure-API-5xx-Spike`
    *   `PaySecure-DB-ConnectionCount-High`
    *   `PaySecure-Pod-CrashLoopBackOff`
*   **Metrics:** Sudden spike in 5xx errors immediately following a CI/CD pipeline deployment to the primary region (`ap-south-1`).

## 3. Impact Assessment
*   **TPS Impact:** Rapid degradation to 0 TPS as pods crash or hang.
*   **Revenue Impact:** High.
*   **Affected Entities:** All merchants.
*   **Regulatory Exposure:** Medium. Frequent bad deployments invite RBI scrutiny regarding SDLC and change management controls.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P1 incident; pages Release Engineer and Incident Commander.
2.  **[Engineer - T+1m]** Validate the timeline. Did this failure coincide with a recent deployment?
    ```bash
    # Check recent ArgoCD or Helm deployments
    kubectl --context paysecure-primary -n paysecure get replicasets -o wide | sort -k4
    ```
3.  **[Decision Point]** Is a multi-region failover appropriate?
    *   *No:* If the code bug is fatal, and you failover to DR, the CI/CD pipeline might have already pushed the bad code to DR, OR failing over will just route traffic to the same bad code in DR (if deployed globally).
    *   *Action:* DO NOT FAIL OVER TO DR. You must rollback the local deployment. Proceed to Step 4.

## 5. Diagnostic Steps (2–5 minutes)
4.  **[Engineer - T+3m]** Identify the failing microservice.
    ```bash
    kubectl --context paysecure-primary -n paysecure get pods | grep -E 'CrashLoopBackOff|Error'
    ```
5.  **[Engineer - T+4m]** Check application logs for the exact exception.
    ```bash
    kubectl --context paysecure-primary -n paysecure logs -l app=transaction-processor --tail=50
    ```
6.  **[Decision Point]** Is the bug corrupting the database schema (e.g., a bad migration)?
    *   *Yes:* Suspend all pods immediately. Execute RB-02 (Database Corruption).
    *   *No:* It's just an application logic error or memory leak. Proceed to Step 7.

## 6. Mitigation/Rollback Procedure (5–15 minutes)
7.  **[Engineer - T+5m]** Execute an immediate Kubernetes Rollout Undo for the affected deployment.
    ```bash
    kubectl --context paysecure-primary -n paysecure rollout undo deployment transaction-processor
    ```
8.  **[Engineer - T+6m]** Watch the rollout status to ensure the previous stable ReplicaSet spins up.
    ```bash
    kubectl --context paysecure-primary -n paysecure rollout status deployment transaction-processor
    ```
9.  **[Engineer - T+8m]** If the bad code saturated database connections before dying, you may need to force-kill idle connections on Aurora to allow the healthy pods to connect.
    ```sql
    -- Executed via RDS proxy or secure bastion
    SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'transaction-processor' AND state = 'idle';
    ```
10. **[Decision Point]** Did the rollback restore the 200 OK success rate?
    *   *Yes:* Incident mitigated.
    *   *No:* The bug might have modified external state (e.g., Redis). Flush Redis caches if safe to do so.

## 7. Communication Protocol
11. **[Incident Commander]** Issue Engineering Notification.
    > *Subject: [P1] Release Rollback. Status: Mitigating. Impact: 5 minutes of 5xx errors due to v1.4.2 deployment. Rolling back to v1.4.1.*
12. **[Merchant Support]** Issue Merchant Advisory.
    > *Subject: Resolved API Latency. Dear Merchant, a brief system update caused temporary transaction failures. The system is fully restored.*

## 8. Verification and Validation
13. **[Engineer]** Verify the running image version matches the stable tag.
    ```bash
    kubectl --context paysecure-primary -n paysecure get deployment transaction-processor -o=jsonpath='{$.spec.template.spec.containers[:1].image}'
    ```
14. **[Engineer]** Monitor CloudWatch to ensure 5xx errors have flatlined to 0.

## 9. Rollback Procedure
15. **[Engineer]** (The entire mitigation *was* a rollback). To ensure CI/CD doesn't auto-redeploy the bad code, pause ArgoCD sync or lock the main Git branch.
    ```bash
    argocd app set paysecure-apps --sync-policy none
    ```

## 10. Post-Incident Review
16. **[QA Lead]** Determine how the bug bypassed the staging environment and automated test suites.
17. **[Release Engineer]** Implement Canary Deployments (e.g., using Flagger or Argo Rollouts) to ensure future bad deployments only affect 5% of traffic before automatically rolling back based on Prometheus metrics.
