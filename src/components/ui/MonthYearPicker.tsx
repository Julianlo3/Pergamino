import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getBogotaToday } from '../../lib/format';

export const MONTH_NAMES_LONG = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export interface MonthYearValue {
  year: number;
  /** 1-indexed month (1 = Enero .. 12 = Diciembre). */
  month: number;
}

export function getCurrentBogotaMonthYear(): MonthYearValue {
  const today = getBogotaToday();
  const [y, m] = today.split('-').map(Number);
  return { year: y || 2026, month: m || 1 };
}

export function getMonthDateBounds(
  year: number,
  month: number
): { start: string; end: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(year, month, 0).getDate();
  const dd = String(lastDay).padStart(2, '0');
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${dd}`,
  };
}

export function formatMonthYearLabel(year: number, month: number): string {
  const name = MONTH_NAMES_LONG[month - 1] ?? String(month);
  return `${name} ${year}`;
}

export function buildYearOptions(
  selectedYear: number,
  extraDates: string[] = []
): number[] {
  const currentYear = getCurrentBogotaMonthYear().year;
  const years = new Set<number>();

  // Always offer a comfortable range of recent years.
  const minBase = Math.min(2020, currentYear - 5);
  for (let y = currentYear + 1; y >= minBase; y -= 1) {
    years.add(y);
  }
  years.add(selectedYear);

  for (const d of extraDates) {
    const parsed = Number(d?.slice(0, 4));
    if (Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2100) {
      years.add(parsed);
    }
  }

  return Array.from(years).sort((a, b) => b - a);
}

interface MonthYearPickerProps {
  value: MonthYearValue;
  onChange: (next: MonthYearValue) => void;
  years: number[];
}

export function MonthYearPicker({
  value,
  onChange,
  years,
}: MonthYearPickerProps) {
  const shiftMonth = (delta: number) => {
    let nextMonth = value.month + delta;
    let nextYear = value.year;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    onChange({ year: nextYear, month: nextMonth });
  };

  return (
    <div className="flex items-center gap-1.5 rounded-2xl bg-white p-2 shadow-[0_1px_2px_rgba(17,24,20,0.04)] ring-1 ring-[#e4e7e3]">
      <button
        type="button"
        onClick={() => shiftMonth(-1)}
        aria-label="Mes anterior"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f4f5f3] text-[#111814] transition active:scale-95 active:bg-[#e6e9e4]"
      >
        <ChevronLeft className="h-4.5 w-4.5" />
      </button>

      <div className="grid min-w-0 flex-1 grid-cols-[1.5fr_1fr] gap-1.5">
        <select
          aria-label="Seleccionar mes"
          value={value.month}
          onChange={(e) =>
            onChange({ year: value.year, month: Number(e.target.value) })
          }
          className="min-h-[40px] w-full rounded-xl bg-[#f8f9f7] px-2.5 text-[13px] font-semibold text-[#111814] outline-none focus:ring-2 focus:ring-[#173c2d]/20"
        >
          {MONTH_NAMES_LONG.map((name, idx) => (
            <option key={name} value={idx + 1}>
              {name}
            </option>
          ))}
        </select>

        <select
          aria-label="Seleccionar año"
          value={value.year}
          onChange={(e) =>
            onChange({ year: Number(e.target.value), month: value.month })
          }
          className="tabular-nums min-h-[40px] w-full rounded-xl bg-[#f8f9f7] px-2 text-[13px] font-semibold text-[#111814] outline-none focus:ring-2 focus:ring-[#173c2d]/20"
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        onClick={() => shiftMonth(1)}
        aria-label="Mes siguiente"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f4f5f3] text-[#111814] transition active:scale-95 active:bg-[#e6e9e4]"
      >
        <ChevronRight className="h-4.5 w-4.5" />
      </button>
    </div>
  );
}
