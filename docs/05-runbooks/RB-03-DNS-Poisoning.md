# Scenario 3: DNS Poisoning / Infrastructure Failure Runbook

## 1. Scenario Identification
*   **ID:** RB-03
*   **Name:** DNS Poisoning / DNS Infrastructure Failure
*   **Category:** Security / External
*   **Severity:** P1 - Critical
*   **Affected Components:** Route 53, ALL public-facing endpoints (payment API, merchant portal).

## 2. Detection Mechanism
*   **CloudWatch/External Alarms:** 
    *   `PaySecure-Synthetic-DNS-Mismatch` (External synthetic monitor checking IP resolution)
    *   `PaySecure-Route53-HealthCheck-Failure` (If AWS infrastructure fails)
*   **Metrics:** Synthetic API checks returning SSL/TLS certificate mismatch errors, or sudden drop of 100% incoming traffic despite healthy ALBs.

## 3. Impact Assessment
*   **TPS Impact:** Up to 100% of legitimate traffic dropped or diverted to malicious servers.
*   **Revenue Impact:** High (up to 37.5 lakh INR/hour).
*   **Affected Entities:** All merchants. Extreme risk of credential theft if merchant portal is spoofed.
*   **Regulatory Exposure:** Critical. CERT-In must be notified immediately as this constitutes a severe cyber-attack.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P1 incident; pages Security Engineer, Network Admin, and Incident Commander.
2.  **[Security - T+1m]** Validate the alert from an external network (e.g., cell network or external VPN).
    ```bash
    dig +short api.paysecure.in @8.8.8.8
    # Compare output to known ALB IP addresses.
    ```
3.  **[Incident Commander - T+2m]** If DNS is confirmed poisoned, immediately initiate "Kill Switch" communication to Top 100 merchants to halt traffic.

## 5. Diagnostic Steps (2–5 minutes)
4.  **[Security - T+3m]** Check CloudTrail for unauthorized Route 53 modifications in the last hour.
    ```bash
    aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventSource,AttributeValue=route53.amazonaws.com --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%S) --query 'Events[*].[EventTime,EventName,Username]'
    ```
5.  **[Decision Point]** Was Route 53 compromised via AWS credentials?
    *   *Yes:* Immediate IAM lockdown required. Proceed to Step 6.
    *   *No:* The compromise is likely at the Domain Registrar level (e.g., Namecheap, GoDaddy). Proceed to Step 7.

## 6. Failover/Mitigation Procedure (5–15 minutes)
6.  **[Security - T+5m]** If AWS compromised, revoke all active sessions for the compromised user/role and apply a "DenyAll" policy.
    ```bash
    aws iam put-user-policy --user-name compromised-user --policy-name DenyAll --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Action":"*","Resource":"*"}]}'
    ```
7.  **[Network Admin - T+6m]** If Registrar compromised, log into Registrar portal using Break-Glass credentials (stored in physical safe / highly restricted vault) and correct Name Server (NS) records to point back to AWS Route 53.
8.  **[Network Admin - T+8m]** Enable DNSSEC if not already enabled, or rotate DNSSEC keys if they were compromised.
    ```bash
    aws route53 enable-hosted-zone-dnssec --hosted-zone-id Z1234567890
    ```
9.  **[Engineer - T+10m]** Provide Top 10 tier-1 merchants with direct static IP endpoints for the ALB (bypassing DNS entirely) as an emergency measure.
    *   *Note:* This requires the ALBs to have AWS Global Accelerator IP addresses or static Elastic IPs via NLB.

10. **[Decision Point]** Is traffic restoring as DNS propagates?
    *   *Yes:* Monitor actively.
    *   *No:* Investigate potential BGP route hijacking.

## 7. Communication Protocol
11. **[Incident Commander]** Issue CERT-In Notification.
    > *To: incident@cert-in.org.in. Subject: P1 DNS Hijacking Incident. Status: Mitigating. Remediation: Re-securing Domain Registrar and enforcing DNSSEC.*
12. **[Merchant Relations]** Issue Merchant Advisory.
    > *Subject: URGENT: SSL Certificate Warnings. Dear Merchant, if you experience SSL warnings connecting to PaySecure, DO NOT bypass them. We are resolving a DNS routing issue.*

## 8. Verification and Validation
13. **[Security]** Verify DNS resolution from multiple global vantage points.
    ```bash
    # Using a tool like Global DNS checker or multiple dig commands against different public resolvers
    dig +trace api.paysecure.in
    ```
14. **[Security]** Validate DNSSEC chain of trust using tools like `dnsviz.net` or `delv`.
    ```bash
    delv api.paysecure.in
    ```

## 9. Rollback Procedure
15. **[Network Admin]** There is no rollback for DNS poisoning correction. The correct NS records must propagate. If the emergency static IPs were issued, coordinate with merchants to revert back to the FQDN once DNS is globally stable.

## 10. Post-Incident Review
16. **[Security]** Enforce strict MFA and IP-allowlisting on both the AWS Root account and the Domain Registrar.
17. **[Security]** Audit all IAM users with `route53:*` permissions.
