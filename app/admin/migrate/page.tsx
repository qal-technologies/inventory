import { headers } from 'next/headers';
import { getSession } from '@/lib/auth/session';
import { siteConfig } from '@/lib/site-config';
import MigrationPanel from './panel';

export const dynamic = 'force-dynamic';
export default async function MigrationPage() {
  const host = (await headers()).get('host')?.split(':')[0] || '';
  const local =
    process.env.NODE_ENV === 'development' &&
    process.env.LOCAL_MIGRATION_ENABLED === 'true' &&
    ['localhost', '127.0.0.1', '::1'].includes(host);
  const configured =
    local &&
    siteConfig.allowMigration === true &&
    (siteConfig.Db2Use || 1) > 1 &&
    !siteConfig.useMock;

  if (!configured)
    return (
      <div
        className='glass'
        style={{ maxWidth: 720, padding: 24, margin: '40px auto' }}>
        <h1>Migration is unavailable</h1>
      </div>
    );
  const session = await getSession();

  if (session?.role !== 'developer')
    return (
      <div
        className='glass'
        style={{ maxWidth: 720, padding: 24, margin: '40px auto' }}>
        <h1>Developer access required</h1>
        <p>Sign in as the configured developer account to migrate data.</p>
      </div>
    );
  return <MigrationPanel />;
}
