import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Download,
  FileSpreadsheet,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { downloadCsv } from '../lib/csv';
import {
  formatCOP,
  formatKilos,
  getBogotaDaysAgo,
  getBogotaToday,
} from '../lib/format';
import { supabase } from '../lib/supabase';
import {
  PAYMENT_METHOD_LABELS,
  type Expense,
  type Investment,
  type OwnerFinancialSummary,
  type Payment,
  type Sale,
  type Worker,
} from '../types/database';
import { BottomSheet } from './ui/BottomSheet';
import { FilterChips } from './ui/FilterChips';
import {
  MonthYearPicker,
  buildYearOptions,
  getCurrentBogotaMonthYear,
  getMonthDateBounds,
} from './ui/MonthYearPicker';
import { MonthlyComparisonChart } from './ui/MonthlyComparisonChart';

type PeriodPreset =
  | 'this_month'
  | 'month_year'
  | '3m'
  | '6m'
  | '12m'
  | 'all'
  | 'custom';

function formatCompactCOP(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1_000_000) return `${Math.round((v / 1_000_000) * 10) / 10}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}k`;
  return String(Math.round(v));
}

function getMonthStartBogota(): string {
  const today = getBogotaToday();
  return `${today.slice(0, 8)}01`;
}

export function FinancePanel() {
  const todayStr = getBogotaToday();

  const [period, setPeriod] = useState<PeriodPreset>('this_month');
  const [selectedMonthYear, setSelectedMonthYear] = useState(
    getCurrentBogotaMonthYear
  );
  const [customStart, setCustomStart] = useState(getMonthStartBogota());
  const [customEnd, setCustomEnd] = useState(todayStr);
  const [exportOpen, setExportOpen] = useState(false);

  const [summary, setSummary] = useState<OwnerFinancialSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableYears = useMemo(
    () =>
      buildYearOptions(
        selectedMonthYear.year,
        summary?.monthly_series.map((m) => `${m.month}-01`) ?? []
      ),
    [selectedMonthYear.year, summary]
  );

  const dateRange = useMemo<{ start: string | null; end: string | null }>(() => {
    if (period === 'this_month') {
      return { start: getMonthStartBogota(), end: todayStr };
    }
    if (period === 'month_year') {
      return getMonthDateBounds(
        selectedMonthYear.year,
        selectedMonthYear.month
      );
    }
    if (period === '3m') {
      return { start: getBogotaDaysAgo(89), end: todayStr };
    }
    if (period === '6m') {
      return { start: getBogotaDaysAgo(180), end: todayStr };
    }
    if (period === '12m') {
      return { start: getBogotaDaysAgo(364), end: todayStr };
    }
    if (period === 'custom') {
      return {
        start: customStart || null,
        end: customEnd || null,
      };
    }
    return { start: null, end: null };
  }, [period, selectedMonthYear, todayStr, customStart, customEnd]);

  const fetchSummary = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const { data, error: rpcErr } = await supabase.rpc(
      'get_owner_financial_summary',
      {
        p_start_date: dateRange.start,
        p_end_date: dateRange.end,
      }
    );

    if (rpcErr) {
      setError(`No se pudo cargar finanzas: ${rpcErr.message}`);
      setSummary(null);
    } else {
      setSummary(data as OwnerFinancialSummary);
    }

    setLoading(false);
  }, [dateRange]);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary]);

  const handleExportCsv = async (
    kind: 'completo' | 'ventas' | 'gastos' | 'pagos' | 'inversiones'
  ) => {
    if (!supabase || !summary) return;
    setExporting(true);
    setError(null);

    const suffix =
      dateRange.start && dateRange.end
        ? `${dateRange.start}_a_${dateRange.end}`
        : 'historico';

    if (kind === 'completo') {
      const rows: Array<Array<string | number>> = [
        ['Indicador', 'Valor', 'Detalle'],
        [
          'Ingresos por ventas',
          summary.sales_total,
          `${summary.sales_count} ventas / ${summary.sales_kilos} kg`,
        ],
        [
          'Gastos operativos',
          summary.expenses_total,
          `${summary.expenses_count} registros`,
        ],
        [
          'Pagos a recolectores',
          summary.payments_total,
          `${summary.payments_count} pagos`,
        ],
        ['Ganancia neta (caja)', summary.net_profit, 'Ventas - Gastos - Pagos'],
        [
          'Pendiente por pagar a recolectores',
          summary.unpaid_total,
          `${summary.unpaid_kilos} kg pendientes`,
        ],
        [
          'Kilos recogidos',
          summary.harvested_kilos,
          `Devengado recolección: ${summary.harvested_total}`,
        ],
        [
          'Precio promedio venta / kg',
          summary.avg_sale_price_per_kilo,
          'COP / kg',
        ],
        [
          'Costo operativo + nómina / kg recogido',
          summary.cost_per_harvested_kilo,
          'COP / kg',
        ],
        ['', '', ''],
        ['--- Gastos por categoría ---', 'Monto', 'Registros'],
        ...summary.expenses_by_category.map((c) => [
          c.category_name,
          c.total,
          c.count,
        ]),
        ['', '', ''],
        ['--- Ventas por tipo de café ---', 'Monto', 'Kilos'],
        ...summary.sales_by_type.map((s) => [s.coffee_type, s.total, s.kilos]),
        ['', '', ''],
        [
          'Inversiones (fuera de balance operativo)',
          summary.investments_total ?? 0,
          `${summary.investments_count ?? 0} registros`,
        ],
        ...(summary.investments_by_category ?? []).map((i) => [
          `Inversión · ${i.category_name}`,
          i.total,
          i.count,
        ]),
      ];
      downloadCsv(
        `pergamino_resumen_${suffix}.csv`,
        ['Concepto', 'Valor', 'Detalle'],
        rows
      );
      setExporting(false);
      setExportOpen(false);
      return;
    }

    if (kind === 'ventas') {
      let query = supabase
        .from('sales')
        .select(
          'date, payment_date, payment_method, coffee_type, kilos, unit_price, total_amount, buyer_name, notes'
        )
        .order('date', { ascending: false });
      if (dateRange.start) query = query.gte('date', dateRange.start);
      if (dateRange.end) query = query.lte('date', dateRange.end);

      const { data, error: err } = await query;
      setExporting(false);
      if (err) {
        setError(err.message);
        return;
      }
      const rows = ((data ?? []) as Sale[]).map((s) => [
        s.date,
        s.payment_date,
        PAYMENT_METHOD_LABELS[s.payment_method],
        s.buyer_name,
        s.coffee_type,
        s.kilos,
        s.unit_price,
        s.total_amount,
        s.notes ?? '',
      ]);
      downloadCsv(
        `pergamino_ventas_${suffix}.csv`,
        [
          'Fecha Venta',
          'Fecha Pago',
          'Medio Pago',
          'Comprador',
          'Tipo Café',
          'Kilos',
          'Precio/Kg',
          'Total',
          'Notas',
        ],
        rows
      );
      setExportOpen(false);
      return;
    }

    if (kind === 'gastos') {
      let query = supabase
        .from('expenses')
        .select(
          'date, category_name, description, amount, payment_method, notes'
        )
        .order('date', { ascending: false });
      if (dateRange.start) query = query.gte('date', dateRange.start);
      if (dateRange.end) query = query.lte('date', dateRange.end);

      const { data, error: err } = await query;
      setExporting(false);
      if (err) {
        setError(err.message);
        return;
      }
      const rows = ((data ?? []) as Expense[]).map((e) => [
        e.date,
        e.category_name,
        e.description,
        e.amount,
        PAYMENT_METHOD_LABELS[e.payment_method],
        e.notes ?? '',
      ]);
      downloadCsv(
        `pergamino_gastos_${suffix}.csv`,
        ['Fecha', 'Categoría', 'Descripción', 'Valor', 'Medio Pago', 'Notas'],
        rows
      );
      setExportOpen(false);
      return;
    }

    if (kind === 'inversiones') {
      let query = supabase
        .from('investments')
        .select(
          'date, category_name, description, supplier, amount, payment_method, notes'
        )
        .order('date', { ascending: false });
      if (dateRange.start) query = query.gte('date', dateRange.start);
      if (dateRange.end) query = query.lte('date', dateRange.end);

      const { data, error: err } = await query;
      setExporting(false);
      if (err) {
        setError(err.message);
        return;
      }
      const rows = ((data ?? []) as Investment[]).map((inv) => [
        inv.date,
        inv.category_name,
        inv.description,
        inv.supplier ?? '',
        inv.amount,
        PAYMENT_METHOD_LABELS[inv.payment_method],
        inv.notes ?? '',
      ]);
      downloadCsv(
        `pergamino_inversiones_${suffix}.csv`,
        [
          'Fecha',
          'Categoría',
          'Descripción',
          'Proveedor',
          'Valor',
          'Medio Pago',
          'Notas',
        ],
        rows
      );
      setExportOpen(false);
      return;
    }

    let payQuery = supabase
      .from('payments')
      .select('date, worker_id, amount, payment_method, notes')
      .order('date', { ascending: false });
    if (dateRange.start) payQuery = payQuery.gte('date', dateRange.start);
    if (dateRange.end) payQuery = payQuery.lte('date', dateRange.end);

    const [payRes, workersRes] = await Promise.all([
      payQuery,
      supabase.from('workers').select('id, name'),
    ]);

    setExporting(false);
    if (payRes.error) {
      setError(payRes.error.message);
      return;
    }
    const wMap = new Map(
      ((workersRes.data ?? []) as Pick<Worker, 'id' | 'name'>[]).map((w) => [
        w.id,
        w.name,
      ])
    );
    const rows = ((payRes.data ?? []) as Payment[]).map((p) => [
      p.date,
      wMap.get(p.worker_id) ?? 'Recolector',
      p.amount,
      PAYMENT_METHOD_LABELS[p.payment_method],
      p.notes ?? '',
    ]);
    downloadCsv(
      `pergamino_pagos_recolectores_${suffix}.csv`,
      ['Fecha Pago', 'Recolector', 'Monto', 'Medio Pago', 'Notas'],
      rows
    );
    setExportOpen(false);
  };

  const totalOutflows =
    (summary?.expenses_total ?? 0) + (summary?.payments_total ?? 0);
  const investmentsTotal = Number(summary?.investments_total ?? 0);
  const investmentsCount = Number(summary?.investments_count ?? 0);
  const investmentsByCategory = summary?.investments_by_category ?? [];
  const profitMarginPct =
    summary && summary.sales_total > 0
      ? Math.round((summary.net_profit / summary.sales_total) * 1000) / 10
      : null;

  const monthlyChartMonths = useMemo(
    () => summary?.monthly_series.map((m) => m.month) ?? [],
    [summary]
  );

  const monthlyChartSeries = useMemo(() => {
    if (!summary) return [];
    return [
      {
        key: 'income',
        label: 'Ingresos',
        color: '#173c2d',
        values: summary.monthly_series.map((m) => Number(m.income) || 0),
      },
      {
        key: 'outflows',
        label: 'Salidas',
        color: '#c67c3b',
        invertDelta: true,
        values: summary.monthly_series.map(
          (m) => (Number(m.expenses) || 0) + (Number(m.payments) || 0)
        ),
      },
    ];
  }, [summary]);

  return (
    <div className="space-y-4">
      {/* Top actions + full-width scrollable filters (no overlap!) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#5a655e]">
            Resumen y comparativa
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              disabled={!summary}
              className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-[#173c2d] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar
            </button>

            <button
              type="button"
              onClick={() => void fetchSummary()}
              disabled={loading}
              aria-label="Actualizar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        <FilterChips
          options={[
            { value: 'this_month', label: 'Este mes' },
            { value: 'month_year', label: 'Mes' },
            { value: '3m', label: '3 meses' },
            { value: '6m', label: '6 meses' },
            { value: '12m', label: '12 meses' },
            { value: 'all', label: 'Todo' },
            { value: 'custom', label: 'Rango' },
          ]}
          value={period}
          onChange={setPeriod}
        />
      </div>

      {period === 'month_year' && (
        <MonthYearPicker
          value={selectedMonthYear}
          onChange={setSelectedMonthYear}
          years={availableYears}
        />
      )}

      {period === 'custom' && (
        <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,20,0.04)]">
          <div>
            <label className="field-label">Desde</label>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="field-base min-h-[42px] text-xs"
            />
          </div>
          <div>
            <label className="field-label">Hasta</label>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="field-base min-h-[42px] text-xs"
            />
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {loading || !summary ? (
        <div className="space-y-3">
          <div className="h-32 animate-pulse rounded-[24px] bg-[#dfe4df]" />
          <div className="grid grid-cols-2 gap-2.5">
            <div className="h-24 animate-pulse rounded-[20px] bg-white" />
            <div className="h-24 animate-pulse rounded-[20px] bg-white" />
            <div className="h-20 animate-pulse rounded-[20px] bg-white" />
            <div className="h-20 animate-pulse rounded-[20px] bg-white" />
          </div>
        </div>
      ) : (
        <>
          {/* Single Hero Balance Card — the one anchor in the app */}
          <section
            className={`rounded-[24px] p-5 text-white shadow-[0_10px_28px_rgba(23,60,45,0.16)] ${
              summary.net_profit >= 0 ? 'bg-[#173c2d]' : 'bg-[#6e1c2e]'
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-white/75">
                Balance neto de la finca
              </p>
              {summary.net_profit >= 0 ? (
                <TrendingUp className="h-4.5 w-4.5 text-[#86e3b3]" />
              ) : (
                <TrendingDown className="h-4.5 w-4.5 text-rose-200" />
              )}
            </div>

            <p className="tabular-nums mt-2 text-[34px] font-extrabold leading-none tracking-[-0.03em]">
              {formatCOP(summary.net_profit)}
            </p>

            <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs">
              {profitMarginPct !== null && (
                <span className="tabular-nums rounded-full bg-white/12 px-2.5 py-1 font-semibold text-white">
                  Margen {profitMarginPct}%
                </span>
              )}
              {summary.unpaid_total > 0 && (
                <span className="tabular-nums rounded-full bg-amber-300/20 px-2.5 py-1 font-semibold text-amber-100">
                  Por pagar {formatCOP(summary.unpaid_total)}
                </span>
              )}
            </div>
          </section>

          {/* 2x2 clean KPIs */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">Ingresos</p>
              <p className="tabular-nums mt-1.5 text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-[#0f6a44]">
                {formatCOP(summary.sales_total)}
              </p>
              <p className="tabular-nums mt-1 text-[11px] text-[#7c8780]">
                {formatKilos(summary.sales_kilos)} · {summary.sales_count}{' '}
                {summary.sales_count === 1 ? 'venta' : 'ventas'}
              </p>
            </div>

            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">Salidas</p>
              <p className="tabular-nums mt-1.5 text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-[#111814]">
                {formatCOP(totalOutflows)}
              </p>
              <p className="tabular-nums mt-1 truncate text-[11px] text-[#7c8780]">
                Gastos {formatCOP(summary.expenses_total)}
              </p>
            </div>

            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">
                Venta promedio
              </p>
              <p className="tabular-nums mt-1.5 text-[18px] font-extrabold leading-tight text-[#111814]">
                {formatCOP(summary.avg_sale_price_per_kilo)}
                <span className="text-xs font-medium text-[#7c8780]">/kg</span>
              </p>
            </div>

            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">
                Costo recogida
              </p>
              <p className="tabular-nums mt-1.5 text-[18px] font-extrabold leading-tight text-[#111814]">
                {formatCOP(summary.cost_per_harvested_kilo)}
                <span className="text-xs font-medium text-[#7c8780]">/kg</span>
              </p>
            </div>
          </div>

          {/* Multi-month comparison chart */}
          <MonthlyComparisonChart
            title="Comparativa mensual"
            subtitle={
              monthlyChartMonths.length > 1
                ? 'Toca cualquier mes para ver el detalle y cambio % frente al anterior'
                : 'Elige 3, 6 o 12 meses para comparar cómo ha cambiado cada mes'
            }
            months={monthlyChartMonths}
            series={monthlyChartSeries}
            formatValue={(v) => formatCOP(v)}
            formatCompact={formatCompactCOP}
            emptyMessage="Sin movimientos en este periodo."
          />

          {/* Expenses by category */}
          <section className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
            <h2 className="text-[15px] font-bold text-[#111814]">
              Gastos por categoría
            </h2>

            {summary.expenses_by_category.length === 0 ? (
              <p className="mt-3 text-xs text-[#7c8780]">
                Sin gastos en este periodo.
              </p>
            ) : (
              <div className="mt-3.5 space-y-3">
                {summary.expenses_by_category.map((cat) => {
                  const pct =
                    summary.expenses_total > 0
                      ? Math.round((cat.total / summary.expenses_total) * 100)
                      : 0;
                  return (
                    <div key={cat.category_name} className="space-y-1.5 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold text-[#111814]">
                          {cat.category_name}
                          <span className="ml-1 font-normal text-[#7c8780]">
                            ({cat.count})
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0 font-semibold text-[#111814]">
                          {formatCOP(cat.total)}
                          <span className="ml-1.5 text-[#7c8780]">{pct}%</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eff1ee]">
                        <div
                          className="h-full rounded-full bg-[#c67c3b]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Sales by coffee type */}
          <section className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
            <div className="px-4 pt-4 pb-2">
              <h2 className="text-[15px] font-bold text-[#111814]">
                Ventas por tipo de café
              </h2>
            </div>

            {summary.sales_by_type.length === 0 ? (
              <p className="px-4 pb-4 text-xs text-[#7c8780]">
                Sin ventas en este periodo.
              </p>
            ) : (
              <div className="divide-y divide-[#f0f2ef]">
                {summary.sales_by_type.map((s) => (
                  <div
                    key={s.coffee_type}
                    className="flex items-center justify-between px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-semibold text-[#111814]">
                        {s.coffee_type}
                      </p>
                      <p className="tabular-nums text-xs text-[#69746d]">
                        {formatKilos(s.kilos)} · {s.count}{' '}
                        {s.count === 1 ? 'venta' : 'ventas'}
                      </p>
                    </div>
                    <span className="tabular-nums font-bold text-[#0f6a44]">
                      {formatCOP(s.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Investments (informative block, outside operational balance) */}
          <section className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)] ring-1 ring-[#e4ebf1]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold text-[#111814]">
                  Inversiones del periodo
                </h2>
                <p className="mt-0.5 text-[11px] text-[#5a655e]">
                  Informativo · No se resta del balance ni del costo/kg
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[#eaf0f5] px-2 py-0.5 text-[10px] font-semibold text-[#2f5b7c]">
                Aparte
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <p className="tabular-nums text-[22px] font-extrabold leading-none tracking-[-0.02em] text-[#2f5b7c]">
                {formatCOP(investmentsTotal)}
              </p>
              <span className="tabular-nums text-xs font-medium text-[#69746d]">
                {investmentsCount}{' '}
                {investmentsCount === 1 ? 'inversión' : 'inversiones'}
              </span>
            </div>

            {investmentsByCategory.length === 0 ? (
              <p className="mt-3 text-xs text-[#7c8780]">
                Sin inversiones en este periodo.
              </p>
            ) : (
              <div className="mt-3.5 space-y-3 border-t border-[#eff2f5] pt-3">
                {investmentsByCategory.map((cat) => {
                  const pct =
                    investmentsTotal > 0
                      ? Math.round((cat.total / investmentsTotal) * 100)
                      : 0;
                  return (
                    <div key={cat.category_name} className="space-y-1.5 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold text-[#111814]">
                          {cat.category_name}
                          <span className="ml-1 font-normal text-[#7c8780]">
                            ({cat.count})
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0 font-semibold text-[#111814]">
                          {formatCOP(cat.total)}
                          <span className="ml-1.5 text-[#7c8780]">{pct}%</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eef2f5]">
                        <div
                          className="h-full rounded-full bg-[#2f5b7c]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Export Bottom Sheet */}
      <BottomSheet
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Exportar datos"
        subtitle="Archivos CSV compatibles con Excel"
      >
        <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#eceee9]">
          {(
            [
              ['completo', 'Resumen financiero', 'Totales, categorías, ventas e inversiones'],
              ['ventas', 'Detalle de ventas', 'Comprador, kilos y precios'],
              ['gastos', 'Detalle de gastos', 'Categoría, monto y medio'],
              ['pagos', 'Pagos a ayudantes', 'Fechas, montos y medios'],
              ['inversiones', 'Detalle de inversiones', 'Categoría, proveedor y medio'],
            ] as const
          ).map(([kind, title, desc]) => (
            <button
              key={kind}
              type="button"
              disabled={exporting}
              onClick={() => void handleExportCsv(kind)}
              className="flex min-h-[62px] w-full items-center gap-3.5 px-4 py-3 text-left transition active:bg-[#eceee9] disabled:opacity-50"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#173c2d] shadow-[0_1px_2px_rgba(17,24,20,0.06)]">
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#111814]">{title}</p>
                <p className="text-xs text-[#69746d]">{desc}</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#9aa39d]" />
            </button>
          ))}
        </div>
      </BottomSheet>
    </div>
  );
}
