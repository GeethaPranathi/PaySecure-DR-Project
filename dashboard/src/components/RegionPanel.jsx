import React from 'react';

const ComponentRow = ({ name, status }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
    <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{name}</span>
    <span style={{ 
      fontSize: '0.8rem', 
      color: status === 'HEALTHY' ? 'var(--status-green)' : (status === 'OUTAGE' ? 'var(--status-red)' : 'var(--status-yellow)'),
      fontWeight: 'bold'
    }}>
      {status}
    </span>
  </div>
);

const RegionPanel = ({ name, code, isActive, isFailing, isStandby, isFailingOver }) => {
  const getStatus = (baseStatus) => {
    if (isFailing) return 'OUTAGE';
    if (isFailingOver) return 'PROMOTING';
    if (isActive) return 'HEALTHY';
    return baseStatus || 'STANDBY';
  };

  return (
    <section className={`glass-panel ${isActive ? 'active-region' : ''}`} style={{ 
      position: 'relative',
      border: isActive ? '1px solid var(--accent-primary)' : '1px solid var(--glass-border)',
      opacity: isFailing ? 0.6 : 1,
      transition: 'all 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
      boxShadow: isActive ? '0 0 30px rgba(212, 0, 255, 0.15)' : 'none',
      background: isActive ? 'rgba(212, 0, 255, 0.05)' : 'var(--glass-bg)'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem' }}>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: '700', letterSpacing: '-0.02em' }}>{name}</h2>
          <code style={{ fontSize: '0.8rem', color: 'var(--accent-secondary)', opacity: 0.8 }}>{code}</code>
        </div>
        <div style={{ 
          padding: '6px 12px', 
          borderRadius: '8px', 
          fontSize: '0.7rem', 
          fontWeight: '700',
          background: isActive ? 'var(--accent-primary)' : 'rgba(255,255,255,0.05)',
          color: isActive ? 'white' : 'var(--text-secondary)',
          textTransform: 'uppercase',
          letterSpacing: '0.05em'
        }}>
          {isActive ? 'Active' : (isFailing ? 'Offline' : 'Standby')}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <ComponentRow name="EKS Control Plane" status={getStatus('HEALTHY')} />
        <ComponentRow name="Aurora Global DB" status={getStatus('REPLICATING')} />
        <ComponentRow name="ElastiCache Redis" status={getStatus('SYNCING')} />
        <ComponentRow name="MSK Brokers" status={getStatus('ACTIVE')} />
        <ComponentRow name="Transit Gateway" status={getStatus('HEALTHY')} />
      </div>

      {isActive && (
        <div style={{ 
          marginTop: '1.5rem', 
          height: '2px', 
          width: '100%', 
          background: 'linear-gradient(90deg, var(--accent-primary) 0%, transparent 100%)',
          boxShadow: '0 0 10px var(--accent-primary)'
        }}></div>
      )}
    </section>
  );
};

export default RegionPanel;
