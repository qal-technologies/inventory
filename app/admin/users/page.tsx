'use client';
import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSessionStore } from '@/store/sessionStore';
import { useBranches } from '@/lib/hooks/useBranches';
import { siteConfig } from '@/lib/site-config';
import { UserPlus, Save, Trash2, RefreshCw, Pen, Settings } from 'lucide-react';
import toast from 'react-hot-toast';
import Link from 'next/link';
import {
  mockUsers,
  mockUpdateUser,
  mockDeleteUser,
  mockWorkers,
} from '@/lib/services/mock-store';
import { useRouter } from 'next/navigation';

type Account = {
  uid: string;
  email: string;
  name: string;
  role: 'admin' | 'staff';
  access: string;
  branchId?: string | null;
  active: boolean;
  createdAt?: string;
};
const accessOptions = {
  admin: ['admin-all', 'admin-inventory', 'admin-stats', 'admin-sales'],
  staff: ['staff-all', 'staff-view'],
} as const;
export default function AdminUsersPage() {
  const { user } = useSessionStore();
  const client = useQueryClient();
  const { data: branches = [] } = useBranches();
  const full = user?.role === 'developer' || user?.access === 'admin-all';
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Account> & { password?: string }>(
    {},
  );

  const [extraUsers, setExtraUsers] = useState<Account[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [workerRows, setWorkerRows] = useState<
    Array<{ id: string; name: string; active: boolean; branchId: string, position:string, }>
  >([]);
  const [loadingMore, setLoadingMore] = useState(false);

  const router = useRouter();

  useEffect(() => {
    if (!siteConfig.canCreate) router.replace('/');
  }, [router]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-users'],
    queryFn: async () => {
      if (siteConfig.useMock)
        return { users: mockUsers(user?.uid) as Account[], nextCursor: null };
      const res = await fetch('/api/admin/users?limit=30', {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Unable to load accounts');
      return res.json() as Promise<{
        users: Account[];
        nextCursor: string | null;
      }>;
    },
    enabled: !!full,
    staleTime: 0,
  });

  const save = async () => {
    if (!editing) return;
    if (siteConfig.useMock) mockUpdateUser(editing, draft as never);
    else {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: editing, ...draft }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Update failed');
    }
    toast.success('Account updated');
    setEditing(null);
    setDraft({});
    await client.invalidateQueries({ queryKey: ['admin-users'] });
  };

  const remove = async (account: Account) => {
    if (
      !confirm(`Delete ${account.email}? This permanently removes the account.`)
    )
      return;
    if (siteConfig.useMock) mockDeleteUser(account.uid, user?.uid || '');
    else {
      const res = await fetch(
        `/api/admin/users?uid=${encodeURIComponent(account.uid)}`,
        { method: 'DELETE' },
      );
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Delete failed');
    }
    toast.success('Account deleted');
    await client.invalidateQueries({ queryKey: ['admin-users'] });
  };

  useEffect(() => {
    setExtraUsers([]);
    setNextCursor(data?.nextCursor || null);
  }, [data]);

  useEffect(() => {
    if (!full || !siteConfig.branding.hasWorkers) return;
    let live = true;
    (siteConfig.useMock
      ? Promise.resolve(branches.flatMap((branch) => mockWorkers(branch.id).map((worker) => ({ ...worker, branchId: branch.id, branchName: branch.name }))))
      : fetch('/api/workers?all=true').then(async (response) => {
          if (!response.ok) throw new Error('Could not load worker list');
          return response.json();
        }))
      .then((rows) => { if (live) setWorkerRows(rows); })
      .catch(() => {
        if (live) setWorkerRows([]);
      });
    return () => {
      live = false;
    };
  }, [full, branches]);

  const loadMore = async () => {
    if (!nextCursor || siteConfig.useMock) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/admin/users?limit=30&cursor=${encodeURIComponent(nextCursor)}`,
        { cache: 'no-store' },
      );
      const page = await res.json();
      if (!res.ok)
        throw new Error(page.error || 'Unable to load more accounts');
      setExtraUsers((rows) => [...rows, ...page.users]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load more');
    } finally {
      setLoadingMore(false);
    }
  };

  const accounts = [...(data?.users || []), ...extraUsers];

  if (!full || !siteConfig.canCreate)
    return (
      <section
        className='glass'
        style={{ padding: 24, textAlign: 'center' }}>
        <h2>Access management is restricted</h2>
        <p className='text-muted'>
          Only full admins can view or change accounts.
        </p>
      </section>
    );

  return (
    <main style={{ paddingBottom: 48 }}>
      <header className='flex justify-between items-center gap-3 flex-wrap mb-6'>
        <div>
          <h1>Accounts & Access</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
            Manage roles, branch assignments, sign-in details, and access.
          </p>
        </div>
        <div className='flex gap-3'>
          <button
            className='btn btn-ghost w-10 h-10'
            onClick={() =>
              client.invalidateQueries({ queryKey: ['admin-users'] })
            }>
            <RefreshCw size={16} />
          </button>
          <Link
            className='btn btn-primary h-[45px] px-4'
            href='/admin/create'>
            <UserPlus size={16} />
            Create
          </Link>
        </div>
      </header>
      {siteConfig.branding.hasWorkers && (
        <section className='glass mb-4 grid gap-3 p-2 pt-4'>
          <header className='flex items-center justify-between px-3'>
            <div>
              <h2>Workers</h2>
            </div>
            <Link
              href='/admin/worker'
              className='border-none'>
              <Settings className='w-4.5 h-4.5 text-brand-secondary' />
            </Link>
          </header>
          {workerRows.length ?
            <div className='grid gap-2 sm:grid-cols-2'>
              {workerRows.map((worker) => (
                <div
                  key={`${worker.branchId}:${worker.id}`}
                  className='flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2'>
                  <span className='min-w-0 flex-1'>
                    <b className='block break-words'>{worker.name}</b>
                    <small className='mt-0.5 block break-words text-muted'>
                      {worker?.position ?
                        `${worker.position} · `
                      : ''}
                      {
                        branches.find((branch) => branch.id === worker.branchId)
                          ?.name
                      }{' '}branch
                    </small>
                  </span>
                  <span
                    className={
                      worker.active ?
                        'badge badge-success text-xs'
                      : 'badge badge-danger text-xs'
                    }>
                    {worker.active ? 'Active' : 'Paused'}
                  </span>
                </div>
              ))}
            </div>
          : <p className='text-sm text-muted'>No workers yet.</p>}
        </section>
      )}
      {isLoading ?
        <div
          className='glass'
          style={{ padding: 24 }}>
          Loading accounts...
        </div>
      : error ?
        <div
          className='glass'
          style={{ padding: 24, color: 'var(--danger)' }}>
          Could not load accounts. Try refreshing.
        </div>
      : <div
          className='glass'
          style={{ overflowX: 'auto' }}>
          <table className='inv-table'>
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Access</th>
                <th>Branch</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => {
                const isEditing = editing === account.uid;
                const role = (draft.role || account.role) as 'admin' | 'staff';
                return (
                  <tr key={account.uid}>
                    <td>
                      <strong>{account.name}</strong>
                      <br />
                      <small>{account.email}</small>
                      {isEditing && (
                        <div
                          className='form-group'
                          style={{ marginTop: 8, gap: 2 }}>
                          <input
                            className='input-base'
                            aria-label='New email'
                            placeholder='Email'
                            style={{
                              height: '35px',
                              borderRadius: '16px',
                              minWidth: 'max-content',
                              padding: '6px',
                              paddingInline: '10px',
                            }}
                            value={draft.email ?? account.email}
                            onChange={(e) =>
                              setDraft({ ...draft, email: e.target.value })
                            }
                          />
                          <input
                            className='input-base'
                            aria-label='New name'
                            placeholder='Name'
                            style={{
                              height: '35px',
                              borderRadius: '16px',
                              minWidth: 'max-content',
                              padding: '6px',
                              paddingInline: '10px',
                            }}
                            value={draft.name ?? account.name}
                            onChange={(e) =>
                              setDraft({ ...draft, name: e.target.value })
                            }
                          />
                          <input
                            className='input-base'
                            type='password'
                            aria-label='New password'
                            placeholder='New password (optional, min 8)'
                            style={{
                              height: '35px',
                              borderRadius: '16px',
                              minWidth: 'max-content',
                              padding: '6px',
                              paddingInline: '10px',
                            }}
                            value={draft.password || ''}
                            onChange={(e) =>
                              setDraft({ ...draft, password: e.target.value })
                            }
                          />
                        </div>
                      )}
                    </td>
                    <td>
                      {isEditing ?
                        <select
                          className='input-base'
                          style={{
                            height: '35px',
                            borderRadius: '16px',
                            minWidth: 'max-content',
                            padding: '6px',
                          }}
                          value={role}
                          onChange={(e) => {
                            const next = e.target.value as 'admin' | 'staff';
                            setDraft({
                              ...draft,
                              role: next,
                              access:
                                next === 'admin' ? 'admin-all' : 'staff-all',
                              branchId:
                                next === 'staff' ?
                                  draft.branchId || account.branchId || ''
                                : '',
                            });
                          }}>
                          <option value='admin'>Admin</option>
                          <option value='staff'>Staff</option>
                        </select>
                      : account.role}
                    </td>
                    <td>
                      {isEditing ?
                        <select
                          className='input-base'
                          style={{
                            height: '35px',
                            borderRadius: '16px',
                            minWidth: 'max-content',
                            padding: '6px',
                          }}
                          value={draft.access || account.access}
                          onChange={(e) =>
                            setDraft({ ...draft, access: e.target.value })
                          }>
                          {accessOptions[role].map((a) => (
                            <option
                              key={a}
                              value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      : account.access}
                    </td>
                    <td>
                      {isEditing && role === 'staff' ?
                        <select
                          className='input-base'
                          style={{
                            height: '35px',
                            borderRadius: '16px',
                            minWidth: 'max-content',
                            padding: '6px',
                          }}
                          value={draft.branchId ?? account.branchId ?? ''}
                          onChange={(e) =>
                            setDraft({ ...draft, branchId: e.target.value })
                          }>
                          <option value=''>Choose branch</option>
                          {branches.map((b) => (
                            <option
                              key={b.id}
                              value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      : branches.find((b) => b.id === account.branchId)?.name ||
                        account.branchId ||
                        '—'
                      }
                    </td>
                    <td>
                      {isEditing ?
                        <select
                          className='input-base'
                          style={{
                            height: '35px',
                            borderRadius: '16px',
                            minWidth: 'max-content',
                            padding: '6px',
                          }}
                          value={String(draft.active ?? account.active)}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              active: e.target.value === 'true',
                            })
                          }>
                          <option value='true'>Active</option>
                          <option value='false'>Disabled</option>
                        </select>
                      : account.active ?
                        'Active'
                      : 'Disabled'}
                    </td>
                    <td>
                      {isEditing ?
                        <button
                          className='btn btn-primary btn-sm'
                          onClick={() =>
                            void save().catch((e) => toast.error(e.message))
                          }>
                          <Save size={14} /> Save
                        </button>
                      : <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                            }}
                            onClick={() => {
                              setEditing(account.uid);
                              setDraft({ ...account, password: '' });
                            }}>
                            <Pen size={16} />
                          </button>
                          <button
                            className='btn btn-ghost btn-sm'
                            style={{ color: 'var(--danger)' }}
                            onClick={() =>
                              void remove(account).catch((e) =>
                                toast.error(e.message),
                              )
                            }>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      }
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!accounts.length && (
            <p
              style={{
                padding: 20,
                textAlign: 'center',
                color: 'var(--text-muted)',
              }}>
              No managed accounts found.
            </p>
          )}
          {nextCursor && (
            <button
              className='btn btn-secondary'
              style={{ margin: 16 }}
              onClick={() => void loadMore()}
              disabled={loadingMore}>
              {loadingMore ? 'Loading...' : 'Load 30 more accounts'}
            </button>
          )}
        </div>
      }
    </main>
  );
}
