create table public.asti_os_sales (
 id uuid primary key,
 product_id uuid not null,
 product_name text not null,
 color_index integer not null,
 variant_size text,
 variant_label text not null,
 stock_before integer not null check(stock_before>0),
 stock_after integer not null check(stock_after=stock_before-1),
 revenue_minor bigint not null check(revenue_minor between 1 and 100000000000),
 cost_minor bigint not null check(cost_minor between 1 and 100000000000),
 cost_entry_id uuid not null unique,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now()
);
alter table public.asti_os_sales enable row level security;
revoke all on public.asti_os_sales from public, anon, authenticated;
grant select,insert on public.asti_os_sales to authenticated;
create policy asti_sales_read on public.asti_os_sales for select to authenticated using ((select auth.uid()) is not null and (select public.is_fin_member()));
create policy asti_sales_add on public.asti_os_sales for insert to authenticated with check (created_by=(select auth.uid()) and (select public.is_admin()) and (select public.is_fin_member()));
create function public.asti_os_sell_one(p_request uuid,p_product uuid,p_version timestamptz,p_color integer,p_size text,p_revenue bigint,p_cost bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 p public.products%rowtype;
 old public.asti_os_sales%rowtype;
 c jsonb;
 pair record;
 i integer;
 total bigint:=0;
 n integer;
 mapped boolean:=false;
 label text;
 entry uuid:=gen_random_uuid();
 d date:=(now() at time zone 'Europe/Moscow')::date;
begin
 if auth.uid() is null or not public.is_admin() or not public.is_fin_member() then raise exception 'not_authorized' using errcode='42501';end if;
 if p_request is null or p_product is null or p_version is null or p_color is null or p_revenue is null or p_cost is null or p_revenue not between 1 and 100000000000 or p_cost not between 1 and 100000000000 then raise exception 'invalid_sale';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text,0));
 select * into old from public.asti_os_sales where id=p_request;
 if found then
  if old.created_by<>auth.uid() or old.product_id<>p_product or old.color_index<>p_color or old.variant_size is distinct from p_size or old.revenue_minor<>p_revenue or old.cost_minor<>p_cost then raise exception 'request_conflict';end if;
  return jsonb_build_object('id',old.id,'stock_after',old.stock_after,'replayed',true);
 end if;
 select * into p from public.products where id=p_product for update;
 if not found or p.updated_at<>p_version or not p.is_published or p.is_external or p.status<>'in_stock' or p.stock<=0 then raise exception 'stock_changed';end if;
 if jsonb_typeof(p.colors)<>'array' then raise exception 'invalid_variants';end if;
 for c in select value from jsonb_array_elements(p.colors) loop
  if jsonb_typeof(c->'stock_by_size')='object' then mapped:=true;end if;
 end loop;
 if mapped then
  if p_color<0 or p_color>=jsonb_array_length(p.colors) or p_size is null or length(p_size)=0 then raise exception 'invalid_variant';end if;
  for c in select value from jsonb_array_elements(p.colors) loop
   if jsonb_typeof(c->'stock_by_size') is distinct from 'object' then raise exception 'ambiguous_stock';end if;
   for pair in select * from jsonb_each(c->'stock_by_size') loop
    if jsonb_typeof(pair.value)<>'number' or (pair.value::text)!~'^[0-9]{1,10}$' then raise exception 'invalid_stock';end if;
    total:=total+(pair.value::text)::bigint;
   end loop;
  end loop;
  if total<>p.stock then raise exception 'ambiguous_stock';end if;
  c:=p.colors->p_color;
  n:=(c->'stock_by_size'->>p_size)::integer;
  if n is null or n<=0 then raise exception 'variant_unavailable';end if;
  label:=coalesce(c->>'name','Цвет')||' · '||p_size;
  p.colors:=jsonb_set(p.colors,array[p_color::text,'stock_by_size',p_size],to_jsonb(n-1),false);
 else
  if p_color<>-1 or p_size is not null or jsonb_array_length(p.colors)>1 then raise exception 'ambiguous_stock';end if;
  if cardinality(p.sizes)>1 then
   for i in 2..cardinality(p.sizes) loop
    if p.sizes[i] !~ '^\(.+\)$' then raise exception 'ambiguous_stock';end if;
   end loop;
  end if;
  label:=concat_ws(' · ',p.colors->0->>'name',array_to_string(p.sizes,' '));
 end if;
 update public.products set stock=p.stock-1,colors=p.colors,status=case when p.stock=1 then 'out_of_stock' else 'in_stock' end where id=p.id;
 insert into public.asti_os_ledger(id,day,kind,amount_minor,note) values
 (p_request,d,'sale',p_revenue,left('Продажа: '||p.name||' / '||label,300)),
 (entry,d,'cogs',p_cost,left('Себестоимость: '||p.name||' / '||label,300));
 insert into public.asti_os_sales(id,product_id,product_name,color_index,variant_size,variant_label,stock_before,stock_after,revenue_minor,cost_minor,cost_entry_id)
 values(p_request,p.id,p.name,p_color,p_size,label,p.stock,p.stock-1,p_revenue,p_cost,entry);
 return jsonb_build_object('id',p_request,'stock_after',p.stock-1,'replayed',false);
end;$$;
revoke all on function public.asti_os_sell_one(uuid,uuid,timestamptz,integer,text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.asti_os_sell_one(uuid,uuid,timestamptz,integer,text,bigint,bigint) to authenticated;
