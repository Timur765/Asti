-- ASTI OS: shared append-only ledger, separate from existing store tables.
create table public.asti_os_ledger (
 id uuid primary key default gen_random_uuid(),
 day date not null,
 kind text not null check (kind in ('contribution','repayment','purchase','shipping','sale','cogs','expense')),
 partner text check (partner in ('timur','said')),
 amount_minor bigint not null check (amount_minor between -100000000000 and 100000000000 and amount_minor <> 0),
 note text not null check (char_length(btrim(note)) between 1 and 300),
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 check ((kind in ('contribution','repayment') and partner is not null) or (kind not in ('contribution','repayment') and partner is null))
);
alter table public.asti_os_ledger enable row level security;
revoke all on public.asti_os_ledger from public, anon, authenticated;
grant select on public.asti_os_ledger to authenticated;
grant insert (id, day, kind, partner, amount_minor, note) on public.asti_os_ledger to authenticated;
create policy asti_os_ledger_read on public.asti_os_ledger for select to authenticated using ((select auth.uid()) is not null and (select public.is_fin_member()));
create policy asti_os_ledger_add on public.asti_os_ledger for insert to authenticated with check (created_by = (select auth.uid()) and (select public.is_fin_member()));
create index asti_os_ledger_day_idx on public.asti_os_ledger (day desc, id);
