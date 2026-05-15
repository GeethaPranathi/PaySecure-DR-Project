import React from 'react';

const Header = ({ status, activeRegion }) => {
  const getStatusDisplay = () => {
    switch (status) {
      case 'HEALTHY': return { label: 'SYSTEM HEALTHY', color: 'var(--status-green)' };
      case 'OUTAGE': return { label: 'REGION FAILURE DETECTED', color: 'var(--status-red)' };
      case 'FAILOVER': return { label: 'FAILOVER IN PROGRESS', color: 'var(--status-yellow)' };
      case 'RECOVERED': return { label: 'SYSTEM RECOVERED (DR MODE)', color: 'var(--status-green)' };
      default: return { label: 'UNKNOWN', color: 'var(--text-secondary)' };
    }
  };

  const { label, color } = getStatusDisplay();

  return (
    <header className="glass-panel" style={{ gridColumn: '1 / 3', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        <div style={{ padding: '8px', border: '1px solid var(--accent-primary)', borderRadius: '4px' }}>
          <span style={{ color: 'var(--accent-primary)', fontWeight: 'bold', fontSize: '1.2rem' }}>PS</span>
        </div>
        <div>
          <h1 style={{ fontSize: '1.2rem', margin: 0 }}>PaySecure Command Center</h1>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Multi-Region DR Orchestrator v2.4.0</p>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '2rem' }}>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>CURRENT STATUS</div>
          <div style={{ color, fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
            <span className={`status-glow ${status === 'FAILOVER' ? 'pulsing' : ''}`} style={{ backgroundColor: color }}></span>
            {label}
          </div>
        </div>
        <div style={{ width: '1px', height: '30px', background: 'var(--glass-border)' }}></div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>ACTIVE REGION</div>
          <div style={{ fontWeight: 'bold', color: 'var(--accent-primary)' }}>{activeRegion.toUpperCase()}</div>
        </div>
      </div>
    </header>
  );
};

export default Header;
