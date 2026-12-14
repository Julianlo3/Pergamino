import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Download,
  RefreshCw,
  ShieldCheck,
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
  type OwnerFinancialSummary,
  type Payment,
  type Sale,
  type Worker,
} from '../types/database';

type PeriodPreset = 'this_month' | '30d' | '6m' | 'all' | 'custom';

const MONTH_NAMES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const idx = Number(parts[1]) - 1;
  return `${MONTH_NAMES[idx] ?? parts[1]} ${year.slice(2)}`;
}

function getMonthStartBogota(): string {
  const today = getBogotaToday();
  return `${today.slice(0, 8)}01`;
}

export function FinancePanel() {
  const todayStr = getBogotaToday();

  const [period, setPeriod] = useState<PeriodPreset>('this_month');
  const [customStart, setCustomStart] = useState(getMonthStartBogota());
  const [customEnd, setCustomEnd] = useState(todayStr);

  const [summary, setSummary] = useState<OwnerFinancialSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dateRange = useMemo<{ start: string | null; end: string | null }>(() => {
    if (period === 'this_month') {
      return { start: getMonthStartBogota(), end: todayStr };
    }
    if (period === '30d') {
      return { start: getBogotaDaysAgo(29), end: todayStr };
    }
    if (period === '6m') {
      return { start: getBogotaDaysAgo(180), end: todayStr };
    }
    if (period === 'custom') {
      return {
        start: customStart || null,
        end: customEnd || null,
      };
    }
    return { start: null, end: null };
  }, [period, todayStr, customStart, customEnd]);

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
      setError(`No se pudo cargar el tablero financiero: ${rpcErr.message}`);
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
    kind: 'completo' | 'ventas' | 'gastos' | 'pagos'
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
        ['Ingresos por ventas', summary.sales_total, `${summary.sales_count} ventas / ${summary.sales_kilos} kg`],
        ['Gastos operativos', summary.expenses_total, `${summary.expenses_count} registros`],
        ['Pagos a recolectores', summary.payments_total, `${summary.payments_count} pagos`],
        ['Ganancia neta (caja)', summary.net_profit, 'Ventas - Gastos - Pagos'],
        ['Pendiente por pagar a recolectores', summary.unpaid_total, `${summary.unpaid_kilos} kg pendientes`],
        ['Kilos recogidos', summary.harvested_kilos, `Devengado recolección: ${summary.harvested_total}`],
        ['Precio promedio venta / kg', summary.avg_sale_price_per_kilo, 'COP / kg'],
        ['Costo operativo + nómina / kg recogido', summary.cost_per_harvested_kilo, 'COP / kg'],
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
      ];
      downloadCsv(
        `pergamino_resumen_${suffix}.csv`,
        ['Concepto', 'Valor', 'Detalle'],
        rows
      );
      setExporting(false);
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
      return;
    }

    if (kind === 'gastos') {
      let query = supabase
        .from('expenses')
        .select('date, category_name, description, amount, payment_method, notes')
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
      return;
    }

    // pagos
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
  };

  const maxMonthlyValue = useMemo(() => {
    if (!summary?.monthly_series.length) return 1;
    let maxVal = 1;
    for (const m of summary.monthly_series) {
      const outflows = Number(m.expenses) + Number(m.payments);
      maxVal = Math.max(maxVal, Number(m.income), outflows);
    }
    return maxVal;
  }, [summary]);

  const totalOutflows =
    (summary?.expenses_total ?? 0) + (summary?.payments_total ?? 0);
  const profitMarginPct =
    summary && summary.sales_total > 0
      ? Math.round((summary.net_profit / summary.sales_total) * 1000) / 10
      : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-1.5 text-lg font-bold text-stone-900">
            <ShieldCheck className="h-5 w-5 text-[#1b4332]" />
            Finanzas del Dueño
          </h1>
          <p className="text-xs text-stone-600">
            Tablero protegido en servidor · Exclusivo Admin.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchSummary()}
          disabled={loading}
          className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 active:bg-stone-100"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Selector de periodo */}
      <section className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['this_month', 'Este mes'],
              ['30d', '30 días'],
              ['6m', '6 meses'],
              ['all', 'Histórico'],
              ['custom', 'Rango'],
            ] as [PeriodPreset, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPeriod(key)}
              className={`min-h-[36px] rounded-xl px-3 py-1 text-xs font-semibold transition ${
                period === key
                  ? 'bg-[#1b4332] text-white'
                  : 'bg-stone-100 text-stone-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {period === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                Desde
              </label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-stone-300 px-2.5 py-1 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-stone-600">
                Hasta
              </label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="min-h-[40px] w-full rounded-xl border border-stone-300 px-2.5 py-1 text-xs"
              />
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading || !summary ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Calculando balances financieros...
        </div>
      ) : (
        <>
          {/* Tarjeta principal: Ganancia Neta */}
          <section
            className={`rounded-2xl p-5 text-white shadow-xs ${
              summary.net_profit >= 0 ? 'bg-[#1b4332]' : 'bg-rose-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-white/80">
                Ganancia neta (Ingresos − Gastos − Pagos)
              </p>
              {summary.net_profit >= 0 ? (
                <TrendingUp className="h-5 w-5 text-[#b7e4c7]" />
              ) : (
                <TrendingDown className="h-5 w-5 text-rose-200" />
              )}
            </div>

            <p className="mt-1.5 text-3xl font-extrabold tracking-tight">
              {formatCOP(summary.net_profit)}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-white/90">
              {profitMarginPct !== null && (
                <span className="rounded-full bg-black/20 px-2.5 py-0.5 font-semibold">
                  Margen: {profitMarginPct}%
                </span>
              )}
              {summary.unpaid_total > 0 && (
                <span className="rounded-full bg-amber-400/25 px-2.5 py-0.5 font-semibold text-amber-100">
                  Pendiente recolección: {formatCOP(summary.unpaid_total)}
                </span>
              )}
            </div>
          </section>

          {/* KPIs principales */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-stone-500">
                Ingresos por ventas
              </p>
              <p className="mt-1 text-lg font-extrabold text-emerald-700">
                {formatCOP(summary.sales_total)}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                {formatKilos(summary.sales_kilos)} · {summary.sales_count}{' '}
                {summary.sales_count === 1 ? 'venta' : 'ventas'}
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-stone-500">
                Salidas totales
              </p>
              <p className="mt-1 text-lg font-extrabold text-rose-700">
                {formatCOP(totalOutflows)}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                Gastos {formatCOP(summary.expenses_total)} + Nómina{' '}
                {formatCOP(summary.payments_total)}
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-stone-500">
                Precio promedio venta
              </p>
              <p className="mt-1 text-lg font-extrabold text-stone-900">
                {formatCOP(summary.avg_sale_price_per_kilo)}
                <span className="text-xs font-medium text-stone-500">/kg</span>
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                Vendido: {formatKilos(summary.sales_kilos)}
              </p>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
              <p className="text-[11px] font-medium text-stone-500">
                Costo / kg recogido
              </p>
              <p className="mt-1 text-lg font-extrabold text-stone-900">
                {formatCOP(summary.cost_per_harvested_kilo)}
                <span className="text-xs font-medium text-stone-500">/kg</span>
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">
                Recogido: {formatKilos(summary.harvested_kilos)}
              </p>
            </div>
          </div>

          {/* Gráfica mensual simple */}
          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <BarChart3 className="h-4 w-4 text-[#1b4332]" />
              Ingresos vs Salidas por mes
            </h2>

            {summary.monthly_series.length === 0 ? (
              <p className="mt-3 text-xs text-stone-500">
                Sin movimientos registrados en el periodo.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {summary.monthly_series.map((m) => {
                  const outflows = Number(m.expenses) + Number(m.payments);
                  const incPct = Math.round(
                    (Number(m.income) / maxMonthlyValue) * 100
                  );
                  const outPct = Math.round((outflows / maxMonthlyValue) * 100);

                  return (
                    <div key={m.month} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between font-semibold">
                        <span className="text-stone-800">
                          {formatMonthLabel(m.month)}
                        </span>
                        <span
                          className={
                            m.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }
                        >
                          Neto: {formatCOP(m.net)}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="w-14 text-[10px] text-stone-500">
                            Ventas
                          </span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                            <div
                              className="h-full rounded-full bg-[#1b4332]"
                              style={{ width: `${Math.max(incPct, 2)}%` }}
                            />
                          </div>
                          <span className="w-20 text-right text-[11px] font-semibold text-stone-700">
                            {formatCOP(m.income)}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="w-14 text-[10px] text-stone-500">
                            Salidas
                          </span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                            <div
                              className="h-full rounded-full bg-amber-600"
                              style={{ width: `${Math.max(outPct, 2)}%` }}
                            />
                          </div>
                          <span className="w-20 text-right text-[11px] font-semibold text-stone-700">
                            {formatCOP(outflows)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Gastos por categoría */}
          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-bold text-stone-900">
              Gastos por categoría
            </h2>

            {summary.expenses_by_category.length === 0 ? (
              <p className="mt-2 text-xs text-stone-500">
                Sin gastos registrados en el periodo.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {summary.expenses_by_category.map((cat) => {
                  const pct =
                    summary.expenses_total > 0
                      ? Math.round((cat.total / summary.expenses_total) * 100)
                      : 0;
                  return (
                    <div key={cat.category_name} className="space-y-1 text-xs">
                      <div className="flex justify-between font-semibold">
                        <span className="text-stone-800">
                          {cat.category_name} ({cat.count})
                        </span>
                        <span className="text-stone-900">
                          {formatCOP(cat.total)} · {pct}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
                        <div
                          className="h-full rounded-full bg-amber-600"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Ventas por tipo de café */}
          <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-bold text-stone-900">
              Ventas por tipo de café
            </h2>

            {summary.sales_by_type.length === 0 ? (
              <p className="mt-2 text-xs text-stone-500">
                Sin ventas registradas en el periodo.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {summary.sales_by_type.map((s) => (
                  <div
                    key={s.coffee_type}
                    className="flex items-center justify-between rounded-xl bg-stone-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-stone-900">
                        {s.coffee_type}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {formatKilos(s.kilos)} · {s.count}{' '}
                        {s.count === 1 ? 'venta' : 'ventas'}
                      </p>
                    </div>
                    <span className="font-extrabold text-[#1b4332]">
                      {formatCOP(s.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Exportación Excel / CSV */}
          <section className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <div>
              <h2 className="text-sm font-bold text-stone-900">
                Exportar a Excel / CSV
              </h2>
              <p className="text-xs text-stone-500">
                Descarga los datos del periodo seleccionado para auditar a mano.
              </p>
            </div>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportCsv('completo')}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#1b4332] px-4 py-2 text-xs font-bold text-white active:bg-[#143326] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Descargar resumen financiero (.csv)
            </button>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportCsv('ventas')}
                className="min-h-[42px] rounded-xl border border-stone-300 bg-stone-50 px-2 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
              >
                Ventas
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportCsv('gastos')}
                className="min-h-[42px] rounded-xl border border-stone-300 bg-stone-50 px-2 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
              >
                Gastos
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportCsv('pagos')}
                className="min-h-[42px] rounded-xl border border-stone-300 bg-stone-50 px-2 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
              >
                Pagos
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
