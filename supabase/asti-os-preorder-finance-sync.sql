-- ASTI OS: preorder payments affect cash; issued orders affect revenue and profit.
-- Apply only after the matching frontend version is deployed and the active VPS copy is verified.

create table if not exists public.asti_os_preorder_finance_events (
 event_key text primary key,
 order_id text not null,
 event_type text not null check (event_type in ('receipt','sale','cogs')),
 amount_minor bigint not null check (amount_minor between 1 and 100000000000),
 ledger_id uuid not null unique,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now()
);

alter table public.asti_os_ledger drop constraint if exists asti_os_ledger_kind_check;
alter table public.asti_os_ledger add constraint asti_os_ledger_kind_check
 check (kind = any (array['contribution','repayment','purchase','shipping','sale','preorder_receipt','preorder_sale','cogs','expense']::text[]));

create index if not exists asti_os_preorder_finance_order_idx
 on public.asti_os_preorder_finance_events(order_id, created_at desc);

alter table public.asti_os_preorder_finance_events enable row level security;
revoke all on public.asti_os_preorder_finance_events from public, anon, authenticated;
grant select, insert on public.asti_os_preorder_finance_events to authenticated;

drop policy if exists asti_os_preorder_finance_read on public.asti_os_preorder_finance_events;
drop policy if exists asti_os_preorder_finance_add on public.asti_os_preorder_finance_events;

create policy asti_os_preorder_finance_read
 on public.asti_os_preorder_finance_events for select to authenticated
 using ((select auth.uid()) is not null and (select public.is_admin()) and (select public.is_fin_member()));

create policy asti_os_preorder_finance_add
 on public.asti_os_preorder_finance_events for insert to authenticated
 with check (created_by=(select auth.uid()) and (select public.is_admin()) and (select public.is_fin_member()));

create or replace function public.asti_os_sync_preorder_finance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
 old_paid bigint := 0;
 new_paid bigint := 0;
 delta bigint := 0;
 entry_id uuid;
 event_key text;
 order_label text;
 cost bigint;
 receipt_total bigint := 0;
 order_total bigint;
begin
 if new.col is distinct from 'preorders' or new.data->>'source' is distinct from 'asti-os' then
  return new;
 end if;

 if auth.uid() is null or not public.is_admin() or not public.is_fin_member() then
  raise exception 'not_authorized' using errcode='42501';
 end if;

 if tg_op='UPDATE' then
  if old.col='preorders' and old.data->>'source'='asti-os' then
   old_paid:=coalesce(nullif(old.data->'asti_os'->>'paid_minor','')::bigint,0);
  end if;
 end if;

 new_paid:=coalesce(nullif(new.data->'asti_os'->>'paid_minor','')::bigint,0);
 if new_paid<0 or new_paid>100000000000 then
  raise exception 'invalid_preorder_payment';
 end if;
 if new_paid<old_paid then
  raise exception 'preorder_payment_cannot_decrease';
 end if;

 order_label:=left(coalesce(nullif(new.data->>'orderNumber',''),new.id),180);
 delta:=new_paid-old_paid;

 -- Every increase in the recorded customer payment becomes one cash/revenue entry.
 if delta>0 then
  event_key:=new.id||':receipt-total:'||new_paid::text;
  entry_id:=gen_random_uuid();
  insert into public.asti_os_preorder_finance_events(event_key,order_id,event_type,amount_minor,ledger_id)
  values(event_key,new.id,'receipt',delta,entry_id)
  on conflict(event_key) do nothing
  returning ledger_id into entry_id;

  if entry_id is not null then
   insert into public.asti_os_ledger(id,day,kind,amount_minor,note)
   values(entry_id,(now() at time zone 'Europe/Moscow')::date,'preorder_receipt',delta,
    left('Предзаказ ASTI OS №'||order_label||' · получена оплата',300));
  end if;
 end if;

 -- A preorder may be issued only when fully paid and its cost is known.
 if new.data->>'status'='closed' and
    (tg_op='INSERT' or old.data->>'status' is distinct from 'closed') then

  if new.data->>'currency' is distinct from 'RUB' or
     coalesce(new.data->>'total','') !~ '^[0-9]+([.][0-9]{1,2})?$' then
   raise exception 'preorder_total_invalid';
  end if;

  order_total:=round((new.data->>'total')::numeric*100)::bigint;
  if order_total<=0 or new_paid<>order_total then
   raise exception 'preorder_not_fully_paid';
  end if;

  -- Reconcile payments already stored before this trigger was installed.
  select coalesce(sum(amount_minor),0) into receipt_total
   from public.asti_os_preorder_finance_events
   where order_id=new.id and event_type='receipt';

  if receipt_total>new_paid then
   raise exception 'preorder_receipt_total_conflict';
  elsif receipt_total<new_paid then
   delta:=new_paid-receipt_total;
   event_key:=new.id||':receipt-reconcile:'||new_paid::text;
   entry_id:=gen_random_uuid();

   insert into public.asti_os_preorder_finance_events(event_key,order_id,event_type,amount_minor,ledger_id)
   values(event_key,new.id,'receipt',delta,entry_id)
   on conflict(event_key) do nothing
   returning ledger_id into entry_id;

   if entry_id is not null then
    insert into public.asti_os_ledger(id,day,kind,amount_minor,note)
    values(entry_id,(now() at time zone 'Europe/Moscow')::date,'preorder_receipt',delta,
     left('Предзаказ ASTI OS №'||order_label||' · синхронизация ранее полученной оплаты',300));
   end if;
  end if;

  -- Recognize the full order revenue only when the customer receives the order.
  event_key:=new.id||':sale';
  entry_id:=gen_random_uuid();
  insert into public.asti_os_preorder_finance_events(event_key,order_id,event_type,amount_minor,ledger_id)
  values(event_key,new.id,'sale',order_total,entry_id)
  on conflict(event_key) do nothing
  returning ledger_id into entry_id;

  if entry_id is not null then
   insert into public.asti_os_ledger(id,day,kind,amount_minor,note)
   values(entry_id,(now() at time zone 'Europe/Moscow')::date,'preorder_sale',order_total,
    left('Выручка по выданному предзаказу ASTI OS №'||order_label,300));
  end if;

  cost:=nullif(new.data->'asti_os'->>'cost_minor','')::bigint;
  if cost is null or cost<0 or cost>100000000000 then
   raise exception 'preorder_cost_required';
  end if;

  if cost>0 then
   event_key:=new.id||':cogs';
   entry_id:=gen_random_uuid();

   insert into public.asti_os_preorder_finance_events(event_key,order_id,event_type,amount_minor,ledger_id)
   values(event_key,new.id,'cogs',cost,entry_id)
   on conflict(event_key) do nothing
   returning ledger_id into entry_id;

   if entry_id is not null then
    insert into public.asti_os_ledger(id,day,kind,amount_minor,note)
    values(entry_id,(now() at time zone 'Europe/Moscow')::date,'cogs',cost,
     left('Себестоимость предзаказа ASTI OS №'||order_label,300));
   end if;
  end if;
 end if;

 return new;
