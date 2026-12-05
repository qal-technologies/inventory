'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { UserPlus, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { useSessionStore } from '@/store/sessionStore';
import { siteConfig } from '@/lib/site-config';
import { mockAddUser, mockSaveWorkers, mockWorkers } from '@/lib/services/mock-store';
import { useBranches } from '@/lib/hooks/useBranches';
import canAccessPage from '@/lib/auth/access';

type accessType =
  | 'staff-all'
  | 'staff-view'
  | 'admin-all'
  | 'admin-inventory'
  | 'admin-stats'
  | 'admin-sales';

const accessDescription = {
  'staff-all': 'User can view products, add to cart and verify payment.',
  'staff-view': 'User can only view products and pricing.',
  'admin-all':
    'Admin can access all stats, add & view inventory, view & access all sales, create branches & edit branch data. They also can create access.',
  'admin-inventory': 'Admin can only view, add & edit inventory.',
  'admin-stats': 'Admin can only view the profit stats.',
  'admin-sales': 'Admin can only view sales.',
};

export default function CreatePage() {
  //first check login status and make sure the user logged is an admin:

  const { user, _hasHydrated } = useSessionStore();
  const router = useRouter();

  const defaultForm = {
    name: '',
    email: '',
    password: '',
    admin: true,
    branchId: '',
  };
  const [form, setForm] = useState(defaultForm);
  const [access, setAccess] = useState<accessType>('admin-all');

  const [forWorker, setForWorker] = useState(false);
  const [worker, setWorker] = useState({ name: '', passKey: '' });

  const [showPw, setShowPw] = useState(false);
  const fullAccess =
    user?.role === 'developer' ||
    (user?.role === 'admin' && user.access === 'admin-all');

  const { data: branches } = useBranches(fullAccess);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!forWorker) {
      if (!form.name || !form.email || !form.password) {
        return toast.error('Fill in all fields');
      }
      if (!form.admin && !form.branchId)
        return toast.error('Choose the staff member’s assigned branch');
      if (form.password.length < 6) {
        return toast.error('Password must be at least 6 characters');
      }
    } else if (forWorker) {
      if (!worker.name || !worker.passKey) {
        return toast.error('Fill in all fields');
      }
      if (!form.branchId)
        return toast.error('Choose the staff member’s assigned branch');
      if (worker.passKey.length < 6) {
        return toast.error('Passkey must be at least 6 characters');
      }
    }
    setLoading(true);
    try {
      if (siteConfig.useMock && !forWorker) {
        mockAddUser({
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          password: form.password,
          role: form.admin ? 'admin' : 'staff',
          access,
          branchId: form.admin ? undefined : form.branchId,
        });
        toast.success(
          `${form.admin ? 'Admin' : 'Staff'} demo account created for this tab`,
        );
        router.replace('/');
        return;
      } else if (siteConfig.useMock && forWorker) {
        mockSaveWorkers(form.branchId, [...mockWorkers(form.branchId), { name: worker.name, active: true, passKey: worker.passKey }]);
        toast.success('Worker added to branch');
        router.replace('/admin/users');
        return;
      }

      if (!access) {
        if (form.admin) {
          setAccess('admin-all');
        } else {
          setAccess('staff-all');
        }
      }
      const bodyToSend =
        siteConfig.branding.hasWorkers && forWorker ?
          { ...worker, forWorker: true, branchId: form.branchId }
        : { ...form, access: access };

      // 1. Create account via seed-admin API
      const res = await fetch('/api/auth/seed-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...bodyToSend }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(
          data.error || 'Failed to write admin record in Firestore',
        );
      }

      if (forWorker) {
        toast.success('Worker added to branch');
        router.replace('/admin/users');
      } else {
        toast.success(`${form.admin ? 'Admin' : 'Staff'} account created! 🚀`);
        router.replace('/');
      }
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || 'Seeding failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      if (
        !user?.email ||
        !siteConfig.canCreate ||
        (user.role !== 'developer' &&
          (user.role !== 'admin' || user.access !== 'admin-all'))
      )
        router.replace('/');
    }, 600);

    return () => clearTimeout(timer);
  }, [user, siteConfig.canCreate, _hasHydrated]);

  useEffect(() => {
    if (forWorker && siteConfig.branding.hasWorkers) {
      setForm({ ...defaultForm, admin: false });
      setShowPw(false);
    }
  }, [siteConfig.branding.hasWorkers, forWorker]);

  if (!siteConfig.canCreate || !canAccessPage(user, '/admin/create'))
    return null;

  const btnDisabled =
    !forWorker ?
      !form.name ||
      !form.email ||
      form.password.length < 8 ||
      (!form.admin && !form.branchId)
    : !worker.name || !worker.passKey;

  return (
    <motion.div
      className='auth-card mx-auto mt-5 max-w-[450px] justify-self-center pt-10'
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}>
      <div className='text-center'>
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.15, type: 'spring', stiffness: 200 }}
          className='mb-4 inline-flex h-14 w-14 items-center justify-center rounded-[var(--radius-lg)] bg-[linear-gradient(135deg,var(--pink-300),var(--pink-500))] shadow-[var(--shadow-pink)]'>
          <ShieldCheck
            size={28}
            color='#fff'
          />
        </motion.div>
        <h1 className='mb-0.5 text-[1.35rem]'>Create Access</h1>
        <p className='text-[var(--text-muted)] text-[0.85rem]'>
          Create an admin or staff into the authenticator
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className='mt-5 flex w-full flex-col place-items-center gap-1'>
        {!forWorker && (
          <>
            <div className='form-group'>
              <input
                placeholder='Add Name'
                className='input-base h-[45px] rounded-[18px] bg-[#fefefe05]'
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div className='form-group'>
              <input
                type='email'
                placeholder='Add Email'
                className='input-base h-[45px] rounded-[18px] bg-[#fefefe05]'
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                autoComplete='email'
              />
            </div>

            <div className='form-group'>
              <div className='relative'>
                <input
                  type={showPw ? 'text' : 'password'}
                  placeholder='Add Password - Min 8 chars'
                  className='input-base h-[45px] rounded-[18px] bg-[#fefefe05] pr-11'
                  value={form.password}
                  onChange={(e) =>
                    setForm({ ...form, password: e.target.value })
                  }
                />
                <button
                  type='button'
                  onClick={() => setShowPw(!showPw)}
                  className='absolute right-3.5 top-1/2 -translate-y-[45%] cursor-pointer border-0 bg-transparent text-[var(--text-muted)]'>
                  {showPw ?
                    <EyeOff size={18} />
                  : <Eye size={18} />}
                </button>
              </div>
            </div>
          </>
        )}

        {/* Role selector */}
        <div className='mt-[15px] flex w-full max-w-[80%] justify-self-center gap-2.5'>
          {(['admin', 'staff'] as const).map((role) => (
            <button
              key={role}
              type='button'
              className={`btn btn-sm flex-1 rounded-[18px] capitalize ${form.admin === (role === 'admin') ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setForm({ ...form, admin: role === 'admin' });
                setAccess(role === 'admin' ? 'admin-all' : 'staff-all');
                siteConfig.branding.hasWorkers && forWorker && role === 'admin';
                setForWorker(false);
              }}>
              {role}
            </button>
          ))}
        </div>

        {!form.admin && (
          <div className='mt-2 flex w-full max-w-[90%] flex-col justify-self-center gap-0.5'>
            <label className='px-2.5 text-sm'>Assigned branch *</label>
            <select
              className='input-base h-10 cursor-pointer rounded-[18px] mb-1'
              value={form.branchId}
              onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
              <option value=''>Choose a branch...</option>
              {branches?.map((branch) => (
                <option
                  key={branch.id}
                  disabled={branch.isActive === false}
                  value={branch.id}>
                  {branch.isActive === false ?
                    `${branch.name} (inactive)`
                  : branch.name}
                </option>
              ))}
            </select>
            {siteConfig.branding.hasWorkers && (
              <label className='mb-4 px-2 gap-1 flex items-center text-sm cursor-pointer'>
                <span>For Worker</span>
                <input
                  type='checkbox'
                  checked={forWorker}
                  onChange={(e) => setForWorker(e.target.checked)}
                />
              </label>
            )}
          </div>
        )}

        {/* Role access selector */}
        {!forWorker && (
          <div className='flex w-full max-w-[90%] flex-col justify-self-center gap-1.5'>
            <select
              value={access || ''}
              className='input-base'
              onChange={(e) => setAccess(e.target.value as accessType)}>
              {[
                'staff-all',
                'staff-view',
                'admin-all',
                'admin-inventory',
                'admin-stats',
                'admin-sales',
              ]
                .filter((a) =>
                  form.admin ? a.includes('admin') : a.includes('staff'),
                )
                .map((a) => (
                  <option
                    value={a}
                    className='capitalize'
                    key={a}>
                    {a.replace('-', ' ')}
                  </option>
                ))}
            </select>

            <span className='mb-3 text-center text-[11.5px] leading-[13.5px] text-[#515151d1]'>
              {accessDescription[access]}
            </span>
          </div>
        )}

        {forWorker && siteConfig.branding.hasWorkers && !form.admin && (
          <div className='w-full grid gap-0.5 px-3'>
            <input
              placeholder='Enter name'
              value={worker.name}
              className='input-base rounded-lg '
              onChange={(e) => setWorker({ ...worker, name: e.target.value })}
            />

            <div className='relative'>
              <input
                placeholder='Enter password'
                type={showPw ? 'text' : 'password'}
                value={worker.passKey}
                className='input-base rounded-lg '
                onChange={(e) =>
                  setWorker({ ...worker, passKey: e.target.value })
                }
              />

              <button
                type='button'
                onClick={() => setShowPw(!showPw)}
                className='absolute right-3.5 top-1/2 -translate-y-[45%] cursor-pointer border-0 bg-transparent text-[var(--text-muted)]'>
                {showPw ?
                  <EyeOff size={18} />
                : <Eye size={18} />}
              </button>
            </div>
          </div>
        )}
        <motion.button
          type='submit'
          className='btn btn-primary mt-[15px] w-[80%]'
          disabled={btnDisabled || loading}
          whileTap={{ scale: 0.97 }}>
          {loading ?
            <span className='spinner' />
          : <>
              <UserPlus size={18} /> Create{' '}
              {form?.admin ?
                'Admin'
              : forWorker && siteConfig.branding.hasWorkers ?
                'Worker'
              : 'Staff'}
            </>
          }
        </motion.button>
      </form>
    </motion.div>
  );
}

export { accessDescription, type accessType };
