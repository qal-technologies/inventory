'use client';

import { WifiOff, RotateCw } from 'lucide-react';

export default function AccessDenied() {
  const handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <div className='auth-container min-h-screen w-screen'>
      <div className='auth-card p-5 pt-6 pb-4 text-center max-w-[460px] items-center flex flex-col'>
        <div
          style={{
            width: '72px',
            height: '72px',
            borderRadius: '50%',
            background: 'var(--danger-light)',
            color: 'var(--danger)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '20px',
            boxShadow: '0 4px 20px rgba(248, 113, 113, 0.2)',
          }}>
          <WifiOff
            size={36}
            strokeWidth={2}
          />
        </div>

        <h1
          style={{
            fontSize: '1.6rem',
            fontWeight: '800',
            color: 'var(--text-primary)',
            marginBottom: '12px',
            letterSpacing: '-0.02em',
          }}>
          Something went wrong
        </h1>

        <p
          style={{
            fontSize: '0.9375rem',
            color: 'var(--text-secondary)',
            lineHeight: '1.5',
            marginBottom: '28px',
          }}>
          The website encountered a domain or database error. Please contact
          your developer for further web analysis or fix.
        </p>

        <button
          onClick={handleReload}
          className='btn btn-primary w-fit px-25 h-11 flex rounded-xl items-center justify-center gap-1 text-sm'>
          <RotateCw size={18} />
          <span>Reload Page</span>
        </button>
      </div>
    </div>
  );
}
