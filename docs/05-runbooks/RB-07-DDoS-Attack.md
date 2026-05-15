# Scenario 7: DDoS Attack on Payment API Runbook

## 1. Scenario Identification
*   **ID:** RB-07
*   **Name:** DDoS Attack on Payment API
*   **Category:** Security
*   **Severity:** P2 - High (Escalates to P1 if WAF fails)
*   **Affected Components:** ALB, WAF, API endpoints, potentially underlying EKS nodes.

## 2. Detection Mechanism
*   **CloudWatch Alarm:** `PaySecure-WAF-BlockedRequests-High` or `PaySecure-ALB-TargetResponseTime-High`
*   **Metrics:** 
    *   WAF `BlockedRequests` spike.
    *   ALB `RequestCount` increases from 1,200 TPS to 150,000+ TPS.

## 3. Impact Assessment
*   **TPS Impact:** Legitimate traffic may experience severe latency or 503/504 timeouts due to connection pool exhaustion or ALB saturation.
*   **Revenue Impact:** High if legitimate traffic is dropped.
*   **Affected Entities:** All merchants.
*   **Regulatory Exposure:** CERT-In reporting required for severe volumetric attacks.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** AWS Shield Advanced detects anomalous volumetric traffic and automatically begins traffic scrubbing.
2.  **[Automated]** PagerDuty triggers P2 incident; pages Security Engineer and Network Admin.
3.  **[Security - T+1m]** Verify the attack signature via WAF dashboards.
    ```bash
    aws wafv2 get-sampled-requests --web-acl-arn arn:aws:wafv2:ap-south-1:ACCOUNT:regional/webacl/paysecure-waf/uuid --rule-metric-name ALL --scope REGIONAL --time-window StartTime=$(date -u -d '5 minutes ago' +%Y-%m-%dT%H:%M:%S),EndTime=$(date -u +%Y-%m-%dT%H:%M:%S) --max-items 100
    ```
4.  **[Decision Point]** Is the attack successfully mitigated by existing WAF rate-limiting rules?
    *   *Yes:* Monitor the situation. Proceed to Step 14.
    *   *No:* Application is degrading. Proceed to Step 5.

## 5. Diagnostic Steps (2–5 minutes)
5.  **[Security - T+3m]** Identify the attack vectors (e.g., specific IP ranges, User-Agents, or HTTP headers).
6.  **[Security - T+4m]** Check if the attack is overwhelming the EKS cluster (CPU/Memory exhaustion).
    ```bash
    kubectl --context paysecure-primary top nodes
    kubectl --context paysecure-primary top pods -n paysecure
    ```

## 6. Mitigation Procedure (5–15 minutes)
7.  **[Security - T+5m]** Engage AWS Shield Response Team (SRT) if the volumetric attack exceeds PaySecure's mitigation capabilities (a benefit of the Shield Advanced $3,000/mo subscription).
8.  **[Security - T+6m]** Deploy custom WAF rules blocking the identified attack vectors (e.g., blocking an anomalous User-Agent).
    ```bash
    aws wafv2 update-web-acl --name paysecure-waf --scope REGIONAL --id uuid --default-action Block={} --rules file://emergency-waf-rules.json --lock-token "xyz"
    ```
9.  **[Engineer - T+8m]** Aggressively scale the `payment-api` HPA maximums to absorb the bleed-through traffic.
    ```bash
    kubectl --context paysecure-primary -n paysecure patch hpa payment-api-hpa --patch '{"spec":{"maxReplicas":50}}'
    ```
10. **[Engineer - T+10m]** Temporarily disable non-critical APIs (e.g., reporting endpoints) to conserve database connections for core payment processing.
11. **[Decision Point]** Is the primary region's Aurora database CPU spiking uncontrollably?
    *   *Yes:* The attack is a Layer 7 application DDoS bypassing caching. Failover to DR will NOT help (the attack will just follow the DNS). We must shed load. Proceed to Step 12.
    *   *No:* The attack is contained at the edge.

12. **[Engineer - T+12m]** Implement extreme rate limiting at the Istio Gateway layer to shed load before it reaches the application pods.

## 7. Communication Protocol
13. **[Incident Commander]** Issue CERT-In Notification.
    > *To: incident@cert-in.org.in. Subject: Volumetric DDoS Attack on Payment Gateway. Status: Mitigating via AWS Shield Advanced.*
14. **[Merchant Support]** Issue Merchant Advisory.
    > *Subject: Temporary API Latency. Dear Merchant, PaySecure is currently mitigating a network event. You may experience increased API latency. Please ensure your systems are configured to respect our standard timeout windows.*

## 8. Verification and Validation
15. **[Security]** Monitor WAF logs to confirm the attack traffic is being dropped with HTTP 403.
16. **[Engineer]** Confirm legitimate transaction TPS is recovering to baseline (~250 TPS).

## 9. Rollback Procedure
17. **[Security]** Once the attack subsides (typically after several hours), leave the WAF rules in place in "Count" mode for 24 hours before removing them, to prevent recurrence.
18. **[Engineer]** Revert HPA maximums to normal levels to optimize costs.

## 10. Post-Incident Review
19. **[Security]** Analyze the attack vectors to permanently tune the WAF rate-limiting rules.
20. **[Network Admin]** Review AWS Shield Advanced cost protections to ensure the infrastructure scaling during the attack is credited back to the AWS bill.
