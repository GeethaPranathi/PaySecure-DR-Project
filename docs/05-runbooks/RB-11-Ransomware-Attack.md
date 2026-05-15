# Scenario 11: Ransomware Attack Runbook

## 1. Scenario Identification
*   **ID:** RB-11
*   **Name:** Ransomware / Malicious Data Encryption
*   **Category:** Security / Data
*   **Severity:** P1 - Critical
*   **Affected Components:** S3 object storage (merchant documents, audit logs), potentially EKS worker node volumes.

## 2. Detection Mechanism
*   **CloudWatch/GuardDuty Alarms:** 
    *   `GuardDuty-S3-AnomalousBehavior`
    *   `PaySecure-S3-KMS-Spike` (Huge spike in Encrypt/Decrypt calls)
*   **Metrics:** Massive, sudden changes to object extensions in S3, or EKS nodes becoming completely unresponsive due to EBS volume encryption.

## 3. Impact Assessment
*   **TPS Impact:** API may stay up initially, but features relying on document retrieval or deep audit logging will fail. If EKS nodes are affected, full outage.
*   **Revenue Impact:** High if API drops, extreme reputational damage.
*   **Affected Entities:** All merchants. Extreme risk of data extortion.
*   **Regulatory Exposure:** CRITICAL. CERT-In and RBI must be notified within 6 hours of confirmed ransomware deployment.

## 4. Immediate Response (0–2 minutes)
1.  **[Automated]** PagerDuty triggers P1 incident; pages Security Engineer, CISO, and Incident Commander.
2.  **[Automated]** AWS Macie/GuardDuty auto-remediates by blocking the offending IAM Role using a pre-configured Lambda.
3.  **[Security - T+1m]** Confirm the attack. Check for anomalous S3 `PutObject` activity overwriting existing files.
    ```bash
    aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=PutObject --start-time $(date -u -d '15 minutes ago' +%Y-%m-%dT%H:%M:%S)
    ```

## 5. Diagnostic Steps (2–5 minutes)
4.  **[Security - T+3m]** Identify the blast radius. Did it affect databases (Aurora) or just object storage (S3) and compute (EC2)?
    ```bash
    # Check if Aurora is still answering queries
    kubectl --context paysecure-primary -n paysecure exec deploy/transaction-processor -- psql -c "SELECT 1"
    ```
5.  **[Decision Point]** Is Aurora affected by malicious DROP TABLE or encryption?
    *   *Yes:* Execute RB-02 (Database Corruption) using Point-In-Time-Recovery. Proceed to Step 6.
    *   *No:* Aurora is safe. Focus on S3 and EC2. Proceed to Step 7.

## 6. Containment and Mitigation Procedure (5–15 minutes)
6.  **[Security - T+5m]** Execute the Kill Switch to isolate the primary AWS account. Revoke all external IAM access.
    ```bash
    # Applying an SCP at the AWS Organization level to deny all non-root IAM actions
    aws organizations attach-policy --policy-id p-emergency-quarantine --target-id ou-primary-account
    ```
7.  **[Engineer - T+6m]** The primary region is now considered compromised and toxic. We must execute a Multi-Region Failover to Hyderabad (`ap-south-2`), assuming Hyderabad has separate, uncompromised credentials.
    *   *WARNING:* Before failover, you MUST verify that the replication stream to Hyderabad was severed *before* the ransomware encrypted the primary data, or else the DR region is also corrupted.
8.  **[Decision Point]** Is the Hyderabad DR region clean?
    *   *Yes:* Proceed with failover (RB-01 sequence).
    *   *No:* Total System Halt. Initiate offline cold-storage recovery procedures from Glacier.

9.  **[Engineer - T+10m]** (Assuming clean DR) Trigger DNS failover to `ap-south-2` and promote Hyderabad databases.
    ```bash
    aws route53 change-resource-record-sets --hosted-zone-id Z1234567890 --change-batch file://failover-dns.json
    ```

## 7. Communication Protocol
10. **[Incident Commander]** Issue CERT-In Notification.
    > *To: incident@cert-in.org.in. Subject: P1 Ransomware Incident. Status: Primary isolated, falling back to DR region.*
11. **[CISO]** Notify Legal and PR teams. DO NOT communicate with the threat actors without legal authorization.

## 8. Verification and Validation
12. **[Engineer]** Verify that the newly promoted DR region is processing transactions normally.
13. **[Security]** Validate that the DR region's IAM roles and access keys do not share lineage with the compromised primary region keys.

## 9. Rollback and Recovery Procedure
14. **[Security]** Rollback to the primary region is impossible until a complete forensic wipe and rebuild.
15. **[Data Engineer]** Recover S3 data in the primary region using S3 Object Lock and Versioning. Ransomware typically overwrites objects. Because PaySecure enforces S3 Versioning, the original files still exist.
    ```bash
    # Script to delete all 'latest' versions of objects created in the last 2 hours, restoring the previous versions.
    python3 s3-ransomware-revert.py --bucket paysecure-merchant-docs --window "2 hours"
    ```

## 10. Post-Incident Review
16. **[Security]** Conduct full forensic audit. How did the attackers gain access? (e.g., Phishing, zero-day, leaked credentials).
17. **[Compliance]** Complete full RBI cyber incident report within the mandated timeframe.
