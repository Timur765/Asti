create function public.asti_os_report_finance()
returns jsonb language sql stable security invoker set search_path = '' as $$
with p as (select (now() at time zone 'Europe/Moscow')::date as today),
d as (select day,kind,partner,amount_minor from public.asti_os_ledger where day <= (select today from p)),
periods as (
 select 'today' as period, * from d where day=(select today from p)
 union all select 'yesterday',* from d where day=(select today-1 from p)
 union all select 'month',* from d where day>=date_trunc('month',(select today from p)::timestamp)::date
), totals as (
 select period,count(*) as records,count(*) filter(where kind='sale') as sale_records,count(*) filter(where kind='cogs') as cogs_records,
 coalesce(sum(amount_minor) filter(where kind='sale'),0) as sale,
 coalesce(sum(amount_minor) filter(where kind='cogs'),0) as cogs,
 coalesce(sum(amount_minor) filter(where kind='expense'),0) as expense,
 coalesce(sum(amount_minor) filter(where kind='purchase'),0) as purchase,
 coalesce(sum(amount_minor) filter(where kind='shipping'),0) as shipping
 from periods group by period
), daily as (
 select day,count(*) filter(where kind='sale') as sale_records,coalesce(sum(amount_minor) filter(where kind='sale'),0) as sale
 from d where day >= (select today-6 from p) group by day
)
select jsonb_build_object('date',(select today from p),'periods',coalesce((select jsonb_object_agg(period,to_jsonb(t)-'period') from totals t),'{}'::jsonb),'days',coalesce((select jsonb_agg(to_jsonb(daily) order by day) from daily),'[]'::jsonb),'investment', (select jsonb_build_object('records',count(*) filter(where kind in ('contribution','repayment')), 'timur',coalesce(sum(case when kind='contribution' then amount_minor when kind='repayment' then -amount_minor else 0 end) filter(where partner='timur'),0),'said',coalesce(sum(case when kind='contribution' then amount_minor when kind='repayment' then -amount_minor else 0 end) filter(where partner='said'),0)) from d));
$$;
revoke all on function public.asti_os_report_finance() from public, anon, authenticated;
grant execute on function public.asti_os_report_finance() to service_role;