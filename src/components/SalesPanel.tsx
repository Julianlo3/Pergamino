import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  Edit3,
  Package,
  RefreshCw,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import {
  formatCOP,
  formatDateShort,
  formatKilos,
  getBogotaDaysAgo,
  getBogotaToday,
  parsePositiveNumber,
} from '../lib/format';
import {
  PAYMENT_METHOD_LABELS,
  type CoffeeBatch,
  type CoffeeType,
  type PaymentMethod,
  type Sale,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';
import { AvatarInitials } from './ui/AvatarInitials';
import { BottomSheet } from './ui/BottomSheet';
import { groupByDate } from './ui/dateLabel';
import { Fab } from './ui/Fab';
import { FilterChips } from './ui/FilterChips';
import { EmptyState, ListSkeleton } from './ui/ListStates';
import {
  MonthYearPicker,
  buildYearOptions,
  formatMonthYearLabel,
  getCurrentBogotaMonthYear,
  getMonthDateBounds,
} from './ui/MonthYearPicker';
import { SegmentedControl } from './ui/SegmentedControl';
import { Toast } from './ui/Toast';

type DateRangeFilter =
  | 'today'
  | 'week'
  | 'month'
  | 'month_year'
  | 'all'
  | 'custom';

interface SalePayload {
  date: string;
  payment_date: string;
  payment_method: PaymentMethod;
  batch_id: string | null;
  coffee_type: string;
  kilos: number;
  unit_price: number;
  buyer_name: string;
  notes: string | null;
}

type PendingConfirm =
  | { kind: 'update'; id: string; payload: SalePayload }
  | { kind: 'delete'; item: Sale };

const LAST_SALE_PRICE_KEY = 'pergamino_last_sale_unit_price';

export function SalesPanel() {
  const { profile } = useAuth();
  const role = profile?.role ?? 'operativo';
  const isAdmin = role === 'admin';
  const todayStr = getBogotaToday();

  const [sales, setSales] = useState<Sale[]>([]);
  const [batches, setBatches] = useState<CoffeeBatch[]>([]);
  const [coffeeTypes, setCoffeeTypes] = useState<CoffeeType[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filtros (encargado solo ve hoy)
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('today');
  const [selectedMonthYear, setSelectedMonthYear] = useState(
    getCurrentBogotaMonthYear
  );
  const [customDate, setCustomDate] = useState(todayStr);

  // Sheets de formulario y detalle
  const [editingItem, setEditingItem] = useState<Sale | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<Sale | null>(null);

  const [date, setDate] = useState(todayStr);
  const [paymentDate, setPaymentDate] = useState(todayStr);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [batchId, setBatchId] = useState('');
  const [coffeeType, setCoffeeType] = useState('Pergamino Seco');
  const [kilosInput, setKilosInput] = useState('');
  const [unitPriceInput, setUnitPriceInput] = useState(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(LAST_SALE_PRICE_KEY) || '';
  });
  const [buyerName, setBuyerName] = useState('');
  const [notes, setNotes] = useState('');

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null
  );

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [salesRes, batchesRes, typesRes] = await Promise.all([
      supabase
        .from('sales')
        .select(
          'id, date, payment_date, payment_method, batch_id, coffee_type, kilos, unit_price, total_amount, buyer_name, notes, created_at, created_by'
        )
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(300),
      supabase
        .from('coffee_batches')
        .select(
          'id, code, coffee_type, source_batch_id, lot_id, process_date, input_kilos, initial_kilos, available_kilos, notes, created_at'
        )
        .order('process_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('coffee_types')
        .select('id, name, sort_order, active, created_at')
        .eq('active', true)
        .order('sort_order', { ascending: true }),
    ]);

    if (salesRes.error) {
      setError(`No se pudieron cargar las ventas: ${salesRes.error.message}`);
    } else {
      setSales((salesRes.data ?? []) as Sale[]);
    }

    if (!batchesRes.error) {
      const loadedBatches = (batchesRes.data ?? []) as CoffeeBatch[];
      setBatches(loadedBatches);

      setBatchId((prev) => {
        if (prev && loadedBatches.some((b) => b.id === prev)) return prev;
        const firstAvailable = loadedBatches.find(
          (b) => Number(b.available_kilos) > 0
        );
        if (firstAvailable) {
          setCoffeeType(firstAvailable.coffee_type);
          return firstAvailable.id;
        }
        return '';
      });
    }

    if (!typesRes.error) {
      setCoffeeTypes((typesRes.data ?? []) as CoffeeType[]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const batchesMap = useMemo(
    () => new Map(batches.map((b) => [b.id, b])),
    [batches]
  );

  const selectableBatches = useMemo(() => {
    return batches.filter(
      (b) =>
        Number(b.available_kilos) > 0 ||
        (editingItem?.batch_id && b.id === editingItem.batch_id)
    );
  }, [batches, editingItem]);

  const inventoryByType = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of batches) {
      const avail = Number(b.available_kilos) || 0;
      if (avail <= 0) continue;
      map.set(b.coffee_type, (map.get(b.coffee_type) ?? 0) + avail);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [batches]);

  const buyerSuggestions = useMemo(() => {
    const names = new Set<string>();
    for (const s of sales) {
      if (s.buyer_name?.trim()) names.add(s.buyer_name.trim());
    }
    return Array.from(names).slice(0, 15);
  }, [sales]);

  const handleBatchSelect = (nextId: string) => {
    setBatchId(nextId);
    const chosen = batchesMap.get(nextId);
    if (chosen) {
      setCoffeeType(chosen.coffee_type);
      const baseAvail = Number(chosen.available_kilos) || 0;
      const effAvail =
        editingItem && editingItem.batch_id === chosen.id
          ? baseAvail + (Number(editingItem.kilos) || 0)
          : baseAvail;
      setKilosInput(
        effAvail > 0 ? String(Math.round(effAvail * 100) / 100) : ''
      );
      const batchDate = chosen.process_date || getBogotaToday();
      setPaymentDate(batchDate);
      if (isAdmin) {
        setDate(batchDate);
      }
    }
  };

  const resetForm = useCallback(() => {
    setEditingItem(null);
    const today = getBogotaToday();
    setPaymentMethod('efectivo');
    const firstAvail = batches.find((b) => Number(b.available_kilos) > 0);
    setBatchId(firstAvail?.id ?? '');
    setCoffeeType(
      firstAvail?.coffee_type ?? coffeeTypes[0]?.name ?? 'Pergamino Seco'
    );
    if (firstAvail) {
      const avail = Number(firstAvail.available_kilos) || 0;
      setKilosInput(avail > 0 ? String(Math.round(avail * 100) / 100) : '');
      const batchDate = firstAvail.process_date || today;
      setPaymentDate(batchDate);
      setDate(isAdmin ? batchDate : today);
    } else {
      setKilosInput('');
      setPaymentDate(today);
      setDate(today);
    }
    setBuyerName('');
    setNotes('');
  }, [batches, coffeeTypes, isAdmin]);

  const openCreateSheet = () => {
    resetForm();
    setError(null);
    setFormOpen(true);
  };

  const closeFormSheet = () => {
    setFormOpen(false);
    setError(null);
    resetForm();
  };

  const startEdit = (item: Sale) => {
    setDetailItem(null);
    setEditingItem(item);
    setDate(item.date);
    setPaymentDate(item.payment_date);
    setPaymentMethod(item.payment_method);
    setBatchId(item.batch_id ?? '');
    setCoffeeType(item.coffee_type);
    setKilosInput(String(item.kilos));
    setUnitPriceInput(String(item.unit_price));
    setBuyerName(item.buyer_name);
    setNotes(item.notes ?? '');
    setError(null);
    setFeedback(null);
    setFormOpen(true);
  };

  const selectedBatch = batchId ? batchesMap.get(batchId) : null;
  const maxBatchKilos = useMemo(() => {
    if (!selectedBatch) return null;
    const baseAvail = Number(selectedBatch.available_kilos) || 0;
    if (editingItem && editingItem.batch_id === selectedBatch.id) {
      return baseAvail + Number(editingItem.kilos || 0);
    }
    return baseAvail;
  }, [selectedBatch, editingItem]);

  const parsedKilos = parsePositiveNumber(kilosInput) ?? 0;
  const parsedPrice = parsePositiveNumber(unitPriceInput) ?? 0;
  const previewTotal = Math.round(parsedKilos * parsedPrice * 100) / 100;
  const remainingAfterSale =
    maxBatchKilos !== null
      ? Math.round((maxBatchKilos - parsedKilos) * 100) / 100
      : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    const cleanBuyer = buyerName.trim();
    if (!cleanBuyer) {
      setError('Ingresa el nombre del comprador.');
      return;
    }

    const kilos = parsePositiveNumber(kilosInput);
    if (!kilos || kilos <= 0) {
      setError('Ingresa una cantidad de kilos mayor a 0.');
      return;
    }

    if (maxBatchKilos !== null && kilos > maxBatchKilos) {
      setError(
        `Saldo insuficiente en ${selectedBatch?.code}: solo hay ${formatKilos(maxBatchKilos)} disponibles.`
      );
      return;
    }

    const unitPrice = parsePositiveNumber(unitPriceInput);
    if (unitPrice === null || unitPrice < 0) {
      setError('Ingresa un precio por kilo válido.');
      return;
    }

    const cleanType = (selectedBatch?.coffee_type ?? coffeeType).trim();
    if (!cleanType) {
      setError('Indica el tipo de café vendido.');
      return;
    }

    const effectiveDate = isAdmin ? date : getBogotaToday();

    const payload: SalePayload = {
      date: effectiveDate,
      payment_date: paymentDate || effectiveDate,
      payment_method: paymentMethod,
      batch_id: batchId || null,
      coffee_type: cleanType,
      kilos,
      unit_price: unitPrice,
      buyer_name: cleanBuyer,
      notes: notes.trim() || null,
    };

    if (editingItem) {
      setPendingConfirm({ kind: 'update', id: editingItem.id, payload });
      return;
    }

    setSaving(true);
    const { error: insertErr } = await supabase.from('sales').insert(payload);
    setSaving(false);

    if (insertErr) {
      setError(`No se pudo registrar la venta: ${insertErr.message}`);
      return;
    }

    localStorage.setItem(LAST_SALE_PRICE_KEY, String(unitPrice));
    setFormOpen(false);
    resetForm();
    setFeedback(
      `Venta guardada: ${formatKilos(kilos)} a ${cleanBuyer} (${formatCOP(Math.round(kilos * unitPrice))})`
    );
    await fetchData();
  };

  const executeConfirm = async () => {
    if (!supabase || !pendingConfirm) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    if (pendingConfirm.kind === 'update') {
      const { error: updateErr } = await supabase
        .from('sales')
        .update(pendingConfirm.payload)
        .eq('id', pendingConfirm.id);

      if (updateErr) {
        setError(`No se pudo actualizar la venta: ${updateErr.message}`);
      } else {
        localStorage.setItem(
          LAST_SALE_PRICE_KEY,
          String(pendingConfirm.payload.unit_price)
        );
        setFormOpen(false);
        resetForm();
        setFeedback('Venta actualizada.');
      }
    } else if (pendingConfirm.kind === 'delete') {
      const { error: deleteErr } = await supabase
        .from('sales')
        .delete()
        .eq('id', pendingConfirm.item.id);

      if (deleteErr) {
        setError(`No se pudo eliminar la venta: ${deleteErr.message}`);
      } else {
        if (editingItem?.id === pendingConfirm.item.id) {
          setFormOpen(false);
          resetForm();
        }
        setDetailItem(null);
        setFeedback('Venta eliminada y kilos devueltos a inventario.');
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const weekAgoStr = getBogotaDaysAgo(6);
  const monthAgoStr = getBogotaDaysAgo(29);
  const monthBounds = useMemo(
    () => getMonthDateBounds(selectedMonthYear.year, selectedMonthYear.month),
    [selectedMonthYear]
  );
  const availableYears = useMemo(
    () =>
      buildYearOptions(
        selectedMonthYear.year,
        sales.map((s) => s.date)
      ),
    [selectedMonthYear.year, sales]
  );

  const filteredSales = useMemo(() => {
    return sales.filter((item) => {
      if (!isAdmin) return item.date === todayStr;
      if (dateFilter === 'today' && item.date !== todayStr) return false;
      if (dateFilter === 'week' && item.date < weekAgoStr) return false;
      if (dateFilter === 'month' && item.date < monthAgoStr) return false;
      if (
        dateFilter === 'month_year' &&
        (item.date < monthBounds.start || item.date > monthBounds.end)
      )
        return false;
      if (dateFilter === 'custom' && customDate && item.date !== customDate)
        return false;
      return true;
    });
  }, [
    sales,
    isAdmin,
    dateFilter,
    todayStr,
    weekAgoStr,
    monthAgoStr,
    monthBounds,
    customDate,
  ]);

  const groupedSales = useMemo(() => groupByDate(filteredSales), [filteredSales]);

  const summary = useMemo(() => {
    let totalKilos = 0;
    let totalAmount = 0;
    for (const s of filteredSales) {
      totalKilos += Number(s.kilos) || 0;
      totalAmount += Number(s.total_amount) || 0;
    }
    return { count: filteredSales.length, totalKilos, totalAmount };
  }, [filteredSales]);

  const periodCaption = !isAdmin
    ? 'Hoy'
    : dateFilter === 'today'
      ? 'Hoy'
      : dateFilter === 'week'
        ? 'Últimos 7 días'
        : dateFilter === 'month'
          ? 'Últimos 30 días'
          : dateFilter === 'month_year'
            ? formatMonthYearLabel(
                selectedMonthYear.year,
                selectedMonthYear.month
              )
            : dateFilter === 'custom'
              ? formatDateShort(customDate)
              : 'Todas';

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update') {
      const tot =
        pendingConfirm.payload.kilos * pendingConfirm.payload.unit_price;
      return {
        title: 'Guardar cambios',
        message: `¿Confirmar cambios en la venta a ${pendingConfirm.payload.buyer_name} (${formatKilos(pendingConfirm.payload.kilos)} por ${formatCOP(tot)})?`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar venta',
      message: `¿Eliminar la venta a ${pendingConfirm.item.buyer_name} (${formatKilos(pendingConfirm.item.kilos)})? Si estaba en una tanda, los kilos volverán al inventario.`,
      danger: true,
    };
  })();

  const detailBatch = detailItem?.batch_id
    ? batchesMap.get(detailItem.batch_id)
    : null;

  return (
    <div className="space-y-4">
      {/* Summary card */}
      <section className="rounded-[22px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
        <div className="grid grid-cols-2 divide-x divide-[#edf0ec]">
          <div className="pr-3">
            <p className="text-xs font-medium text-[#5a655e]">
              Vendido · {periodCaption}
            </p>
            <p className="tabular-nums mt-1 text-[24px] font-extrabold leading-none tracking-[-0.03em] text-[#0f6a44]">
              {formatCOP(summary.totalAmount)}
            </p>
            <p className="mt-1.5 text-xs text-[#7c8780]">
              {summary.count} {summary.count === 1 ? 'venta' : 'ventas'}
            </p>
          </div>

          <div className="pl-4">
            <p className="text-xs font-medium text-[#5a655e]">Kilos vendidos</p>
            <p className="tabular-nums mt-1 text-[24px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
              {formatKilos(summary.totalKilos)}
            </p>
            <p className="mt-1.5 truncate text-xs text-[#7c8780]">
              {inventoryByType.length > 0
                ? `${formatKilos(inventoryByType[0][1])} disp. ${inventoryByType[0][0]}`
                : 'Sin stock en tandas'}
            </p>
          </div>
        </div>
      </section>

      {/* Filters */}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {isAdmin ? (
            <FilterChips
              options={[
                { value: 'today', label: 'Hoy' },
                { value: 'week', label: '7 días' },
                { value: 'month', label: '30 días' },
                { value: 'month_year', label: 'Mes' },
                { value: 'all', label: 'Todas' },
                { value: 'custom', label: 'Fecha' },
              ]}
              value={dateFilter}
              onChange={setDateFilter}
            />
          ) : (
            <span className="inline-flex min-h-[34px] items-center rounded-full bg-white px-3.5 text-xs font-semibold text-[#5a655e] ring-1 ring-[#e2e5e0]">
              Mostrando ventas de hoy
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={loading}
          aria-label="Actualizar"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0] transition active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {isAdmin && dateFilter === 'month_year' && (
        <MonthYearPicker
          value={selectedMonthYear}
          onChange={setSelectedMonthYear}
          years={availableYears}
        />
      )}

      {isAdmin && dateFilter === 'custom' && (
        <div className="flex items-center gap-2.5 rounded-2xl bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(17,24,20,0.04)]">
          <Calendar className="h-4 w-4 shrink-0 text-[#5a655e]" />
          <input
            type="date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className="min-h-[36px] flex-1 bg-transparent text-sm font-medium text-[#111814] outline-none"
          />
        </div>
      )}

      {/* Grouped sales list */}
      {loading ? (
        <ListSkeleton rows={4} />
      ) : groupedSales.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="Sin ventas aún"
          description={
            isAdmin
              ? 'No hay ventas para este filtro. Toca «Nueva venta» para registrar una.'
              : 'Hoy aún no se han registrado ventas.'
          }
        />
      ) : (
        <div className="space-y-4">
          {groupedSales.map((group) => {
            const groupTotal = group.items.reduce(
              (sum, i) => sum + (Number(i.total_amount) || 0),
              0
            );
            return (
              <section key={group.date}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="text-xs font-semibold tracking-wide text-[#5a655e] uppercase">
                    {group.label}
                  </h2>
                  <span className="tabular-nums text-xs font-semibold text-[#7c8780]">
                    {formatCOP(groupTotal)}
                  </span>
                </div>

                <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)] divide-y divide-[#f0f2ef]">
                  {group.items.map((item) => {
                    const batch = item.batch_id
                      ? batchesMap.get(item.batch_id)
                      : null;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDetailItem(item)}
                        className="flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition active:bg-[#f6f7f5]"
                      >
                        <AvatarInitials name={item.buyer_name} size="md" />

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[15px] font-semibold text-[#111814]">
                            {item.buyer_name}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#69746d]">
                            {item.coffee_type} ·{' '}
                            {PAYMENT_METHOD_LABELS[item.payment_method]}
                            {batch ? ` · ${batch.code}` : ''}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="tabular-nums text-[15px] font-bold text-[#0f6a44]">
                            +{formatCOP(item.total_amount)}
                          </p>
                          <p className="tabular-nums mt-0.5 text-xs text-[#69746d]">
                            {formatKilos(item.kilos)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Fab label="Nueva venta" onClick={openCreateSheet} />

      {/* Detail Bottom Sheet */}
      <BottomSheet
        open={detailItem !== null}
        onClose={() => setDetailItem(null)}
        title={detailItem?.buyer_name ?? 'Venta'}
        subtitle={detailItem ? formatDateShort(detailItem.date) : ''}
        footer={
          detailItem && (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => startEdit(detailItem)}
                className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-[14px] bg-[#173c2d] px-4 text-sm font-semibold text-white active:bg-[#102c21]"
              >
                <Edit3 className="h-4 w-4" />
                Editar
              </button>
              <button
                type="button"
                onClick={() =>
                  setPendingConfirm({ kind: 'delete', item: detailItem })
                }
                aria-label="Eliminar venta"
                className="flex min-h-[50px] w-[54px] items-center justify-center rounded-[14px] bg-rose-50 text-[#be123c] active:bg-rose-100"
              >
                <Trash2 className="h-4.5 w-4.5" />
              </button>
            </div>
          )
        }
      >
        {detailItem && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#f1f6f3] p-4 text-center">
              <p className="tabular-nums text-[34px] font-extrabold leading-none tracking-[-0.03em] text-[#0f6a44]">
                +{formatCOP(detailItem.total_amount)}
              </p>
              <p className="tabular-nums mt-1.5 text-sm font-medium text-[#4f5a53]">
                {formatKilos(detailItem.kilos)} ×{' '}
                {formatCOP(detailItem.unit_price)}/kg
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#eceee9] text-sm">
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Tipo de café</span>
                <span className="font-semibold text-[#111814]">
                  {detailItem.coffee_type}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Medio de pago</span>
                <span className="font-semibold text-[#111814]">
                  {PAYMENT_METHOD_LABELS[detailItem.payment_method]}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Fecha de pago</span>
                <span className="tabular-nums font-semibold text-[#111814]">
                  {formatDateShort(detailItem.payment_date)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Tanda descontada</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#111814]">
                  {detailBatch ? (
                    <>
                      <Package className="h-3.5 w-3.5 text-[#5a655e]" />
                      {detailBatch.code}
                    </>
                  ) : (
                    'Manual'
                  )}
                </span>
              </div>
              {detailItem.notes && (
                <div className="px-4 py-3">
                  <p className="text-xs text-[#5a655e]">Notas</p>
                  <p className="mt-1 text-sm text-[#111814]">
                    {detailItem.notes}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Create / Edit Bottom Sheet */}
      <BottomSheet
        open={formOpen}
        onClose={closeFormSheet}
        title={editingItem ? 'Editar venta' : 'Nueva venta'}
        fullHeight
        footer={
          <button
            type="submit"
            form="sale-form"
            disabled={saving}
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 py-3 text-[15px] font-semibold text-white transition active:scale-[0.99] active:bg-[#102c21] disabled:opacity-50"
          >
            {saving
              ? 'Guardando...'
              : editingItem
                ? 'Guardar cambios'
                : 'Registrar venta'}
          </button>
        }
      >
        <form id="sale-form" onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Kilos and price prominent */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Kilos vendidos</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={maxBatchKilos ?? undefined}
                value={kilosInput}
                onChange={(e) => setKilosInput(e.target.value)}
                placeholder="0.0"
                required
                className="field-base tabular-nums text-xl font-bold"
              />
            </div>

            <div>
              <label className="field-label">Precio / kilo (COP)</label>
              <input
                type="number"
                inputMode="numeric"
                step="any"
                min="0"
                value={unitPriceInput}
                onChange={(e) => setUnitPriceInput(e.target.value)}
                placeholder="18000"
                required
                className="field-base tabular-nums text-xl font-bold"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-2xl bg-[#f1f6f3] px-4 py-3">
            <span className="text-xs font-semibold text-[#173c2d]">
              Total a recibir
            </span>
            <span className="tabular-nums text-xl font-extrabold text-[#0f6a44]">
              {formatCOP(previewTotal)}
            </span>
          </div>

          {/* Tanda */}
          <div>
            <label className="field-label">Tanda a descontar</label>
            <select
              value={batchId}
              onChange={(e) => handleBatchSelect(e.target.value)}
              className="field-base text-sm"
            >
              {selectableBatches.map((b) => {
                const effAvail =
                  editingItem && editingItem.batch_id === b.id
                    ? Number(b.available_kilos) + Number(editingItem.kilos)
                    : Number(b.available_kilos);
                return (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.coffee_type} ({formatKilos(effAvail)} disp.)
                  </option>
                );
              })}
              <option value="">Sin descontar de tanda (manual)</option>
            </select>

            {selectedBatch && maxBatchKilos !== null && (
              <p
                className={`tabular-nums mt-1.5 text-xs font-medium ${
                  remainingAfterSale !== null && remainingAfterSale < 0
                    ? 'text-[#be123c]'
                    : 'text-[#5a655e]'
                }`}
              >
                Cargados {formatKilos(maxBatchKilos)} y fecha{' '}
                {formatDateShort(selectedBatch.process_date)} (editable)
                {parsedKilos > 0 && remainingAfterSale !== null
                  ? ` · Quedarán ${formatKilos(remainingAfterSale)}`
                  : ''}
              </p>
            )}
          </div>

          {!batchId && (
            <div>
              <label className="field-label">Tipo de café</label>
              <input
                type="text"
                value={coffeeType}
                onChange={(e) => setCoffeeType(e.target.value)}
                placeholder="Ej. Pergamino Seco"
                required
                className="field-base text-sm"
              />
            </div>
          )}

          {/* Buyer */}
          <div>
            <label className="field-label">Comprador</label>
            <input
              type="text"
              list="buyer-suggestions"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="Nombre del comprador o cooperativa"
              required
              className="field-base text-sm"
            />
            <datalist id="buyer-suggestions">
              {buyerSuggestions.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </div>

          {/* Payment method */}
          <div>
            <label className="field-label">Medio de pago</label>
            <SegmentedControl
              size="sm"
              options={[
                { value: 'efectivo', label: 'Efectivo' },
                { value: 'transferencia', label: 'Transferencia' },
                { value: 'otro', label: 'Otro' },
              ]}
              value={paymentMethod}
              onChange={(val) => setPaymentMethod(val as PaymentMethod)}
            />
          </div>

          <div
            className={`grid gap-3 ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'}`}
          >
            <div>
              <label className="field-label">Fecha de pago</label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
                className="field-base text-sm"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="field-label">Fecha de venta</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="field-base text-sm"
                />
              </div>
            )}
          </div>

          <div>
            <label className="field-label">Notas (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalle adicional"
              className="field-base text-sm"
            />
          </div>
        </form>
      </BottomSheet>

      <Toast
        message={feedback ?? (!formOpen ? error : null)}
        tone={feedback ? 'success' : 'error'}
        onDismiss={() => {
          setFeedback(null);
          if (!formOpen) setError(null);
        }}
      />

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.danger ? 'Eliminar' : 'Guardar'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
