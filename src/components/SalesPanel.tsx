import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Edit3,
  Package,
  Plus,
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

type DateRangeFilter = 'today' | 'week' | 'month' | 'all' | 'custom';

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
  const [customDate, setCustomDate] = useState(todayStr);

  // Formulario venta
  const [editingItem, setEditingItem] = useState<Sale | null>(null);
  const [formOpen, setFormOpen] = useState(true);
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

  // Tandas seleccionables: con saldo > 0, o la tanda actual si se está editando
  const selectableBatches = useMemo(() => {
    return batches.filter(
      (b) =>
        Number(b.available_kilos) > 0 ||
        (editingItem?.batch_id && b.id === editingItem.batch_id)
    );
  }, [batches, editingItem]);

  // Inventario general por tipo de café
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
    }
  };

  const resetForm = useCallback(() => {
    setEditingItem(null);
    const today = getBogotaToday();
    setDate(today);
    setPaymentDate(today);
    setPaymentMethod('efectivo');
    const firstAvail = batches.find((b) => Number(b.available_kilos) > 0);
    setBatchId(firstAvail?.id ?? '');
    setCoffeeType(
      firstAvail?.coffee_type ?? coffeeTypes[0]?.name ?? 'Pergamino Seco'
    );
    setKilosInput('');
    setBuyerName('');
    setNotes('');
  }, [batches, coffeeTypes]);

  const startEdit = (item: Sale) => {
    setEditingItem(item);
    setFormOpen(true);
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
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Kilos efectivos disponibles en la tanda seleccionada (sumando los propios de la venta si se está editando esa misma tanda)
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
    setKilosInput('');
    setBuyerName('');
    setNotes('');
    setFeedback(
      `Venta de contado registrada: ${formatKilos(kilos)} a ${cleanBuyer} (${formatCOP(Math.round(kilos * unitPrice))}).`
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
        resetForm();
        setFeedback('Venta actualizada y saldo de inventario ajustado.');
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
          resetForm();
        }
        setFeedback(
          'Venta eliminada y kilos devueltos al inventario de la tanda.'
        );
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const weekAgoStr = getBogotaDaysAgo(6);
  const monthAgoStr = getBogotaDaysAgo(29);

  const filteredSales = useMemo(() => {
    return sales.filter((item) => {
      if (!isAdmin) return item.date === todayStr;
      if (dateFilter === 'today' && item.date !== todayStr) return false;
      if (dateFilter === 'week' && item.date < weekAgoStr) return false;
      if (dateFilter === 'month' && item.date < monthAgoStr) return false;
      if (dateFilter === 'custom' && customDate && item.date !== customDate)
        return false;
      return true;
    });
  }, [sales, isAdmin, dateFilter, todayStr, weekAgoStr, monthAgoStr, customDate]);

  const summary = useMemo(() => {
    let totalKilos = 0;
    let totalAmount = 0;
    for (const s of filteredSales) {
      totalKilos += Number(s.kilos) || 0;
      totalAmount += Number(s.total_amount) || 0;
    }
    return { count: filteredSales.length, totalKilos, totalAmount };
  }, [filteredSales]);

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update') {
      const tot =
        pendingConfirm.payload.kilos * pendingConfirm.payload.unit_price;
      return {
        title: 'Confirmar edición de venta',
        message: `¿Guardar cambios en la venta a ${pendingConfirm.payload.buyer_name} (${formatKilos(pendingConfirm.payload.kilos)} por ${formatCOP(tot)})? El inventario se recalculará automáticamente.`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar venta',
      message: `¿Eliminar la venta a ${pendingConfirm.item.buyer_name} (${formatKilos(pendingConfirm.item.kilos)})? Si estaba ligada a una tanda, los kilos volverán al inventario.`,
      danger: true,
    };
  })();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-stone-900">
            Ventas de Contado
          </h1>
          <p className="text-xs text-stone-600">
            {isAdmin
              ? 'Solo por kilos y de contado, con descuento automático.'
              : 'Solo puedes ver y registrar ventas de hoy.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={loading}
          className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 active:bg-stone-100"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Resumen de ventas */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-emerald-900/10 bg-[#1b4332] p-3.5 text-white shadow-xs">
          <p className="text-[11px] font-medium text-[#b7e4c7]">
            Vendido ({isAdmin ? (dateFilter === 'today' ? 'hoy' : 'filtro') : 'hoy'})
          </p>
          <p className="mt-1 text-xl font-extrabold">
            {formatCOP(summary.totalAmount)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#d8f3dc]">
            {summary.count} {summary.count === 1 ? 'venta' : 'ventas'}
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
          <p className="text-[11px] font-medium text-stone-500">
            Kilos vendidos
          </p>
          <p className="mt-1 text-xl font-extrabold text-stone-900">
            {formatKilos(summary.totalKilos)}
          </p>
          <p className="mt-0.5 text-[11px] text-stone-500">
            {inventoryByType.length > 0
              ? `Disp: ${inventoryByType
                  .slice(0, 2)
                  .map(([t, k]) => `${formatKilos(k)} ${t}`)
                  .join(' · ')}`
              : 'Sin inventario en tandas'}
          </p>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Formulario de venta */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setFormOpen((v) => !v)}
            className="flex items-center gap-2 text-left text-sm font-bold text-stone-900"
          >
            <ShoppingBag className="h-4 w-4 text-[#1b4332]" />
            {editingItem ? 'Editar venta' : 'Nueva venta de contado'}
          </button>
          {editingItem ? (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-700"
            >
              Cancelar edición
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen((v) => !v)}
              className="text-xs font-semibold text-[#1b4332]"
            >
              {formOpen ? 'Ocultar' : 'Mostrar'}
            </button>
          )}
        </div>

        {formOpen && (
          <form onSubmit={handleSubmit} className="mt-3 space-y-3">
            {/* Tanda a descontar */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Tanda de inventario a descontar
              </label>
              <select
                value={batchId}
                onChange={(e) => handleBatchSelect(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                {selectableBatches.map((b) => {
                  const effAvail =
                    editingItem && editingItem.batch_id === b.id
                      ? Number(b.available_kilos) + Number(editingItem.kilos)
                      : Number(b.available_kilos);
                  return (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.coffee_type} ({formatKilos(effAvail)}{' '}
                      disp.)
                    </option>
                  );
                })}
                <option value="">
                  Sin descontar de tanda (registro manual)
                </option>
              </select>

              {selectedBatch && maxBatchKilos !== null && (
                <p
                  className={`mt-1 text-xs font-semibold ${
                    remainingAfterSale !== null && remainingAfterSale < 0
                      ? 'text-rose-700'
                      : 'text-[#1b4332]'
                  }`}
                >
                  Disponible: {formatKilos(maxBatchKilos)}
                  {parsedKilos > 0 && remainingAfterSale !== null
                    ? ` → Quedarán ${formatKilos(remainingAfterSale)}`
                    : ''}
                </p>
              )}
            </div>

            {!batchId && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Tipo de café vendido
                </label>
                <input
                  type="text"
                  value={coffeeType}
                  onChange={(e) => setCoffeeType(e.target.value)}
                  placeholder="Ej. Pergamino Seco"
                  required
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
                />
              </div>
            )}

            {/* Kilos y precio por kilo */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Kilos vendidos
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  max={maxBatchKilos ?? undefined}
                  value={kilosInput}
                  onChange={(e) => setKilosInput(e.target.value)}
                  placeholder="Ej. 20"
                  required
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-base font-bold text-stone-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Precio / kilo (COP)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  step="any"
                  min="0"
                  value={unitPriceInput}
                  onChange={(e) => setUnitPriceInput(e.target.value)}
                  placeholder="Ej. 18000"
                  required
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-base font-bold text-stone-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-3.5 py-2.5">
              <span className="text-xs font-semibold text-emerald-900">
                Total contado a recibir
              </span>
              <span className="text-lg font-extrabold text-[#1b4332]">
                {formatCOP(previewTotal)}
              </span>
            </div>

            {/* Comprador */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Comprador
              </label>
              <input
                type="text"
                list="buyer-suggestions"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Nombre del comprador o cooperativa"
                required
                className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
              />
              <datalist id="buyer-suggestions">
                {buyerSuggestions.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </div>

            {/* Fecha de venta, fecha de pago y medio */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Fecha de pago
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                  className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Medio de pago
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as PaymentMethod)
                  }
                  className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
            </div>

            {isAdmin && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Fecha de la venta
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
                />
              </div>
            )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas de la venta (opcional)"
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
            />

            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#1b4332] px-4 py-3 text-sm font-bold text-white shadow-xs active:bg-[#143326] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {saving
                ? 'Guardando...'
                : editingItem
                  ? 'Guardar cambios'
                  : 'Registrar venta de contado'}
            </button>
          </form>
        )}
      </section>

      {/* Filtros de fecha (solo admin) */}
      {isAdmin && (
        <section className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['today', 'Hoy'],
                ['week', '7 días'],
                ['month', '30 días'],
                ['all', 'Todas'],
                ['custom', 'Elegir fecha'],
              ] as [DateRangeFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDateFilter(key)}
                className={`min-h-[36px] rounded-xl px-3 py-1 text-xs font-semibold transition ${
                  dateFilter === key
                    ? 'bg-[#1b4332] text-white'
                    : 'bg-stone-100 text-stone-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {dateFilter === 'custom' && (
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-stone-500" />
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="min-h-[42px] flex-1 rounded-xl border border-stone-300 px-3 py-1.5 text-sm"
              />
            </div>
          )}
        </section>
      )}

      {/* Listado de ventas */}
      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Cargando ventas...
        </div>
      ) : filteredSales.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          {isAdmin
            ? 'No hay ventas para este filtro.'
            : 'Hoy aún no se han registrado ventas.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredSales.map((item) => {
            const batch = item.batch_id ? batchesMap.get(item.batch_id) : null;
            return (
              <article
                key={item.id}
                className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-stone-900">
                      {item.buyer_name}
                    </p>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Venta: {formatDateShort(item.date)} · Pago:{' '}
                      {formatDateShort(item.payment_date)}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-base font-extrabold text-[#1b4332]">
                      {formatCOP(item.total_amount)}
                    </p>
                    <p className="text-xs font-semibold text-stone-700">
                      {formatKilos(item.kilos)} × {formatCOP(item.unit_price)}
                    </p>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-[#e9f5ee] px-2.5 py-0.5 text-[11px] font-semibold text-[#1b4332]">
                    {item.coffee_type}
                  </span>
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700">
                    {PAYMENT_METHOD_LABELS[item.payment_method]}
                  </span>
                  {batch && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                      <Package className="h-3 w-3" />
                      {batch.code}
                    </span>
                  )}
                </div>

                {item.notes && (
                  <p className="mt-2 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs text-stone-600">
                    {item.notes}
                  </p>
                )}

                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingConfirm({ kind: 'delete', item })}
                    aria-label={`Eliminar venta a ${item.buyer_name}`}
                    className="flex min-h-[42px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-700 active:bg-rose-100"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.danger ? 'Sí, eliminar' : 'Guardar cambios'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
