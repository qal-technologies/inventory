'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '@/lib/firebase/client';
import { useSessionStore } from '@/store/sessionStore';
import { motion } from 'framer-motion';
import { LogIn, Eye, EyeOff, Sparkles, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { toastError } from '@/lib/error-handler';
import { siteConfig } from '@/lib/site-config';
import {
  mockAuthenticate,
  mockBranches,
  markMockSession,
} from '@/lib/services/mock-store';

export default function LoginPage() {
  const router = useRouter();
  const setUser = useSessionStore((s) => s.setUser);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return toast.error('Fill in all fields');
    setLoading(true);
    try {
      if (siteConfig.useMock) {
        const mockUser = mockAuthenticate(email, password);
        if (!mockUser)
          throw new Error(
            'Demo sign-in failed. Use admin@demo.local, staff@demo.local, or developer@demo.local with password demo.',
          );
        markMockSession(mockUser.uid);
        setUser({
          uid: mockUser.uid,
          role: mockUser.role,
          name: mockUser.name,
          email: mockUser.email,
          access: mockUser.access as never,
          branchId: mockUser.branchId,
        });
        useSessionStore.getState().setBranch(null, null);
        const linkedBranch =
          mockUser.branchId ?
            mockBranches().find(
              (branch) =>
                branch.id === mockUser.branchId && branch.isActive !== false,
            )
          : null;
        if (linkedBranch)
          useSessionStore
            .getState()
            .setBranch(linkedBranch.id, linkedBranch.name);
        router.push(
          mockUser.role === 'admin' || mockUser.role === 'developer' ?
            '/admin/home'
          : linkedBranch ? '/staff/home'
          : '/staff/select-branch',
        );
        toast.success(`Welcome, ${mockUser.name}!`);
        return;
      }
      if ((siteConfig.Db2Use || 1) >= 2) {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Login failed');
        setUser({
          uid: data.uid,
          role: data.role,
          name: data.name,
          email: data.email || email,
          access: data.access as never,
          branchId: data.branchId || undefined,
        });
        useSessionStore.getState().setBranch(null, null);
        let branchReady = false;
        if (data.role === 'staff' && data.branchId) {
          try {
            const branchResponse = await fetch('/api/auth/branch-key', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ branchId: data.branchId }),
            });
            if (branchResponse.ok) {
              const assigned = await branchResponse.json();
              useSessionStore
                .getState()
                .setBranch(data.branchId, assigned.branchName);
              branchReady = true;
            }
          } catch {
            /* Fall back to the explicit branch selector. */
          }
        }
        router.push(
          data.role === 'admin' || data.role === 'developer' ? '/admin/home'
          : branchReady ? '/staff/home'
          : '/staff/select-branch',
        );
        toast.success(`Welcome, ${data.name}!`);
        return;
      }
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Login failed');
      }
      const data = await res.json();
      setUser({
        uid: cred.user.uid,
        role: data.role,
        name: data.name,
        email,
        access: data.access as never,
        branchId: data.branchId || undefined,
      });
      useSessionStore.getState().setBranch(null, null);

      if (data.role === 'admin') {
        router.push('/admin/home');
      } else {
        let branchReady = false;
        if (data.role === 'staff' && data.branchId) {
          try {
            const branchResponse = await fetch('/api/auth/branch-key', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ branchId: data.branchId }),
            });
            if (branchResponse.ok) {
              const assigned = await branchResponse.json();
              useSessionStore
                .getState()
                .setBranch(data.branchId, assigned.branchName);
              branchReady = true;
            }
          } catch {
            /* Fall back to the explicit branch selector. */
          }
        }
        router.push(branchReady ? '/staff/home' : '/staff/select-branch');
      }
      toast.success(`Welcome, ${data.name}!`);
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
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}>
        <div className='mb-8 text-center'>
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.15, type: 'spring', stiffness: 200 }}
            className='mb-4 inline-flex h-14 w-14 items-center justify-center rounded-[var(--radius-lg)] bg-gradient-to-br from-[var(--pink-300)] to-[var(--pink-500)] shadow-[var(--shadow-pink)]'>
            <Sparkles
              size={28}
              color='#fff'
            />
          </motion.div>
          <h1 className='mb-1 text-2xl'>{siteConfig.branding.name}</h1>
          <p className='text-sm text-[var(--text-muted)]'>
            Sign in to your business
          </p>
        </div>

        <form
          onSubmit={handleLogin}
          className='flex flex-col gap-4'>
          <div className='form-group gap-1'>
            <label className='form-label px-1'>Email</label>
            <input
              type='email'
              className='input-base rounded-lg'
              placeholder='you@example.com'
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete='email'
            />
          </div>
          <div className='form-group gap-1'>
            <label className='form-label px-1'>Password</label>
            <div className='relative'>
              <input
                type={showPw ? 'text' : 'password'}
                placeholder='••••••••'
                className='input-base pr-11 rounded-lg'
                value={password}
                onChange={(e) => setPassword(e.target.value)}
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
          </div>
          <motion.button
            type='submit'
            className='btn btn-primary mt-5 self-center w-fit px-12 h-10'
            disabled={!email || !password || loading}
            whileTap={{ scale: 0.97 }}>
            {loading ?
              <span className='spinner' />
            : <>
                Sign In <ChevronRight size={18} />
              </>
            }
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
}
