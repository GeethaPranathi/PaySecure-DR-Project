# Scenario 6: Cryptographic Key Compromise Runbook

## 1. Scenario Identification
*   **ID:** RB-06
*   **Name:** Cryptographic Key Compromise
*   **Category:** Security
*   **Severity:** P1 - Critical
*   **Affected Components:** AWS KMS (Multi-Region Keys), tokenisation-service, DynamoDB/Aurora encrypted volumes, all encrypted cardholder data.

## 2. Detection Mechanism
*   **CloudWatch/GuardDuty Alarms:** 
    *   `GuardDuty-KMS-AnomalousUsage`
    *   `PaySecure-KMS-Spike-Alert` (Detects > 3x normal hourly volume)
    *   `PaySecure-IAM-AnomalousAccess`
*   **Metrics:** Sudden spike in `Decrypt` API calls originating from outside the known `tokenisation-service` IAM Role or from an unknown IP address.

## 3. Impact Assessment
*   **TPS Impact:** None immediately, but immediate containment actions will halt transaction processing.
*   **Revenue Impact:** High (System will be deliberately paused).
*   **Affected Entities:** All merchants. Severe risk to Cardholder Data (CHD).
*   **Regulatory Exposure:** CRITICAL. Requires notification to acquiring banks and payment brands (Visa/Mastercard) according to their specific immediate breach notification timelines. (Note: PCI DSS v4.0 requires immediate response, but specific notification windows like 24h or 48h depend on the individual card brand contracts; there is no generic "72-hour" PCI rule).

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P1 incident; pages Security Engineer, CISO, and Incident Commander.
2.  **[Automated]** CloudWatch Event triggers Lambda to immediately sever all public ingress (WAF Block All) if `Decrypt` anomaly is severe.
3.  **[Security - T+1m]** Validate the alert. Check CloudTrail for the source of the `Decrypt` calls.
    ```bash
    aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=Decrypt --start-time $(date -u -d '15 minutes ago' +%Y-%m-%dT%H:%M:%S) --query 'Events[*].[EventTime,Username,SourceIPAddress]'
    ```
4.  **[Incident Commander - T+2m]** If compromise is confirmed, issue the command to execute the "Kill Switch" to halt the `payment-api` and `tokenisation-service`.

## 5. Diagnostic Steps (2–5 minutes)
5.  **[Security - T+3m]** Identify exactly which KMS key was compromised.
    ```bash
    aws kms list-keys
    aws kms describe-key --key-id arn:aws:kms:ap-south-1:ACCOUNT:key/compromised-key-id
    ```
6.  **[Decision Point]** Was the compromise limited to the application IAM role, or was the AWS Account root compromised?
    *   *Root Compromised:* Declare "Burned Earth". Evacuate to a clean AWS account.
    *   *Role Compromised:* Revoke role sessions immediately. Proceed to Step 7.

## 6. Containment and Re-encryption Procedure (5–15 minutes)
7.  **[Security - T+5m]** Revoke all active sessions for the compromised IAM Role.
    ```bash
    aws iam put-role-policy --role-name tokenisation-service-role --policy-name DenyAll --policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Action":"*","Resource":"*"}]}'
    ```
8.  **[Security - T+6m]** Disable the compromised KMS key across all regions (it is a Multi-Region key).
    ```bash
    aws kms disable-key --key-id arn:aws:kms:ap-south-1:ACCOUNT:key/compromised-key-id
    # The disablement propagates to ap-south-2 automatically.
    ```
9.  **[Security - T+7m]** Create a new Multi-Region KMS Key for immediate use.
    ```bash
    aws kms create-key --multi-region --description "Emergency Replacement Key"
    ```
10. **[Engineer - T+8m]** Update the `tokenisation-service` configuration (via Secrets Manager or ConfigMap) to use the new KMS Key ARN and restart the service.
    ```bash
    kubectl --context paysecure-primary -n paysecure-cde rollout restart deployment tokenisation-service
    ```
11. **[Decision Point]** Is the system ready to resume taking *new* transactions?
    *   *Yes:* Re-enable WAF ingress.
    *   *No:* Wait for CISO approval.
12. **[Data Engineer - T+15m]** *Background Task initiated:* All existing data encrypted with the compromised key must be re-encrypted. This requires a dedicated batch job running inside the CDE to read the ciphertexts, decrypt using the *disabled* key (which must be temporarily re-enabled strictly for the batch role), and encrypt using the new key.

## 7. Communication Protocol
13. **[Incident Commander]** Issue Engineering Notification.
    > *Subject: [P1] Cryptographic Key Compromise. Status: Contained. Impact: System paused, new key deployed. Re-encryption job pending.*
14. **[CISO]** Issue Notification to Acquiring Banks and Payment Brands.
    > *To: Visa/Mastercard Incident Response. Subject: Suspected Cardholder Data Exposure. Status: Contained. Initial Assessment: Pending forensic review. Key revocation complete.*

## 8. Verification and Validation
15. **[Security]** Verify the new key is being actively used for encryption.
    ```bash
    aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=Encrypt --start-time $(date -u -d '5 minutes ago' +%Y-%m-%dT%H:%M:%S)
    # Check that the KMS Key ARN matches the emergency replacement key.
    ```
16. **[Engineer]** Perform an end-to-end synthetic payment transaction to ensure the `tokenisation-service` correctly vaults new card data.

## 9. Rollback Procedure
17. **[Security]** There is no rollback for a compromised key. Once disabled, it must eventually be scheduled for deletion (minimum 7-day wait).

## 10. Post-Incident Review
18. **[Security]** Conduct an exhaustive forensic analysis to determine how the IAM credentials were leaked (e.g., SSRF vulnerability, exposed GitHub token, insider threat).
19. **[Compliance]** Engage a PCI Forensic Investigator (PFI) as mandated by the payment brands following a suspected data breach.
