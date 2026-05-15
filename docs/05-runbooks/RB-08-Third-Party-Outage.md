# Scenario 8: Third-Party Payment Network Outage Runbook

## 1. Scenario Identification
*   **ID:** RB-08
*   **Name:** Third-Party Payment Network Outage (NPCI/UPI)
*   **Category:** External
*   **Severity:** P2 - High (PaySecure infrastructure is healthy, but payment success rate drops)
*   **Affected Components:** `transaction-processor` UPI integration module.

## 2. Detection Mechanism
*   **CloudWatch Alarm:** `PaySecure-UPI-SuccessRate-Drop`
*   **Metrics:** 
    *   `PaymentSuccessRate` for method `UPI` drops below 95% over a 2-minute rolling window.
    *   Spike in HTTP 502/504 responses from the external NPCI/Bank API endpoints.

## 3. Impact Assessment
*   **TPS Impact:** UPI transactions fail. Credit/Debit Cards, Wallets, and Net Banking remain fully operational.
*   **Revenue Impact:** High (UPI is a dominant payment method in India).
*   **Affected Entities:** All merchants processing UPI.
*   **Regulatory Exposure:** None for PaySecure (outage is external), but NPCI will investigate the root cause on their end.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P2 incident; pages API Integration Engineer.
2.  **[Engineer - T+1m]** Verify the failure is external and not a Transit Gateway or local egress issue.
    ```bash
    # Test connectivity to external bank endpoint from within EKS
    kubectl --context paysecure-primary -n paysecure exec deploy/transaction-processor -- curl -I https://npci-gateway.bank.com/health
    ```
3.  **[Decision Point]** Is the connection timing out or returning 5xx?
    *   *Timeout:* Check Transit Gateway and NAT Gateway metrics. Proceed to Step 4.
    *   *5xx:* Confirmed third-party outage. Proceed to Step 6.

## 5. Diagnostic Steps (2–5 minutes)
4.  **[Network Admin - T+3m]** Verify Transit Gateway health.
    ```bash
    aws ec2 describe-transit-gateway-attachments --filters "Name=state,Values=available"
    ```
5.  **[Engineer - T+4m]** Check if the issue is isolated to a specific sponsor bank or if it is a nationwide NPCI outage (check Downdetector or internal sponsor bank routing metrics).

## 6. Mitigation Procedure (5–15 minutes)
6.  **[Engineer - T+5m]** Activate the API Circuit Breaker for the affected sponsor bank/UPI network to prevent exhausting local connection pools.
    ```bash
    kubectl --context paysecure-primary -n paysecure set env deployment/transaction-processor UPI_CIRCUIT_BREAKER=OPEN
    ```
7.  **[Engineer - T+6m]** *Optional:* If multiple sponsor banks are configured for UPI acquiring, execute a dynamic routing shift to an alternative sponsor bank.
    ```bash
    # Update routing configuration in Redis or ConfigMap
    kubectl --context paysecure-primary -n paysecure create configmap bank-routing --from-literal=PRIMARY_UPI_ACQUIRER=BANK_B -o yaml --dry-run=client | kubectl apply -f -
    ```
8.  **[Decision Point]** Did the routing shift restore UPI processing?
    *   *Yes:* Monitor carefully. Proceed to Step 14.
    *   *No:* Complete NPCI outage. Proceed to Step 9.
9.  **[Engineer - T+10m]** Enable the "Dynamic Payment Method Hiding" feature on the `merchant-portal` and checkout SDKs. This hides the UPI option from end-users, encouraging them to use Cards or Net Banking instead of experiencing guaranteed failures.

## 7. Communication Protocol
10. **[Merchant Support]** Issue Immediate Merchant Advisory.
    > *Subject: Degraded Service - UPI Payments. Dear Merchant, the NPCI UPI network is currently experiencing an outage. PaySecure infrastructure is healthy. We have temporarily disabled UPI on the checkout page to ensure higher conversion via Cards/NetBanking. We will restore UPI once the network stabilizes.*
11. **[Incident Commander]** Open support ticket with the affected Sponsor Bank's technical team.

## 8. Verification and Validation
12. **[Engineer]** Monitor the UPI Circuit Breaker. The system will send 1 test ping every 30 seconds to the external network (Half-Open state).
13. **[Engineer]** Monitor Twitter/News for official NPCI status updates.

## 9. Rollback Procedure
14. **[Engineer]** Once the Half-Open circuit breaker detects 5 consecutive successful pings, it automatically closes, resuming normal traffic.
15. **[Engineer]** Re-enable the UPI payment method on the checkout SDKs.
    ```bash
    kubectl --context paysecure-primary -n paysecure set env deployment/payment-api CHECKOUT_HIDE_UPI=FALSE
    ```

## 10. Post-Incident Review
16. **[Data Engineer]** Run the reconciliation batch process to identify any transactions that were debited from the customer's bank account but timed out at the PaySecure level during the onset of the outage. Initiate automated refunds.
17. **[Architect]** Evaluate the effectiveness of the multi-acquirer dynamic routing failover.
