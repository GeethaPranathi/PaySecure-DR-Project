# AWS Provider Configuration
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

# Provider for Primary Region (Mumbai)
provider "aws" {
  region = "ap-south-1"
  alias  = "mumbai"
}

# Provider for Secondary Region (Hyderabad)
provider "aws" {
  region = "ap-south-2"
  alias  = "hyderabad"
}

# ==============================================================================
# ROUTE 53 DNS FAILOVER CONFIGURATION
# ==============================================================================

# Primary Health Check (Mumbai)
resource "aws_route53_health_check" "primary_health" {
  provider          = aws.mumbai
  fqdn              = "primary-alb.paysecure.in"
  port              = 443
  type              = "HTTPS"
  resource_path     = "/health/deep"
  failure_threshold = 3
  request_interval  = 10
  enable_sni        = true
  
  tags = {
    Name = "paysecure-primary-hc"
    Env  = "production"
  }
}

# Secondary Health Check (Hyderabad)
resource "aws_route53_health_check" "secondary_health" {
  provider          = aws.mumbai # Health checks are global but managed in a single region state
  fqdn              = "standby-alb.paysecure.in"
  port              = 443
  type              = "HTTPS"
  resource_path     = "/health/deep"
  failure_threshold = 3
  request_interval  = 10
  enable_sni        = true

  tags = {
    Name = "paysecure-secondary-hc"
    Env  = "production"
  }
}

data "aws_route53_zone" "main" {
  name = "paysecure.in."
}

# Primary Failover Record
resource "aws_route53_record" "primary_failover" {
  zone_id = data.aws_route53_zone.main.zone_id
  name    = "api.paysecure.in"
  type    = "A"

  failover_routing_policy {
    type = "PRIMARY"
  }

  set_identifier  = "Primary-Mumbai"
  health_check_id = aws_route53_health_check.primary_health.id

  alias {
    name                   = "primary-alb.paysecure.in"
    zone_id                = "Z0000000000000000000M" # ALB Zone ID (Mocked)
    evaluate_target_health = true
  }
}

# Secondary Failover Record
resource "aws_route53_record" "secondary_failover" {
  zone_id = data.aws_route53_zone.main.zone_id
  name    = "api.paysecure.in"
  type    = "A"

  failover_routing_policy {
    type = "SECONDARY"
  }

  set_identifier  = "Secondary-Hyderabad"
  health_check_id = aws_route53_health_check.secondary_health.id

  alias {
    name                   = "standby-alb.paysecure.in"
    zone_id                = "Z0000000000000000000H" # ALB Zone ID (Mocked)
    evaluate_target_health = true
  }
}

# ==============================================================================
# AURORA GLOBAL DATABASE CONFIGURATION
# ==============================================================================

# Global Cluster Declaration
resource "aws_rds_global_cluster" "paysecure_global" {
  provider                  = aws.mumbai
  global_cluster_identifier = "paysecure-global"
  engine                    = "aurora-postgresql"
  engine_version            = "15.4"
  database_name             = "paysecure_db"
  storage_encrypted         = true
}

# Primary Cluster (Mumbai)
resource "aws_rds_cluster" "primary" {
  provider                  = aws.mumbai
  engine                    = aws_rds_global_cluster.paysecure_global.engine
  engine_version            = aws_rds_global_cluster.paysecure_global.engine_version
  cluster_identifier        = "paysecure-primary"
  global_cluster_identifier = aws_rds_global_cluster.paysecure_global.id
  master_username           = "dbadmin"
  master_password           = "PLEASE_USE_SECRETS_MANAGER_IN_PROD"
  backup_retention_period   = 7
  preferred_backup_window   = "07:00-09:00"
  skip_final_snapshot       = true
  storage_encrypted         = true
}

# Primary Cluster Instances (1 Writer, 2 Readers)
resource "aws_rds_cluster_instance" "primary_instances" {
  provider             = aws.mumbai
  count                = 3
  identifier           = "paysecure-primary-instance-${count.index}"
  cluster_identifier   = aws_rds_cluster.primary.id
  instance_class       = "db.r6g.2xlarge"
  engine               = aws_rds_cluster.primary.engine
  engine_version       = aws_rds_cluster.primary.engine_version
  publicly_accessible  = false
}

# Secondary Cluster (Hyderabad - Read Only Replica)
resource "aws_rds_cluster" "secondary" {
  provider                  = aws.hyderabad
  engine                    = aws_rds_global_cluster.paysecure_global.engine
  engine_version            = aws_rds_global_cluster.paysecure_global.engine_version
  cluster_identifier        = "paysecure-secondary"
  global_cluster_identifier = aws_rds_global_cluster.paysecure_global.id
  skip_final_snapshot       = true
  storage_encrypted         = true
  
  # Crucial for Active-Passive safety: Prevent accidental local writes
  enable_global_write_forwarding = false 

  depends_on = [
    aws_rds_cluster_instance.primary_instances
  ]
}

# Secondary Cluster Instance (1 Reader for Hot Standby)
resource "aws_rds_cluster_instance" "secondary_instance" {
  provider             = aws.hyderabad
  count                = 1
  identifier           = "paysecure-secondary-instance-${count.index}"
  cluster_identifier   = aws_rds_cluster.secondary.id
  instance_class       = "db.r6g.2xlarge"
  engine               = aws_rds_cluster.secondary.engine
  engine_version       = aws_rds_cluster.secondary.engine_version
  publicly_accessible  = false
}
