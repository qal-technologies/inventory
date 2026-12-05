import { NextRequest, NextResponse } from 'next/server';
import admin, { adminAuth, adminDb } from '@/lib/firebase/admin';
import { getSession } from '@/lib/auth/session';
import { siteConfig } from '@/lib/site-config';
import {
  providerFor,
  supabaseRest,
  toProductRow,
  supabaseAdminCreateUser,
  supabaseAdminFindUser,
  supabaseSendPasswordRecovery,
} from '@/lib/storage/database';

const collectionMap = {
  products: { source: 'products', target: 'products' },
  branches: { source: 'branches', target: 'branches' },
  users: { source: 'users', target: 'user_access' },
  sales: { source: 'sales', target: null },
  stats: { source: 'sales_stats', target: null },
} as const;
type MigrationKind = keyof typeof collectionMap;
const localAllowed = (req: NextRequest) =>
  process.env.NODE_ENV === 'development' &&
  process.env.LOCAL_MIGRATION_ENABLED === 'true' &&
  ['localhost', '127.0.0.1', '::1'].includes(req.nextUrl.hostname);
async function authorize(req: NextRequest) {
  if (
    !localAllowed(req) ||
    !siteConfig.allowMigration ||
    (siteConfig.Db2Use || 1) <= 1
  )
    return null;
  const session = await getSession();
  return session?.role === 'developer' ? session : null;
}
function branchesRow(id: string, data: Record<string, unknown>) {
  return {
    id,
    name: String(data.name || ''),
    address: String(data.address || ''),
    payment_account: String(data.paymentAccount || data.payment_account || ''),
    payment_bank: String(data.paymentBank || data.payment_bank || ''),
    payment_account_name: String(
      data.paymentAccountName || data.payment_account_name || '',
    ),
    key_hash: String(data.keyHash || data.key_hash || '') || null,
    created_at: data.createdAt || data.created_at || new Date().toISOString(),
  };
}
function sameFields(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  keys: string[],
) {
  return keys.every((key) => {
    const left = a[key],
      right = b[key];
    if (['stock', 'reorder', 'selling_price', 'buying_price'].includes(key))
      return Number(left || 0) === Number(right || 0);
    if (key === 'out_of_stock_at' && (left || right))
      return (
        new Date(String(left)).getTime() === new Date(String(right)).getTime()
      );
    return (left ?? null) === (right ?? null);
  });
}
async function migrateUser(data: Record<string, unknown>) {
  const email = String(data.email || '')
    .trim()
    .toLowerCase();
  const name = String(data.name || '').trim();
  if (!email || !name)
    throw new Error(
      'A user record is missing its email or name; no records were deleted.',
    );
  const role =
    (
      data.role === 'admin' ||
      email === siteConfig.branding.developer.email.toLowerCase()
    ) ?
      'admin'
    : 'staff';
  const branchId =
    typeof data.branchId === 'string' ? data.branchId
    : typeof data.branch_id === 'string' ? data.branch_id
    : undefined;
  if (role === 'staff' && Array.isArray(data.branchId))
    throw new Error(
      `User ${email} has multiple legacy branches; assign one branch before migrating accounts.`,
    );
  const access = String(
    email === siteConfig.branding.developer.email.toLowerCase() ?
      'admin-all'
    : data.access || (role === 'admin' ? 'admin-all' : 'staff-all'),
  );
  const allowed =
    role === 'admin' ?
      ['admin-all', 'admin-inventory', 'admin-stats', 'admin-sales']
    : ['staff-all', 'staff-view'];
  const normalizedAccess =
    allowed.includes(access) ? access
    : role === 'admin' ? 'admin-all'
    : 'staff-all';
  const active = data.active !== false && data.disabled !== true;
  const existing = await supabaseRest<Array<Record<string, unknown>>>(
    `user_access?select=user_id,email,name,role,access,branch_id,active&email=eq.${encodeURIComponent(email)}&limit=1`,
  );
  let authUser = await supabaseAdminFindUser(email);
  if (existing[0]) {
    const row = existing[0];
    if (
      !sameFields(
        {
          name,
          role,
          access: normalizedAccess,
          branch_id: branchId || null,
          active,
        },
        {
          name: row.name,
          role: row.role,
          access: row.access,
          branch_id: row.branch_id || null,
          active: row.active,
        },
        ['name', 'role', 'access', 'branch_id', 'active'],
      )
    )
      throw new Error(
        `Supabase already has different access data for ${email}; source was preserved for review.`,
      );
  } else {
    if (!authUser)
      authUser = await supabaseAdminCreateUser(
        email,
        crypto.randomUUID() + crypto.randomUUID(),
        name,
        role,
        branchId,
      );
    await supabaseRest('user_access', {
      method: 'POST',
      body: JSON.stringify([
        {
          user_id: authUser.id,
          email,
          name,
          role,
          access: normalizedAccess,
          branch_id: branchId || null,
          active,
        },
      ]),
    });
  }
  if (!authUser)
    throw new Error(`Could not find the Supabase Auth user for ${email}.`);
  await supabaseSendPasswordRecovery(email);
  return { sourceId: String(data.uid || ''), email, userId: authUser.id };
}



