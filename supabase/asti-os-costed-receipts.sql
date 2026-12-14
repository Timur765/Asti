create table public.asti_os_variant_costs(
 product_id uuid not null references public.products(id) on delete cascade,
 color_index integer not null check(color_index>=0),
 size text not null,
 stock_version timestamptz not null,
 units integer not null check(units>=0),
 cost_minor bigint not null check(cost_minor>=0),
 primary key(product_id,color_index,size)
);
alter table public.asti_os_variant_costs enable row level security;
revoke all on public.asti_os_variant_costs from public,anon,authenticated;
grant select,insert,update on public.asti_os_variant_costs to authenticated;
create policy cost_read on public.asti_os_variant_costs for select to authenticated using ((select auth.uid()) is not null and (select public.is_fin_member()) and (select public.is_admin()));
create policy cost_insert on public.asti_os_variant_costs for insert to authenticated with check ((select auth.uid()) is not null and (select public.is_fin_member()) and (select public.is_admin()));
create policy cost_update on public.asti_os_variant_costs for update to authenticated using ((select auth.uid()) is not null and (select public.is_fin_member()) and (select public.is_admin())) with check ((select auth.uid()) is not null and (select public.is_fin_member()) and (select public.is_admin()));
create function public.asti_os_receive_costed(p_purchase uuid,p_product uuid,p_version timestamptz,p_shipping bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare p public.products%rowtype; a public.products%rowtype; r jsonb; e public.asti_os_supply_events%rowtype; item record; prev public.asti_os_variant_costs%rowtype; n integer; old_n integer; i integer; pair record; added bigint; added_n bigint;
begin
 if auth.uid() is null or not public.is_admin() or not public.is_fin_member() then raise exception 'not_authorized' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supply:'||p_purchase::text,0));
 select * into e from public.asti_os_supply_events where purchase_id=p_purchase and stage='received';
 if found then return public.asti_os_supply_step(p_purchase,'received',p_product,p_version,p_shipping);end if;
 select * into p from public.products where id=p_product for update;
 if not found or p.updated_at is distinct from p_version then raise exception 'stock_changed';end if;
 r:=public.asti_os_supply_step(p_purchase,'received',p_product,p_version,p_shipping);
 select * into a from public.products where id=p_product;
 select * into e from public.asti_os_supply_events where purchase_id=p_purchase and stage='received';
 for i in 0..jsonb_array_length(a.colors)-1 loop
  for pair in select * from jsonb_each(a.colors->i->'stock_by_size') loop
   n:=(pair.value::text)::integer;old_n:=coalesce((p.colors->i->'stock_by_size'->>pair.key)::integer,0);
   select coalesce(sum((v->>'total_minor')::bigint),0),coalesce(sum((v->>'qty')::bigint),0) into added,added_n from jsonb_array_elements(e.details) v where lower(btrim(v->>'color'))=lower(btrim(a.colors->i->>'name')) and v->>'size'=pair.key;
   select * into prev from public.asti_os_variant_costs where product_id=p.id and color_index=i and size=pair.key and stock_version=p.updated_at and units=old_n;
   if n>0 and n=old_n+added_n and (old_n=0 or found) then
    insert into public.asti_os_variant_costs(product_id,color_index,size,stock_version,units,cost_minor) values(p.id,i,pair.key,a.updated_at,n,case when old_n=0 then 0 else prev.cost_minor end+added)
    on conflict(product_id,color_index,size) do update set stock_version=excluded.stock_version,units=excluded.units,cost_minor=excluded.cost_minor;
   end if;
  end loop;
 end loop;
 return r;
end;$$;
create function public.asti_os_receive_new(p_purchase uuid,p_shipping bigint,p_name text,p_category text,p_price integer,p_images text[],p_description text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.asti_os_ledger%rowtype; e public.asti_os_supply_events%rowtype; p public.products%rowtype; d jsonb; v jsonb; colors jsonb:='[]'; sizes text[]:='{}'; color_name text; sz text; idx integer; i integer; c jsonb; img text; r jsonb;
begin
 if auth.uid() is null or not public.is_admin() or not public.is_fin_member() then raise exception 'not_authorized' using errcode='42501';end if;
 if p_purchase is null or p_shipping is null or p_shipping not between 0 and 100000000000 then raise exception 'invalid_receipt';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supply:'||p_purchase::text,0));
 select * into e from public.asti_os_supply_events where purchase_id=p_purchase and stage='received';
 if found then return jsonb_build_object('stage','received','product_id',e.product_id,'replayed',true);end if;
 select * into l from public.asti_os_ledger where id=p_purchase and kind='purchase' and amount_minor>0 and purchase_details is not null;
 if not found or not exists(select 1 from public.asti_os_supply_events where purchase_id=p_purchase and stage='arrived') then raise exception 'purchase_not_arrived';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 200 or p_price is null or p_price<=0 or p_category is null or p_category not in ('jackets','tshirts','polo','zip','hoodies','sweaters','jeans','pants','shorts','shirts','suits','shoes','hats','bags') or p_images is null or cardinality(p_images) not between 1 and 15 or char_length(coalesce(p_description,''))>3000 then raise exception 'invalid_product';end if;
 foreach img in array p_images loop
  if img is null or length(img)>2000 or img !~ '^https://(asti-shop[.]ru|cdn[.]jsdelivr[.]net|vmxpylqftsjyzlavoqfj[.]supabase[.]co)/[^[:space:]]+$' then raise exception 'invalid_image';end if;
 end loop;
 d:=coalesce(l.purchase_details->'variants',jsonb_build_array(l.purchase_details));
 if jsonb_typeof(d)<>'array' or jsonb_array_length(d) not between 1 and 40 then raise exception 'invalid_variants';end if;
 for v in select value from jsonb_array_elements(d) loop
  color_name:=btrim(coalesce(v->>'color',''));sz:=btrim(coalesce(v->>'size',''));
  if char_length(color_name) not between 1 and 80 or char_length(sz) not between 1 and 40 then raise exception 'variant_missing';end if;
  idx:=-1;
  if jsonb_array_length(colors)>0 then
   for i in 0..jsonb_array_length(colors)-1 loop
    if lower(colors->i->>'name')=lower(color_name) then idx:=i;exit;end if;
   end loop;
  end if;
  if idx=-1 then colors:=colors||jsonb_build_array(jsonb_build_object('name',color_name,'sizes',jsonb_build_array(sz),'stock_by_size',jsonb_build_object(sz,0)));
  else
   c:=colors->idx;
   if not (c->'stock_by_size' ? sz) then
    c:=jsonb_set(c,'{sizes}',(c->'sizes')||jsonb_build_array(sz));
    c:=jsonb_set(c,array['stock_by_size',sz],'0'::jsonb,true);
    colors:=jsonb_set(colors,array[idx::text],c,false);
   end if;
  end if;
  if not sz=any(sizes) then sizes:=array_append(sizes,sz);end if;
 end loop;
 insert into public.products(name,description,category,price,images,colors,sizes,stock,status,is_published,is_external,is_new)
 values(btrim(p_name),coalesce(p_description,''),p_category,p_price,p_images,colors,sizes,0,'out_of_stock',true,false,true) returning * into p;
 r:=public.asti_os_receive_costed(p_purchase,p.id,p.updated_at,p_shipping);
 return r||jsonb_build_object('product_id',p.id);
end;$$;
create function public.asti_os_sell_costed(p_request uuid,p_product uuid,p_version timestamptz,p_color integer,p_size text,p_revenue bigint,p_cost bigint,p_auto boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare p public.products%rowtype; a public.products%rowtype; c public.asti_os_variant_costs%rowtype; old public.asti_os_sales%rowtype; r jsonb; n integer; quoted bigint; known boolean:=false;
begin
 if auth.uid() is null or not public.is_admin() or not public.is_fin_member() then raise exception 'not_authorized' using errcode='42501';end if;
 if p_request is null or p_auto is null then raise exception 'invalid_sale';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text,0));
 select * into old from public.asti_os_sales where id=p_request;
 if found then return public.asti_os_sell_one(p_request,p_product,p_version,p_color,p_size,p_revenue,case when p_auto then old.cost_minor else p_cost end);end if;
 select * into p from public.products where id=p_product for update;
 if not found or p.updated_at is distinct from p_version then raise exception 'stock_changed';end if;
 if p_color>=0 then
  n:=(p.colors->p_color->'stock_by_size'->>p_size)::integer;
  select * into c from public.asti_os_variant_costs where product_id=p.id and color_index=p_color and size=p_size and stock_version=p.updated_at and units=n and units>0;
  known:=found;
  if known then quoted:=round(c.cost_minor::numeric/c.units)::bigint;end if;
 end if;
 if p_auto and (not known or quoted<1 or p_cost is distinct from quoted) then raise exception 'cost_changed';end if;
 r:=public.asti_os_sell_one(p_request,p_product,p_version,p_color,p_size,p_revenue,p_cost);
 select * into a from public.products where id=p.id;
 update public.asti_os_variant_costs set stock_version=a.updated_at where product_id=p.id and stock_version=p.updated_at and not (color_index=p_color and size is not distinct from p_size);
 if known and p_cost=quoted then
  update public.asti_os_variant_costs set stock_version=a.updated_at,units=units-1,cost_minor=cost_minor-p_cost where product_id=p.id and color_index=p_color and size=p_size;
 end if;
 return r;
end;$$;
revoke all on function public.asti_os_receive_costed(uuid,uuid,timestamptz,bigint),public.asti_os_receive_new(uuid,bigint,text,text,integer,text[],text),public.asti_os_sell_costed(uuid,uuid,timestamptz,integer,text,bigint,bigint,boolean) from public,anon;
grant execute on function public.asti_os_receive_costed(uuid,uuid,timestamptz,bigint),public.asti_os_receive_new(uuid,bigint,text,text,integer,text[],text),public.asti_os_sell_costed(uuid,uuid,timestamptz,integer,text,bigint,bigint,boolean) to authenticated;
notify pgrst,'reload schema';