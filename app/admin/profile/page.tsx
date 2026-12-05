'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSessionStore } from '@/store/sessionStore';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { auth } from '@/lib/firebase/client';
import { signOut } from 'firebase/auth';
import { motion, AnimatePresence } from 'framer-motion';
import {
  User,
  LogOut,
  Shield,
  Mail,
  Building,
  Plus,
  Pencil,
  Trash2,
  Bell,
  MapPin,
  Users,
  ArrowRightLeft,
  X,
  Lock,
  Users2,
  Settings,
  Settings2,
  Store,
  ChevronRight,
  PenIcon,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { toastError } from '@/lib/error-handler';
import { fetchBranches } from '@/lib/services/branches';
import { mockSaveBranch, mockDeleteBranch } from '@/lib/services/mock-store';
import { clearMockSession } from '@/lib/services/mock-store';
import { siteConfig } from '@/lib/site-config';
import canAccessPage from '@/lib/auth/access';

type Branch = {
  id: string;
  name: string;
  address: string;
  paymentAccount: string;
  paymentBank: string;
  paymentAccountName: string;
  isActive?: boolean;
};

export default function AdminProfilePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, branchId, setBranch } = useSessionStore();
  const [activeTab, setActiveTab] = useState<'profile' | 'branches' | 'more'>(
    'profile',
  );

  const [dbClickCount, setDbClickCount] = useState(0);

  // Branch CRUD State
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [branchForm, setBranchForm] = useState({
    name: '',
    address: '',
    paymentBank: '',
    paymentAccountName: '',
    paymentAccount: '',
    key: '',
  });

  // Query branches
  const { data: branches, isLoading: branchesLoading } = useQuery<Branch[]>({
    queryKey: ['branches'],
    queryFn: fetchBranches,
  });

  // Add Branch Mutation
  const addBranchMut = useMutation({
    mutationFn: async (data: typeof branchForm) => {
      if (siteConfig.useMock) return mockSaveBranch(data);
      const res = await fetch('/api/branches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error('Failed to create branch');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      toast.success('Branch created successfully!');
      setShowAddForm(false);
      setBranchForm({
        name: '',
        address: '',
        paymentBank: '',
        paymentAccountName: '',
        paymentAccount: '',
        key: '',
      });
    },
    onError: (err) => toastError(err),
  });

  // Edit Branch Mutation
  const editBranchMut = useMutation({
    mutationFn: async (branch: Branch & { key?: string }) => {
      if (siteConfig.useMock) return mockSaveBranch(branch);
      const res = await fetch(`/api/branches/${branch.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(branch),
      });
      if (!res.ok) throw new Error('Failed to update branch');
      return res.json();
    },
    onSuccess: (data) => {
      // If branch was renamed, we might want to update the store if it's the current one
      // But since we use branchId now, renaming the branch name shouldn't break the filter.
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      // Re-fetch sales so dashboard/history reflect updated branchName on existing records
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
      toast.success('Branch details updated! 🎉');
      setEditingBranch(null);
    },
    onError: (err) => toastError(err),
  });

  // Delete Branch Mutation
  const deleteBranchMut = useMutation({
    mutationFn: async (id: string) => {
      if (siteConfig.useMock) return mockDeleteBranch(id);
      const res = await fetch(`/api/branches/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete branch');
      return res.json();
    },
    onSuccess: (data, deletedId) => {
      // If the deleted branch was the active filter, clear it
      if (deletedId === branchId) {
        setBranch(null, null);
      }
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
      const productCount = data?.deletedProducts ?? 0;
      const salesCount = data?.deletedSales ?? 0;
      toast.success(
        `Branch deleted along with ${productCount} product(s) and ${salesCount} sale record(s)`,
      );
    },
    onError: (err) => toastError(err),
  });

  const handleLogout = async () => {
    const confirmIt = confirm('Are you sure you want to logout?');

    if (confirmIt) {
      try {
        if (!siteConfig.useMock) {
          await signOut(auth);
          await fetch('/api/auth/logout', { method: 'POST' });
        }
        router.replace('/login');
        toast.success('Logged out');
      } catch (err) {
        router.replace('/login');
        toastError(err, 'Logout failed');
      } finally {
        clearMockSession();
        useSessionStore.getState().clearSession();
      }
    }
  };

  const handleCreateBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchForm.name || !branchForm.key) {
      return toast.error('Branch Name and Key are required');
    }
    addBranchMut.mutate(branchForm);
  };

  const handleUpdateBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranch || !editingBranch.name) {
      return toast.error('Branch Name is required');
    }
    editBranchMut.mutate(editingBranch);
  };

  useEffect(() => {
    if (!siteConfig.canCreate) setActiveTab('profile');
  }, [siteConfig.canCreate]);

  if (!canAccessPage(user, '/admin/profile')) return null;

  const fullAccess =
    user?.role === 'developer' ||
    (user?.role === 'admin' && user.access === 'admin-all');

  //easter-egg
  useEffect(() => {
    if (dbClickCount === 10) window.open(siteConfig.branding.developer.url);
  }, [dbClickCount, router]);

  return (
    <div style={{ maxWidth: 800, margin: '0 auto', paddingBottom: 80 }}>
      <div
        className={
          'flex gap-2 mb-8 items-center justify-between relative sm:justify-center sm:gap-10'
        }>
        {/* Tabs list */}
        <motion.div className='tabs transition-all w-fit'>
          <button
            disabled={activeTab === 'profile'}
            className={`tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => setActiveTab('profile')}>
            Profile
          </button>
          <button
            disabled={activeTab === 'branches'}
            className={`tab-btn ${activeTab === 'branches' ? 'active' : ''}`}
            onClick={() => setActiveTab('branches')}>
            <Store />
          </button>
          {siteConfig.canCreate && fullAccess && (
            <button
              disabled={activeTab === 'more' || !fullAccess}
              className={`tab-btn ${activeTab === 'more' ? 'active' : ''}`}
              onClick={() => setActiveTab('more')}>
              <Settings />
            </button>
          )}
        </motion.div>

        {/* Create Branch Trigger */}
        {activeTab === 'branches' && (
          <div className='flex'>
            <motion.button
              title={'Create new Branch'}
              key='branch-creation-button'
              initial={{ opacity: 0.5, scale: 0.1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.1, scale: 0.1 }}
              className='btn btn-primary h-9 w-9 sm:w-auto sm:px-3 sm:gap-1'
              onClick={() => setShowAddForm(!showAddForm)}>
              <Plus size={16} />{' '}
              <span className='hidden sm:inline-block'>Create</span>
            </motion.button>
          </div>
        )}
      </div>

      <AnimatePresence mode='wait'>
        {activeTab === 'profile' ?
          <motion.div
            key='profile-tab'
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className='glass place-self-center relative'
            style={{
              padding: 20,
              maxWidth: 480,
              borderRadius: '30px',
              width: '100%',
              position: 'relative',
            }}>
            {/* User Info card */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                marginBottom: 24,
              }}>
              <div
                onDoubleClick={() => setDbClickCount(dbClickCount + 1)}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 'var(--radius-full)',
                  background:
                    'linear-gradient(135deg, var(--pink-300), var(--pink-500))',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: 'var(--shadow-pink)',
                }}>
                <User
                  size={28}
                  color='#fff'
                />
              </div>
              <div>
                <p style={{ fontWeight: 700, fontSize: '1.125rem' }}>
                  {user?.name || 'Admin User'}
                </p>
                <span className='badge badge-pink uppercase'>
                  <Shield size={12} /> {user?.role || 'admin'}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className='form-group'>
                <label className='form-label'>
                  <Mail
                    size={14}
                    style={{
                      display: 'inline',
                      verticalAlign: 'middle',
                      marginRight: 4,
                    }}
                  />
                  Email
                </label>
                <input
                  className='input-base'
                  value={user?.email || ''}
                  disabled
                  contentEditable={false}
                />
              </div>

              <div className='form-group'>
                <label className='form-label'>Name</label>
                <input
                  className='input-base'
                  value={user?.name || ''}
                  disabled
                  contentEditable={false}
                />
              </div>
            </div>

            <motion.button
              className='btn btn-danger w-full max-w-45 justify-self-center flex items-center h-10 mt-8'
              onClick={handleLogout}
              whileTap={{ scale: 0.97 }}>
              <LogOut size={18} /> Log Out
            </motion.button>

            {siteConfig.webPush && !siteConfig.useMock && (
              <button
                type='button'
                className='btn btn-ghost mx-auto mt-3 h-9 px-3 text-sm'
                onClick={() => {
                  if (typeof window !== 'undefined')
                    window.dispatchEvent(new Event('inventory:enable-push'));
                }}>
                Enable Alerts
              </button>
            )}

            <div className='w-full text-center flex justify-center mt-2'>
              <a
                className='w-fit text-sm text-muted underline text-muted hover:text-primary hover:font-bold'
                href='/staff/home'>
                Visit Staff Page
              </a>
            </div>
          </motion.div>
        : activeTab === 'branches' ?
          <motion.div
            key='branches-tab'
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* Add Branch Form */}
            {(showAddForm || editingBranch) && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className='bg-black/1 backdrop-blur-md fixed w-screen h-screen p-2 items-center justify-center z-999 flex'
                style={{
                  width: '100vw',
                  height: '100vh',
                  position: 'fixed',
                  top: 0,
                  right: 0,
                  bottom: 0,
                  left: 0,
                  padding: '10px',
                  zIndex: 999,
                  alignItems: 'center',
                  justifyContent: 'center',
                  placeItems: 'center',
                  display: 'flex',
                  background: 'rgba(10, 10, 10, 0.1)',
                  backdropFilter: 'blur(3px)',
                }}>
                {showAddForm && (
                  <motion.form
                    onSubmit={handleCreateBranch}
                    className='glass grid rounded-xl bg-white relative z-90 p-5 pb-4 overflow-hidden'
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}>
                    <h3 style={{ marginBottom: 16 }}>Add New Branch</h3>
                    <button
                      onClick={() => setShowAddForm(false)}
                      className='flex items-center absolute right-2 top-5 w-8 h-8 rounded-full bg-[var(--bg-surface)] border border-[var(--border)] cursor-pointer '
                      style={{
                        width: '30px',
                        height: '30px',
                        padding: '5px',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        border: '1px solid var(--border)',
                        background: 'var(--bg-surface)',
                        position: 'absolute',
                        top: 12,
                        right: 12,
                        cursor: 'pointer',
                      }}>
                      <X />
                    </button>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 5,
                        marginBottom: 20,
                      }}
                      className='form-grid-2'>
                      <div className='form-group'>
                        <label className='form-label'>Branch Name *</label>
                        <input
                          className='input-base sm'
                          placeholder='e.g. Lagos City'
                          value={branchForm.name}
                          onChange={(e) =>
                            setBranchForm({
                              ...branchForm,
                              name: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className='form-group'>
                        <label className='form-label'>Address</label>
                        <input
                          className='input-base sm'
                          placeholder='Branch address'
                          value={branchForm.address}
                          onChange={(e) =>
                            setBranchForm({
                              ...branchForm,
                              address: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr 1fr',
                        gap: 10,
                        marginBottom: 12,
                      }}>
                      <div className='form-group'>
                        <label className='form-label'>Bank Name</label>
                        <input
                          className='input-base sm'
                          placeholder='e.g. Opay'
                          value={branchForm.paymentBank}
                          onChange={(e) =>
                            setBranchForm({
                              ...branchForm,
                              paymentBank: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className='form-group'>
                        <label className='form-label'>Account Name</label>
                        <input
                          className='input-base sm'
                          placeholder='Acc. name'
                          value={branchForm.paymentAccountName}
                          onChange={(e) =>
                            setBranchForm({
                              ...branchForm,
                              paymentAccountName: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className='form-group'>
                        <label className='form-label'>Account Number</label>
                        <input
                          className='input-base sm'
                          placeholder='10-digit'
                          maxLength={10}
                          type='number'
                          value={branchForm.paymentAccount}
                          onChange={(e) =>
                            setBranchForm({
                              ...branchForm,
                              paymentAccount: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div
                      className='form-group'
                      style={{ marginBottom: 16 }}>
                      <label className='form-label'>Branch Key *</label>
                      <input
                        className='input-base sm'
                        placeholder='Enter branch login passcode'
                        value={branchForm.key}
                        onChange={(e) =>
                          setBranchForm({
                            ...branchForm,
                            key: e.target.value,
                          })
                        }
                      />
                    </div>

                    <button
                      type='submit'
                      className='btn btn-primary max-w-fit h-10 px-20 mt-3 justify-self-center hover:px-25'
                      style={{ width: '100%' }}>
                      Create
                    </button>
                  </motion.form>
                )}

                {/* Edit Branch Modal / Box */}
                {editingBranch && (
                  <motion.form
                    onSubmit={handleUpdateBranch}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    className='glass grid rounded-xl bg-white relative z-90 p-5 pb-4 overflow-hidden'>
                    <h3 style={{ marginBottom: 16 }}>Edit Branch</h3>

                    <div className='form-grid-2 mb-5 gap-2 grid grid-cols-2'>
                      <div className='form-group gap-1'>
                        <label className='form-label px-1'>Branch Name *</label>
                        <input
                          className='input-base sm rounded-lg'
                          value={editingBranch.name}
                          onChange={(e) =>
                            setEditingBranch({
                              ...editingBranch,
                              name: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className='form-group gap-1'>
                        <label className='form-label px-1'>Address</label>
                        <input
                          className='input-base sm rounded-lg'
                          value={editingBranch.address}
                          onChange={(e) =>
                            setEditingBranch({
                              ...editingBranch,
                              address: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className='grid grid-cols-3 gap-2 mb-3'>
                      <div className='form-group gap-1'>
                        <label className='form-label px-1'>Bank Name</label>
                        <input
                          className='input-base sm rounded-lg'
                          value={editingBranch.paymentBank}
                          onChange={(e) =>
                            setEditingBranch({
                              ...editingBranch,
                              paymentBank: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className='form-group gap-1'>
                        <label className='form-label px-1'>Account Name</label>
                        <input
                          className='input-base sm rounded-lg'
                          value={editingBranch.paymentAccountName}
                          onChange={(e) =>
                            setEditingBranch({
                              ...editingBranch,
                              paymentAccountName: e.target.value,
                            })
                          }
                        />
                      </div>
                      <div className='form-group gap-1'>
                        <label className='form-label px-1'>
                          Account Number
                        </label>
                        <input
                          className='input-base sm rounded-lg'
                          type='number'
                          value={editingBranch.paymentAccount}
                          onChange={(e) =>
                            setEditingBranch({
                              ...editingBranch,
                              paymentAccount: e.target.value,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className='form-group mb-1 gap-1'>
                      <label className='form-label px-1'>
                        Login Key (leave blank to keep unchanged)
                      </label>
                      <input
                        className='input-base sm rounded-lg'
                        placeholder='Enter new login passcode'
                        onChange={(e) =>
                          setEditingBranch({
                            ...editingBranch,
                            key: e.target.value,
                          } as any)
                        }
                      />
                    </div>

                    <label className='mb-4 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]'>
                      <input
                        type='checkbox'
                        className='accent-bg-brand-secondary'
                        checked={editingBranch.isActive !== false}
                        onChange={(e) =>
                          setEditingBranch({
                            ...editingBranch,
                            isActive: e.target.checked,
                          })
                        }
                      />
                      Branch enabled
                    </label>

                    <div className='flex gap-3 flex-row-reverse w-full max-w-md justify-self-center mt-3'>
                      <button
                        type='button'
                        className='btn btn-secondary h-10 flex-1'
                        onClick={() => setEditingBranch(null)}>
                        Cancel
                      </button>
                      <button
                        type='submit'
                        className='btn btn-primary h-10 flex-2'>
                        Save
                      </button>
                    </div>
                  </motion.form>
                )}
              </motion.div>
            )}

            {/* Branches List */}
            <div
              className='glass'
              style={{ padding: 0, overflow: 'auto' }}>
              <table className='inv-table'>
                <thead>
                  <tr>
                    <th>Branch</th>
                    <th>Location</th>
                    <th>Payment</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {branchesLoading ?
                    <tr>
                      <td
                        colSpan={4}
                        style={{ textAlign: 'center', padding: 20 }}>
                        Loading branches...
                      </td>
                    </tr>
                  : branches?.length === 0 ?
                    <tr>
                      <td
                        colSpan={4}
                        style={{
                          textAlign: 'center',
                          padding: 20,
                          color: 'var(--text-muted)',
                        }}>
                        No branches created yet.
                      </td>
                    </tr>
                  : branches?.map((b) => (
                      <tr
                        key={b.id}
                        onDoubleClick={() => setEditingBranch(b)}>
                        <td style={{ fontWeight: 600 }}>
                          <div className='capitalize flex items-center gap-1.5'>
                            <Building
                              size={16}
                              color='var(--accent-deep)'
                            />
                            {b.name}{' '}
                            <span className='text-xs text-muted ml-1'>
                              {b.isActive === false ? '(Inactive)' : ''}
                            </span>
                          </div>
                        </td>
                        <td>
                          {b.address ?
                            <span
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                fontSize: '0.8rem',
                              }}>
                              <MapPin
                                size={12}
                                color='var(--text-muted)'
                              />
                              {b.address}
                            </span>
                          : <span
                              style={{
                                color: 'var(--text-light)',
                                fontSize: '0.8rem',
                              }}>
                              No location
                            </span>
                          }
                        </td>
                        <td>
                          {b.paymentAccount ?
                            <div
                              style={{ fontSize: '0.75rem', lineHeight: 1.3 }}>
                              <p style={{ fontWeight: 600 }}>{b.paymentBank}</p>
                              <p style={{ color: 'var(--text-muted)' }}>
                                {b.paymentAccount} ({b.paymentAccountName})
                              </p>
                            </div>
                          : <span
                              style={{
                                color: 'var(--text-light)',
                                fontSize: '0.8rem',
                              }}>
                              Not set
                            </span>
                          }
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              className='btn btn-ghost btn-sm'
                              style={{ padding: 6 }}
                              onClick={() => setEditingBranch(b)}>
                              <Pencil size={14} />
                            </button>
                            <button
                              className='btn btn-ghost btn-sm'
                              style={{ padding: 6, color: 'var(--danger)' }}
                              onClick={() => {
                                const productWarning = `⚠️ Delete "${b.name}" branch?\n\nThis will PERMANENTLY delete the branch AND all products linked to it.\n\nThis action cannot be undone.`;
                                if (confirm(productWarning)) {
                                  deleteBranchMut.mutate(b.id);
                                }
                              }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  }
                </tbody>
              </table>
            </div>
          </motion.div>
        : fullAccess &&
          siteConfig.canCreate &&
          activeTab === 'more' && (
            <motion.div
              key='branches-tab'
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className='flex flex-col gap-0.5 p-1'
              exit={{ opacity: 0 }}>
              {[
                {
                  title: 'Create Access',
                  href: '/admin/create',
                  icon: Lock,
                  locked: !siteConfig.canCreate,
                },
                {
                  title: 'Edit Access',
                  href: '/admin/users',
                  icon: PenIcon,
                  locked: !siteConfig.canCreate,
                },
                {
                  title: 'Workers',
                  href: '/admin/worker',
                  icon: Users2,
                  locked:
                    !siteConfig.branding.hasWorkers || !siteConfig.canCreate,
                },
                {
                  title: 'Migration',
                  href: '/admin/migrate',
                  icon: ArrowRightLeft,
                  locked:
                    process.env.NODE_ENV === 'production' ||
                    !siteConfig.allowMigration ||
                    user?.role !== 'developer',
                },
                {
                  title: 'Cleanup',
                  href: '/admin/cleanup',
                  icon: Trash2,
                  locked: !siteConfig.monthlyCleanup?.active,
                },
              ]
                .filter((tab) => !tab.locked)
                .map((tab) => {
                  return (
                    <a
                      key={tab.href + tab.title}
                      className='glass flex w-full items-center justify-between gap-2 p-2 font-medium'
                      href={tab.href}
                      target='_self'>
                      <div className='flex gap-2 items-center relative font-medium'>
                        <tab.icon className='w-8 h-8 p-1.5 bg-[var(--pink-50)] rounded-md' />
                        <span>{tab.title}</span>
                      </div>
                      <ChevronRight size={16} />
                    </a>
                  );
                })}
            </motion.div>
          )
        }
      </AnimatePresence>
    </div>
  );
}