export async function POST(req: NextRequest) {
  const session = await authorize(req);
  if (!session)
    return NextResponse.json(
      {
        error:
          'Migration is available only to the authenticated developer in an explicitly enabled local development environment.',
      },
      { status: 403 },
    );
  

  try {
    const body = await req.json();
    if (body.action === 'recalculateStats') {
      const branchSnap = await adminDb.collection('branches').get();
      const months = new Set(Array.from({length: 240}, (_, index) => {
        const date = new Date(); date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() - index);
        return date.toISOString().slice(0, 7);
      }));
      const existingStats = await adminDb.collection('sales_stats').select('initialized').get();
      for (const doc of existingStats.docs) { const match=/^month_(\d{4}-\d{2})$/.exec(doc.id); if(match)months.add(match[1]); }
      const orderedMonths=[...months].sort().reverse();
      const keys = [{id:'all_all', branchId:null as string|null, month:null as string|null}];
      for (const branch of branchSnap.docs) {
        keys.push({id:`branch_${branch.id}`,branchId:branch.id,month:null});
        for(const month of orderedMonths) keys.push({id:`branch_${branch.id}_month_${month}`,branchId:branch.id,month});
      }
      for(const month of orderedMonths) keys.push({id:`month_${month}`,branchId:null,month});
      const results = await Promise.all(keys.map(async key => {
        let query:any=adminDb.collection('sales');
        if(key.branchId)query=query.where('branchId','==',key.branchId);
        if(key.month){const start=`${key.month}-01T00:00:00.000Z`;const endDate=new Date(`${key.month}-01`);endDate.setUTCMonth(endDate.getUTCMonth()+1);query=query.where('createdAt','>=',start).where('createdAt','<',endDate.toISOString());}
        const aggregate=await query.aggregate({totalRevenue:admin.firestore.AggregateField.sum('total'),totalProfit:admin.firestore.AggregateField.sum('profit'),totalDiscount:admin.firestore.AggregateField.sum('discount'),count:admin.firestore.AggregateField.count()}).get();
        return {key,data:aggregate.data()};
      }));
      for(let start=0;start<results.length;start+=450){const writeBatch=adminDb.batch();for(const {key,data} of results.slice(start,start+450))writeBatch.set(adminDb.collection('sales_stats').doc(key.id),{initialized:true,totalRevenue:Number(data.totalRevenue)||0,totalProfit:Number(data.totalProfit)||0,totalDiscount:Number(data.totalDiscount)||0,count:Number(data.count)||0,initializedAt:new Date().toISOString()});await writeBatch.commit();}
      return NextResponse.json({ok:true,branchCount:branchSnap.size,monthCount:orderedMonths.length,statDocuments:results.length});
    }
    const kind = body.collection as MigrationKind;
    const stage = body.stage;
    if (!(kind in collectionMap) || !['copy', 'delete'].includes(stage))
      return NextResponse.json(
        { error: 'Invalid migration collection or stage' },
        { status: 400 },
      );
    

    if (
      providerFor('products') !== 'supabase' ||
      providerFor('branches') !== 'supabase'
    )
      return NextResponse.json(
        {
          error: 'Set Db2Use above 1 and configure Supabase before migrating.',
        },
        { status: 400 },
      );
    const mapping = collectionMap[kind];


    if (!mapping.target)
      return NextResponse.json({
        done: true,
        skipped: true,
        collection: kind,
        source: mapping.source,
        destination: 'Firebase (already the configured source of truth)',
        message:
          'This collection stays in Firebase in the dual-database architecture; it is not copied or deleted.',
      });
    
    if (stage === 'copy') {
      const snap = await adminDb
        .collection(mapping.source)
        .orderBy(admin.firestore.FieldPath.documentId())
        .limit(30)
        .get();
      
      if (snap.empty)
        return NextResponse.json({
          done: true,
          collection: kind,
          migrated: 0,
          hasMore: false,
          sourceIds: [],
        });
      
      if (kind === 'products') {
        const grouped=new Map<string,{base:Record<string,any>;stocks:Array<Record<string,any>>}>();
        for(const doc of snap.docs){
          const data=doc.data();
          const key=String(data.groupId||data.group_id||doc.id);
          if(Array.isArray(data.branchId))throw new Error(`Product ${doc.id} has unsupported branchId data; source was preserved.`);
          const item=grouped.get(key)||{base:data,stocks:[]};
          const entries=Array.isArray(data.branchStocks)?data.branchStocks:[{branchId:data.branchId,stock:data.stock,reorder:data.reorder,outOfStock:data.outOfStock,outOfStockAt:data.outOfStockAt}];
          for(const entry of entries){
            if(!entry.branchId)throw new Error(`Product ${doc.id} has no branch id; source was preserved.`);
            const stock={branchId:String(entry.branchId),stock:Number(entry.stock),reorder:Number(entry.reorder)||0,outOfStock:entry.outOfStock===true,outOfStockAt:entry.outOfStockAt||null};
            const index=item.stocks.findIndex(old=>old.branchId===stock.branchId);
            if(index>=0)item.stocks[index]=stock;else item.stocks.push(stock);
          }
          grouped.set(key,item);
        }
        const targetIds=[...grouped.keys()];
        const existing=await supabaseRest<Array<Record<string,any>>>(`products?select=*&id=in.(${targetIds.map(encodeURIComponent).join(',')})`);
        const byId=new Map(existing.map(row=>[String(row.id),row]));
        const upserts=[] as Array<Record<string,unknown>>;
        for(const [id,group] of grouped){
          const current=byId.get(id);
          const oldStocks=(current?.branch_stocks as Array<Record<string,any>>|null)||[];
          const merged=new Map(oldStocks.map(stock=>[String(stock.branchId),stock]));
          group.stocks.forEach(stock=>merged.set(String(stock.branchId),stock));
          const branchStocks=[...merged.values()];
          const base=group.base;
          if(current&&(!sameFields({name:base.name,description:base.description||'',selling_price:Number(base.sellingPrice??base.selling_price),buying_price:Number(base.buyingPrice??base.buying_price),category:base.category||'General'},{name:current.name,description:current.description||'',selling_price:Number(current.selling_price),buying_price:Number(current.buying_price),category:current.category||'General'},['name','description','selling_price','buying_price','category'])))throw new Error(`Supabase product ${id} conflicts with Firebase shared data; source preserved.`);
          upserts.push(toProductRow({id,name:base.name,description:base.description||'',imageUrl:base.imageUrl||base.image_url||'',sellingPrice:Number(base.sellingPrice??base.selling_price),buyingPrice:Number(base.buyingPrice??base.buying_price),category:base.category||'General',branchId:branchStocks[0].branchId,branchIds:branchStocks.map(stock=>stock.branchId),branchStocks,stock:Number(branchStocks[0].stock)||0,reorder:Number(branchStocks[0].reorder)||0,outOfStock:branchStocks.every(stock=>Number(stock.stock)===0),hasOutOfStockStock:branchStocks.some(stock=>Number(stock.stock)===0),outOfStockAt:branchStocks.every(stock=>Number(stock.stock)===0)?base.outOfStockAt||base.out_of_stock_at:null,createdAt:base.createdAt||base.created_at,updatedAt:new Date().toISOString()}));
        }
        for(const row of upserts){
          const id=String(row.id);const current=byId.get(id);
          const path=`products?id=eq.${encodeURIComponent(id)}`;
          const result=current?await supabaseRest<Array<Record<string,unknown>>>(path,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(row)}):await supabaseRest<Array<Record<string,unknown>>>('products?select=*',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify([row])});
          if(!result.length)throw new Error(`Supabase did not confirm product ${id}; Firebase source was preserved.`);
        }
        const verified=await supabaseRest<Array<Record<string,any>>>(`products?select=id,branch_ids,branch_stocks&id=in.(${targetIds.map(encodeURIComponent).join(',')})`);
        for(const [id,group] of grouped){
          const row=verified.find(item=>String(item.id)===id);
          const branches=new Set((row?.branch_stocks||[]).map((stock:Record<string,unknown>)=>String(stock.branchId)));
          if(!row||group.stocks.some(stock=>!branches.has(String(stock.branchId))))throw new Error(`Supabase branch-stock verification failed for ${id}; Firebase source was preserved.`);
        }
      } else if (kind === 'branches') {
        const rows = snap.docs.map((doc) => branchesRow(doc.id, doc.data()));
        const ids = snap.docs.map((doc) => doc.id);
        const existing = await supabaseRest<Array<Record<string, unknown>>>(
          `branches?select=*&id=in.(${ids.map(encodeURIComponent).join(',')})`,
        );
        const keys = [
          'id',
          'name',
          'address',
          'payment_account',
          'payment_bank',
          'payment_account_name',
          'key_hash',
        ];
        const byId = new Map(existing.map((row) => [String(row.id), row]));
        for (const row of rows) {
          const current = byId.get(row.id);
          if (current && !sameFields(row, current, keys))
            throw new Error(
              `Supabase already has different branch data for ${row.id}; Firebase source was preserved.`,
            );
        }
        const missing = rows.filter((row) => !byId.has(row.id));
        if (missing.length)
          await supabaseRest('branches', {
            method: 'POST',
            body: JSON.stringify(missing),
          });
        const verified = await supabaseRest<Array<Record<string, unknown>>>(
          `branches?select=*&id=in.(${ids.map(encodeURIComponent).join(',')})`,
        );
        const verifiedMap = new Map(
          verified.map((row) => [String(row.id), row]),
        );
        if (
          verified.length !== ids.length ||
          rows.some(
            (row) =>
              !verifiedMap.has(row.id) ||
              !sameFields(row, verifiedMap.get(row.id)!, keys),
          )
        )
          throw new Error(
            'Supabase branch verification failed; the Firebase batch was left untouched.',
          );
      } else {
        for (const doc of snap.docs) await migrateUser(doc.data());
        const emails = snap.docs.map((doc) =>
          String(doc.data().email || '')
            .trim()
            .toLowerCase(),
        );
        const verified = await supabaseRest<Array<Record<string, unknown>>>(
          `user_access?select=email&email=in.(${emails.map((email) => `"${encodeURIComponent(email)}"`).join(',')})`,
        );
        if (
          new Set(verified.map((row) => String(row.email).toLowerCase()))
            .size !== emails.length
        )
          throw new Error(
            'Supabase account verification failed; Firebase source records were left untouched.',
          );
      }
      return NextResponse.json({
        done: false,
        stage: 'copied',
        collection: kind,
        migrated: snap.size,
        hasMore: snap.size === 30,
        sourceIds: snap.docs.map((doc) => doc.id),
      });
    }
    const sourceIds =
      Array.isArray(body.sourceIds) ?
        (body.sourceIds
          .filter((id: unknown) => typeof id === 'string')
          .slice(0, 30) as string[])
      : [];
    if (!sourceIds.length)
      return NextResponse.json(
        { error: 'No verified source records supplied for deletion.' },
        { status: 400 },
      );
    const sourceRefs = sourceIds.map((id) =>
      adminDb.collection(mapping.source).doc(id),
    );
    const sourceDocs = await adminDb.getAll(...sourceRefs);
    const records = sourceDocs.filter((doc) => doc.exists);
    if (kind === 'products') {
      const ids = records.map((doc) => doc.id);
      const verified = await supabaseRest<Array<Record<string, unknown>>>(
        `products?select=id&id=in.(${ids.map(encodeURIComponent).join(',')})`,
      );
      if (verified.length !== ids.length)
        return NextResponse.json(
          {
            error:
              'Destination verification no longer matches; source records were kept.',
          },
          { status: 409 },
        );
    } else if (kind === 'branches') {
      const ids = records.map((doc) => doc.id);
      const verified = await supabaseRest<Array<Record<string, unknown>>>(
        `branches?select=id&id=in.(${ids.map(encodeURIComponent).join(',')})`,
      );
      if (verified.length !== ids.length)
        return NextResponse.json(
          {
            error:
              'Destination verification no longer matches; source records were kept.',
          },
          { status: 409 },
        );
    } else {
      const emails = records.map((doc) =>
        String(doc.data()?.email || '')
          .trim()
          .toLowerCase(),
      );
      const verified = await supabaseRest<Array<Record<string, unknown>>>(
        `user_access?select=email&email=in.(${emails.map((email) => `"${encodeURIComponent(email)}"`).join(',')})`,
      );
      if (
        new Set(verified.map((row) => String(row.email).toLowerCase())).size !==
        emails.length
      )
        return NextResponse.json(
          {
            error:
              'Destination account verification no longer matches; source records were kept.',
          },
          { status: 409 },
        );
    }
    const batch = adminDb.batch();
    records.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    return NextResponse.json({
      done: false,
      stage: 'deleted',
      collection: kind,
      deleted: records.length,
      hasMore: records.length === 30,
    });
  } catch (err) {
    console.error('[Migration API]', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ?
            err.message
          : 'Migration batch failed; source data was preserved where verification did not complete.',
      },
      { status: 500 },
    );
  }
}
