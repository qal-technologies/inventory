# Optional Supabase catalog and access database

The safe defaults in `lib/site-config.ts` are `useMock: true` and `Db2Use: 1`. In mock mode the app uses per-tab `sessionStorage` and the API proxy rejects every API request. This prevents a mock session from consuming Firebase or Supabase reads and writes.

To run against live data:

1. Run [`schema.sql`](./schema.sql) once in the Supabase SQL editor.
2. For Firebase-only product search, deploy `firestore.indexes.json` so branch scoped name-prefix search has its composite index.
3. Add server-only `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_ANON_KEY` to the local environment and deployment environment. The service role key must never use a `NEXT_PUBLIC_` name.
4. Set `useMock: false` and `Db2Use: 2` in `lib/site-config.ts`.
5. Create/enable users through the app's full-admin account flow. Dual mode uses Supabase Auth and `user_access`; staff must have a branch assignment.
6. Confirm Supabase Auth URL configuration and password policies before inviting users.
7. For a local-only legacy migration, set `LOCAL_MIGRATION_ENABLED=true` in `.env.local`, sign in as the configured developer in Supabase mode, and open `/admin/migrate`. Keep `allowMigration: true` only while needed; turn the local flag off after migration. User migration sends password-recovery emails, so configure Supabase SMTP and `NEXT_PUBLIC_APP_URL` (the app's `/reset-password` route handles the recovery link).

With `Db2Use: 2`, products, branches, and access records are routed to Supabase. Sales documents, notifications, and sales aggregate counters remain in Firebase. Checkout uses the `reserve_sale_stock`, `finalize_sale_stock`, and `rollback_sale_stock` RPCs to reserve branch stock before committing the Firebase sale. Worker all-time and monthly totals remain embedded in each branch's `workers` JSON and are incremented atomically by the `increment_worker_sales` RPC after the sale and stock update complete. The APIs use the server service key and independently enforce the current account role and branch scope.

Each multi-branch product is one row with one canonical `id`, `branch_ids`, and `branch_stocks` JSON. Each branch stock entry contains only that branch's stock and reorder point. The `upsert_product_group` function name remains for compatibility with older clients, but it consolidates legacy grouped rows into one canonical row; checkout updates only the stock entry for the authenticated sale branch.

With `Db2Use: 1`, existing Firebase storage and Firebase Auth remain the live path. `Db2Use: 2` is not a migration toggle: run a migration before switching an existing live installation so the destination tables contain all required records.
