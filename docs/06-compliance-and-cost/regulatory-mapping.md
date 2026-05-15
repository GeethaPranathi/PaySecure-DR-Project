# Regulatory Compliance Mapping Matrix

This document maps the specific architectural decisions and AWS controls implemented in the PaySecure Gateway Multi-Region Disaster Recovery design to the corresponding regulatory mandates governing payment aggregators in India.

## 1. Reserve Bank of India (RBI) - Master Direction on Digital Payment Security Controls

The RBI Master Direction outlines stringent requirements for business continuity, application security, and network resilience.

| Regulatory Clause / Requirement | PaySecure Architectural Implementation | AWS Control / Service Used |
| :--- | :--- | :--- |
| **Business Continuity & DR (BCP/DR)**: Must maintain a BCP/DR policy ensuring minimal downtime. | Active-Passive Hot Standby architecture spanning two geographically separated data centers (Mumbai and Hyderabad). | Amazon Route 53 (DNS Failover), EKS (Multi-Region deployments). |
| **Recovery Objectives**: System must be designed for near-zero data loss (RPO) and rapid recovery (RTO). | RPO mathematically restricted to < 1 minute via storage replication. RTO restricted to < 5 minutes via automated orchestration. | Aurora Global Database (Async Replication), Route 53 Health Checks (10s interval). |
| **Network Security & Segregation**: Multi-tier architecture with logical separation of database and application tiers. | Strict VPC Subnetting. No public IP assignment for compute/database nodes. ALB serves as the only public ingress. | AWS VPC (Private Subnets, Security Groups, Network ACLs). |
| **Encryption in Transit**: All data must be encrypted during transmission. | TLS 1.2 minimum enforced at the ALB. Internal pod-to-pod communication encrypted via mTLS. | AWS Certificate Manager (ACM), Istio Service Mesh. |
| **Encryption at Rest**: Sensitive data must be encrypted in storage. | All EBS volumes, RDS storage, and S3 buckets are encrypted using KMS. | AWS Key Management Service (KMS). |

## 2. Reserve Bank of India (RBI) - Data Localisation Circular (DPSS.CO.OD.No.2785/06.08.005/2017-18)

The data localization mandate requires that all data related to payment systems operated by system providers are stored in a system only in India.

| Regulatory Clause / Requirement | PaySecure Architectural Implementation | AWS Control / Service Used |
| :--- | :--- | :--- |
| **Domestic Storage**: Entire data relating to payment systems must be stored in India. | The entire production and DR infrastructure is confined to `ap-south-1` (Mumbai) and `ap-south-2` (Hyderabad). No data is replicated to Singapore or US regions. | AWS Regions (`ap-south-1`, `ap-south-2`), IAM SCPs denying deployment outside IN. |
| **Processing Abroad (Exception)**: If processed abroad, data must return to India and be deleted abroad within 24 hours or one business day (whichever is earlier). | **N/A.** PaySecure does not utilize the "process abroad" exception. 100% of real-time processing, tokenization, and settlement occurs locally within the Indian AWS regions. | N/A |
| **Audit Trails**: Complete end-to-end transaction details must be stored locally. | Immutable audit logs are stored in Mumbai and replicated to Hyderabad. | Amazon S3 (Cross-Region Replication within India), S3 Object Lock. |

## 3. Payment Card Industry Data Security Standard (PCI DSS v4.0)

PCI DSS governs the protection of Cardholder Data (CHD).

| Regulatory Clause / Requirement | PaySecure Architectural Implementation | AWS Control / Service Used |
| :--- | :--- | :--- |
| **Req 1: Install and Maintain Network Security Controls** | WAF inspection on all ingress. Strict Security Group rules enforcing least privilege between microservices. | AWS WAF, AWS Security Groups. |
| **Req 3: Protect Stored Account Data** | PANs are never stored in plaintext. `tokenisation-service` encrypts PANs before vaulting. | AWS KMS (Multi-Region Keys for cross-region decryption capability). |
| **Req 8: Identify Users and Authenticate Access** | IAM Roles used instead of static credentials. Automated credential rotation for databases. | AWS IAM, AWS Secrets Manager. |
| **Req 10: Log and Monitor All Access** | Every API call and infrastructure change is logged permanently. | AWS CloudTrail, Amazon CloudWatch Logs. |
| **Req 12.10: Incident Response Plan** | System is configured to alert on anomalies immediately, facilitating the immediate response required by PCI DSS v4.0. | Amazon GuardDuty, PagerDuty integration, CloudWatch Alarms. |

## 4. CERT-In (Cyber Security Directions, No. 20(3)/2022-CERT-In)

India's nodal agency for responding to computer security incidents.

| Regulatory Clause / Requirement | PaySecure Architectural Implementation | AWS Control / Service Used |
| :--- | :--- | :--- |
| **6-Hour Incident Reporting**: Mandatory reporting of severe cyber incidents (data breaches, DDoS, ransomware) within 6 hours of noticing. | Automated P1 alerts via PagerDuty ensure the Incident Commander is engaged within 2 minutes of anomaly detection, providing a 5hr 58m window to assess and file the CERT-In report. | Amazon CloudWatch, Amazon GuardDuty, AWS Shield Advanced. |
| **Log Retention**: ICT system logs must be maintained securely for a rolling period of 180 days. | Application logs, WAF access logs, and CloudTrail logs are centralized in S3 with a lifecycle policy enforcing retention. | Amazon S3 Lifecycle Policies, S3 Object Lock (Compliance Mode). |
| **Time Synchronization**: Organizations must connect to NTP servers of NIC or NPL, or traceable equivalents. | EKS worker nodes utilize the Amazon Time Sync Service, which delivers highly accurate time via a local link-local address. | Amazon Time Sync Service (169.254.169.123). |

## 5. Conclusion
By strictly confining the architecture to AWS India regions and leveraging managed services (Route 53, Aurora Global DB, KMS Multi-Region), PaySecure Gateway inherently resolves the most complex aspects of Indian data sovereignty and PCI DSS compliance. The automated DR orchestration directly satisfies the RBI's stringent uptime and rapid recovery directives.
