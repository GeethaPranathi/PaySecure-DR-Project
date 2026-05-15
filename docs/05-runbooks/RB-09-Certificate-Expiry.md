# Scenario 9: Certificate Expiry / TLS Failure Runbook

## 1. Scenario Identification
*   **ID:** RB-09
*   **Name:** Certificate Expiry / TLS Failure
*   **Category:** Infrastructure / Security
*   **Severity:** P2 - High (P1 if it affects the primary ALB)
*   **Affected Components:** ALB, Istio Ingress Gateway, API endpoints, inter-service mTLS.

## 2. Detection Mechanism
*   **CloudWatch Alarm:** `PaySecure-Certificate-Expiry-Warning`
*   **Metrics:** AWS Certificate Manager (ACM) `DaysToExpiry` < 7 days.
*   **Synthetic Monitoring:** External synthetic checks returning `SSLHandshakeException` or `CertificateExpiredException`.

## 3. Impact Assessment
*   **TPS Impact:** If the primary ALB certificate expires, 100% of HTTPS traffic will fail at the edge. Merchant clients will refuse to connect.
*   **Revenue Impact:** High (Complete outage for affected endpoints).
*   **Affected Entities:** All merchants using the specific expired domain.
*   **Regulatory Exposure:** Low for the expiry itself, but high reputational damage.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P2/P1 incident; pages Platform Engineer.
2.  **[Engineer - T+1m]** Validate the expired/failing certificate domain using `openssl`.
    ```bash
    echo | openssl s_client -servername api.paysecure.in -connect api.paysecure.in:443 2>/dev/null | openssl x509 -noout -dates
    ```
3.  **[Decision Point]** Is the expired certificate managed by AWS ACM or manually provisioned (e.g., a specific bank partner MTLS cert)?
    *   *ACM Managed:* Proceed to Step 4.
    *   *Manually Provisioned:* Locate the private key vault. Proceed to Step 7.

## 5. Diagnostic Steps (2–5 minutes)
4.  **[Engineer - T+3m]** Check ACM status for the domain.
    ```bash
    aws acm list-certificates --query "CertificateSummaryList[?DomainName=='api.paysecure.in']"
    aws acm describe-certificate --certificate-arn arn:aws:acm:ap-south-1:ACCOUNT:certificate/uuid
    ```
5.  **[Decision Point]** Why did ACM auto-renewal fail?
    *   *DNS Validation Failed:* A CNAME record was accidentally deleted from Route 53.
    *   *Email Validation Failed:* The approval email was missed.

## 6. Mitigation Procedure (5–15 minutes)
6.  **[Engineer - T+5m]** (If ACM DNS Validation Failed) Re-create the DNS validation record.
    ```bash
    # Retrieve the required CNAME
    aws acm describe-certificate --certificate-arn arn:aws:acm:ap-south-1:ACCOUNT:certificate/uuid --query "Certificate.DomainValidationOptions"
    # Insert it into Route 53
    aws route53 change-resource-record-sets --hosted-zone-id Z1234567890 --change-batch file://cert-validation-cname.json
    ```
7.  **[Engineer - T+6m]** (If Manual/Partner Cert) Generate a new CSR, get it signed by the CA (or self-sign if it's an internal mesh cert), and upload to IAM/ACM.
    ```bash
    aws acm import-certificate --certificate fileb://Certificate.pem --private-key fileb://PrivateKey.pem --certificate-chain fileb://CertificateChain.pem
    ```
8.  **[Engineer - T+8m]** Once the certificate is VALID in ACM, attach it to the ALB.
    ```bash
    aws elbv2 modify-listener --listener-arn arn:aws:elasticloadbalancing:ap-south-1:ACCOUNT:listener/app/paysecure-alb/uuid/uuid --certificates CertificateArn=arn:aws:acm:ap-south-1:ACCOUNT:certificate/NEW-UUID
    ```
9.  **[Engineer - T+10m]** Force Istio to reload internal mTLS certificates if the failure was internal to the Kubernetes mesh.
    ```bash
    kubectl --context paysecure-primary -n istio-system delete pods -l app=istiod
    ```

## 7. Communication Protocol
10. **[Incident Commander]** Issue Engineering Notification.
    > *Subject: [P2] TLS Certificate Expiry. Status: Mitigating. Impact: External API returning SSL errors. Renewing via ACM.*
11. **[Merchant Support]** Issue Merchant Advisory.
    > *Subject: Temporary Connection Issues. Dear Merchant, we are rotating security certificates. You may experience transient connection resets for the next 10 minutes.*

## 8. Verification and Validation
12. **[Engineer]** Re-run the `openssl` check to verify the new expiry date.
    ```bash
    echo | openssl s_client -servername api.paysecure.in -connect api.paysecure.in:443 2>/dev/null | openssl x509 -noout -dates
    ```
13. **[Engineer]** Verify CloudWatch metrics show a recovery in 200 OK responses and a drop in ALB TLS negotiation errors.

## 9. Rollback Procedure
14. **[Engineer]** If the new certificate breaks older clients (e.g., due to an unsupported cipher suite or missing intermediate CA), revert the ALB listener back to the old certificate (if it hasn't completely expired yet, or if a grace period is acceptable).
    ```bash
    aws elbv2 modify-listener --listener-arn arn... --certificates CertificateArn=arn:aws:acm:ap-south-1:ACCOUNT:certificate/OLD-UUID
    ```

## 10. Post-Incident Review
15. **[Platform Engineer]** Implement an automated Lambda function that parses ACM metadata daily and sends a P2 PagerDuty alert at 14 days to expiry, and a P1 at 3 days to expiry.
16. **[Security]** Audit all partner integration MTLS certificates to ensure they are tracked in the central secrets management dashboard.
