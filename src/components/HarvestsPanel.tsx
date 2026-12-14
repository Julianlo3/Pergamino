import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Edit3,
  Package,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
  UserPlus,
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
import type {
  CoffeeBatch,
  CoffeeType,
  Harvest,
  Lot,
  Worker,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';

type DateRangeFilter = 'today' | 'week' | 'all' | 'custom';
type PaidFilter = 'all' | 'unpaid' | 'paid';

interface HarvestFormPayload {
  date: string;
  worker_id: string;
  lot_id: string | null;
  batch_id: string | null;
  coffee_type: string;
  kilos: number;
  rate_per_kilo: number;
  notes: string | null;
}

type PendingConfirm =
  | { kind: 'update'; id: string; payload: HarvestFormPayload; workerName: string }
  | { kind: 'delete'; item: Harvest; workerName: string };

const LAST_RATE_STORAGE_KEY = 'pergamino_last_harvest_rate';

export function HarvestsPanel() {
  const { profile } = useAuth();
  const role = profile?.role ?? 'operativo';
  const canManageMoney = role === 'admin' || role === 'encargado';

  const [harvests, setHarvests] = useState<Harvest[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [batches, setBatches] = useState<CoffeeBatch[]>([]);
  const [coffeeTypes, setCoffeeTypes] = useState<CoffeeType[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filtros
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('today');
  const [customDate, setCustomDate] = useState(getBogotaToday());
  const [workerFilter, setWorkerFilter] = useState('');
  const [paidFilter, setPaidFilter] = useState<PaidFilter>('all');

  // Formulario principal (crear o editar)
  const [editingItem, setEditingItem] = useState<Harvest | null>(null);
  const [formOpen, setFormOpen] = useState(true);
  const [date, setDate] = useState(getBogotaToday());
  const [workerId, setWorkerId] = useState('');
  const [kilosInput, setKilosInput] = useState('');
  const [rateInput, setRateInput] = useState(() => {
    if (typeof window === 'undefined') return '800';
    return localStorage.getItem(LAST_RATE_STORAGE_KEY) || '800';
  });
  const [coffeeType, setCoffeeType] = useState('Cereza');
  const [lotId, setLotId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [notes, setNotes] = useState('');

  // Alta rápida de recolector (solo admin/encargado)
  const [showQuickWorker, setShowQuickWorker] = useState(false);
  const [quickWorkerName, setQuickWorkerName] = useState('');
  const [quickWorkerPhone, setQuickWorkerPhone] = useState('');
  const [creatingWorker, setCreatingWorker] = useState(false);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null
  );

  const fetchData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const harvestColumns = canManageMoney
      ? 'id, date, worker_id, lot_id, batch_id, coffee_type, kilos, rate_per_kilo, total_to_pay, paid, payment_id, paid_at, notes, created_at, created_by'
      : 'id, date, worker_id, lot_id, batch_id, coffee_type, kilos, notes, created_at, created_by';

    const [harvestRes, workersRes, lotsRes, batchesRes, typesRes] =
      await Promise.all([
        supabase
          .from('harvests')
          .select(harvestColumns)
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(300),
        supabase
          .from('workers')
          .select('id, name, phone, active, created_at')
          .order('name', { ascending: true }),
        supabase
          .from('lots')
          .select('id, name, variety, area_ha, active, created_at')
          .order('name', { ascending: true }),
        supabase
          .from('coffee_batches')
          .select(
            'id, code, coffee_type, source_batch_id, lot_id, process_date, input_kilos, initial_kilos, available_kilos, notes, created_at'
          )
          .order('process_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('coffee_types')
          .select('id, name, sort_order, active, created_at')
          .eq('active', true)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
      ]);

    if (harvestRes.error) {
      setError(`No se pudo cargar recolección: ${harvestRes.error.message}`);
    } else {
      setHarvests((harvestRes.data ?? []) as unknown as Harvest[]);
    }

    if (!workersRes.error) {
      setWorkers((workersRes.data ?? []) as Worker[]);
    }
    if (!lotsRes.error) {
      setLots((lotsRes.data ?? []) as Lot[]);
    }
    if (!batchesRes.error) {
      setBatches((batchesRes.data ?? []) as CoffeeBatch[]);
    }
    if (!typesRes.error) {
      setCoffeeTypes((typesRes.data ?? []) as CoffeeType[]);
    }

    setLoading(false);
  }, [canManageMoney]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const activeWorkers = useMemo(
    () => workers.filter((w) => w.active),
    [workers]
  );
  const activeLots = useMemo(() => lots.filter((l) => l.active), [lots]);

  const workersMap = useMemo(
    () => new Map(workers.map((w) => [w.id, w])),
    [workers]
  );
  const lotsMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
  const batchesMap = useMemo(
    () => new Map(batches.map((b) => [b.id, b])),
    [batches]
  );

  const typeSuggestions = useMemo(() => {
    const names = new Set<string>();
    coffeeTypes.forEach((t) => names.add(t.name));
    if (names.size === 0) names.add('Cereza');
    return Array.from(names);
  }, [coffeeTypes]);

  const resetForm = useCallback(() => {
    setEditingItem(null);
    setDate(getBogotaToday());
    setWorkerId('');
    setKilosInput('');
    setCoffeeType(typeSuggestions[0] ?? 'Cereza');
    setLotId('');
    setBatchId('');
    setNotes('');
  }, [typeSuggestions]);

  const startEdit = (item: Harvest) => {
    setEditingItem(item);
    setFormOpen(true);
    setDate(item.date);
    setWorkerId(item.worker_id);
    setKilosInput(String(item.kilos));
    if (canManageMoney && item.rate_per_kilo !== undefined) {
      setRateInput(String(item.rate_per_kilo));
    }
    setCoffeeType(item.coffee_type || 'Cereza');
    setLotId(item.lot_id ?? '');
    setBatchId(item.batch_id ?? '');
    setNotes(item.notes ?? '');
    setError(null);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleQuickCreateWorker = async () => {
    if (!supabase || !canManageMoney) return;
    const cleanName = quickWorkerName.trim();
    if (!cleanName) {
      setError('Escribe el nombre del recolector.');
      return;
    }

    setCreatingWorker(true);
    setError(null);

    const { data, error: insertErr } = await supabase
      .from('workers')
      .insert({
        name: cleanName,
        phone: quickWorkerPhone.trim() || null,
        active: true,
      })
      .select('id, name, phone, active, created_at')
      .single();

    setCreatingWorker(false);

    if (insertErr) {
      setError(`No se pudo crear el recolector: ${insertErr.message}`);
      return;
    }

    const created = data as Worker;
    setWorkers((prev) =>
      [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'es'))
    );
    setWorkerId(created.id);
    setQuickWorkerName('');
    setQuickWorkerPhone('');
    setShowQuickWorker(false);
    setFeedback(`Recolector "${created.name}" agregado.`);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    if (!workerId) {
      setError('Selecciona un recolector.');
      return;
    }

    const parsedKilos = parsePositiveNumber(kilosInput);
    if (!parsedKilos || parsedKilos <= 0) {
      setError('Ingresa una cantidad de kilos mayor a 0.');
      return;
    }

    const cleanType = coffeeType.trim();
    if (!cleanType) {
      setError('Escribe o selecciona el tipo/estado del café.');
      return;
    }

    let parsedRate = 0;
    if (canManageMoney) {
      const maybeRate = parsePositiveNumber(rateInput);
      if (maybeRate === null || maybeRate < 0) {
        setError('Ingresa una tarifa por kilo válida (0 o mayor).');
        return;
      }
      parsedRate = maybeRate;
    }

    const payload: HarvestFormPayload = {
      date,
      worker_id: workerId,
      lot_id: lotId || null,
      batch_id: batchId || null,
      coffee_type: cleanType,
      kilos: parsedKilos,
      rate_per_kilo: parsedRate,
      notes: notes.trim() || null,
    };

    const workerName = workersMap.get(workerId)?.name ?? 'Recolector';

    if (editingItem) {
      setPendingConfirm({
        kind: 'update',
        id: editingItem.id,
        payload,
        workerName,
      });
      return;
    }

    // Creación directa (< 30s en finca)
    setSaving(true);
    const { error: insertErr } = await supabase.from('harvests').insert({
      date: payload.date,
      worker_id: payload.worker_id,
      lot_id: payload.lot_id,
      batch_id: payload.batch_id,
      coffee_type: payload.coffee_type,
      kilos: payload.kilos,
      rate_per_kilo: canManageMoney ? payload.rate_per_kilo : 0,
      notes: payload.notes,
    });

    setSaving(false);

    if (insertErr) {
      setError(`No se pudo guardar: ${insertErr.message}`);
      return;
    }

    if (canManageMoney) {
      localStorage.setItem(LAST_RATE_STORAGE_KEY, String(parsedRate));
    }

    setKilosInput('');
    setNotes('');
    setFeedback(
      `Recolección guardada: ${formatKilos(parsedKilos)} de ${cleanType} (${workerName}).`
    );
    await fetchData();
  };

  const executeConfirm = async () => {
    if (!supabase || !pendingConfirm) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    if (pendingConfirm.kind === 'update') {
      const { payload } = pendingConfirm;
      const updateBody: Record<string, unknown> = {
        date: payload.date,
        lot_id: payload.lot_id,
        batch_id: payload.batch_id,
        coffee_type: payload.coffee_type,
        notes: payload.notes,
      };

      const isAlreadyPaid = Boolean(editingItem?.paid);
      if (!isAlreadyPaid) {
        updateBody.worker_id = payload.worker_id;
        updateBody.kilos = payload.kilos;
        if (canManageMoney) {
          updateBody.rate_per_kilo = payload.rate_per_kilo;
        }
      }

      const { error: updateErr } = await supabase
        .from('harvests')
        .update(updateBody)
        .eq('id', pendingConfirm.id);

      if (updateErr) {
        setError(`No se pudo actualizar: ${updateErr.message}`);
      } else {
        if (canManageMoney && !isAlreadyPaid) {
          localStorage.setItem(
            LAST_RATE_STORAGE_KEY,
            String(payload.rate_per_kilo)
          );
        }
        resetForm();
        setFeedback('Recolección actualizada correctamente.');
      }
    } else if (pendingConfirm.kind === 'delete') {
      const { error: deleteErr } = await supabase
        .from('harvests')
        .delete()
        .eq('id', pendingConfirm.item.id);

      if (deleteErr) {
        setError(`No se pudo eliminar: ${deleteErr.message}`);
      } else {
        if (editingItem?.id === pendingConfirm.item.id) {
          resetForm();
        }
        setFeedback('Recolección eliminada.');
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const todayStr = getBogotaToday();
  const weekAgoStr = getBogotaDaysAgo(6);

  const filteredHarvests = useMemo(() => {
    return harvests.filter((h) => {
      if (dateFilter === 'today' && h.date !== todayStr) return false;
      if (dateFilter === 'week' && h.date < weekAgoStr) return false;
      if (dateFilter === 'custom' && customDate && h.date !== customDate)
        return false;
      if (workerFilter && h.worker_id !== workerFilter) return false;
      if (canManageMoney) {
        if (paidFilter === 'unpaid' && h.paid) return false;
        if (paidFilter === 'paid' && !h.paid) return false;
      }
      return true;
    });
  }, [
    harvests,
    dateFilter,
    todayStr,
    weekAgoStr,
    customDate,
    workerFilter,
    canManageMoney,
    paidFilter,
  ]);

  const summary = useMemo(() => {
    let totalKilos = 0;
    let totalAmount = 0;
    let unpaidAmount = 0;
    for (const h of filteredHarvests) {
      totalKilos += Number(h.kilos) || 0;
      if (canManageMoney) {
        const amt = Number(h.total_to_pay) || 0;
        totalAmount += amt;
        if (!h.paid) unpaidAmount += amt;
      }
    }
    return {
      count: filteredHarvests.length,
      totalKilos,
      totalAmount,
      unpaidAmount,
    };
  }, [filteredHarvests, canManageMoney]);

  const previewKilos = parsePositiveNumber(kilosInput) ?? 0;
  const previewRate = parsePositiveNumber(rateInput) ?? 0;
  const previewTotal = Math.round(previewKilos * previewRate);

  const isEditingPaid = Boolean(editingItem?.paid);

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update') {
      return {
        title: 'Confirmar edición',
        message: `¿Guardar los cambios de ${pendingConfirm.workerName} (${formatKilos(pendingConfirm.payload.kilos)} de ${pendingConfirm.payload.coffee_type})?`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar recolección',
      message: `¿Eliminar el registro de ${pendingConfirm.workerName} (${formatKilos(pendingConfirm.item.kilos)} del ${formatDateShort(pendingConfirm.item.date)})?`,
      danger: true,
    };
  })();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-stone-900">
            Recolección diaria
          </h1>
          <p className="text-xs text-stone-600">
            {canManageMoney
              ? 'Registra kilos recogidos y tarifa por recolector.'
              : 'Registra los kilos recogidos del día.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchData()}
          disabled={loading}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 active:bg-stone-100"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Resumen */}
      <div
        className={`grid gap-2.5 ${canManageMoney ? 'grid-cols-2' : 'grid-cols-2'}`}
      >
        <div className="rounded-2xl border border-emerald-900/10 bg-[#1b4332] p-3.5 text-white shadow-xs">
          <p className="text-[11px] font-medium text-[#b7e4c7]">
            Kilos ({dateFilter === 'today' ? 'hoy' : 'filtro'})
          </p>
          <p className="mt-1 text-xl font-extrabold">
            {formatKilos(summary.totalKilos)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#d8f3dc]">
            {summary.count} {summary.count === 1 ? 'entrega' : 'entregas'}
          </p>
        </div>

        {canManageMoney ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
            <p className="text-[11px] font-medium text-stone-500">
              Por pagar (filtro)
            </p>
            <p className="mt-1 text-xl font-extrabold text-amber-700">
              {formatCOP(summary.unpaidAmount)}
            </p>
            <p className="mt-0.5 text-[11px] text-stone-500">
              Total: {formatCOP(summary.totalAmount)}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
            <p className="text-[11px] font-medium text-stone-500">
              Tus entregas
            </p>
            <p className="mt-1 text-xl font-extrabold text-stone-900">
              {summary.count}
            </p>
            <p className="mt-0.5 text-[11px] text-stone-500">
              Solo tus registros
            </p>
          </div>
        )}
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

      {/* Formulario de registro / edición */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setFormOpen((v) => !v)}
            className="flex items-center gap-2 text-left text-sm font-bold text-stone-900"
          >
            <Scale className="h-4 w-4 text-[#1b4332]" />
            {editingItem ? 'Editar recolección' : 'Nueva recolección'}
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
            {isEditingPaid && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                Esta entrega ya fue pagada. Solo puedes editar fecha, lote,
                tanda o notas. Para corregir kilos o tarifa, anula primero el
                pago en <strong>Ayudante / Recolector</strong>.
              </div>
            )}

            {/* Recolector */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-stone-700">
                  Recolector
                </label>
                {canManageMoney && !isEditingPaid && (
                  <button
                    type="button"
                    onClick={() => setShowQuickWorker((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1b4332]"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {showQuickWorker ? 'Cerrar' : 'Nuevo recolector'}
                  </button>
                )}
              </div>

              {showQuickWorker && canManageMoney && (
                <div className="mb-2 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
                  <input
                    type="text"
                    value={quickWorkerName}
                    onChange={(e) => setQuickWorkerName(e.target.value)}
                    placeholder="Nombre del recolector"
                    className="min-h-[42px] w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
                  />
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={quickWorkerPhone}
                      onChange={(e) => setQuickWorkerPhone(e.target.value)}
                      placeholder="Teléfono (opcional)"
                      className="min-h-[42px] flex-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      disabled={creatingWorker}
                      onClick={() => void handleQuickCreateWorker()}
                      className="min-h-[42px] rounded-lg bg-[#1b4332] px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {creatingWorker ? '...' : 'Crear'}
                    </button>
                  </div>
                </div>
              )}

              <select
                value={workerId}
                disabled={isEditingPaid}
                onChange={(e) => setWorkerId(e.target.value)}
                required
                className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm disabled:bg-stone-100"
              >
                <option value="">Selecciona un recolector...</option>
                {activeWorkers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
                {editingItem &&
                  !activeWorkers.some((w) => w.id === editingItem.worker_id) &&
                  workersMap.get(editingItem.worker_id) && (
                    <option value={editingItem.worker_id}>
                      {workersMap.get(editingItem.worker_id)?.name} (inactivo)
                    </option>
                  )}
              </select>

              {activeWorkers.length === 0 && (
                <p className="mt-1 text-xs text-amber-700">
                  {canManageMoney
                    ? 'Aún no hay recolectores. Usa "Nuevo recolector" arriba para agregar el primero.'
                    : 'Pide al dueño o encargado que agregue los recolectores primero.'}
                </p>
              )}
            </div>

            {/* Fecha y Kilos */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Fecha
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Kilos (kg)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  disabled={isEditingPaid}
                  value={kilosInput}
                  onChange={(e) => setKilosInput(e.target.value)}
                  placeholder="Ej. 42.5"
                  required
                  className="min-h-[48px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-base font-bold text-stone-900 disabled:bg-stone-100"
                />
              </div>
            </div>

            {/* Tarifa por kilo (solo admin/encargado) */}
            {canManageMoney && (
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                <div className="grid grid-cols-2 items-end gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-stone-700">
                      Tarifa por kilo (COP)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      step="any"
                      min="0"
                      disabled={isEditingPaid}
                      value={rateInput}
                      onChange={(e) => setRateInput(e.target.value)}
                      placeholder="Ej. 910"
                      required
                      className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold disabled:bg-stone-100"
                    />
                  </div>
                  <div className="pb-1 text-right">
                    <p className="text-[11px] font-medium text-stone-500">
                      Total a pagar
                    </p>
                    <p className="text-lg font-extrabold text-[#1b4332]">
                      {formatCOP(previewTotal)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Tipo/estado de café */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Tipo / estado del café
              </label>
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {typeSuggestions.slice(0, 4).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setCoffeeType(t)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                      coffeeType === t
                        ? 'bg-[#1b4332] text-white'
                        : 'bg-stone-100 text-stone-700 active:bg-stone-200'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={coffeeType}
                onChange={(e) => setCoffeeType(e.target.value)}
                placeholder="Ej. Cereza (configurable)"
                required
                className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
              />
            </div>

            {/* Lote y Tanda (opcionales) */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Lote (opcional)
                </label>
                <select
                  value={lotId}
                  onChange={(e) => setLotId(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Sin lote</option>
                  {activeLots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Tanda (opcional)
                </label>
                <select
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Sin asignar a tanda</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.coffee_type} ({formatKilos(b.available_kilos)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Notas (opcional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observaciones del día"
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
              />
            </div>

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
                  : 'Registrar recolección'}
            </button>
          </form>
        )}
      </section>

      {/* Filtros de listado */}
      <section className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['today', 'Hoy'],
              ['week', '7 días'],
              ['all', 'Todas'],
              ['custom', 'Elegir fecha'],
            ] as [DateRangeFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDateFilter(key)}
              className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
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

        <div
          className={`grid gap-2 ${canManageMoney ? 'grid-cols-2' : 'grid-cols-1'}`}
        >
          <select
            value={workerFilter}
            onChange={(e) => setWorkerFilter(e.target.value)}
            className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="">Todos los recolectores</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>

          {canManageMoney && (
            <select
              value={paidFilter}
              onChange={(e) => setPaidFilter(e.target.value as PaidFilter)}
              className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="all">Estado: Todas</option>
              <option value="unpaid">Solo pendientes</option>
              <option value="paid">Solo pagadas</option>
            </select>
          )}
        </div>
      </section>

      {/* Listado de recolecciones */}
      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Cargando recolecciones...
        </div>
      ) : filteredHarvests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          No hay recolecciones para los filtros seleccionados.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredHarvests.map((item) => {
            const workerName =
              workersMap.get(item.worker_id)?.name ?? 'Recolector';
            const lotName = item.lot_id ? lotsMap.get(item.lot_id)?.name : null;
            const batch = item.batch_id ? batchesMap.get(item.batch_id) : null;
            const isPaid = Boolean(item.paid);

            return (
              <article
                key={item.id}
                className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-stone-900">
                      {workerName}
                    </p>
                    <p className="mt-0.5 text-xs text-stone-500">
                      {formatDateShort(item.date)} · {item.coffee_type}
                      {lotName ? ` · ${lotName}` : ''}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-base font-extrabold text-[#1b4332]">
                      {formatKilos(item.kilos)}
                    </p>
                    {canManageMoney && (
                      <p className="text-xs font-semibold text-stone-700">
                        {formatCOP(item.total_to_pay)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {batch ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                      <Package className="h-3 w-3" />
                      {batch.code}
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      Sin tanda
                    </span>
                  )}

                  {canManageMoney && (
                    <>
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-600">
                        Tarifa: {formatCOP(item.rate_per_kilo)}/kg
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          isPaid
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isPaid ? 'Pagado' : 'Pendiente'}
                      </span>
                    </>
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
                  {!isPaid && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'delete',
                          item,
                          workerName,
                        })
                      }
                      aria-label={`Eliminar entrega de ${workerName}`}
                      className="flex min-h-[42px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-rose-700 active:bg-rose-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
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