end;
$$;

revoke all on function public.asti_os_sync_preorder_finance() from public, anon, authenticated;

drop trigger if exists asti_os_preorder_finance_sync on public.fin_docs;
create trigger asti_os_preorder_finance_sync
after insert or update of data on public.fin_docs
for each row execute function public.asti_os_sync_preorder_finance();


-- Reconcile previously recorded payments for active ASTI OS preorders.
-- Closed and cancelled historical orders are intentionally excluded.
create or replace function public.asti_os_reconcile_active_preorders()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
 r record;
 raw_paid text;
 paid bigint;
 receipt_total bigint;
 delta bigint;
 entry_id uuid;
 event_key text;
 order_label text;
 inserted_count integer := 0;
begin
 if auth.uid() is null or not public.is_admin() or not public.is_fin_member() then
  raise exception 'not_authorized' using errcode='42501';
 end if;

 for r in
  select id,data
  from public.fin_docs
  where col='preorders'
   and data->>'source'='asti-os'
   and coalesce(data->>'status','') not in ('closed','cancelled')
   and coalesce(data->'asti_os'->>'stage','') not in ('closed','cancelled')
  order by id
  for update
 loop
  raw_paid:=nullif(r.data->'asti_os'->>'paid_minor','');
  if raw_paid is null then
   paid:=0;
  elsif raw_paid !~ '^[0-9]+$' then
   raise exception 'invalid_preorder_payment' using errcode='22023';
  else
   paid:=raw_paid::bigint;
  end if;
  if paid<0 or paid>100000000000 then
   raise exception 'invalid_preorder_payment' using errcode='22023';
  end if;
  if paid=0 then continue; end if;

  select coalesce(sum(amount_minor),0) into receipt_total
   from public.asti_os_preorder_finance_events
   where order_id=r.id and event_type='receipt';

  if receipt_total>paid then
   raise exception 'preorder_receipt_total_conflict' using errcode='23514';
  elsif receipt_total<paid then
   delta:=paid-receipt_total;
   event_key:=r.id||':receipt-reconcile:'||paid::text;
   entry_id:=gen_random_uuid();

   insert into public.asti_os_preorder_finance_events(event_key,order_id,event_type,amount_minor,ledger_id,created_by)
   values(event_key,r.id,'receipt',delta,entry_id,auth.uid())
   on conflict(event_key) do nothing
   returning ledger_id into entry_id;

   if entry_id is not null then
    order_label:=left(coalesce(nullif(r.data->>'orderNumber',''),r.id),180);
    insert into public.asti_os_ledger(id,day,kind,amount_minor,note,created_by)
    values(entry_id,(now() at time zone 'Europe/Moscow')::date,'preorder_receipt',delta,
     left('Предзаказ ASTI OS №'||order_label||' · синхронизация ранее полученной оплаты',300),auth.uid());
    inserted_count:=inserted_count+1;
   end if;
  end if;
 end loop;

 return inserted_count;
end;
$$;

revoke all on function public.asti_os_reconcile_active_preorders() from public, anon;
grant execute on function public.asti_os_reconcile_active_preorders() to authenticated;
