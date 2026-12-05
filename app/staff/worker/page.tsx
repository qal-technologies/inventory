'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSessionStore } from '@/store/sessionStore';
import { siteConfig } from '@/lib/site-config';
import { mockWorkers, mockVerifyWorker } from '@/lib/services/mock-store';
import toast from 'react-hot-toast';
import { Eye, EyeOff } from 'lucide-react';

type Worker = { id: string; name: string; active?: boolean; position?: string };

export default function WorkerSelectPage() {
  const router = useRouter();

  const branchId = useSessionStore((s) => s.branchId);
  const setBranch = useSessionStore((s) => s.setBranch);

  const [workers, setWorkers] = useState<Worker[]>([]);
  const [selected, setSelected] = useState('');
  const [passKey, setPassKey] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!branchId) {
      router.replace('/staff/select-branch');
      return;
    }

    if (siteConfig.useMock) {
      setWorkers(mockWorkers(branchId));
      return;
    }

    fetch(`/api/workers?branchId=${encodeURIComponent(branchId)}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setWorkers(d);
      })
      .catch((e) => toast.error(e.message || 'Could not load workers'));
  }, [branchId, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);

    try {
      let verified: Worker | undefined;

      if (siteConfig.useMock)
        verified = mockVerifyWorker(branchId!, selected, passKey);
      else {
        const r = await fetch('/api/workers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workerId: selected, passKey }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Worker check failed');
        verified = d.worker;
      }

      const branchName = useSessionStore.getState().branchName;

      if (verified)
        setBranch(branchId!, branchName, { ...verified, passKey: '' });

      router.replace('/staff/home');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Worker check failed');
    } finally {
      setBusy(false);
    }
  };

  if (!branchId) return null;

  return (
    <main className='auth-container'>
      <form
        onSubmit={submit}
        className='auth-card grid gap-1 pb-4'>
        <h1 className='text-2xl font-bold mb-0'>Select Staff</h1>
        <p className='text-sm text-muted mb-5'>
          Choose your name and enter your passkey to continue at this branch.
        </p>

        {workers.length ?
          <>
            <select
              value={selected || ''}
              onChange={(e) => setSelected(e.target.value)}
              className='h-12 input-base'
              aria-label='Choose worker'>
              <option value=''>Select worker</option>
              {workers.map((w) => (
                <option
                  value={w.id}
                  key={w.id}
                  disabled={!w.active || busy}>
                  <p className='flex items-center'>
                    <span className='break-words w-full max-w-[80%] truncate font-bold cursor-pointer'>
                      {w.name}
                    </span>
                    <span className='text-muted text-[10px]'>
                      {!w.active ? ' · Inactive' : ''}
                    </span>
                  </p>
                </option>
              ))}
            </select>

            <div className='relative w-full'>
              <input
                className='input-base rounded-lg h-10'
                type={showPw ? 'text' : 'password'}
                value={passKey}
                disabled={!workers.length}
                onChange={(e) => setPassKey(e.target.value)}
                placeholder='Staff Key'
                required
              />

              <button
                type='button'
                onClick={() => setShowPw(!showPw)}
                className='absolute right-4 top-1/2 -translate-y-[45%] cursor-pointer border-0 bg-transparent text-[var(--text-muted)]'>
                {showPw ?
                  <EyeOff size={18} />
                : <Eye size={18} />}
              </button>
            </div>

            <button
              disabled={busy || !selected || !passKey}
              className='btn btn-primary h-10 mt-6'>
              {busy ? 'Verifying...' : 'Check-in'}
            </button>
          </>
        : <>
            <p className='text-center text-xs text-muted px-2'>
              No active worker profiles are available for this branch. Ask an
              admin to add or enable a worker.
            </p>

            <button
              onClick={() => {
                useSessionStore.getState().clearSession();
                router.replace('/staff/select-branch');
              }}
              disabled={workers.length !== 0}
              className='btn btn-primary h-10 mt-6'>
              Close
            </button>
          </>
        }
      </form>
    </main>
  );
}
