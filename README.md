# PaySecure Gateway: Multi-Region Disaster Recovery Project

This repository contains the complete design, documentation, and simulation for a high-resilience, multi-region disaster recovery architecture for PaySecure Gateway.

## 📁 Project Structure

- **`/docs`**: Comprehensive architectural documentation.
  - `01-current-state`: Analysis of the existing single-region infrastructure.
  - `02-multi-region-design`: Active-Active vs Active-Passive designs and trade-offs.
  - `03-data-replication`: CAP theorem analysis and storage replication strategies.
  - `04-dns-failover`: Route 53 health check and failover logic.
  - `05-runbooks`: 12 production-grade disaster recovery runbooks (RB-01 to RB-12).
  - `06-compliance-and-cost`: RBI/PCI-DSS compliance matrix and ROI analysis.
- **`/configs`**: Infrastructure-as-Code for the DR setup.
  - `terraform`: Global Aurora DB and Route 53 HCL configurations.
  - `kubernetes`: HPA and scaling manifests.
- **`/dashboard`**: An interactive React-based simulation of the DR Command Center.

## 🚀 Simulation Dashboard

The dashboard provides a visual demonstration of the multi-region failover.

### Local Setup
1. `cd dashboard`
2. `npm install`
3. `npm run dev`

### Features
- Real-time traffic visualization between Mumbai and Hyderabad.
- "Trigger Failure" simulation button.
- Live terminal feed mapping to the automated Runbook steps.
- Fully responsive, high-end "Nebula Dark" UI.

## ⚖️ Regulatory Compliance
Mapped against:
- RBI Master Directions on Digital Payment Security.
- RBI Data Localisation Mandates.
- PCI DSS v4.0.
- CERT-In Cyber Security Directions (6-hour reporting).

---
*Developed as part of the 15-day Innovation Project for PaySecure Gateway Private Limited.*
