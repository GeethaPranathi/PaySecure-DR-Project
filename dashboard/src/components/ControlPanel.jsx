import React from 'react';

const ControlPanel = ({ status, onTrigger, onReset }) => {
  const isHealthy = status === 'HEALTHY';
  
  return (
    <div className="glass-panel" style={{ textAlign: 'center' }}>
      <h3 style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>SIMULATION CONTROLS</h3>
      
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
        <button 
          onClick={onTrigger}
          disabled={!isHealthy}
          style={{
            width: '100%',
            padding: '1.2rem',
            borderRadius: '12px',
            border: 'none',
            background: isHealthy ? 'linear-gradient(135deg, #ff3366 0%, #7000ff 100%)' : 'var(--bg-tertiary)',
            color: 'white',
            fontWeight: 'bold',
            fontSize: '0.9rem',
            cursor: isHealthy ? 'pointer' : 'not-allowed',
            boxShadow: isHealthy ? '0 10px 20px rgba(255, 51, 102, 0.2)' : 'none',
            transition: 'all 0.3s ease',
            textTransform: 'uppercase',
            letterSpacing: '0.05em'
          }}
        >
          {isHealthy ? 'Trigger Region Failure' : 'Failover in Progress'}
        </button>

        {!isHealthy && status !== 'OUTAGE' && status !== 'FAILOVER' && (
          <button 
            onClick={onReset}
            style={{
              width: '100%',
              padding: '0.8rem',
              borderRadius: '8px',
              border: '1px solid var(--glass-border)',
              background: 'transparent',
              color: 'var(--text-primary)',
              fontWeight: 'bold',
              fontSize: '0.8rem',
              cursor: 'pointer',
              transition: 'all 0.3s ease',
              textTransform: 'uppercase'
            }}
          >
            Reset System
          </button>
        )}
      </div>
      
      <p style={{ marginTop: '1rem', fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
        Initiating this action will simulate a complete AWS Region outage in ap-south-1 (Mumbai) to test automated recovery.
      </p>
    </div>
  );
};

export default ControlPanel;
