import { formatDateShort, getBogotaDaysAgo, getBogotaToday } from '../../lib/format';

const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

/** Pure visual date label for grouped transaction lists (Hoy, Ayer, 25 dic). */
export function formatDateHeading(isoDate: string): string {
  if (!isoDate) return '';
  if (isoDate === getBogotaToday()) return 'Hoy';
  if (isoDate === getBogotaDaysAgo(1)) return 'Ayer';

  const parts = isoDate.split('-');
  if (parts.length !== 3) return formatDateShort(isoDate);
  const [y, m, d] = parts;
  const monthLabel = SHORT_MONTHS[Number(m) - 1] ?? m;
  const currentYear = getBogotaToday().slice(0, 4);
  return y === currentYear
    ? `${Number(d)} ${monthLabel}`
    : `${Number(d)} ${monthLabel} ${y}`;
}

export function groupByDate<T extends { date: string }>(
  items: T[]
): Array<{ date: string; label: string; items: T[] }> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(item.date) ?? [];
    list.push(item);
    groups.set(item.date, list);
  }
  return Array.from(groups.entries()).map(([date, list]) => ({
    date,
    label: formatDateHeading(date),
    items: list,
  }));
}
