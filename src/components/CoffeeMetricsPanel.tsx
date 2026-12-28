import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  MapPin,
  Package,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  getCoffeePhaseInfo,
  normalizeCoffeeTypeName,
} from '../lib/coffeePhases';
import {
  formatKilos,
  getBogotaDaysAgo,
  getBogotaToday,
} from '../lib/format';
import { supabase } from '../lib/supabase';
import type {
  CoffeeBatch,
  CoffeeType,
  Lot,
} from '../types/database';
import { FilterChips } from './ui/FilterChips';
import {
  MonthYearPicker,
  buildYearOptions,
  formatMonthYearLabel,
  getCurrentBogotaMonthYear,
  getMonthDateBounds,
} from './ui/MonthYearPicker';
import {
  MonthlyComparisonChart,
  type ChartSeries,
} from './ui/MonthlyComparisonChart';

type PeriodPreset = 'this_month' | 'month_year' | '3m' | '6m' | '12m' | 'all';

interface HarvestMetricRow {
  id: string;
  date: string;
  lot_id: string | null;
  coffee_type: string;
  kilos: number;
}

interface SaleMetricRow {
  id: string;
  date: string;
  coffee_type: string;
  kilos: number;
}

function getMonthStartBogota(): string {
  return `${getBogotaToday().slice(0, 8)}01`;
}

function formatCompactKg(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1000) return `${Math.round((v / 1000) * 10) / 10}t`;
  return String(Math.round(v));
}

function classifyMainPhase(
  coffeeType: string,
  catalog: CoffeeType[]
): 'cereza' | 'lavado' | 'pergamino' | 'otros' {
  const phase = getCoffeePhaseInfo(coffeeType, catalog).phaseNumber;
  if (phase === 1) return 'cereza';
  if (phase === 2) return 'lavado';
  if (phase === 3) return 'pergamino';
  return 'otros';
}

