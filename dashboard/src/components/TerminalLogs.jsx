import React, { useRef, useEffect } from 'react';

const TerminalLogs = ({ logs }) => {
  const terminalRef = useRef(null);

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [logs]);

  return (
    <div className="glass-panel" style={{ 
      flex: 1, 
      display: 'flex', 
      flexDirection: 'column', 
      background: 'rgba(0,0,0,0.4)',
      fontFamily: 'var(--font-mono)',
      overflow: 'hidden'
    }}>
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        marginBottom: '1rem',
        borderBottom: '1px solid var(--glass-border)',
        paddingBottom: '0.5rem'
      }}>
        <span style={{ fontSize: '0.75rem', color: 'var(--accent-primary)' }}>ORCHESTRATOR_LOGS.txt</span>
        <div style={{ display: 'flex', gap: '4px' }}>
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#ff5f56' }}></div>
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#ffbd2e' }}></div>
          <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#27c93f' }}></div>
        </div>
      </div>

      <div 
        ref={terminalRef}
        style={{ 
          flex: 1, 
          overflowY: 'auto', 
          fontSize: '0.8rem',
          lineHeight: '1.6'
        }}
      >
        {logs.map((log, i) => (
          <div key={i} style={{ marginBottom: '4px', opacity: 0, animation: 'fadeIn 0.3s forwards' }}>
            <span style={{ color: 'var(--text-secondary)', marginRight: '8px' }}>[{log.time}]</span>
            <span style={{ 
              color: log.type === 'error' ? 'var(--status-red)' : 
                     log.type === 'warning' ? 'var(--status-yellow)' : 
                     log.type === 'success' ? 'var(--status-green)' : 
                     'var(--text-primary)'
            }}>
              {log.msg}
            </span>
          </div>
        ))}
      </div>

      <style>
        {`
          @keyframes fadeIn {
            from { opacity: 0; transform: translateY(5px); }
            to { opacity: 1; transform: translateY(0); }
          }
        `}
      </style>
    </div>
  );
};

export default TerminalLogs;
