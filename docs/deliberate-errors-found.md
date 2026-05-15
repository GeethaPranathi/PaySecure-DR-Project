# Deliberate Errors Found in Project Brief

In accordance with the project requirements, the following five deliberate errors have been identified by cross-referencing the project brief with official AWS documentation and regulatory circulars.

### Error 1: Regulatory Jurisdiction Misattribution (SEBI vs. RBI)
* **What the error is:** The brief lists the "SEBI Circular on Technology Risk Management" as a regulatory requirement for PaySecure Gateway. PaySecure is a payment aggregator/gateway, not a stockbroker or depository participant. 
* **Where it appears:** `Section A1.2: Regulatory Requirements` and `Appendix E.8: Indian Regulatory Resources`.
* **Correct Information:** Payment aggregators and gateways operating in India are regulated by the Reserve Bank of India (RBI) under the Payment and Settlement Systems Act, 2007. SEBI (Securities and Exchange Board of India) regulates the securities and capital markets.
* **Potential Impact:** Designing a DR architecture to meet SEBI's specific audit intervals and reporting formats instead of the RBI's Guidelines on Regulation of Payment Aggregators would result in significant compliance gaps and fail to satisfy PaySecure's actual regulatory auditor, leading to potential license suspension.

### Error 2: Incorrect Incident Reporting Timeline (PCI DSS vs. GDPR)
* **What the error is:** The brief references a "PCI DSS 72-hour notification" requirement for a cryptographic key compromise. 
* **Where it appears:** `Section C: Scenario Complexity Classification (Scenario 6)` and `Mandatory Disaster Scenarios (Scenario 6)`.
* **Correct Information:** PCI DSS v4.0 (Requirement 12) mandates that organizations must implement an incident response plan and respond "immediately" to system breaches, but it does *not* specify a universal 72-hour notification deadline. The 72-hour breach notification requirement is a well-known mandate of the GDPR (Article 33) and is also mirrored by India's CERT-In (which actually mandates 6-hour reporting for severe incidents).
* **Potential Impact:** If the incident response team waits up to 72 hours to notify regulators or payment brands under the false assumption that they are within a PCI DSS grace period, they would severely violate CERT-In's 6-hour mandate and the immediate notification clauses of acquiring banks, resulting in severe penalties.

### Error 3: AWS Route 53 Health Check Minimum Detection Time
* **What the error is:** The brief states that the minimum detection time for a Route 53 health check is 30 seconds because the default failure threshold is 3 at 10-second intervals.
* **Where it appears:** `Section A3.4: DNS Failover Architecture`.
* **Correct Information:** While 3 failures at a 10-second interval equals 30 seconds, 30 seconds is *not* the absolute minimum detection time. AWS Route 53 allows configuring the failure threshold to as low as `1`. With a fast interval of 10 seconds and a threshold of 1, the minimum detection time is 10 seconds.
* **Potential Impact:** Overestimating the minimum DNS detection time could lead to the DR RTO (Recovery Time Objective) calculation being artificially inflated. This might force the engineering team to over-engineer application-level connection pooling and caching to compensate for a DNS propagation delay that could actually be minimized.

### Error 4: DynamoDB Global Tables "Home Region" Misconception
* **What the error is:** The brief claims DynamoDB Global Tables offer "strongly consistent in home region" reads.
* **Where it appears:** `Section A3.3: Component-Specific Replication Strategies`.
* **Correct Information:** DynamoDB Global Tables are a multi-active (active-active) replication solution. There is no concept of a "home region" in a Global Table. While strongly consistent reads are supported *within* the same AWS region where the data is written, every region in a Global Table acts as a peer.
* **Potential Impact:** Designing the application architecture around a fictional "home region" for DynamoDB could lead to an asymmetric active-active design where cross-region reads are needlessly routed to a single "home" region for consistency, introducing unnecessary latency and defeating the purpose of a multi-active database.

### Error 5: RBI Data Localisation - 24-hour Clarification
* **What the error is:** The brief states "processing may occur abroad but data must return within 24 hours."
* **Where it appears:** `Section A1.2: Regulatory Requirements` (RBI Data Localisation Circular).
* **Correct Information:** According to the RBI FAQs on data localisation, for domestic payment transactions, data *must be stored only in India*. If the data is processed abroad, it must be deleted from the systems abroad and brought back to India "within 24 hours or one business day, whichever is earlier." The brief omits the critical "or one business day, whichever is earlier" condition.
* **Potential Impact:** If Friday evening transactions are processed abroad and brought back within 24 hours (Saturday), it might meet the 24-hour rule, but if a transaction occurs on a normal weekday morning, waiting 24 hours might exceed "one business day", leading to a technical violation of RBI's stringent data localization mandates.
