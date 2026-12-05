import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, getBranchSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';
import { deleteCloudinaryImage } from '@/lib/cloudinaryAdmin';
import { triggerAdminPush } from '@/lib/push/triggerPush';
import { providerFor, supabaseRest, fromProductRow } from '@/lib/storage/database';
import { siteConfig } from '@/lib/site-config';
import { productForBranch } from '@/lib/products/branch-stock';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!hasPermission(session,'inventory')) return NextResponse.json({error:'Inventory access denied'},{status:403});
  const { id } = await params;
  if (providerFor('products') === 'supabase') {
    const rows = await supabaseRest<Array<Record<string, unknown>>>(`products?select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
    if (!rows[0]) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (!hasAdminAccess(session)) {
      const branch=await getBranchSession(session.uid);
      const scoped=branch&&productForBranch(fromProductRow(rows[0]) as any,branch.branchId);
      if (!scoped) return NextResponse.json({error:'Not found'},{status:404});
      return NextResponse.json(scoped);
    }
    if (rows[0].branch_stocks) return NextResponse.json(fromProductRow(rows[0]));
    let groupRows = [rows[0]];
    if (!hasAdminAccess(session)) {
      const branch = await getBranchSession(session.uid);
      if (!branch || rows[0].branch_id !== branch.branchId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    } else {
      const groupId = String(rows[0].group_id || rows[0].id);
      groupRows = await supabaseRest<Array<Record<string, unknown>>>(`products?select=id,branch_id,stock,reorder&group_id=eq.${encodeURIComponent(groupId)}&limit=8`);
      if (!groupRows.length) groupRows = [rows[0]];
    }
    return NextResponse.json({ ...fromProductRow(rows[0]), branchStocks: groupRows.map(row => ({ branchId:row.branch_id, stock:Number(row.stock), reorder:Number(row.reorder) })) });
  }
  const doc = await adminDb.collection('products').doc(id).get();
  if (!doc.exists) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const data = doc.data()!;
  if (hasAdminAccess(session) && Array.isArray(data.branchStocks)) return NextResponse.json({id:doc.id,...data});
  if (!hasAdminAccess(session) && Array.isArray(data.branchStocks)) {
    const branch=await getBranchSession(session.uid);
    const scoped=branch&&productForBranch({id:doc.id,...data} as any,branch.branchId);
    if (!scoped) return NextResponse.json({error:'Not found'},{status:404});
    return NextResponse.json(scoped);
  }
  let groupDocs = [doc];
  if (!hasAdminAccess(session)) {
    const branch = await getBranchSession(session.uid);
    if (!branch || String(data.branchId) !== branch.branchId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  } else {
    const groupId = String(data.groupId || doc.id);
    const siblings = await adminDb.collection('products').where('groupId', '==', groupId).limit(8).get();
    groupDocs = siblings.empty ? [doc] : siblings.docs;
  }
  return NextResponse.json({ id: doc.id, ...data, groupId:data.groupId || doc.id, branchStocks:groupDocs.map(row => {const value=row.data()||{};return { branchId:value.branchId, stock:Number(value.stock)||0, reorder:Number(value.reorder)||0 };}) });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!hasAdminAccess(session) || !hasPermission(session, 'inventory'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const body = await req.json();
  if (Array.isArray(body.branchStocks)) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const sellingPrice = Number(body.sellingPrice);
    const buyingPrice = Number(body.buyingPrice);
    const stocks: Array<{branchId:string;stock:number;reorder:number}> = body.branchStocks.map((entry: { branchId?: unknown; stock?: unknown; reorder?: unknown }) => ({
      branchId:String(entry.branchId || '').trim(), stock:Number(entry.stock), reorder:Number(entry.reorder ?? body.reorder ?? 0),
    }));
    if (!name || name.length > 160 || !Number.isFinite(sellingPrice) || sellingPrice < 0 || !Number.isFinite(buyingPrice) || buyingPrice < 0)
      return NextResponse.json({error:'Enter a valid product name and non-negative prices'},{status:400});
    if (!stocks.length || stocks.length > 8 || stocks.some((entry: {branchId:string;stock:number;reorder:number}) => !entry.branchId || !Number.isSafeInteger(entry.stock) || entry.stock < 0 || !Number.isSafeInteger(entry.reorder) || entry.reorder < 0 || entry.reorder > entry.stock))
      return NextResponse.json({error:'Each selected branch needs whole-number stock and a restock point no greater than its stock'},{status:400});
    if (new Set(stocks.map((entry: {branchId:string})=>entry.branchId)).size !== stocks.length)
      return NextResponse.json({error:'Each branch may be selected only once'},{status:400});
    const now = new Date().toISOString();
    if (providerFor('products') === 'supabase') {
      const current = (await supabaseRest<Array<Record<string,unknown>>>(`products?select=*&id=eq.${encodeURIComponent(id)}&limit=1`))[0];
      if (!current) return NextResponse.json({error:'Product not found'},{status:404});
      if (Array.isArray(current.branch_stocks)) {
        const ids=stocks.map((x:{branchId:string})=>x.branchId);
        const currentIds=(current.branch_ids as string[]|undefined)||((current.branch_stocks as Array<{branchId:string}>).map(x=>x.branchId));
        const sharedChanged=name!==String(current.name)||String(body.description||'')!==String(current.description||'')||sellingPrice!==Number(current.selling_price)||buyingPrice!==Number(current.buying_price)||String(body.category||'General')!==String(current.category||'General');
        if(sharedChanged&&(ids.length!==currentIds.length||ids.some(branch=>!currentIds.includes(branch)))) return NextResponse.json({error:'Name, description, prices and category are shared across branches. Keep every linked branch selected to change them, or remove a branch and create a separate product.'},{status:400});
        const validBranches=await supabaseRest<Array<Record<string,unknown>>>(`branches?select=id,is_active&id=in.(${ids.map(encodeURIComponent).join(',')})`);
        if(validBranches.length!==ids.length||validBranches.some(branch=>branch.is_active===false))return NextResponse.json({error:'A selected branch is missing or disabled'},{status:400});
        const prior=(current.branch_stocks as Array<Record<string,unknown>>);
        const nextStocks=stocks.map((entry:{branchId:string;stock:number;reorder:number})=>{const old=prior.find((x:Record<string,unknown>)=>x.branchId===entry.branchId);return {...entry,outOfStock:entry.stock===0,outOfStockAt:entry.stock===0?(old?.outOfStockAt||now):null};});
        const changed=await supabaseRest<Array<Record<string,unknown>>>(`products?id=eq.${encodeURIComponent(id)}`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({name,description:String(body.description||''),image_url:siteConfig.imageUpload?String(body.imageUrl||''):current.image_url,selling_price:sellingPrice,buying_price:buyingPrice,category:String(body.category||'General'),branch_ids:ids,branch_stocks:nextStocks,has_out_of_stock_stock:nextStocks.some((x:{stock:number})=>x.stock===0),branch_id:ids[0],stock:nextStocks[0].stock,reorder:nextStocks[0].reorder,out_of_stock:nextStocks.every((x:{stock:number})=>x.stock===0),out_of_stock_at:nextStocks.every((x:{stock:number})=>x.stock===0)?now:null,updated_at:now})});
        if(!changed.length)return NextResponse.json({error:'Product update failed'},{status:500});
        return NextResponse.json({ok:true,product:fromProductRow(changed[0])});
      }
      const groupId = String(current.group_id || current.id);
      const rows = await supabaseRest<Array<Record<string,unknown>>>('rpc/upsert_product_group',{
        method:'POST',body:JSON.stringify({
          p_group_id:groupId,p_primary_id:id,p_name:name,p_description:String(body.description||''),
          p_image_url:siteConfig.imageUpload ? String(body.imageUrl||'') : String(current.image_url||''),p_selling_price:sellingPrice,
          p_buying_price:buyingPrice,p_reorder:Math.min(...stocks.map((item: {reorder:number})=>item.reorder)),
          p_category:String(body.category||'General'),p_stocks:stocks,
        }),
      });
      if (!rows.length) return NextResponse.json({error:'Product group update returned no rows'},{status:500});
      return NextResponse.json({ok:true,products:rows.map(fromProductRow)});
    }
    const sourceRef = adminDb.collection('products').doc(id);
    const source = await sourceRef.get();
    if (!source.exists) return NextResponse.json({error:'Product not found'},{status:404});
    if(Array.isArray(source.data()?.branchStocks)) {
      const current=source.data()!;
      const ids=stocks.map((x:{branchId:string})=>x.branchId);
      const currentIds=(current.branchIds as string[])||(current.branchStocks as Array<{branchId:string}>).map(x=>x.branchId);
      const sharedChanged=name!==String(current.name)||String(body.description||'')!==String(current.description||'')||sellingPrice!==Number(current.sellingPrice)||buyingPrice!==Number(current.buyingPrice)||String(body.category||'General')!==String(current.category||'General');
      if(sharedChanged&&(ids.length!==currentIds.length||ids.some(branch=>!currentIds.includes(branch))))return NextResponse.json({error:'Shared product details require every linked branch to remain selected. Remove a branch and create a separate product for branch-only changes.'},{status:400});
      const previous=current.branchStocks as Array<Record<string,unknown>>;
      const nextStocks=stocks.map((entry:{branchId:string;stock:number;reorder:number})=>{const old=previous.find((x:Record<string,unknown>)=>x.branchId===entry.branchId);return {...entry,outOfStock:entry.stock===0,outOfStockAt:entry.stock===0?(old?.outOfStockAt||now):null};});
      const branchRefs=ids.map(branch=>adminDb.collection('branches').doc(branch));
      const branchDocs=await adminDb.getAll(...branchRefs);
      if(branchDocs.some((doc:FirebaseFirestore.DocumentSnapshot)=>!doc.exists||doc.data()?.isActive===false))return NextResponse.json({error:'A selected branch is missing or disabled'},{status:400});
      await sourceRef.update({name,nameLower:name.toLowerCase(),description:String(body.description||''),imageUrl:siteConfig.imageUpload?String(body.imageUrl||''):current.imageUrl,sellingPrice,buyingPrice,category:String(body.category||'General'),branchIds:ids,branchStocks:nextStocks,hasOutOfStockStock:nextStocks.some((x:{stock:number})=>x.stock===0),branchId:ids[0],stock:nextStocks[0].stock,reorder:nextStocks[0].reorder,outOfStock:nextStocks.every((x:{stock:number})=>x.stock===0),outOfStockAt:nextStocks.every((x:{stock:number})=>x.stock===0)?now:null,updatedAt:now});
      return NextResponse.json({ok:true});
    }
    const groupId = String(source.data()?.groupId || id);
    const branchRefs = stocks.map((item: {branchId:string})=>adminDb.collection('branches').doc(item.branchId));
    const branchDocs = await adminDb.getAll(...branchRefs);
    if (branchDocs.some((branch: FirebaseFirestore.DocumentSnapshot)=>!branch.exists)) return NextResponse.json({error:'One or more selected branches do not exist'},{status:400});
    const groupQuery = adminDb.collection('products').where('groupId','==',groupId).limit(8);
    await adminDb.runTransaction(async (tx:FirebaseFirestore.Transaction)=>{
      const [groupSnapshot,sourceSnapshot] = await Promise.all([tx.get(groupQuery),tx.get(sourceRef)]);
      if (!sourceSnapshot.exists) throw new Error('Product not found');
      const currentDocs = new Map<string,FirebaseFirestore.QueryDocumentSnapshot>();
      groupSnapshot.docs.forEach((doc)=>currentDocs.set(String(doc.data().branchId),doc));
      const oldBranch = String(sourceSnapshot.data()?.branchId || '');
      if (!currentDocs.has(oldBranch)) currentDocs.set(oldBranch,sourceSnapshot as FirebaseFirestore.QueryDocumentSnapshot);
      const branchStocks = stocks.map((entry: {branchId:string;stock:number;reorder:number})=>{
        const previous = currentDocs.get(entry.branchId)?.data();
        return {branchId:entry.branchId,stock:entry.stock,reorder:entry.reorder,
          outOfStock:entry.stock===0,
          outOfStockAt:entry.stock===0?(previous?.outOfStockAt||now):null};
      });
      const primary = branchStocks[0];
      const createdAt = sourceSnapshot.data()?.createdAt || now;
      const product = {
        name, nameLower:name.toLowerCase(), description:String(body.description||''),
        imageUrl:siteConfig.imageUpload?String(body.imageUrl||''):String(sourceSnapshot.data()?.imageUrl||''),
        sellingPrice,buyingPrice,category:String(body.category||'General'),
        branchId:primary.branchId,branchIds:branchStocks.map((entry)=>entry.branchId),branchStocks,
        stock:primary.stock,reorder:primary.reorder,
        hasOutOfStockStock:branchStocks.some((entry)=>entry.stock===0),
        outOfStock:branchStocks.every((entry)=>entry.stock===0),
        outOfStockAt:branchStocks.every((entry)=>entry.stock===0)?now:null,
        createdAt,updatedAt:now,
      };
      for (const doc of groupSnapshot.docs) if (doc.id !== sourceRef.id) tx.delete(doc.ref);
      tx.set(sourceRef, product);
    });
    return NextResponse.json({ok:true});
  }
  const updates = { ...body, updatedAt: new Date().toISOString() };
  if (updates.sellingPrice != null) updates.sellingPrice = Number(updates.sellingPrice);
  if (updates.buyingPrice != null) updates.buyingPrice = Number(updates.buyingPrice);
  if (updates.stock !== undefined) updates.stock = Number(updates.stock);
  if (updates.reorder !== undefined) updates.reorder = Number(updates.reorder);
  for (const key of Object.keys(updates)) if (!['name','description','imageUrl','sellingPrice','buyingPrice','stock','reorder','category','branchId','updatedAt'].includes(key)) delete updates[key];
  if (updates.stock !== undefined && (!Number.isFinite(updates.stock) || updates.stock < 0)) return NextResponse.json({ error: 'Stock must be a non-negative number' }, { status: 400 });
  if (updates.stock !== undefined && !Number.isSafeInteger(updates.stock)) return NextResponse.json({ error: 'Stock must be a whole number' }, { status: 400 });
  if (updates.reorder !== undefined && (!Number.isSafeInteger(updates.reorder) || updates.reorder < 0)) return NextResponse.json({error:'Restock point must be a non-negative whole number'},{status:400});
  if (updates.name !== undefined) {
    if (typeof updates.name !== 'string' || !updates.name.trim() || updates.name.trim().length > 160) return NextResponse.json({ error:'Product name must be between 1 and 160 characters' }, { status:400 });
    updates.name = updates.name.trim();
  }
  if (updates.branchId !== undefined) {
    if (typeof updates.branchId !== 'string') return NextResponse.json({ error: 'Invalid branch' }, { status: 400 });
    const branchExists = providerFor('products') === 'supabase'
      ? (await supabaseRest<Array<unknown>>(`branches?select=id&id=eq.${encodeURIComponent(updates.branchId)}&limit=1`)).length > 0
      : (await adminDb.collection('branches').doc(updates.branchId).get()).exists;
    if (!branchExists) return NextResponse.json({ error: 'Invalid branch' }, { status: 400 });
  }

  if (providerFor('products') === 'supabase') {
    const currentRows = await supabaseRest<Array<Record<string,unknown>>>(`products?select=stock,reorder,out_of_stock_at&id=eq.${encodeURIComponent(id)}&limit=1`);
    if (!currentRows.length) return NextResponse.json({ error:'Product not found' }, { status:404 });
    if (updates.stock !== undefined) {
      updates.outOfStock = updates.stock === 0;
      updates.outOfStockAt = updates.stock === 0 ? (currentRows[0].out_of_stock_at || new Date().toISOString()) : null;
    }
    const targetStock = updates.stock !== undefined ? Number(updates.stock) : Number(currentRows[0].stock);
    const targetReorder = updates.reorder !== undefined ? Number(updates.reorder) : Number(currentRows[0].reorder);
    if (targetReorder > targetStock) return NextResponse.json({error:'Restock point cannot be greater than stock'},{status:400});
    const columns: Record<string,string> = { name:'name', description:'description', imageUrl:'image_url', sellingPrice:'selling_price', buyingPrice:'buying_price', stock:'stock', reorder:'reorder', category:'category', branchId:'branch_id', updatedAt:'updated_at', outOfStock:'out_of_stock', outOfStockAt:'out_of_stock_at' };
    const row: Record<string,unknown> = {};
    for (const [key,value] of Object.entries(updates)) if (columns[key]) row[columns[key]] = value;
    const updated = await supabaseRest<Array<Record<string,unknown>>>(`products?id=eq.${encodeURIComponent(id)}`, { method:'PATCH', headers:{ Prefer:'return=representation' }, body:JSON.stringify(row) });
    if (!updated.length) return NextResponse.json({ error:'Product not found' }, { status:404 });
    return NextResponse.json({ ok:true });
  }

  const docRef = adminDb.collection('products').doc(id);
  const doc = await docRef.get();
  if (doc.exists) {
    const prod = doc.data()!;
    if (updates.name !== undefined) updates.nameLower = String(updates.name).toLowerCase();
    const newStock = updates.stock !== undefined ? updates.stock : prod.stock;
    if (updates.stock !== undefined) {
      updates.outOfStock = newStock === 0;
      updates.outOfStockAt = newStock === 0 ? (prod.outOfStockAt || new Date().toISOString()) : null;
    }
    const reorderVal = updates.reorder !== undefined ? updates.reorder : (Number.isFinite(prod.reorder) ? prod.reorder : 5);
    if (reorderVal > newStock) return NextResponse.json({error:'Restock point cannot be greater than stock'},{status:400});
    if (newStock <= reorderVal) {
      const title = newStock === 0 ? 'Out of Stock' : 'Low Stock Alert';
      const message = `${updates.name || prod.name} has been updated to ${newStock} units left at branch ${updates.branchId || prod.branchId}`;
      const type = newStock === 0 ? 'danger' : 'warning';

      await adminDb.collection('notifications').add({
        type,
        title,
        message,
        branchId: updates.branchId || prod.branchId,
        productId: id,
        read: false,
        createdAt: new Date().toISOString(),
      });

      await triggerAdminPush({
        title,
        body: message,
        icon: '/favicon.png',
        badge: '/favicon.png',
        tag: type,
        url: '/admin/notifications',
      });
    }
  }

  await docRef.update(updates);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!hasAdminAccess(session) || !hasPermission(session, 'inventory'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const requestedBranch=req.nextUrl.searchParams.get('branchId');

  if (providerFor('products') === 'supabase') {
    let rows = await supabaseRest<Array<Record<string,unknown>>>(`products?select=id,image_url,group_id,branch_ids,branch_stocks&id=eq.${encodeURIComponent(id)}&limit=1`);
    // branchProductId is the current per-branch alias. Older records used
    // productId or id; resolve all aliases to the canonical product row.
    for (const alias of ['branchProductId','productId','id']) {
      if (rows.length) break;
      rows = await supabaseRest<Array<Record<string,unknown>>>(`products?select=id,image_url,group_id,branch_ids,branch_stocks&branch_stocks.cs.${encodeURIComponent(JSON.stringify([{[alias]:id}]))}&limit=1`);
    }
    if (!rows.length) return NextResponse.json({ error:'Product not found' }, { status:404 });
    const canonicalId=String(rows[0].id);
    if(Array.isArray(rows[0].branch_stocks)&&requestedBranch){
      const current=rows[0].branch_stocks as Array<Record<string,unknown>>;
      if(!current.some(entry=>entry.branchId===requestedBranch))return NextResponse.json({error:'Product is not linked to that branch'},{status:404});
      const next=current.filter(entry=>entry.branchId!==requestedBranch);
      if(next.length){await supabaseRest(`products?id=eq.${encodeURIComponent(canonicalId)}`,{method:'PATCH',body:JSON.stringify({branch_stocks:next,branch_ids:next.map(entry=>entry.branchId),branch_id:next[0].branchId,stock:next[0].stock,reorder:next[0].reorder,has_out_of_stock_stock:next.some(entry=>entry.stock===0),out_of_stock:next.every(entry=>entry.stock===0),out_of_stock_at:next.every(entry=>entry.stock===0)?new Date().toISOString():null,updated_at:new Date().toISOString()})});return NextResponse.json({ok:true,removedBranch:requestedBranch});}
    }
    await supabaseRest(`products?id=eq.${encodeURIComponent(canonicalId)}`, { method:'DELETE' });
    const imageUrl = String(rows[0].image_url || '');
    const groupId=String(rows[0].group_id||rows[0].id);
    const siblings=await supabaseRest<Array<unknown>>(`products?select=id&group_id=eq.${encodeURIComponent(groupId)}&limit=1`);
    if (!siblings.length&&imageUrl.includes('cloudinary.com')) deleteCloudinaryImage(imageUrl).catch(err => console.error('[Product DELETE] Cloudinary cleanup error:', err));
    return NextResponse.json({ ok:true });
  }

  // Fetch the product to get its imageUrl before deleting
  let doc = await adminDb.collection('products').doc(id).get();
  if(!doc.exists){
    for(const alias of ['branchProductId','productId','id']){
      const legacy=await adminDb.collection('products').where('branchStocks','array-contains', {[alias]:id}).limit(1).get();
      if(!legacy.empty){doc=legacy.docs[0] as FirebaseFirestore.DocumentSnapshot;break;}
    }
  }
  if (!doc.exists) {
    return NextResponse.json({ error: 'Product not found' }, { status: 404 });
  }

  const product = doc.data()!;
  if(Array.isArray(product.branchStocks)&&requestedBranch){
    if(!(product.branchStocks as Array<Record<string,unknown>>).some(entry=>entry.branchId===requestedBranch))return NextResponse.json({error:'Product is not linked to that branch'},{status:404});
    const next=(product.branchStocks as Array<Record<string,unknown>>).filter(entry=>entry.branchId!==requestedBranch);
    if(next.length){await doc.ref.update({branchStocks:next,branchIds:next.map(entry=>entry.branchId),branchId:next[0].branchId,stock:next[0].stock,reorder:next[0].reorder,hasOutOfStockStock:next.some(entry=>entry.stock===0),outOfStock:next.every(entry=>entry.stock===0),outOfStockAt:next.every(entry=>entry.stock===0)?new Date().toISOString():null,updatedAt:new Date().toISOString()});return NextResponse.json({ok:true,removedBranch:requestedBranch});}
  }
  const imageUrl: string = product.imageUrl || '';
  const groupId=String(product.groupId||doc.id);

  // Delete from Firestore
  await doc.ref.delete();

  // Delete from Cloudinary (fire-and-forget — don't block response on this)
  const siblings=await adminDb.collection('products').where('groupId','==',groupId).limit(2).get();
  const hasSibling=siblings.docs.some((row)=>row.id!==id);
  if (!hasSibling&&imageUrl && imageUrl.includes('cloudinary.com')) {
    deleteCloudinaryImage(imageUrl).catch((err) => {
      console.error('[Product DELETE] Cloudinary cleanup error:', err);
    });
  }

  return NextResponse.json({ ok: true });
}
