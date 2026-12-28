import { useEffect, useMemo, useState } from 'react';
import { BarChart3, TrendingDown, TrendingUp } from 'lucide-react';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
  /** When true, rising values are shown in rose and falling values in emerald (e.g. outflows). */
  invertDelta?: boolean;
}

interface MonthlyComparisonChartProps {
  title: string;
  subtitle?: string;
  months: string[];
  series: ChartSeries[];
  formatValue: (value: number) => string;
  formatCompact: (value: number) => string;
  emptyMessage?: string;
}

const MONTH_SHORT = [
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

function formatShortMonth(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const idx = Number(parts[1]) - 1;
  return `${MONTH_SHORT[idx] ?? parts[1]} ${parts[0].slice(2)}`;
}

function formatAxisMonth(ym: string): { m: string; y: string } {
  const parts = ym.split('-');
  if (parts.length !== 2) return { m: ym, y: '' };
  const idx = Number(parts[1]) - 1;
  return { m: MONTH_SHORT[idx] ?? parts[1], y: parts[0].slice(2) };
}

function calcDeltaPct(curr: number, prev: number): number | null {
  if (!Number.isFinite(prev) || prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 1000) / 10;
}

export function MonthlyComparisonChart({
  title,
  subtitle,
  months,
  series,
  formatValue,
  formatCompact,
  emptyMessage = 'Sin datos suficientes para graficar.',
}: MonthlyComparisonChartProps) {
  const [selectedIdx, setSelectedIdx] = useState<number>(
    Math.max(0, months.length - 1)
  );

  useEffect(() => {
    setSelectedIdx(Math.max(0, months.length - 1));
  }, [months.length]);

  const maxValue = useMemo(() => {
    let max = 0;
    for (const s of series) {
      for (const v of s.values) {
        if (Number(v) > max) max = Number(v);
      }
    }
    return max > 0 ? max : 1;
  }, [series]);

  const safeIdx = Math.min(Math.max(selectedIdx, 0), Math.max(0, months.length - 1));
  const selectedMonth = months[safeIdx];
  const hasPrevMonth = safeIdx > 0;

  return (
    <section className="rounded-[20px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-[#111814]">
            <BarChart3 className="h-4 w-4 text-[#173c2d]" />
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[#69746d]">{subtitle}</p>
          )}
        </div>
      </div>

      {/* Legend */}
      {series.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] font-semibold text-[#4f5a53]">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.label}
            </span>
          ))}
        </div>
      )}

      {months.length === 0 || series.length === 0 ? (
        <p className="mt-4 py-6 text-center text-xs text-[#7c8780]">
          {emptyMessage}
        </p>
      ) : (
        <>
          {/* Vertical grouped bar chart */}
          <div className="mt-4 flex gap-2">
            {/* Y-axis labels */}
            <div className="tabular-nums flex h-[156px] shrink-0 flex-col justify-between pb-8 text-right text-[10px] font-medium text-[#8a948e]">
              <span>{formatCompact(maxValue)}</span>
              <span>{formatCompact(maxValue / 2)}</span>
              <span>0</span>
            </div>

            {/* Scrollable columns */}
            <div className="no-scrollbar min-w-0 flex-1 overflow-x-auto">
              <div
                className="relative flex h-[156px] items-end gap-2"
                style={{
                  minWidth:
                    months.length > 5 ? `${months.length * 58}px` : '100%',
                }}
              >
                {/* Horizontal gridlines */}
                <div className="pointer-events-none absolute inset-x-0 top-0 bottom-8 flex flex-col justify-between">
                  <div className="border-t border-dashed border-[#e8ebe6]" />
                  <div className="border-t border-dashed border-[#e8ebe6]" />
                  <div className="border-t border-[#dde1dc]" />
                </div>

                {months.map((month, idx) => {
                  const isSelected = idx === safeIdx;
                  const { m, y } = formatAxisMonth(month);
                  return (
                    <button
                      key={month}
                      type="button"
                      onClick={() => setSelectedIdx(idx)}
                      className={`group relative z-10 flex h-full flex-1 flex-col items-center justify-end rounded-xl px-1 pt-1 transition ${
                        isSelected ? 'bg-[#f4f6f4]' : 'active:bg-[#f7f8f6]'
                      }`}
                    >
                      <div className="flex h-[120px] w-full items-end justify-center gap-1 px-0.5">
                        {series.map((s) => {
                          const raw = Number(s.values[idx] ?? 0);
                          const pct =
                            raw > 0 ? Math.max((raw / maxValue) * 100, 4) : 0;
                          return (
                            <div
                              key={s.key}
                              className="w-full max-w-[14px] rounded-t-[5px] transition-all duration-300"
                              style={{
                                height: `${pct}%`,
                                backgroundColor: s.color,
                                opacity: isSelected ? 1 : 0.72,
                              }}
                            />
                          );
                        })}
                      </div>

                      <div className="mt-1.5 flex h-7 flex-col items-center justify-center leading-tight">
                        <span
                          className={`text-[10px] font-semibold ${
                            isSelected ? 'text-[#173c2d]' : 'text-[#69746d]'
                          }`}
                        >
                          {m}
                        </span>
                        <span className="tabular-nums text-[9px] text-[#9aa39d]">
                          {y}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Selected month detail + MoM delta */}
          {selectedMonth && (
            <div className="mt-3 rounded-2xl bg-[#f4f5f3] p-3">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-bold text-[#111814]">
                  {formatShortMonth(selectedMonth)}
                </span>
                <span className="text-[11px] text-[#69746d]">
                  {hasPrevMonth
                    ? `vs ${formatShortMonth(months[safeIdx - 1])}`
                    : 'Toca un mes para comparar'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {series.map((s) => {
                  const curr = Number(s.values[safeIdx] ?? 0);
                  const prev = hasPrevMonth
                    ? Number(s.values[safeIdx - 1] ?? 0)
                    : 0;
                  const delta = hasPrevMonth ? calcDeltaPct(curr, prev) : null;
                  const isGood =
                    delta === null
                      ? null
                      : s.invertDelta
                        ? delta <= 0
                        : delta >= 0;

                  return (
                    <div
                      key={s.key}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#4f5a53]">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="truncate">{s.label}</span>
                      </span>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="tabular-nums font-bold text-[#111814]">
                          {formatValue(curr)}
                        </span>
                        {hasPrevMonth && (
                          <span
                            className={`tabular-nums inline-flex min-w-[54px] items-center justify-end gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              delta === null
                                ? 'bg-[#e8ebe6] text-[#69746d]'
                                : isGood
                                  ? 'bg-[#e1f3ea] text-[#0f6a44]'
                                  : 'bg-rose-50 text-[#be123c]'
                            }`}
                          >
                            {delta !== null &&
                              (delta >= 0 ? (
                                <TrendingUp className="h-2.5 w-2.5" />
                              ) : (
                                <TrendingDown className="h-2.5 w-2.5" />
                              ))}
                            {delta === null
                              ? curr > 0
                                ? 'Nuevo'
                                : '—'
                              : `${delta > 0 ? '+' : ''}${delta}%`}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
