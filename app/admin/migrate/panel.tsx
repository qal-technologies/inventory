'use client';
import { useState } from 'react';
import { ArrowRightLeft, LoaderCircle, Calculator } from 'lucide-react';
import toast from 'react-hot-toast';

const types = [
  { id: 'branches', label: 'Branch data' },
  { id: 'products', label: 'Products' },
  { id: 'users', label: 'User access' },
  { id: 'sales', label: 'Sales (stays in Firebase)' },
  { id: 'stats', label: 'Sales stats (stays in Firebase)' },
] as const;
type Kind = (typeof types)[number]['id'];
export default function MigrationPanel() {
  const [kind, setKind] = useState<Kind>('branches');
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState(
    'Choose a data type. Migrate branches before products and user access.',
  );
  const [count, setCount] = useState(0);
  const migrate = async () => {
    setRunning(true);
    setCount(0);
    let total = 0;
    let batches = 0;
    try {
      while (batches < 500) {
        batches++;
        setMessage(`Fetching and migrating up to 30 ${kind} records…`);
        const copyRes = await fetch('/api/migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ collection: kind, stage: 'copy' }),
        });
        const copied = await copyRes.json();
        if (!copyRes.ok)
          throw new Error(copied.error || 'Migration copy failed');
        if (copied.skipped) {
          setMessage(copied.message);
          toast.success('This collection remains in Firebase');
          return;
        }
        if (copied.done) {
          setMessage(
            `Migration complete for ${kind}. ${total} record(s) moved and verified.`,
          );
          toast.success(`Migration complete for ${kind}`);
          return;
        }
        setMessage(
          `Verified ${copied.migrated} destination record(s). Deleting matching Firebase source records…`,
        );
        const deleteRes = await fetch('/api/migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            collection: kind,
            stage: 'delete',
            sourceIds: copied.sourceIds,
          }),
        });
        const deleted = await deleteRes.json();
        if (!deleteRes.ok)
          throw new Error(deleted.error || 'Source deletion failed');
        total += deleted.deleted || 0;
        setCount(total);
        setMessage(
          `${deleted.deleted} source record(s) deleted after verification. Fetching the next batch…`,
        );
        if (!copied.hasMore) {
          const finalRes = await fetch('/api/migrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collection: kind, stage: 'copy' }),
          });
          const final = await finalRes.json();
          if (!finalRes.ok)
            throw new Error(final.error || 'Final migration check failed');
          if (final.done) {
            setMessage(
              `Migration complete for ${kind}. ${total} record(s) moved and verified.`,
            );
            toast.success(`Migration complete for ${kind}`);
            return;
          }
          setMessage(
            'More records appeared during the migration. Continuing with the next batch…',
          );
          const finalDelete = await fetch('/api/migrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              collection: kind,
              stage: 'delete',
              sourceIds: final.sourceIds,
            }),
          });
          const finalDeleted = await finalDelete.json();
          if (!finalDelete.ok)
            throw new Error(finalDeleted.error || 'Source deletion failed');
          total += finalDeleted.deleted || 0;
          setCount(total);
        }
      }
      setMessage(
        `Paused safely after ${total} records. Start again to continue remaining batches.`,
      );
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Migration failed';
      setMessage(`Paused: ${text}`);
      toast.error(text);
    } finally {
      setRunning(false);
    }
  };
  const recalculateStats = async () => {
    if(!confirm('Recalculate general, monthly, and per-branch sales totals from the sales records? This performs server-side aggregate queries.'))return;
    setRunning(true);setMessage('Recalculating site, month, and branch statistics…');
    try{const response=await fetch('/api/migrate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'recalculateStats'})});const result=await response.json();if(!response.ok)throw new Error(result.error||'Stats recalculation failed');setMessage(`Statistics rebuilt: ${result.statDocuments} totals across ${result.branchCount} branches and ${result.monthCount} months.`);toast.success('Sales statistics recalculated');}
    catch(error){const text=error instanceof Error?error.message:'Stats recalculation failed';setMessage(text);toast.error(text);}finally{setRunning(false);}
  };

  return (
    <main style={{ maxWidth: 760, paddingBottom: 48 }}>
      <h1>Data Migration</h1>
      <p
        style={{
          color: 'var(--text-muted)',
          margin: '8px 0 20px',
          fontSize: '0.85rem',
        }}>
        Each transfer is capped at 30 records. The destination is verified
        before the matching Firebase source records are deleted.
      </p>
      <section
        className='glass'
        style={{ padding: 20, display: 'grid', gap: 16 }}>
        <div className='form-group'>
          <label className='form-label'>Migration type</label>
          <select
            className='input-base'
            value={kind}
            disabled={running}
            onChange={(e) => setKind(e.target.value as Kind)}>
            {types.map((item) => (
              <option
                key={item.id}
                value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <button
          className='btn btn-primary'
          disabled={running}
          onClick={() => void migrate()}>
          {running ?
            <LoaderCircle
              className='spin'
              size={18}
            />
          : <ArrowRightLeft size={18} />}{' '}
          {running ? 'Migrating…' : 'Start migration'}
        </button>
        <button className='btn btn-secondary' disabled={running} onClick={()=>void recalculateStats()}>
          {running?<LoaderCircle className='spin' size={18}/>:<Calculator size={18}/>} Recalculate sales statistics
        </button>
        <div
          className='glass'
          role='status'
          aria-live='polite'
          style={{ padding: 12, minHeight: 40, fontSize: '0.8rem' }}>
          {message}
          {count > 0 && (
            <strong style={{ display: 'block', marginTop: 8 }}>
              Verified and removed: {count}
            </strong>
          )}
        </div>
      </section>
    </main>
  );
}
