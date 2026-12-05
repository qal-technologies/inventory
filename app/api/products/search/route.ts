import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, getBranchSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';
import { providerFor, supabaseRest, fromProductRow } from '@/lib/storage/database';
import { productForBranch } from '@/lib/products/branch-stock';
import { siteConfig } from '@/lib/site-config';
import {
  ValidationError,
  AuthenticationError,
  formatErrorResponse,
  logError,
} from '@/lib/error-handler';

/**
 * Server-side product search
 * GET /api/products/search?branchId=xxx&q=search_term
 * 
 * Eliminates database reads on client by handling search server-side
 * Search is indexed to ensure performance
 */
export async function GET(req: NextRequest) {
  const startTime = Date.now();

  try {
    const { searchParams } = new URL(req.url);
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!hasPermission(session,'inventory')) return NextResponse.json({error:'Inventory access denied'}, {status:403});
    const requestedBranch = searchParams.get('branchId');
    const branchSession = await getBranchSession(session.uid);
    if (!hasAdminAccess(session) && !branchSession) return NextResponse.json({ error: 'Branch selection required' }, { status: 403 });
    const branchId = hasAdminAccess(session) ? requestedBranch : branchSession!.branchId;
    if (!hasAdminAccess(session) && requestedBranch && requestedBranch !== branchId) return NextResponse.json({ error: 'Branch access denied' }, { status: 403 });
    const q = searchParams.get('q');

    // Validation
    if (!branchId && !hasAdminAccess(session)) {
      throw new ValidationError('branchId query parameter is required');
    }

    if (!q || q.trim().length === 0) {
      throw new ValidationError('q (search query) parameter is required');
    }

    if (q.length > 100) {
      throw new ValidationError('Search query too long (max 100 characters)');
    }

    // Sanitize search query
    const sanitizedQ = q
      .trim()
      .toLowerCase()
      .replace(/[^\w\s]/g, '');

    if (sanitizedQ.length < (siteConfig.search?.minimumLength || 2)) {
      return NextResponse.json([], { status: 200 });
    }

    if (providerFor('products') === 'supabase') {
      const params = new URLSearchParams({ select:'*', order:'name.asc', limit:String(siteConfig.search?.resultLimit || 30), name:`ilike.*${sanitizedQ}*` });
      if (branchId) params.set('or', `(branch_id.eq.${branchId},branch_ids.cs.{${branchId}})`);
      const rows = await supabaseRest<Array<Record<string,unknown>>>(`products?${params.toString()}`);
      return NextResponse.json(rows.map(fromProductRow).flatMap(product=>branchId?[productForBranch(product,branchId)].filter(Boolean):[product]), { headers:{'Cache-Control':'private, no-store'} });
    }

    console.log('[Search API] Processing search query', {
      branchId,
      query: q,
      sanitized: sanitizedQ,
    });

    // Firestore has no built-in substring search. Query an indexed name prefix
    // instead of reading an arbitrary first page and filtering unrelated items.
    let productQuery: FirebaseFirestore.Query = adminDb.collection('products');
    if (branchId) productQuery = productQuery.where('branchIds', 'array-contains', branchId);
    const snap = await productQuery
      .where('nameLower', '>=', sanitizedQ)
      .where('nameLower', '<=', `${sanitizedQ}\uf8ff`)
      .orderBy('nameLower', 'asc')
      .limit(Math.min(30, siteConfig.search?.resultLimit || 30))
      .get();
    const results = snap.docs.map((doc:any) => ({ id: doc.id, ...doc.data() }));
    if(branchId){
      const legacy=await adminDb.collection('products').where('branchId','==',branchId).where('nameLower','>=',sanitizedQ).where('nameLower','<=',`${sanitizedQ}\uf8ff`).orderBy('nameLower','asc').limit(Math.min(30,siteConfig.search?.resultLimit||30)).get();
      const seen=new Set(results.map((product:any)=>product.id));
      results.push(...legacy.docs.filter((doc:any)=>!seen.has(doc.id)).map((doc:any)=>({id:doc.id,...doc.data()})));
    }

    const duration = Date.now() - startTime;

    console.log('[Search API] Search completed', {
      branchId,
      query: q,
      resultCount: results.length,
      duration,
    });

    return NextResponse.json(branchId?results.flatMap((product:any)=>{const scoped=productForBranch(product,branchId);return scoped?[scoped]:[]}):results, {
      status: 200,
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Search-Duration': `${duration}ms`,
        'X-Result-Count': `${results.length}`,
      },
    });
  } catch (err) {
    const errorResponse = formatErrorResponse(err, process.env.NODE_ENV === 'development');
    logError(err, { endpoint: '/api/products/search', method: 'GET' });

    return NextResponse.json(errorResponse, {
      status: errorResponse.status,
    });
  }
}
