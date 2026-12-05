'use client';
import { useState } from 'react';
import { useSessionStore } from '@/store/sessionStore';
import { siteConfig } from '@/lib/site-config';
import { mockCleanup } from '@/lib/services/mock-store';
import { productCache } from '@/lib/cache/productCache';
import toast from 'react-hot-toast';
import { Trash2, LoaderCircle } from 'lucide-react';

export default function DataCleanupPage() {
  const { user } = useSessionStore();
  const [mode, setMode] = useState<'sales' | 'out-of-stock'>(
    siteConfig.monthlyCleanup?.active ? 'sales' : 'out-of-stock',
  );

  const [months, setMonths] = useState(2);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{
    deleted: number;
    hasMore: boolean;
  } | null>(null);
  
  const full =
    user?.role === 'developer' ||
    (user?.role === 'admin' && user.access === 'admin-all');
  
  const enabledSales = !!siteConfig.monthlyCleanup?.active;
  const enabledProducts = !!siteConfig.monthlyCleanup?.outOfStock.active;


  const run = async () => {
    setRunning(true);
    setResult(null);
    try {
      let data: { deleted: number; hasMore: boolean };
      if (siteConfig.useMock) data = mockCleanup(mode, months);
      else {
        const response = await fetch('/api/cron/cleanup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode, months }),
        });
        const json = await response.json();
        if (!response.ok) throw new Error(json.error || 'Cleanup failed');
        data = json;
      }
      setResult(data);
      if (mode === 'out-of-stock') productCache.invalidate();
      toast.success(
        `${data.deleted} ${mode === 'sales' ? 'sales' : 'out-of-stock products'} removed in this batch`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cleanup failed');
    } finally {
      setRunning(false);
    }
  };

  if (!full)
    return (
      <div
        className='glass'
        style={{ padding: 24 }}>
        <h2>Full admin access required</h2>
      </div>
    );
  if (!enabledSales && !enabledProducts)
    return (
      <div
        className='glass'
        style={{ padding: 24 }}>
        <h2>Data cleanup is disabled</h2>
        <p className='text-sm'>
          Enable the cleanup options in <code>site-config.ts</code> to show
          these controls.
        </p>
      </div>
    );
  return (
    <main style={{ maxWidth: 760, paddingBottom: 40 }}>
      <h1>Data cleanup</h1>
      <p style={{ color: 'var(--text-muted)', margin: '8px 0 20px', fontSize:'0.8rem' }}>
        Each action processes at most 30 records. Run another batch if more
        eligible records remain.
      </p>
      <section
        className='glass'
        style={{ padding: 20, display: 'grid', gap: 20, borderRadius:'25px' }}>
        <div className='form-group'>
          <label className='form-label'>Data type</label>
          <select
            className='input-base'
            style={{height:'45px'}}
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as typeof mode);
              setResult(null);
            }}>
            {enabledSales && <option value='sales'>Old sales</option>}
            {enabledProducts && (
              <option value='out-of-stock'>Out-of-stock products</option>
            )}
          </select>
        </div>
        <div className='form-group'>
          <label className='form-label'>Older than</label>
          <select
            className='input-base'
            style={{height:'45px'}}
            value={months}
            onChange={(e) => setMonths(Number(e.target.value))}>
            {(mode === 'sales' ? [2, 3, 4, 5] : [1, 2, 3, 4, 5]).map((n) => (
              <option
                value={n}
                key={n}>
                {n} months
              </option>
            ))}
          </select>
        </div>
        <button
          className='btn btn-primary'
          style={{marginTop:10}}
          disabled={running}
          onClick={() => void run()}>
          {running ?
            <LoaderCircle
              className='spin'
              size={18}
            />
          : <Trash2 size={18} />}{' '}
          Run cleanup
        </button>
        {result && (
          <div
            role='status'
            className='glass text-sm'
            style={{ padding: 10, fontSize:'0.8rem' }}>
            {result.deleted} records removed.{' '}
            {result.hasMore ?
              'Eligible records remain; run another batch to continue.'
            : 'No more eligible records were found in this batch.'}
          </div>
        )}
      </section>
    </main>
  );
}
