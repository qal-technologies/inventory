'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { siteConfig } from '@/lib/site-config';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    setToken(params.get('access_token') || '');
  }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < 8)
      return toast.error('Password must be at least 8 characters');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken: token, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Password reset failed');
      toast.success('Password updated. Sign in with your new password.');
      router.replace('/login');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className='auth-container'>
      <form
        onSubmit={submit}
        className='auth-card'
        style={{ display: 'grid', gap: 16 }}>
        <div>
          <h1>{token ? 'Set a new password' : 'No Token'}</h1>
          <h2 style={{ fontSize: '1rem', marginTop: 8 }}>
            {siteConfig.branding.name}
          </h2>

          {!token && (
            <p style={{ color: 'var(--danger)', fontSize: '0.7rem' }}>
              This reset link is missing or expired. Request a new one.
            </p>
          )}
        </div>
        {token && (
          <>
            <label className='form-group'>
              <span className='form-label'>New password</span>
              <input
                className='input-base'
                type='password'
                style={{ height: '45px' }}
                placeholder='Input new Password'
                autoComplete='new-password'
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button
              className='btn btn-primary'
              disabled={!token || busy}>
              {busy ? 'Updating…' : 'Update password'}
            </button>
          </>
        )}
      </form>
    </div>
  );
}
