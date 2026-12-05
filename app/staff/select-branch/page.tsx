'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useBranches } from '@/lib/hooks/useBranches';
import { useSessionStore } from '@/store/sessionStore';
import { motion } from 'framer-motion';
import { MapPin, Key, Building2, ChevronLeft, Unlock } from 'lucide-react';
import { toastError } from '@/lib/error-handler';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { siteConfig } from '@/lib/site-config';
import { mockBranches, mockUserById } from '@/lib/services/mock-store';

export default function SelectBranchPage() {
  const router = useRouter();
  const { data: branches, isLoading } = useBranches();
  const { setBranch, branchId } = useSessionStore();
  const [selectedId, setSelectedId] = useState('');
  const [key, setKey] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return toast.error('Select a branch');
    if (!key && !siteConfig.useMock) return toast.error('Enter branch key');
    setLoading(true);
    try {
      if (siteConfig.useMock) {
        const activeUser = useSessionStore.getState().user;
        const mockUser = activeUser ? mockUserById(activeUser.uid) : null;
        if (
          mockUser?.role === 'staff' &&
          mockUser.branchId &&
          mockBranches().some((branch) => branch.id === mockUser.branchId) &&
          mockUser.branchId !== selectedId
        )
          throw new Error('This account is assigned to a different branch');

        const branchName = branches?.find((b) => b.id === selectedId)?.name;

        if (!branchName) throw new Error('Branch not found');

        if (branches?.find((b) => b.id === selectedId)?.isActive === false)
          throw new Error('This branch is disabled');

        setBranch(selectedId, branchName);

        if (siteConfig.webPush && !siteConfig.useMock && typeof window !== 'undefined') {
          window.dispatchEvent(new Event('inventory:enable-push'));
        }

        siteConfig.branding.hasWorkers ?
          router.push('/staff/worker')
        : router.push('/staff/home');

        toast.success(`Connected to ${branchName}`);
        return;
      }
      const res = await fetch('/api/auth/branch-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branchId: selectedId, key }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Invalid key');
      }
      const data = await res.json();
      setBranch(selectedId, data.branchName);
      router.push(
        siteConfig.branding.hasWorkers ? '/staff/worker' : '/staff/home',
      );
      toast.success(`Connected to ${data.branchName}`);
    } catch (err: unknown) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='auth-container'>
      <motion.div
        className='auth-card pb-6'
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}>
        <div className='relative mb-7 text-center'>
          {branchId && (
            <Link
              href='/staff/home'
              className='absolute left-0 top-0 flex items-center gap-1 text-sm font-bold text-[var(--text-muted)]'>
              <ChevronLeft size={16} />
              Back
            </Link>
          )}
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.1, type: 'spring', stiffness: 200 }}
            className='mb-4 inline-flex h-14 w-14 items-center justify-center rounded-[var(--radius-lg)] bg-gradient-to-br from-[var(--pink-300)] to-[var(--pink-500)] shadow-[var(--shadow-pink)]'>
            <Building2
              size={28}
              color='#fff'
            />
          </motion.div>
          <h2>Select Branch</h2>
          <p className='mt-0.5 text-sm text-[var(--text-muted)]'>
            Choose your branch and enter the access key
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className='flex flex-col gap-4'>
          <div className='form-group gap-1'>
            <label className='form-label px-1'>
              <MapPin
                size={14}
                className='mr-1 inline align-middle'
              />
              Branch
            </label>
            {isLoading ?
              <div className='skeleton h-[46px]' />
            : <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className='input-base cursor-pointer'>
                <option value=''>Select a branch...</option>
                {branches?.map((b) => (
                  <option
                    key={b.id}
                    value={b.id}
                    disabled={b.isActive === false}>
                    {b.isActive === false ? `${b.name} (disabled)` : b.name}
                  </option>
                ))}
              </select>
            }
          </div>

          <div className='form-group gap-1'>
            <label className='form-label px-1'>
              <Key
                size={14}
                className='mr-1 inline align-middle'
              />
              Branch Key
            </label>
            <input
              type='password'
              className='input-base'
              placeholder='Enter branch access key'
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>

          <motion.button
            type='submit'
            className='btn btn-primary mt-2 w-fit px-25 self-center h-10'
            disabled={loading || !key || !selectedId}
            whileTap={{ scale: 0.97 }}>
            {loading ?
              <span className='spinner' />
            : <>
                <Unlock size={18} /> Unlock
              </>
            }
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
}
