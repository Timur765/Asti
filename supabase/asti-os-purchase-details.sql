alter table public.asti_os_ledger add column if not exists purchase_details jsonb;
alter table public.asti_os_ledger add constraint asti_os_purchase_details_check check (purchase_details is null or (kind='purchase' and jsonb_typeof(purchase_details)='object' and octet_length(purchase_details::text)<=16000));
grant insert(purchase_details) on public.asti_os_ledger to authenticated;
notify pgrst, 'reload schema';