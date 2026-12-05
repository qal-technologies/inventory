-- Run once in the Supabase SQL editor. Re-runnable: tables/indexes/functions
-- are created conditionally, and policies are replaced by stable names.
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create table if not exists public.branches (
  id text primary key,
  name text not null,
  address text not null default '',
  payment_account text not null default '',
  payment_bank text not null default '',
  payment_account_name text not null default '',
  key_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.branches add column if not exists is_active boolean not null default true;
alter table public.branches add column if not exists name text not null default '';
alter table public.branches add column if not exists address text not null default '';
alter table public.branches add column if not exists payment_account text not null default '';
alter table public.branches add column if not exists payment_bank text not null default '';
alter table public.branches add column if not exists payment_account_name text not null default '';
alter table public.branches add column if not exists key_hash text;
alter table public.branches add column if not exists workers jsonb not null default '[]'::jsonb;
alter table public.branches add column if not exists created_at timestamptz not null default now();
alter table public.branches add column if not exists updated_at timestamptz not null default now();

-- Atomically update the branch-embedded worker counters after a committed sale.
-- This avoids lost increments when two staff members sell concurrently.
create or replace function public.increment_worker_sales(
  p_branch_id text, p_worker_id text, p_month text
) returns boolean
language plpgsql security definer set search_path=public as $$
declare
  changed integer;
begin
  if p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid worker sales month';
  end if;
  update public.branches b
  set workers = coalesce((
    select jsonb_agg(
      case when w.value->>'id' = p_worker_id then
        w.value || jsonb_build_object(
          'salesCount', coalesce((w.value->>'salesCount')::integer, 0) + 1,
          'monthlySales', coalesce(w.value->'monthlySales', '{}'::jsonb) ||
            jsonb_build_object(
              p_month,
              coalesce((w.value->'monthlySales'->>p_month)::integer, 0) + 1
            )
        )
      else w.value end
      order by w.ordinality
    )
    from jsonb_array_elements(coalesce(b.workers, '[]'::jsonb))
      with ordinality as w(value, ordinality)
  ), '[]'::jsonb), updated_at = now()
  where b.id = p_branch_id
    and exists (
      select 1 from jsonb_array_elements(coalesce(b.workers, '[]'::jsonb)) as worker(value)
      where worker.value->>'id' = p_worker_id
    );
  get diagnostics changed = row_count;
  return changed = 1;
end $$;

create table if not exists public.products (
  id text primary key default gen_random_uuid()::text,
  group_id text,
  branch_id text not null references public.branches(id) on delete cascade,
  name text not null,
  description text not null default '',
  image_url text not null default '',
  selling_price numeric(14,2) not null check (selling_price >= 0),
  buying_price numeric(14,2) not null check (buying_price >= 0),
  reorder integer not null default 0 check (reorder >= 0),
  stock integer not null default 0 check (stock >= 0),
  category text not null default 'General',
  out_of_stock boolean not null default false,
  out_of_stock_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.products add column if not exists branch_id text;
alter table public.products add column if not exists branch_ids text[];
alter table public.products add column if not exists branch_stocks jsonb;
alter table public.products add column if not exists has_out_of_stock_stock boolean not null default false;
alter table public.products add column if not exists group_id text;
alter table public.products add column if not exists name text not null default '';
alter table public.products add column if not exists description text not null default '';
alter table public.products add column if not exists image_url text not null default '';
alter table public.products add column if not exists selling_price numeric(14,2) not null default 0;
alter table public.products add column if not exists buying_price numeric(14,2) not null default 0;
alter table public.products add column if not exists reorder integer not null default 0;
alter table public.products add column if not exists stock integer not null default 0;
alter table public.products add column if not exists category text not null default 'General';
alter table public.products add column if not exists out_of_stock boolean not null default false;
alter table public.products add column if not exists out_of_stock_at timestamptz;
alter table public.products add column if not exists created_at timestamptz not null default now();
alter table public.products add column if not exists updated_at timestamptz not null default now();
create index if not exists products_branch_created_idx on public.products(branch_id, created_at desc, id);
create index if not exists products_branch_ids_gin_idx on public.products using gin(branch_ids);
create index if not exists products_group_branch_idx on public.products(group_id, branch_id);
create unique index if not exists products_group_branch_unique_idx on public.products(group_id, branch_id) where group_id is not null;
create index if not exists products_branch_name_idx on public.products(branch_id, lower(name));
create index if not exists products_name_trgm_idx on public.products using gin (name gin_trgm_ops);
create table if not exists public.product_changes (
  id bigserial primary key,
  product_id text not null,
  branch_id text not null,
  operation text not null check (operation in ('insert','update','delete')),
  payload jsonb,
  created_at timestamptz not null default now()
);
alter table public.product_changes add column if not exists product_id text;
alter table public.product_changes add column if not exists branch_id text;
alter table public.product_changes add column if not exists operation text;
alter table public.product_changes add column if not exists payload jsonb;
alter table public.product_changes add column if not exists created_at timestamptz not null default now();
create index if not exists product_changes_branch_id_idx on public.product_changes(branch_id,id);
alter table public.product_changes enable row level security;
create or replace function public.log_product_change() returns trigger language plpgsql security definer set search_path=public as $$
declare
  target_branch text;
  previous_branch text;
begin
  if (tg_op='DELETE') then
    foreach previous_branch in array coalesce(old.branch_ids,array[old.branch_id]) loop
      insert into public.product_changes(product_id,branch_id,operation,payload) values(old.id,previous_branch,'delete',null);
    end loop;
    return old;
  end if;
  if tg_op='UPDATE' and old.branch_stocks is not null then
    foreach previous_branch in array coalesce(old.branch_ids,array[old.branch_id]) loop
      if not (previous_branch=any(coalesce(new.branch_ids,array[new.branch_id]))) then
        insert into public.product_changes(product_id,branch_id,operation,payload) values(old.id,previous_branch,'delete',null);
      end if;
    end loop;
  end if;
  foreach target_branch in array coalesce(new.branch_ids,array[new.branch_id]) loop
    insert into public.product_changes(product_id,branch_id,operation,payload)
    values(new.id,target_branch,case when tg_op='INSERT' then 'insert' else 'update' end,to_jsonb(new));
  end loop;
  return new;
end $$;
drop trigger if exists products_log_change on public.products;
create trigger products_log_change after insert or update or delete on public.products for each row execute function public.log_product_change();

create or replace function public.upsert_product_group(
  p_group_id text, p_primary_id text, p_name text, p_description text,
  p_image_url text, p_selling_price numeric, p_buying_price numeric,
  p_reorder integer, p_category text, p_stocks jsonb
) returns setof public.products
language plpgsql security definer set search_path=public as $$
declare
  item jsonb;
  current_row public.products%rowtype;
  target_branch text;
  target_stock integer;
  target_reorder integer;
  primary_stock jsonb;
  next_stocks jsonb := '[]'::jsonb;
  target_branch_ids text[] := array[]::text[];
  previous_out_at timestamptz;
  now_at timestamptz := now();
begin
  if jsonb_typeof(p_stocks) <> 'array' or jsonb_array_length(p_stocks) not between 1 and 8 then
    raise exception 'Choose stock for 1 to 8 branches';
  end if;
  perform pg_advisory_xact_lock(hashtext(coalesce(p_group_id,p_primary_id)));
  if (select count(distinct value->>'branchId') from jsonb_array_elements(p_stocks)) <> jsonb_array_length(p_stocks) then
    raise exception 'Each branch may be selected only once';
  end if;
  select * into current_row from public.products
    where id=p_primary_id or group_id=p_group_id
    order by (id=p_primary_id) desc,created_at asc limit 1 for update;
  for item in select value from jsonb_array_elements(p_stocks) loop
    target_branch := item->>'branchId';
    target_stock := (item->>'stock')::integer;
    target_reorder := coalesce((item->>'reorder')::integer,p_reorder,0);
    if target_branch is null or target_stock < 0 or target_reorder < 0 or target_reorder > target_stock then
      raise exception 'Restock point cannot exceed branch stock';
    end if;
    if not exists(select 1 from public.branches where id=target_branch and is_active=true) then
      raise exception 'Selected branch does not exist or is disabled';
    end if;
    previous_out_at := null;
    if current_row.id is not null and current_row.branch_stocks is not null then
      select nullif(value->>'outOfStockAt','')::timestamptz into previous_out_at
      from jsonb_array_elements(current_row.branch_stocks) where value->>'branchId'=target_branch limit 1;
    elsif current_row.id is not null then
      select out_of_stock_at into previous_out_at from public.products
      where group_id=p_group_id and branch_id=target_branch limit 1;
    end if;
    next_stocks := next_stocks || jsonb_build_array(jsonb_build_object(
      'branchId',target_branch,'stock',target_stock,'reorder',target_reorder,
      'outOfStock',target_stock=0,
      'outOfStockAt',case when target_stock=0 then coalesce(previous_out_at,now_at)::text else null end
    ));
    target_branch_ids := array_append(target_branch_ids,target_branch);
  end loop;
  primary_stock := next_stocks->0;
  if current_row.id is not null then
    update public.products set group_id=null,branch_ids=target_branch_ids,branch_stocks=next_stocks,
      branch_id=primary_stock->>'branchId',name=p_name,description=coalesce(p_description,''),
      image_url=coalesce(p_image_url,''),selling_price=p_selling_price,buying_price=p_buying_price,
      reorder=(primary_stock->>'reorder')::integer,stock=(primary_stock->>'stock')::integer,
      category=coalesce(p_category,'General'),has_out_of_stock_stock=exists(
        select 1 from jsonb_array_elements(next_stocks) entry where (entry->>'stock')::integer=0
      ),out_of_stock=not exists(
        select 1 from jsonb_array_elements(next_stocks) entry where (entry->>'stock')::integer>0
      ),out_of_stock_at=case when not exists(
        select 1 from jsonb_array_elements(next_stocks) entry where (entry->>'stock')::integer>0
      ) then now_at else null end,updated_at=now_at where id=current_row.id;
    delete from public.products where group_id=p_group_id and id<>current_row.id;
    return query select * from public.products where id=current_row.id;
  else
    insert into public.products(id,branch_id,branch_ids,branch_stocks,name,description,image_url,selling_price,buying_price,reorder,stock,category,has_out_of_stock_stock,out_of_stock,out_of_stock_at,created_at,updated_at)
    values(p_primary_id,primary_stock->>'branchId',target_branch_ids,next_stocks,p_name,coalesce(p_description,''),coalesce(p_image_url,''),p_selling_price,p_buying_price,(primary_stock->>'reorder')::integer,(primary_stock->>'stock')::integer,coalesce(p_category,'General'),exists(select 1 from jsonb_array_elements(next_stocks) entry where (entry->>'stock')::integer=0),not exists(select 1 from jsonb_array_elements(next_stocks) entry where (entry->>'stock')::integer>0),case when not exists(select 1 from jsonb_array_elements(next_stocks) entry where (entry->>'stock')::integer>0) then now_at else null end,now_at,now_at);
    return query select * from public.products where id=p_primary_id;
  end if;
end $$;

create table if not exists public.user_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  name text not null,
  role text not null check (role in ('admin','staff')),
  access text not null default 'staff-all',
  branch_id text references public.branches(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.user_access add column if not exists email text;
alter table public.user_access add column if not exists name text not null default '';
alter table public.user_access add column if not exists role text not null default 'staff';
alter table public.user_access add column if not exists access text not null default 'staff-all';
alter table public.user_access add column if not exists branch_id text;
alter table public.user_access add column if not exists active boolean not null default true;
alter table public.user_access add column if not exists created_at timestamptz not null default now();
alter table public.user_access add column if not exists updated_at timestamptz not null default now();
create index if not exists user_access_branch_idx on public.user_access(branch_id, active);

create table if not exists public.sale_stock_reservations (
  sale_id text primary key,
  branch_id text not null,
  payload jsonb not null,
  request_hash text not null,
  status text not null default 'pending' check (status in ('pending','finalized','rolled_back')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sale_stock_reservations add column if not exists branch_id text;
alter table public.sale_stock_reservations add column if not exists payload jsonb;
alter table public.sale_stock_reservations add column if not exists status text not null default 'pending';
alter table public.sale_stock_reservations add column if not exists created_at timestamptz not null default now();
alter table public.sale_stock_reservations add column if not exists updated_at timestamptz not null default now();
alter table public.sale_stock_reservations add column if not exists request_hash text not null default '';

create or replace function public.app_role() returns text language sql stable as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')
$$;
create or replace function public.app_branch_id() returns text language sql stable as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'branch_id', '')
$$;
drop policy if exists product_changes_read_scope on public.product_changes;
create policy product_changes_read_scope on public.product_changes for select to authenticated
  using (public.app_role() in ('admin','developer') or branch_id=public.app_branch_id());
alter table public.branches enable row level security;
alter table public.products enable row level security;
alter table public.user_access enable row level security;
alter table public.sale_stock_reservations enable row level security;
drop policy if exists branches_read_scope on public.branches;
create policy branches_read_scope on public.branches for select to authenticated
  using (public.app_role() in ('admin','developer') or id = public.app_branch_id());
drop policy if exists branches_admin_write on public.branches;
create policy branches_admin_write on public.branches for all to authenticated
  using (public.app_role() in ('admin','developer')) with check (public.app_role() in ('admin','developer'));
drop policy if exists products_read_scope on public.products;
create policy products_read_scope on public.products for select to authenticated
  using (public.app_role() in ('admin','developer') or branch_id = public.app_branch_id() or public.app_branch_id() = any(coalesce(branch_ids, array[]::text[])));
drop policy if exists products_admin_write on public.products;
create policy products_admin_write on public.products for all to authenticated
  using (public.app_role() in ('admin','developer')) with check (public.app_role() in ('admin','developer'));
drop policy if exists user_access_self_or_admin on public.user_access;
create policy user_access_self_or_admin on public.user_access for select to authenticated
  using (user_id = auth.uid() or public.app_role() in ('admin','developer'));
drop policy if exists user_access_admin_write on public.user_access;
create policy user_access_admin_write on public.user_access for all to authenticated
  using (public.app_role() in ('admin','developer')) with check (public.app_role() in ('admin','developer'));
-- Reservations are server-only: no anon/authenticated policies. Service role bypasses RLS.

create or replace function public.reserve_sale_stock(p_sale_id text, p_branch_id text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
existing public.sale_stock_reservations%rowtype;
item jsonb;
product_row public.products%rowtype;
stock_entry jsonb;
stock_index bigint;
current_stock integer;
new_stock integer;
result_items jsonb := '[]'::jsonb;
qty integer;
request_hash text := encode(digest(p_items::text,'sha256'),'hex');
begin
  if not exists(select 1 from public.branches where id=p_branch_id and is_active=true) then
    raise exception 'Branch is unavailable';
  end if;
  select * into existing from public.sale_stock_reservations where sale_id=p_sale_id for update;
  if found then
    if existing.status='rolled_back' then raise exception 'Sale reservation was rolled back'; end if;
    if existing.request_hash<>request_hash or existing.branch_id<>p_branch_id then raise exception 'Sale idempotency key reused for a different request'; end if;
    return existing.payload;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Invalid sale item count'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    stock_entry := null;
    stock_index := null;
    qty := (item->>'qty')::integer;
    if qty < 1 then raise exception 'Invalid quantity'; end if;
    select * into product_row from public.products where id=item->>'productId' for update;
    if not found then raise exception 'Product not found for branch'; end if;
    if product_row.branch_stocks is not null then
      select value,ordinality into stock_entry,stock_index from jsonb_array_elements(product_row.branch_stocks) with ordinality where value->>'branchId'=p_branch_id;
      if stock_entry is null then raise exception 'Product not found for branch'; end if;
      current_stock := (stock_entry->>'stock')::integer;
    else
      if product_row.branch_id<>p_branch_id then raise exception 'Product not found for branch'; end if;
      current_stock := product_row.stock;
    end if;
    if current_stock < qty then raise exception 'Insufficient stock for %', product_row.name; end if;
    new_stock := current_stock-qty;
    if stock_entry is not null then
      stock_entry := stock_entry || jsonb_build_object('stock',new_stock,'outOfStock',new_stock=0,'outOfStockAt',case when new_stock=0 then coalesce(stock_entry->>'outOfStockAt',now()::text) else null end);
      update public.products set branch_stocks=jsonb_set(branch_stocks,array[(stock_index-1)::text],stock_entry,false),
        stock=case when branch_id=p_branch_id then new_stock else stock end,
        has_out_of_stock_stock=exists(select 1 from jsonb_array_elements(jsonb_set(branch_stocks,array[(stock_index-1)::text],stock_entry,false)) entry where (entry->>'stock')::integer=0),
        out_of_stock_at=case when (select bool_and((entry->>'stock')::integer=0) from jsonb_array_elements(jsonb_set(branch_stocks,array[(stock_index-1)::text],stock_entry,false)) entry) then now() else null end,
        out_of_stock=(select bool_and((entry->>'stock')::integer=0) from jsonb_array_elements(jsonb_set(branch_stocks,array[(stock_index-1)::text],stock_entry,false)) entry),updated_at=now() where id=product_row.id;
    else
      update public.products set stock=new_stock, out_of_stock=(new_stock=0),out_of_stock_at=case when new_stock=0 then coalesce(out_of_stock_at,now()) else null end,updated_at=now() where id=product_row.id;
    end if;
    result_items := result_items || jsonb_build_array(jsonb_build_object(
      'productId',product_row.id,'name',product_row.name,'qty',qty,
      'sellingPrice',product_row.selling_price,'buyingPrice',product_row.buying_price,'branchId',p_branch_id));
  end loop;
  insert into public.sale_stock_reservations(sale_id,branch_id,payload,status,request_hash)
    values(p_sale_id,p_branch_id,result_items,request_hash,'pending');
  return result_items;
end $$;
create or replace function public.finalize_sale_stock(p_sale_id text)
returns void language sql security definer set search_path = public as $$
  update public.sale_stock_reservations set status='finalized',updated_at=now()
  where sale_id=p_sale_id and status='pending'
$$;
create or replace function public.rollback_sale_stock(p_sale_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
reservation public.sale_stock_reservations%rowtype;
item jsonb;
entry jsonb;
entry_index bigint;
begin
  select * into reservation from public.sale_stock_reservations where sale_id=p_sale_id for update;
  if not found or reservation.status <> 'pending' then return; end if;
  for item in select value from jsonb_array_elements(reservation.payload) loop
    select value,ordinality into entry,entry_index from jsonb_array_elements((select branch_stocks from public.products where id=item->>'productId')) with ordinality where value->>'branchId'=reservation.branch_id;
    if entry is not null then
      entry:=entry||jsonb_build_object('stock',(entry->>'stock')::integer+(item->>'qty')::integer,'outOfStock',false,'outOfStockAt',null);
      update public.products set branch_stocks=jsonb_set(branch_stocks,array[(entry_index-1)::text],entry,false),stock=case when branch_id=reservation.branch_id then (entry->>'stock')::integer else stock end,has_out_of_stock_stock=exists(select 1 from jsonb_array_elements(jsonb_set(branch_stocks,array[(entry_index-1)::text],entry,false)) x where (x->>'stock')::integer=0),out_of_stock=false,updated_at=now() where id=item->>'productId';
    else
      update public.products set stock=stock+(item->>'qty')::integer,out_of_stock=false,out_of_stock_at=null,updated_at=now() where id=item->>'productId' and branch_id=reservation.branch_id;
    end if;
    entry:=null; entry_index:=null;
  end loop;
  update public.sale_stock_reservations set status='rolled_back',updated_at=now() where sale_id=p_sale_id;
end $$;
revoke all on function public.reserve_sale_stock(text,text,jsonb) from public, anon, authenticated;
revoke all on function public.increment_worker_sales(text,text,text) from public, anon, authenticated;
revoke all on function public.upsert_product_group(text,text,text,text,text,numeric,numeric,integer,text,jsonb) from public, anon, authenticated;
revoke all on function public.finalize_sale_stock(text) from public, anon, authenticated;
revoke all on function public.rollback_sale_stock(text) from public, anon, authenticated;
grant execute on function public.reserve_sale_stock(text,text,jsonb) to service_role;
grant execute on function public.increment_worker_sales(text,text,text) to service_role;
grant execute on function public.upsert_product_group(text,text,text,text,text,numeric,numeric,integer,text,jsonb) to service_role;
grant execute on function public.finalize_sale_stock(text) to service_role;
grant execute on function public.rollback_sale_stock(text) to service_role;
