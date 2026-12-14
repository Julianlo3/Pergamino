-- ============================================================================
-- Pergamino — Migración 005: Panel Financiero Exclusivo del Dueño (Fase 4)
-- - Función RPC protegida en base de datos (solo rol 'admin')
-- - Calcula ingresos, gastos por categoría, pagos a recolectores,
--   ganancia neta, costo por kilo y serie mensual.
-- ============================================================================

create or replace function public.get_owner_financial_summary(
  p_start_date date default null,
  p_end_date date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_sales_total numeric(14,2) := 0;
  v_sales_kilos numeric(12,2) := 0;
  v_sales_count integer := 0;
  v_expenses_total numeric(14,2) := 0;
  v_expenses_count integer := 0;
  v_payments_total numeric(14,2) := 0;
  v_payments_count integer := 0;
  v_harvested_kilos numeric(12,2) := 0;
  v_harvested_total numeric(14,2) := 0;
  v_unpaid_total numeric(14,2) := 0;
  v_unpaid_kilos numeric(12,2) := 0;
  v_expenses_by_cat jsonb := '[]'::jsonb;
  v_sales_by_type jsonb := '[]'::jsonb;
  v_monthly_series jsonb := '[]'::jsonb;
begin
  v_role := public.current_user_role();
  if v_role <> 'admin' then
    raise exception 'Acceso denegado: solo el dueño (admin) puede consultar el panel financiero.';
  end if;

  select
    coalesce(sum(total_amount), 0),
    coalesce(sum(kilos), 0),
    count(*)
  into v_sales_total, v_sales_kilos, v_sales_count
  from public.sales
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select
    coalesce(sum(amount), 0),
    count(*)
  into v_expenses_total, v_expenses_count
  from public.expenses
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select
    coalesce(sum(amount), 0),
    count(*)
  into v_payments_total, v_payments_count
  from public.payments
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select
    coalesce(sum(kilos), 0),
    coalesce(sum(total_to_pay), 0),
    coalesce(sum(case when not paid then total_to_pay else 0 end), 0),
    coalesce(sum(case when not paid then kilos else 0 end), 0)
  into v_harvested_kilos, v_harvested_total, v_unpaid_total, v_unpaid_kilos
  from public.harvests
  where (p_start_date is null or date >= p_start_date)
    and (p_end_date is null or date <= p_end_date);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category_name', t.category_name,
        'total', t.total,
        'count', t.cnt
      )
      order by t.total desc
    ),
    '[]'::jsonb
  )
  into v_expenses_by_cat
  from (
    select
      category_name,
      sum(amount) as total,
      count(*) as cnt
    from public.expenses
    where (p_start_date is null or date >= p_start_date)
      and (p_end_date is null or date <= p_end_date)
    group by category_name
  ) t;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'coffee_type', t.coffee_type,
        'kilos', t.kilos,
        'total', t.total,
        'count', t.cnt
      )
      order by t.total desc
    ),
    '[]'::jsonb
  )
  into v_sales_by_type
  from (
    select
      coffee_type,
      sum(kilos) as kilos,
      sum(total_amount) as total,
      count(*) as cnt
    from public.sales
    where (p_start_date is null or date >= p_start_date)
      and (p_end_date is null or date <= p_end_date)
    group by coffee_type
  ) t;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'month', m.month_key,
        'income', m.income,
        'expenses', m.expenses,
        'payments', m.payments,
        'net', m.income - m.expenses - m.payments
      )
      order by m.month_key asc
    ),
    '[]'::jsonb
  )
  into v_monthly_series
  from (
    with months as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as month_key
      from public.sales
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      union
      select to_char(date_trunc('month', date), 'YYYY-MM') as month_key
      from public.expenses
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      union
      select to_char(date_trunc('month', date), 'YYYY-MM') as month_key
      from public.payments
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
    ),
    s as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as mk, sum(total_amount) as total
      from public.sales
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      group by 1
    ),
    e as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as mk, sum(amount) as total
      from public.expenses
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      group by 1
    ),
    p as (
      select to_char(date_trunc('month', date), 'YYYY-MM') as mk, sum(amount) as total
      from public.payments
      where (p_start_date is null or date >= p_start_date)
        and (p_end_date is null or date <= p_end_date)
      group by 1
    )
    select
      months.month_key,
      coalesce(s.total, 0) as income,
      coalesce(e.total, 0) as expenses,
      coalesce(p.total, 0) as payments
    from months
    left join s on s.mk = months.month_key
    left join e on e.mk = months.month_key
    left join p on p.mk = months.month_key
    order by months.month_key desc
    limit 6
  ) m;

  return jsonb_build_object(
    'sales_total', v_sales_total,
    'sales_kilos', v_sales_kilos,
    'sales_count', v_sales_count,
    'expenses_total', v_expenses_total,
    'expenses_count', v_expenses_count,
    'payments_total', v_payments_total,
    'payments_count', v_payments_count,
    'harvested_kilos', v_harvested_kilos,
    'harvested_total', v_harvested_total,
    'unpaid_total', v_unpaid_total,
    'unpaid_kilos', v_unpaid_kilos,
    'net_profit', v_sales_total - v_expenses_total - v_payments_total,
    'avg_sale_price_per_kilo', case when v_sales_kilos > 0 then round(v_sales_total / v_sales_kilos, 2) else 0 end,
    'cost_per_harvested_kilo', case when v_harvested_kilos > 0 then round((v_expenses_total + v_payments_total) / v_harvested_kilos, 2) else 0 end,
    'expenses_by_category', v_expenses_by_cat,
    'sales_by_type', v_sales_by_type,
    'monthly_series', v_monthly_series
  );
end;
$$;
