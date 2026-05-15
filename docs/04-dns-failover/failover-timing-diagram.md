# Failover Timing Analysis

This diagram visualizes the timeline of a disaster recovery failover event, from the exact moment of region failure through detection, automated decision, component promotion, and DNS propagation. The goal is to mathematically demonstrate that the architecture meets the 5-minute RTO mandate.

```mermaid
gantt
    title PaySecure Active-Passive Failover Timeline (RTO < 5 Min)
    dateFormat  s
    axisFormat  %S
    
    section Failure Event
    Region ap-south-1 Offline :crit, fail, 0, 1s
    
    section Detection Phase (30s)
    Health Check 1 Fails (T+10s) :active, h1, 10, 1s
    Health Check 2 Fails (T+20s) :active, h2, 20, 1s
    Health Check 3 Fails (T+30s) :active, h3, 30, 1s
    CloudWatch Alarm Breaches :crit, alarm, 31, 2s
    
    section Orchestration Phase (90s)
    Lambda Decision Engine Evaluates RPO :active, eval, 33, 5s
    Aurora RemoveFromGlobalCluster API :crit, db1, 38, 45s
    ElastiCache Promote Replica API :active, cache, 38, 30s
    MSK Replicator Activation :active, msk, 38, 20s
    EKS HPA Scale-Up Triggered :active, scale, 50, 40s
    
    section DNS Phase (60s)
    Route 53 Failover Routing Shift :crit, dns1, 33, 5s
    Client-Side DNS Cache Expiry (TTL 60s) :active, dns2, 38, 60s
    
    section Recovery Complete
    Full Traffic Re-established in ap-south-2 :milestone, done, 98, 0s
```

### Timing Summary
*   **T+0:** Absolute moment of failure in Mumbai.
*   **T+30s:** Route 53 marks the endpoint unhealthy after 3 consecutive failures at a 10-second fast interval.
*   **T+33s:** Orchestration Lambda executes, validates that replication lag was < 1 minute immediately prior to failure.
*   **T+38s:** Simultaneous promotion commands are sent to Aurora, Redis, and Route 53.
*   **T+83s:** Aurora finishes detaching from the global cluster and operates as an independent writer.
*   **T+98s:** The 60-second TTL on the DNS record expires for the vast majority of clients. New requests begin resolving to the `ap-south-2` load balancer.

**Total Estimated RTO:** 98 Seconds (1 minute, 38 seconds). This leaves a buffer of ~3 minutes and 20 seconds to remain fully compliant with the RBI's 5-minute RTO mandate, accommodating any unexpected delays in Aurora cluster promotion or localized AWS API rate limits during a mass-outage event.
