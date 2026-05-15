import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Header';
import RegionPanel from './components/RegionPanel';
import TrafficFlow from './components/TrafficFlow';
import ControlPanel from './components/ControlPanel';
import TerminalLogs from './components/TerminalLogs';

const App = () => {
  const [status, setStatus] = useState('HEALTHY'); // HEALTHY, OUTAGE, FAILOVER, RECOVERED
  const [logs, setLogs] = useState([{ time: new Date().toLocaleTimeString(), msg: "SYSTEM INITIALIZED: Primary ap-south-1 (Mumbai) ACTIVE", type: "info" }]);
  const [activeRegion, setActiveRegion] = useState('mumbai');
  const [progress, setProgress] = useState(0);

  const addLog = (msg, type = "info") => {
    setLogs(prev => [...prev, { time: new Date().toLocaleTimeString(), msg, type }]);
  };

  const startFailover = () => {
    if (status !== 'HEALTHY') return;
    
    setStatus('OUTAGE');
    addLog("ALERT: Region ap-south-1 (Mumbai) UNRESPONSIVE", "error");
    addLog("CRITICAL: Route 53 Health Checks FAILING (Threshold: 3/3)", "error");
    
    setTimeout(() => {
      setStatus('FAILOVER');
      addLog("ORCHESTRATOR: Initiating Automated Failover to ap-south-2 (Hyderabad)", "warning");
      addLog("DBA: Promoting Aurora Global Database to Primary Writer...", "warning");
    }, 2000);

    setTimeout(() => {
      addLog("REDIS: Promoting ElastiCache Global Datastore...", "warning");
    }, 4000);

    setTimeout(() => {
      addLog("EKS: Scaling worker nodes in ap-south-2 to 24 units...", "info");
    }, 6000);

    setTimeout(() => {
      addLog("DNS: Updating Route 53 CNAME to standby-alb.paysecure.in", "info");
    }, 8000);

    setTimeout(() => {
      setStatus('RECOVERED');
      setActiveRegion('hyderabad');
      addLog("SUCCESS: System recovered in ap-south-2 (Hyderabad)", "success");
      addLog("RTO ACHIEVED: 11.2 seconds", "success");
    }, 11000);
  };

  const resetSimulation = () => {
    setStatus('HEALTHY');
    setActiveRegion('mumbai');
    setLogs([{ time: new Date().toLocaleTimeString(), msg: "SYSTEM RESET: Primary ap-south-1 (Mumbai) ACTIVE", type: "info" }]);
  };

  return (
    <div className="dashboard-container">
      <div className="scanline"></div>
      
      <Header status={status} activeRegion={activeRegion} />
      
      <main className="main-content">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem' }}>
          <div className="glass-panel" style={{ padding: '1.25rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>SUCCESS RATE</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--status-green)' }}>99.99%</div>
          </div>
          <div className="glass-panel" style={{ padding: '1.25rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>AVG LATENCY</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--accent-secondary)' }}>42ms</div>
          </div>
          <div className="glass-panel" style={{ padding: '1.25rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>ACTIVE SESSIONS</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>12.4k</div>
          </div>
        </div>

        <div className="region-grid">
          <RegionPanel 
            name="Mumbai" 
            code="ap-south-1" 
            isActive={activeRegion === 'mumbai'} 
            isFailing={status === 'OUTAGE' || (status === 'FAILOVER' && activeRegion === 'mumbai')}
          />
          <RegionPanel 
            name="Hyderabad" 
            code="ap-south-2" 
            isActive={activeRegion === 'hyderabad'} 
            isStandby={activeRegion === 'mumbai'}
            isFailingOver={status === 'FAILOVER' && activeRegion === 'mumbai'}
          />
        </div>
        
        <div className="traffic-section">
          <TrafficFlow activeRegion={activeRegion} status={status} />
        </div>
      </main>

      <aside className="side-panel">
        <ControlPanel status={status} onTrigger={startFailover} onReset={resetSimulation} />
        <TerminalLogs logs={logs} />
      </aside>

      <footer className="glass-panel" style={{ gridColumn: '1 / 2', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '2rem' }}>
          <div>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>GLOBAL RPO</span>
            <div style={{ color: 'var(--accent-primary)', fontWeight: 'bold' }}>&lt; 1s</div>
          </div>
          <div>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>MANDATED RTO</span>
            <div style={{ color: 'var(--accent-primary)', fontWeight: 'bold' }}>5m 00s</div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>RELIABILITY SCORE</span>
          <div style={{ color: 'var(--status-green)', fontWeight: 'bold' }}>99.998%</div>
        </div>
      </footer>
    </div>
  );
};

export default App;