export function CoffeeMetricsPanel() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const todayStr = getBogotaToday();

  const [period, setPeriod] = useState<PeriodPreset>('6m');
  const [selectedMonthYear, setSelectedMonthYear] = useState(
    getCurrentBogotaMonthYear
  );

  const [batches, setBatches] = useState<CoffeeBatch[]>([]);
  const [harvests, setHarvests] = useState<HarvestMetricRow[]>([]);
  const [sales, setSales] = useState<SaleMetricRow[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [coffeeTypes, setCoffeeTypes] = useState<CoffeeType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [batchesRes, harvestsRes, salesRes, lotsRes, typesRes] =
      await Promise.all([
        supabase
          .from('coffee_batches')
          .select(
            'id, code, coffee_type, source_batch_id, lot_id, process_date, input_kilos, initial_kilos, available_kilos, notes, created_at'
          )
          .order('process_date', { ascending: false })
          .limit(1000),
        supabase
          .from('harvests')
          .select('id, date, lot_id, coffee_type, kilos')
          .order('date', { ascending: false })
          .limit(2000),
        // Honor RLS: encargado can only read today's sales, admin sees full history.
        supabase
          .from('sales')
          .select('id, date, coffee_type, kilos')
          .order('date', { ascending: false })
          .limit(1000),
        supabase
          .from('lots')
          .select('id, name, variety, area_ha, active, created_at')
          .order('name', { ascending: true }),
        supabase
          .from('coffee_types')
          .select('id, name, sort_order, active, created_at')
          .order('sort_order', { ascending: true }),
      ]);

    const firstErr =
      batchesRes.error ??
      harvestsRes.error ??
      salesRes.error ??
      lotsRes.error ??
      typesRes.error;

    if (firstErr) {
      setError(`No se pudieron cargar las métricas: ${firstErr.message}`);
    }

    if (!batchesRes.error) setBatches((batchesRes.data ?? []) as CoffeeBatch[]);
    if (!harvestsRes.error)
      setHarvests((harvestsRes.data ?? []) as HarvestMetricRow[]);
    if (!salesRes.error) setSales((salesRes.data ?? []) as SaleMetricRow[]);
    if (!lotsRes.error) setLots((lotsRes.data ?? []) as Lot[]);
    if (!typesRes.error) setCoffeeTypes((typesRes.data ?? []) as CoffeeType[]);

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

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
    return { start: null, end: null };
  }, [period, selectedMonthYear, todayStr]);

  const availableYears = useMemo(
    () =>
      buildYearOptions(selectedMonthYear.year, [
        ...harvests.map((h) => h.date),
        ...batches.map((b) => b.process_date),
        ...sales.map((s) => s.date),
      ]),
    [selectedMonthYear.year, harvests, batches, sales]
  );

  const periodCaption =
    period === 'this_month'
      ? 'Este mes'
      : period === 'month_year'
        ? formatMonthYearLabel(selectedMonthYear.year, selectedMonthYear.month)
        : period === '3m'
          ? '3 meses'
          : period === '6m'
            ? '6 meses'
            : period === '12m'
              ? '12 meses'
              : 'Histórico';

  const batchesMap = useMemo(
    () => new Map(batches.map((b) => [b.id, b])),
    [batches]
  );
  const lotsMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);

  const filteredHarvests = useMemo(
    () =>
      harvests.filter((h) => {
        if (dateRange.start && h.date < dateRange.start) return false;
        if (dateRange.end && h.date > dateRange.end) return false;
        return true;
      }),
    [harvests, dateRange]
  );

  const filteredBatches = useMemo(
    () =>
      batches.filter((b) => {
        if (dateRange.start && b.process_date < dateRange.start) return false;
        if (dateRange.end && b.process_date > dateRange.end) return false;
        return true;
      }),
    [batches, dateRange]
  );

  const filteredSales = useMemo(
    () =>
      sales.filter((s) => {
        if (!isAdmin) return s.date === todayStr;
        if (dateRange.start && s.date < dateRange.start) return false;
        if (dateRange.end && s.date > dateRange.end) return false;
        return true;
      }),
    [sales, isAdmin, todayStr, dateRange]
  );

  // Stock available RIGHT NOW across all active batches by phase.
  const currentStock = useMemo(() => {
    let total = 0;
    const byType = new Map<string, number>();
    for (const b of batches) {
      const avail = Number(b.available_kilos) || 0;
      if (avail <= 0) continue;
      total += avail;
      byType.set(b.coffee_type, (byType.get(b.coffee_type) ?? 0) + avail);
    }
    const items = Array.from(byType.entries())
      .map(([name, kilos]) => ({
        name,
        kilos,
        pct: total > 0 ? Math.round((kilos / total) * 100) : 0,
        info: getCoffeePhaseInfo(name, coffeeTypes),
      }))
      .sort((a, b) => a.info.rank - b.info.rank || b.kilos - a.kilos);

    return { total, items };
  }, [batches, coffeeTypes]);

  // Period KPI totals.
  const kpis = useMemo(() => {
    const harvestedKilos = filteredHarvests.reduce(
      (sum, h) => sum + (Number(h.kilos) || 0),
      0
    );
    const soldKilos = filteredSales.reduce(
      (sum, s) => sum + (Number(s.kilos) || 0),
      0
    );
    const processedBatches = filteredBatches.filter(
      (b) => Number(b.input_kilos) > 0
    );
    const totalInput = processedBatches.reduce(
      (sum, b) => sum + (Number(b.input_kilos) || 0),
      0
    );
    const totalOutput = processedBatches.reduce(
      (sum, b) => sum + (Number(b.initial_kilos) || 0),
      0
    );
    const avgYield =
      totalInput > 0 ? Math.round((totalOutput / totalInput) * 1000) / 10 : null;

    return {
      harvestedKilos,
      harvestCount: filteredHarvests.length,
      soldKilos,
      salesCount: filteredSales.length,
      transformedCount: processedBatches.length,
      avgYield,
    };
  }, [filteredHarvests, filteredSales, filteredBatches]);

  // Production volume by phase in the selected period.
  const productionByPhase = useMemo(() => {
    const map = new Map<string, { kilos: number; label: string }>();

    for (const h of filteredHarvests) {
      const key = normalizeCoffeeTypeName(h.coffee_type);
      const prev = map.get(key);
      if (prev) {
        prev.kilos += Number(h.kilos) || 0;
      } else {
        map.set(key, { kilos: Number(h.kilos) || 0, label: h.coffee_type });
      }
    }

    // Add output kilos from transformed batches (avoid double-counting Cereza from harvests).
    for (const b of filteredBatches) {
      if (!b.source_batch_id && !Number(b.input_kilos)) {
        // Manual initial batch: include only if not already represented by harvests in same type?
        // Actually manual batches are real inventory entries, include them cleanly!
      } else if (!b.source_batch_id) {
        continue;
      }
      const key = normalizeCoffeeTypeName(b.coffee_type);
      const prev = map.get(key);
      if (prev) {
        prev.kilos += Number(b.initial_kilos) || 0;
      } else {
        map.set(key, {
          kilos: Number(b.initial_kilos) || 0,
          label: b.coffee_type,
        });
      }
    }

    const total = Array.from(map.values()).reduce((acc, v) => acc + v.kilos, 0);
    return Array.from(map.values())
      .filter((v) => v.kilos > 0)
      .map((v) => ({
        ...v,
        info: getCoffeePhaseInfo(v.label, coffeeTypes),
        pct: total > 0 ? Math.round((v.kilos / total) * 100) : 0,
      }))
      .sort((a, b) => a.info.rank - b.info.rank || b.kilos - a.kilos);
  }, [filteredHarvests, filteredBatches, coffeeTypes]);

  // Multi-month comparison series (always uses at least last 6 months when single-month filter is active).
  const monthlyChartData = useMemo<{
    months: string[];
    series: ChartSeries[];
    subtitle: string;
  }>(() => {
    const useSingleFallback =
      period === 'this_month' || period === 'month_year';
    const chartStart = useSingleFallback ? getBogotaDaysAgo(180) : dateRange.start;
    const chartEnd = useSingleFallback ? todayStr : dateRange.end;

    const buckets = new Map<
      string,
      { cereza: number; lavado: number; pergamino: number; vendido: number }
    >();

    const ensure = (ym: string) => {
      let row = buckets.get(ym);
      if (!row) {
        row = { cereza: 0, lavado: 0, pergamino: 0, vendido: 0 };
        buckets.set(ym, row);
      }
      return row;
    };

    for (const h of harvests) {
      if (chartStart && h.date < chartStart) continue;
      if (chartEnd && h.date > chartEnd) continue;
      const ym = h.date.slice(0, 7);
      const bucket = ensure(ym);
      const cls = classifyMainPhase(h.coffee_type, coffeeTypes);
      const k = Number(h.kilos) || 0;
      if (cls === 'cereza') bucket.cereza += k;
      else if (cls === 'lavado') bucket.lavado += k;
      else if (cls === 'pergamino') bucket.pergamino += k;
      else bucket.cereza += k;
    }

    for (const b of batches) {
      if (!b.source_batch_id) continue;
      if (chartStart && b.process_date < chartStart) continue;
      if (chartEnd && b.process_date > chartEnd) continue;
      const ym = b.process_date.slice(0, 7);
      const bucket = ensure(ym);
      const cls = classifyMainPhase(b.coffee_type, coffeeTypes);
      const k = Number(b.initial_kilos) || 0;
      if (cls === 'lavado') bucket.lavado += k;
      else if (cls === 'pergamino') bucket.pergamino += k;
    }

    if (isAdmin) {
      for (const s of sales) {
        if (chartStart && s.date < chartStart) continue;
        if (chartEnd && s.date > chartEnd) continue;
        const ym = s.date.slice(0, 7);
        ensure(ym).vendido += Number(s.kilos) || 0;
      }
    }

    const months = Array.from(buckets.keys()).sort();
    const series: ChartSeries[] = [
      {
        key: 'cereza',
        label: 'Cereza recogida',
        color: '#173c2d',
        values: months.map((m) => Math.round((buckets.get(m)?.cereza ?? 0) * 10) / 10),
      },
      {
        key: 'lavado',
        label: 'Lavado',
        color: '#2d7a58',
        values: months.map((m) => Math.round((buckets.get(m)?.lavado ?? 0) * 10) / 10),
      },
      {
        key: 'pergamino',
        label: 'Pergamino Seco',
        color: '#c67c3b',
        values: months.map((m) => Math.round((buckets.get(m)?.pergamino ?? 0) * 10) / 10),
      },
    ];

    if (isAdmin) {
      series.push({
        key: 'vendido',
        label: 'Vendido',
        color: '#4c6f9c',
        values: months.map((m) => Math.round((buckets.get(m)?.vendido ?? 0) * 10) / 10),
      });
    }

    return {
      months,
      series: series.filter((s) => s.values.some((v) => v > 0)),
      subtitle: useSingleFallback
        ? 'Evolución de los últimos 6 meses (toca un mes para ver el cambio %)'
        : 'Toca un mes para ver el detalle y el cambio % frente al anterior',
    };
  }, [
    period,
    dateRange,
    todayStr,
    harvests,
    batches,
    sales,
    coffeeTypes,
    isAdmin,
  ]);

  // Conversion yields per stage transition (F1->F2, F2->F3, ...).
  const conversionStats = useMemo(() => {
    const map = new Map<
      string,
      {
        fromType: string;
        toType: string;
        input: number;
        output: number;
        count: number;
        rank: number;
      }
    >();

    for (const b of filteredBatches) {
      if (!b.source_batch_id) continue;
      const input = Number(b.input_kilos) || 0;
      const output = Number(b.initial_kilos) || 0;
      if (input <= 0 || output <= 0) continue;
      const parent = batchesMap.get(b.source_batch_id);
      if (!parent) continue;

      const key = `${parent.coffee_type}→${b.coffee_type}`;
      const existing = map.get(key);
      if (existing) {
        existing.input += input;
        existing.output += output;
        existing.count += 1;
      } else {
        map.set(key, {
          fromType: parent.coffee_type,
          toType: b.coffee_type,
          input,
          output,
          count: 1,
          rank: getCoffeePhaseInfo(parent.coffee_type, coffeeTypes).rank,
        });
      }
    }

    return Array.from(map.values())
      .map((s) => ({
        ...s,
        yieldPct: Math.round((s.output / s.input) * 1000) / 10,
      }))
      .sort((a, b) => a.rank - b.rank);
  }, [filteredBatches, batchesMap, coffeeTypes]);

  // Production by lot (+ kg/ha if area_ha configured).
  const lotStats = useMemo(() => {
    const map = new Map<string, { name: string; areaHa: number | null; kilos: number }>();

    for (const h of filteredHarvests) {
      const lotId = h.lot_id ?? 'sin_lote';
      const lot = h.lot_id ? lotsMap.get(h.lot_id) : null;
      const name = lot?.name ?? 'Sin lote';
      const existing = map.get(lotId);
      if (existing) {
        existing.kilos += Number(h.kilos) || 0;
      } else {
        map.set(lotId, {
          name,
          areaHa: lot?.area_ha ?? null,
          kilos: Number(h.kilos) || 0,
        });
      }
    }

    const maxKilos = Math.max(
      1,
      ...Array.from(map.values()).map((v) => v.kilos)
    );

    return Array.from(map.values())
      .map((l) => ({
        ...l,
        pct: Math.round((l.kilos / maxKilos) * 100),
        kgPerHa:
          l.areaHa && l.areaHa > 0
            ? Math.round((l.kilos / l.areaHa) * 10) / 10
            : null,
      }))
      .sort((a, b) => b.kilos - a.kilos);
  }, [filteredHarvests, lotsMap]);

  return (
    <div className="space-y-4">
      {/* Top action row + full-width scrollable filters (zero overlap) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#5a655e]">
            Cantidades, fases y evolución · {periodCaption}
          </p>
          <button
            type="button"
            onClick={() => void fetchData()}
            disabled={loading}
            className="flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-[#4f5a53] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            />
            Actualizar
          </button>
        </div>

        <FilterChips
          options={[
            { value: 'this_month', label: 'Este mes' },
            { value: 'month_year', label: 'Mes' },
            { value: '3m', label: '3 meses' },
            { value: '6m', label: '6 meses' },
            { value: '12m', label: '12 meses' },
            { value: 'all', label: 'Todo' },
          ]}
          value={period}
          onChange={setPeriod}
        />

        {period === 'month_year' && (
          <MonthYearPicker
            value={selectedMonthYear}
            onChange={setSelectedMonthYear}
            years={availableYears}
          />
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="h-24 animate-pulse rounded-[20px] bg-white" />
            <div className="h-24 animate-pulse rounded-[20px] bg-white" />
            <div className="h-24 animate-pulse rounded-[20px] bg-white" />
            <div className="h-24 animate-pulse rounded-[20px] bg-white" />
          </div>
          <div className="h-56 animate-pulse rounded-[20px] bg-white" />
        </div>
      ) : (
        <>
          {/* 2x2 KPI Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">Recogido</p>
              <p className="tabular-nums mt-1.5 text-[22px] font-extrabold leading-none tracking-[-0.025em] text-[#173c2d]">
                {formatKilos(kpis.harvestedKilos)}
              </p>
              <p className="mt-1.5 text-[11px] text-[#7c8780]">
                {kpis.harvestCount}{' '}
                {kpis.harvestCount === 1 ? 'entrega' : 'entregas'}
              </p>
            </div>

            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">
                Disponible hoy
              </p>
              <p className="tabular-nums mt-1.5 text-[22px] font-extrabold leading-none tracking-[-0.025em] text-[#111814]">
                {formatKilos(currentStock.total)}
              </p>
              <p className="mt-1.5 text-[11px] text-[#7c8780]">
                {currentStock.items.length}{' '}
                {currentStock.items.length === 1 ? 'fase' : 'fases'} con saldo
              </p>
            </div>

            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">
                {isAdmin ? 'Vendido' : 'Vendido hoy'}
              </p>
              <p className="tabular-nums mt-1.5 text-[22px] font-extrabold leading-none tracking-[-0.025em] text-[#3c5f8c]">
                {formatKilos(kpis.soldKilos)}
              </p>
              <p className="mt-1.5 text-[11px] text-[#7c8780]">
                {kpis.salesCount}{' '}
                {kpis.salesCount === 1 ? 'venta' : 'ventas'}
              </p>
            </div>

            <div className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <p className="text-xs font-medium text-[#5a655e]">
                Rendimiento prom.
              </p>
              <p className="tabular-nums mt-1.5 text-[22px] font-extrabold leading-none tracking-[-0.025em] text-[#111814]">
                {kpis.avgYield !== null ? `${kpis.avgYield}%` : '—'}
              </p>
              <p className="mt-1.5 text-[11px] text-[#7c8780]">
                {kpis.transformedCount}{' '}
                {kpis.transformedCount === 1 ? 'proceso' : 'procesos'}
              </p>
            </div>
          </div>

          {/* Multi-month comparison chart */}
          <MonthlyComparisonChart
            title="Comparativa mensual de café"
            subtitle={monthlyChartData.subtitle}
            months={monthlyChartData.months}
            series={monthlyChartData.series}
            formatValue={(v) => formatKilos(v)}
            formatCompact={formatCompactKg}
            emptyMessage="Aún no hay suficientes registros de café para comparar meses."
          />

          {/* Current available stock by phase */}
          <section className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
            <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-[#111814]">
              <Package className="h-4 w-4 text-[#173c2d]" />
              Stock actual por fase
            </h2>

            {currentStock.items.length === 0 ? (
              <p className="mt-3 text-xs text-[#7c8780]">
                No hay kilos disponibles actualmente en tandas.
              </p>
            ) : (
              <div className="mt-3.5 space-y-3">
                {currentStock.items.map((item) => (
                  <div key={item.name} className="space-y-1.5 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold text-[#111814]">
                        {item.info.phaseNumber
                          ? `F${item.info.phaseNumber} · `
                          : ''}
                        {item.name}
                      </span>
                      <span className="tabular-nums shrink-0 font-bold text-[#111814]">
                        {formatKilos(item.kilos)}
                        <span className="ml-1.5 font-normal text-[#7c8780]">
                          {item.pct}%
                        </span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#eff1ee]">
                      <div
                        className="h-full rounded-full bg-[#173c2d]"
                        style={{ width: `${Math.max(item.pct, 3)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Production volume by phase in period */}
          <section className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
            <h2 className="text-[15px] font-bold text-[#111814]">
              Volumen por fase · {periodCaption}
            </h2>
            <p className="mt-0.5 text-xs text-[#69746d]">
              Kilos ingresados y producidos en cada etapa.
            </p>

            {productionByPhase.length === 0 ? (
              <p className="mt-3 text-xs text-[#7c8780]">
                Sin movimientos de café en este periodo.
              </p>
            ) : (
              <div className="mt-3.5 space-y-3">
                {productionByPhase.map((item) => {
                  const barColor =
                    item.info.phaseNumber === 1
                      ? '#173c2d'
                      : item.info.phaseNumber === 2
                        ? '#2d7a58'
                        : item.info.phaseNumber === 3
                          ? '#c67c3b'
                          : '#4c6f9c';
                  return (
                    <div key={item.label} className="space-y-1.5 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate font-semibold text-[#111814]">
                          {item.info.phaseNumber
                            ? `F${item.info.phaseNumber} · `
                            : ''}
                          {item.label}
                        </span>
                        <span className="tabular-nums shrink-0 font-bold text-[#111814]">
                          {formatKilos(item.kilos)}
                          <span className="ml-1.5 font-normal text-[#7c8780]">
                            {item.pct}%
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#eff1ee]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(item.pct, 3)}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Transformation yields */}
          {conversionStats.length > 0 && (
            <section className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <div className="px-4 pt-4 pb-2">
                <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-[#111814]">
                  <ArrowRightLeft className="h-4 w-4 text-[#173c2d]" />
                  Conversión entre fases
                </h2>
                <p className="mt-0.5 text-xs text-[#69746d]">
                  Rendimiento promedio real en tu finca.
                </p>
              </div>
              <div className="divide-y divide-[#f0f2ef]">
                {conversionStats.map((st) => (
                  <div
                    key={`${st.fromType}-${st.toType}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#111814]">
                        {st.fromType} → {st.toType}
                      </p>
                      <p className="tabular-nums mt-0.5 text-[#69746d]">
                        {formatKilos(st.input)} → {formatKilos(st.output)} ·{' '}
                        {st.count}{' '}
                        {st.count === 1 ? 'proceso' : 'procesos'}
                      </p>
                    </div>
                    <span className="tabular-nums shrink-0 rounded-full bg-[#e6efe9] px-2.5 py-1 text-xs font-extrabold text-[#173c2d]">
                      {st.yieldPct}%
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Lot production */}
          {lotStats.length > 0 && (
            <section className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
              <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-[#111814]">
                <MapPin className="h-4 w-4 text-[#173c2d]" />
                Producción por lote
              </h2>
              <div className="mt-3.5 space-y-3">
                {lotStats.map((l) => (
                  <div key={l.name} className="space-y-1.5 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold text-[#111814]">
                        {l.name}
                        {l.kgPerHa !== null && (
                          <span className="tabular-nums ml-1.5 font-normal text-[#7c8780]">
                            ({formatKilos(l.kgPerHa)}/ha)
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums shrink-0 font-bold text-[#111814]">
                        {formatKilos(l.kilos)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#eff1ee]">
                      <div
                        className="h-full rounded-full bg-[#2d7a58]"
                        style={{ width: `${Math.max(l.pct, 3)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
