import React, { useState, useEffect } from 'react';

const TrafficFlow = ({ activeRegion, status }) => {
  const [tps, setTps] = useState(245);
  
  useEffect(() => {
    const interval = setInterval(() => {
      if (status === 'OUTAGE') {
        setTps(0);
      } else if (status === 'FAILOVER') {
        setTps(prev => Math.max(0, Math.min(1200, prev + Math.random() * 50)));
      } else {
        // Random fluctuation around baseline
        setTps(prev => {
          const base = activeRegion === 'mumbai' ? 245 : 240;
          const noise = Math.random() * 20 - 10;
          return Math.floor(base + noise);
        });
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [status, activeRegion]);

  return (
    <div className="glass-panel" style={{ height: '100%', position: 'relative', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h3 style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>System Throughput</h3>
          <p style={{ fontSize: '0.7rem', color: 'rgba(0, 229, 255, 0.4)' }}>Real-time Transaction Stream</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '2.5rem', fontWeight: '700', color: tps > 0 ? 'var(--accent-primary)' : 'var(--status-red)', lineHeight: '1' }}>
            {tps}
          </div>
          <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>TPS</span>
        </div>
      </div>

      <div style={{ 
        height: '80px', 
        width: '100%', 
        background: 'rgba(0,0,0,0.3)', 
        borderRadius: '12px', 
        display: 'flex', 
        alignItems: 'center',
        padding: '0 40px',
        position: 'relative',
        border: '1px solid var(--glass-border)'
      }}>
        <div style={{ 
          width: '100%', 
          height: '2px', 
          background: 'linear-gradient(90deg, transparent, rgba(0, 229, 255, 0.1), transparent)',
          zIndex: 0
        }}></div>

        {/* Animated Traffic Dots */}
        {tps > 0 && [...Array(12)].map((_, i) => (
          <div key={i} style={{
            position: 'absolute',
            width: '4px',
            height: '4px',
            borderRadius: '50%',
            background: 'var(--accent-primary)',
            boxShadow: '0 0 15px var(--accent-primary)',
            left: '0',
            animation: `flow 3s linear infinite`,
            animationDelay: `${i * 0.25}s`
          }}></div>
        ))}
      </div>

      <style>
        {`
          @keyframes flow {
            0% { transform: translateX(0); opacity: 0; }
            10% { opacity: 1; }
            90% { opacity: 1; }
            100% { transform: translateX(calc(100vw - 400px)); opacity: 0; }
          }
          @media (max-width: 1200px) {
            @keyframes flow {
              0% { transform: translateX(0); opacity: 0; }
              10% { opacity: 1; }
              90% { opacity: 1; }
              100% { transform: translateX(calc(100vw - 100px)); opacity: 0; }
            }
          }
        `}
      </style>
    </div>
  );
};

export default TrafficFlow;
