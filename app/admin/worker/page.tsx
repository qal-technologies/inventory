'use client';
import { useEffect, useState } from 'react';
import { useBranches } from '@/lib/hooks/useBranches';
import { siteConfig } from '@/lib/site-config';
import { mockSaveWorkers, mockWorkers } from '@/lib/services/mock-store';
import { useSessionStore } from '@/store/sessionStore';
import canAccessPage from '@/lib/auth/access';
import toast from 'react-hot-toast';
import { ImagePlus, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import { uploadProductImage } from '@/lib/cloudinary';

type Worker = {
  id?: string;
  name: string;
  active: boolean;
  passKey?: string;
  position?: string;
  phone?: string;
  email?: string;
  address?: string;
  imageUrl?: string;
  salesCount?: number;
  monthlySales?: Record<string, number>;
};
export default function WorkerProfilesPage() {
  const { user } = useSessionStore();
  const { data: branches = [] } = useBranches(true);
  const [branchId, setBranchId] = useState('');
  const [rows, setRows] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<number | null>(null);
  useEffect(() => {
    setRows([]);
    setLoading(false);
    if (!branchId) return;
    if (siteConfig.useMock) {
      setRows(
        mockWorkers(branchId).map((w) => ({
          ...w,
          active: w.active !== false,
          passKey: '',
        })),
      );
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/workers?branchId=${encodeURIComponent(branchId)}`, {
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setRows(
          d.map((w: Worker) => ({
            ...w,
            active: w.active !== false,
            passKey: '',
          })),
        );
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          toast.error(e.message || 'Worker profiles failed to load');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [branchId]);

  if (!siteConfig.branding.hasWorkers)
    return (
      <main className='glass m-6 p-6'>
        Worker profiles are disabled by this brand configuration.
      </main>
    );

  if (!canAccessPage(user, '/admin/users')) return null;

  const save = async () => {
    if (!branchId || saving) return;
    setSaving(true);
    try {
      if (siteConfig.useMock) {
        mockSaveWorkers(branchId, rows);
        setRows(mockWorkers(branchId).map((worker) => ({
          ...worker, active: worker.active !== false, passKey: '',
        })));
      } else {
        const r = await fetch('/api/workers', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ branchId, workers: rows }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setRows(d.workers.map((w: Worker) => ({ ...w, passKey: '' })));
      }
      toast.success('Worker profiles saved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const uploadImage = async (index: number, file?: File) => {
    if (!file || !siteConfig.imageUpload) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Choose an image file');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('Image must be smaller than 8 MB');
      return;
    }
    setUploading(index);
    try {
      const imageUrl = await uploadProductImage(file);
      if (!imageUrl) throw new Error('Image upload is unavailable');
      setRows((current) =>
        current.map((worker, row) =>
          row === index ? { ...worker, imageUrl } : worker,
        ),
      );
      toast.success('Profile image uploaded');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Image upload failed',
      );
    } finally {
      setUploading(null);
    }
  };

  return (
    <main className='mx-auto grid max-w-4xl gap-4 p-4'>
      <div>
        <h1 className='text-2xl font-bold'>Worker profiles</h1>
        <p className='text-xs text-muted'>
          Create worker profile, with their name, position, email and other
          informations.
        </p>
      </div>

      <label className='form-group gap-1'>
        <select
        disabled={loading || saving || uploading !== null}
          className='input-base rounded-lg'
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}>
          <option value=''>Select branch</option>
          {branches.map((b) => (
            <option
              value={b.id}
              key={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>

      {!branches.length && (
        <p className='p-10 text-sm text-center text-muted'>
          No branches are available. Create or enable a branch before managing
          worker profiles.
        </p>
      )}

      {loading && (
        <p className='p-10 flex items-center justify-center gap-2 text-muted'>
          <LoaderCircle className='h-4 w-4 animate-spin' /> Loading worker
          profiles...
        </p>
      )}
      {branchId && (
        <>
          {!loading && (
            <div className='grid gap-4'>
              {rows.length ?
                rows.map((w, index) => (
                  <section
                    className='glass grid gap-3 rounded-xl p-4 pt-4.5'
                    key={w.id || index}>
                    <header className='flex items-center justify-between mb-3'>
                      <div className='grid'>
                        <strong>{w.name || 'New worker'}</strong>
                        <small className='text-muted'>
                          {w.position || ''}
                        </small>
                      </div>
                      <label className='flex gap-2 text-xs'>
                        <input
                          type='checkbox'
                          className='accent-brand-secondary w-4.5 h-4.5 rounded-full'
                          checked={w.active}
                          onChange={(e) =>
                            setRows((rs) =>
                              rs.map((x, i) =>
                                i === index ?
                                  { ...x, active: e.target.checked }
                                : x,
                              ),
                            )
                          }
                        />
                        {!w.active && 'Inactive'}
                      </label>
                    </header>
                    {siteConfig.imageUpload && (
                      <div className='flex flex-wrap items-center gap-3 rounded-lg bg-black/5 p-3'>
                        {w.imageUrl ?
                          <img
                            src={w.imageUrl}
                            alt={`${w.name || 'Worker'} profile`}
                            className='h-16 w-16 rounded-full object-cover'
                          />
                        : <div className='grid h-16 w-16 place-items-center rounded-full bg-black/10 text-muted'>
                            <ImagePlus className='h-6 w-6' />
                          </div>
                        }
                        <label className='btn btn-ghost cursor-pointer gap-2 px-3 py-2 text-sm'>
                          {uploading === index ?
                            <LoaderCircle className='h-4 w-4 animate-spin' />
                          : <ImagePlus className='h-4 w-4' />}
                          {w.imageUrl ? 'Replace image' : 'Upload image'}
                          <input
                            className='sr-only'
                            type='file'
                            accept='image/*'
                            disabled={uploading !== null || saving}
                            onChange={(e) => {
                              void uploadImage(
                                index,
                                e.currentTarget.files?.[0],
                              );
                              e.currentTarget.value = '';
                            }}
                          />
                        </label>
                        {w.imageUrl && (
                          <button
                            type='button'
                            className='btn btn-ghost px-3 py-2 text-sm'
                            onClick={() =>
                              setRows((rs) =>
                                rs.map((x, i) =>
                                  i === index ? { ...x, imageUrl: '' } : x,
                                ),
                              )
                            }>
                            Remove image
                          </button>
                        )}
                      </div>
                    )}
                    <div className='grid gap-2 sm:grid-cols-2'>
                      {(
                        [
                          'name',
                          'position',
                          'phone',
                          'email',
                          'address',
                        ] as const
                      ).map((field) => (
                        <label
                          className='form-group gap-0.5 mb-1'
                          key={field}>
                          <span className='form-label px-1'>
                            {field[0].toUpperCase() + field.slice(1)}
                          </span>
                          <input
                            className='input-base rounded-lg'
                            type={
                              field === 'email' ? 'email'
                              : field === 'phone' ?
                                'tel'
                              : 'text'
                            }
                            value={w[field] || ''}
                            disabled={saving}
                            onChange={(e) =>
                              setRows((rs) =>
                                rs.map((x, i) =>
                                  i === index ?
                                    { ...x, [field]: e.target.value }
                                  : x,
                                ),
                              )
                            }
                          />
                        </label>
                      ))}
                      <label className='form-group mt-2'>
                        <span className='form-label px-1'>Replace passkey</span>
                        <input
                          className='input-base rounded-lg'
                          type='password'
                          disabled={saving}
                          value={w.passKey || ''}
                          onChange={(e) =>
                            setRows((rs) =>
                              rs.map((x, i) =>
                                i === index ?
                                  { ...x, passKey: e.target.value }
                                : x,
                              ),
                            )
                          }
                          placeholder={
                            w.id ? 'Leave blank to keep current' : ''
                          }
                        />
                      </label>
                      <div className='flex items-end text-xs text-muted'>
                        Sales recorded: {w.salesCount || 0} all time ·{' '}
                        {w.monthlySales?.[
                          new Date().toISOString().slice(0, 7)
                        ] || 0}{' '}
                        this month
                      </div>
                    </div>

                    <button
                      className='btn btn-ghost justify-self-end text-xs px-2.5 hover:bg-site-danger/10 py-1.5 mt-1'
                      disabled={saving}
                    onClick={() => {
                      if (confirm(`Remove ${w.name || 'this worker'} from ${branches.find(b=> b.id  === branchId)?.name || 'this'} branch?`))
                        setRows((rs) => rs.filter((_, i) => i !== index));
                    }}>
                      <Trash2 className='text-site-danger w-4 h-4' /> Delete
                      Worker
                    </button>
                  </section>
                ))
              : <p className='p-10 text-center text-muted'>
                  No worker profiles in this branch yet. Add a profile to assign
                  workers to sales.
                </p>
              }
            </div>
          )}

          <div className='flex gap-2 mt-3 justify-end'>
            <button
              disabled={loading || saving}
              className='btn btn-secondary h-10 px-3'
              onClick={() =>
                setRows((rs) => [
                  ...rs,
                  { name: '', active: true, position: 'salesperson' },
                ])
              }>
              <Plus className='h-4 w-4' /> Add profile
            </button>
            <button
              disabled={loading || saving}
              className='btn btn-primary h-10 px-4'
              onClick={() => void save()}>
              {saving && <LoaderCircle className='h-4 w-4 animate-spin' />}{' '}
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </>
      )}
      {!branchId && branches.length > 0 && (
        <p className='p-10 text-center text-muted'>
          Select a branch to view and manage its worker profiles.
        </p>
      )}
    </main>
  );
}
