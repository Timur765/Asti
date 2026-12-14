create table public.asti_os_supply_events (
 purchase_id uuid not null references public.asti_os_ledger(id),
 stage text not null check(stage in ('transit','arrived','received')),
 product_id uuid references public.products(id),
 quantity integer,
 shipping_minor bigint,
 total_cost_minor bigint,
 details jsonb,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 primary key(purchase_id,stage),
 check ((stage='received' and product_id is not null and quantity>0 and shipping_minor>=0 and total_cost_minor>0 and details is not null) or (stage<>'received' and product_id is null and quantity is null and shipping_minor is null and total_cost_minor is null and details is null))
);
alter table public.asti_os_supply_events enable row level security;
revoke all on public.asti_os_supply_events from public,anon,authenticated;
grant select on public.asti_os_supply_events to authenticated;
grant insert(purchase_id,stage,product_id,quantity,shipping_minor,total_cost_minor,details) on public.asti_os_supply_events to authenticated;
create policy supply_read on public.asti_os_supply_events for select to authenticated using ((select auth.uid()) is not null and (select public.is_fin_member()));
create policy supply_add on public.asti_os_supply_events for insert to authenticated with check (created_by=(select auth.uid()) and (select public.is_fin_member()) and (select public.is_admin()));
create function public.asti_os_supply_step(p_purchase uuid,p_stage text,p_product uuid default null,p_version timestamptz default null,p_shipping bigint default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 l public.asti_os_ledger%rowtype;
 p public.products%rowtype;
 d jsonb; v jsonb; c jsonb; pair record; matched integer; idx integer; i integer;
 sz text; n integer; total bigint:=0; units integer:=0; sum_goods bigint:=0; grams bigint:=0; known_weight boolean:=true;
 new_colors jsonb; received jsonb:='[]'; cost bigint; share bigint; rem_goods bigint; rem_ship bigint; pos integer:=0; len integer; row_goods bigint; row_grams bigint;
 existing public.asti_os_supply_events%rowtype;
begin
 if auth.uid() is null or not public.is_admin() or not public.is_fin_member() then raise exception 'not_authorized' using errcode='42501';end if;
 if p_purchase is null or p_stage is null or p_stage not in ('transit','arrived','received') then raise exception 'invalid_stage';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supply:'||p_purchase::text,0));
 select * into l from public.asti_os_ledger where id=p_purchase and kind='purchase' and amount_minor>0 and purchase_details is not null;
 if not found then raise exception 'purchase_missing';end if;
 select * into existing from public.asti_os_supply_events where purchase_id=p_purchase and stage=p_stage;
 if found then
  if p_stage='received' and (existing.product_id is distinct from p_product or existing.shipping_minor is distinct from p_shipping) then raise exception 'already_received';end if;
  return jsonb_build_object('stage',p_stage,'replayed',true);
 end if;
 if p_stage in ('arrived','received') and not exists(select 1 from public.asti_os_supply_events where purchase_id=p_purchase and stage=case when p_stage='arrived' then 'transit' else 'arrived' end) then raise exception 'previous_stage_required';end if;
 if p_stage<>'received' then
  insert into public.asti_os_supply_events(purchase_id,stage) values(p_purchase,p_stage);
  return jsonb_build_object('stage',p_stage,'replayed',false);
 end if;
 if p_product is null or p_version is null or p_shipping is null or p_shipping not between 0 and 100000000000 then raise exception 'invalid_receipt';end if;
 select * into p from public.products where id=p_product for update;
 if not found or p.updated_at<>p_version or not p.is_published or p.is_external or p.status not in ('in_stock','out_of_stock') then raise exception 'stock_changed';end if;
 if jsonb_typeof(p.colors)<>'array' or jsonb_array_length(p.colors)=0 then raise exception 'ambiguous_stock';end if;
 for c in select value from jsonb_array_elements(p.colors) loop
  if jsonb_typeof(c->'stock_by_size') is distinct from 'object' then raise exception 'ambiguous_stock';end if;
  for pair in select * from jsonb_each(c->'stock_by_size') loop
   if jsonb_typeof(pair.value)<>'number' or (pair.value::text)!~'^[0-9]{1,10}$' then raise exception 'invalid_stock';end if;
   total:=total+(pair.value::text)::bigint;
  end loop;
 end loop;
 if total<>p.stock then raise exception 'ambiguous_stock';end if;
 d:=l.purchase_details->'variants';
 if d is null then d:=jsonb_build_array(l.purchase_details);end if;
 if jsonb_typeof(d)<>'array' or jsonb_array_length(d) not between 1 and 40 then raise exception 'invalid_variants';end if;
 len:=jsonb_array_length(d);
 for v in select value from jsonb_array_elements(d) loop
  if coalesce(v->>'qty','')!~'^[0-9]{1,6}$' or coalesce(v->>'goods_minor','')!~'^[0-9]{1,12}$' then raise exception 'invalid_qty';end if;
  n:=(v->>'qty')::integer;row_goods:=(v->>'goods_minor')::bigint;
  if n<1 or row_goods<1 then raise exception 'invalid_qty';end if;
  units:=units+n;sum_goods:=sum_goods+row_goods;
  if v->>'weight_g' is null then known_weight:=false;else
   if (v->>'weight_g')!~'^[0-9]{1,7}$' or (v->>'weight_g')::bigint not between 1 and 1000000 then raise exception 'invalid_weight';end if;
   grams:=grams+(v->>'weight_g')::bigint*n;
  end if;
 end loop;
 if units>100000 or p.stock::bigint+units>2147483647 or sum_goods<=0 or (p_shipping>0 and not known_weight) then raise exception 'invalid_total_or_weight';end if;
 new_colors:=p.colors;rem_goods:=l.amount_minor;rem_ship:=p_shipping;
 for v in select value from jsonb_array_elements(d) loop
  n:=(v->>'qty')::integer;row_goods:=(v->>'goods_minor')::bigint;sz:=btrim(coalesce(v->>'size',''));matched:=0;idx:=-1;
  if sz='' or btrim(coalesce(v->>'color',''))='' then raise exception 'variant_missing';end if;
  for i in 0..jsonb_array_length(new_colors)-1 loop
   c:=new_colors->i;
   if lower(btrim(c->>'name'))=lower(btrim(v->>'color')) and (c->'stock_by_size') ? sz then matched:=matched+1;idx:=i;end if;
  end loop;
  if matched<>1 then raise exception 'variant_not_matched';end if;
  c:=new_colors->idx;
  new_colors:=jsonb_set(new_colors,array[idx::text,'stock_by_size',sz],to_jsonb((c->'stock_by_size'->>sz)::integer+n),false);
  pos:=pos+1;
  cost:=case when pos=len then rem_goods else floor(l.amount_minor::numeric*row_goods/sum_goods)::bigint end;
  share:=case when pos=len then rem_ship when p_shipping=0 then 0 else floor(p_shipping::numeric*(v->>'weight_g')::bigint*n/grams)::bigint end;
  rem_goods:=rem_goods-cost;rem_ship:=rem_ship-share;
  received:=received||jsonb_build_array(jsonb_build_object('color',v->>'color','size',sz,'qty',n,'goods_minor',cost,'shipping_minor',share,'total_minor',cost+share));
 end loop;
 update public.products set stock=p.stock+units,colors=new_colors,status='in_stock' where id=p.id;
 insert into public.asti_os_supply_events(purchase_id,stage,product_id,quantity,shipping_minor,total_cost_minor,details)
 values(p_purchase,'received',p.id,units,p_shipping,l.amount_minor+p_shipping,received);
 return jsonb_build_object('stage','received','stock_after',p.stock+units,'replayed',false);
end;$$;
revoke all on function public.asti_os_supply_step(uuid,text,uuid,timestamptz,bigint) from public,anon;
grant execute on function public.asti_os_supply_step(uuid,text,uuid,timestamptz,bigint) to authenticated;
notify pgrst,'reload schema';