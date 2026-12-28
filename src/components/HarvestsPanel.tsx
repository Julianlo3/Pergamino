import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronRight,
  Edit3,
  Package,
  RefreshCw,
  Scale,
  SlidersHorizontal,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  getCoffeePhaseInfo,
  normalizeCoffeeTypeName,
} from '../lib/coffeePhases';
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
import { Toast } from './ui/Toast';
import { WorkerPicker } from './ui/WorkerPicker';

type DateRangeFilter = 'today' | 'week' | 'month_year' | 'all' | 'custom';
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
const DEFAULT_HARVEST_TYPE = 'Cereza';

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
  const [selectedMonthYear, setSelectedMonthYear] = useState(
    getCurrentBogotaMonthYear
  );
  const [customDate, setCustomDate] = useState(getBogotaToday());
  const [workerFilter, setWorkerFilter] = useState('');
  const [paidFilter, setPaidFilter] = useState<PaidFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Sheets de formulario y detalle
  const [editingItem, setEditingItem] = useState<Harvest | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<Harvest | null>(null);
  const [showTypePicker, setShowTypePicker] = useState(false);
  const [showCustomType, setShowCustomType] = useState(false);
  const [sessionSavedCount, setSessionSavedCount] = useState(0);
  const kilosRef = useRef<HTMLInputElement>(null);

  const [date, setDate] = useState(getBogotaToday());
  const [workerId, setWorkerId] = useState('');
  const [kilosInput, setKilosInput] = useState('');
  const [rateInput, setRateInput] = useState(() => {
    if (typeof window === 'undefined') return '800';
    return localStorage.getItem(LAST_RATE_STORAGE_KEY) || '800';
  });
  const [coffeeType, setCoffeeType] = useState(DEFAULT_HARVEST_TYPE);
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

  // Always keep Cereza guaranteed first in suggestions, sorted by phase order.
  const typeSuggestions = useMemo(() => {
    const byNorm = new Map<string, string>();
    byNorm.set(normalizeCoffeeTypeName(DEFAULT_HARVEST_TYPE), DEFAULT_HARVEST_TYPE);

    for (const t of coffeeTypes) {
      const norm = normalizeCoffeeTypeName(t.name);
      if (!byNorm.has(norm)) {
        byNorm.set(norm, t.name);
      }
    }

    return Array.from(byNorm.values()).sort((a, b) => {
      const pa = getCoffeePhaseInfo(a, coffeeTypes);
      const pb = getCoffeePhaseInfo(b, coffeeTypes);
      return pa.rank - pb.rank || a.localeCompare(b, 'es');
    });
  }, [coffeeTypes]);

  const resetForm = useCallback(() => {
    setEditingItem(null);
    setDate(getBogotaToday());
    setWorkerId('');
    setKilosInput('');
    setCoffeeType(DEFAULT_HARVEST_TYPE);
    setLotId('');
    setBatchId('');
    setNotes('');
    setShowQuickWorker(false);
    setShowTypePicker(false);
    setShowCustomType(false);
  }, []);

  const openCreateSheet = () => {
    resetForm();
    setSessionSavedCount(0);
    setError(null);
    setFormOpen(true);
  };

  const closeFormSheet = () => {
    setFormOpen(false);
    setSessionSavedCount(0);
    setError(null);
    resetForm();
  };

  const startEdit = (item: Harvest) => {
    setDetailItem(null);
    setEditingItem(item);
    setDate(item.date);
    setWorkerId(item.worker_id);
    setKilosInput(String(item.kilos));
    if (canManageMoney && item.rate_per_kilo !== undefined) {
      setRateInput(String(item.rate_per_kilo));
    }
    const nextType = item.coffee_type || DEFAULT_HARVEST_TYPE;
    const isDefault =
      normalizeCoffeeTypeName(nextType) ===
      normalizeCoffeeTypeName(DEFAULT_HARVEST_TYPE);
    setCoffeeType(nextType);
    setShowTypePicker(!isDefault);
    setShowCustomType(
      !isDefault &&
        !typeSuggestions.some(
          (t) =>
            normalizeCoffeeTypeName(t) === normalizeCoffeeTypeName(nextType)
        )
    );
    setLotId(item.lot_id ?? '');
    setBatchId(item.batch_id ?? '');
    setNotes(item.notes ?? '');
    setShowQuickWorker(false);
    setError(null);
    setFeedback(null);
    setFormOpen(true);
  };

  const handleQuickCreateWorker = async () => {
    if (!supabase || !canManageMoney) return;
    const cleanName = quickWorkerName.trim();
    if (!cleanName) {
      setError('Escribe el nombre del ayudante.');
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
      setError(`No se pudo crear el ayudante: ${insertErr.message}`);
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
    setFeedback(`"${created.name}" agregado.`);
  };

  const submitHarvest = async (keepOpen: boolean) => {
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    if (!workerId) {
      setError('Selecciona un ayudante.');
      return;
    }

    const parsedKilos = parsePositiveNumber(kilosInput);
    if (!parsedKilos || parsedKilos <= 0) {
      setError('Ingresa una cantidad de kilos mayor a 0.');
      return;
    }

    const cleanType = coffeeType.trim() || DEFAULT_HARVEST_TYPE;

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

    const workerName = workersMap.get(workerId)?.name ?? 'Ayudante';

    if (editingItem) {
      setPendingConfirm({
        kind: 'update',
        id: editingItem.id,
        payload,
        workerName,
      });
      return;
    }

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

    if (keepOpen) {
      const nextCount = sessionSavedCount + 1;
      setSessionSavedCount(nextCount);
      setKilosInput('');
      setWorkerId('');
      setNotes('');
      setShowQuickWorker(false);
      setFeedback(
        `Guardado #${nextCount}: ${formatKilos(parsedKilos)} · ${workerName}`
      );
      void fetchData();
      window.setTimeout(() => kilosRef.current?.focus(), 60);
      return;
    }

    setFormOpen(false);
    setSessionSavedCount(0);
    resetForm();
    setFeedback(
      `Guardado: ${formatKilos(parsedKilos)} de ${cleanType} · ${workerName}`
    );
    await fetchData();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitHarvest(false);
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
        setFormOpen(false);
        resetForm();
        setFeedback('Recolección actualizada.');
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
          setFormOpen(false);
          resetForm();
        }
        setDetailItem(null);
        setFeedback('Recolección eliminada.');
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await fetchData();
  };

  const todayStr = getBogotaToday();
  const weekAgoStr = getBogotaDaysAgo(6);
  const monthBounds = useMemo(
    () => getMonthDateBounds(selectedMonthYear.year, selectedMonthYear.month),
    [selectedMonthYear]
  );
  const availableYears = useMemo(
    () =>
      buildYearOptions(
        selectedMonthYear.year,
        harvests.map((h) => h.date)
      ),
    [selectedMonthYear.year, harvests]
  );

  const filteredHarvests = useMemo(() => {
    return harvests.filter((h) => {
      if (dateFilter === 'today' && h.date !== todayStr) return false;
      if (dateFilter === 'week' && h.date < weekAgoStr) return false;
      if (
        dateFilter === 'month_year' &&
        (h.date < monthBounds.start || h.date > monthBounds.end)
      )
        return false;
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
    monthBounds,
    customDate,
    workerFilter,
    canManageMoney,
    paidFilter,
  ]);

  const groupedHarvests = useMemo(
    () => groupByDate(filteredHarvests),
    [filteredHarvests]
  );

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

  const hasExtraFilters =
    Boolean(workerFilter) || (canManageMoney && paidFilter !== 'all');

  const previewKilos = parsePositiveNumber(kilosInput) ?? 0;
  const previewRate = parsePositiveNumber(rateInput) ?? 0;
  const previewTotal = Math.round(previewKilos * previewRate);

  const isEditingPaid = Boolean(editingItem?.paid);

  const periodCaption =
    dateFilter === 'today'
      ? 'Hoy'
      : dateFilter === 'week'
        ? 'Últimos 7 días'
        : dateFilter === 'month_year'
          ? formatMonthYearLabel(
              selectedMonthYear.year,
              selectedMonthYear.month
            )
          : dateFilter === 'custom'
            ? formatDateShort(customDate)
            : 'Todas las fechas';

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'update') {
      return {
        title: 'Guardar cambios',
        message: `¿Confirmas los cambios de ${pendingConfirm.workerName} (${formatKilos(pendingConfirm.payload.kilos)} de ${pendingConfirm.payload.coffee_type})?`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar recolección',
      message: `¿Eliminar la entrega de ${pendingConfirm.workerName} (${formatKilos(pendingConfirm.item.kilos)} del ${formatDateShort(pendingConfirm.item.date)})?`,
      danger: true,
    };
  })();

  const detailWorkerName = detailItem
    ? (workersMap.get(detailItem.worker_id)?.name ?? 'Ayudante')
    : '';
  const detailLotName = detailItem?.lot_id
    ? lotsMap.get(detailItem.lot_id)?.name
    : null;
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
              Kilos · {periodCaption}
            </p>
            <p className="tabular-nums mt-1 text-[26px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
              {formatKilos(summary.totalKilos)}
            </p>
            <p className="mt-1.5 text-xs text-[#7c8780]">
              {summary.count} {summary.count === 1 ? 'entrega' : 'entregas'}
            </p>
          </div>

          <div className="pl-4">
            {canManageMoney ? (
              <>
                <p className="text-xs font-medium text-[#5a655e]">Por pagar</p>
                <p
                  className={`tabular-nums mt-1 text-[22px] font-extrabold leading-none tracking-[-0.03em] ${
                    summary.unpaidAmount > 0
                      ? 'text-[#b45309]'
                      : 'text-[#0f6a44]'
                  }`}
                >
                  {formatCOP(summary.unpaidAmount)}
                </p>
                <p className="tabular-nums mt-1.5 text-xs text-[#7c8780]">
                  Total {formatCOP(summary.totalAmount)}
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-medium text-[#5a655e]">
                  Tus registros
                </p>
                <p className="tabular-nums mt-1 text-[26px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
                  {summary.count}
                </p>
                <p className="mt-1.5 text-xs text-[#7c8780]">
                  Solo tus entregas
                </p>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Filter bar */}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <FilterChips
            options={[
              { value: 'today', label: 'Hoy' },
              { value: 'week', label: '7 días' },
              { value: 'month_year', label: 'Mes' },
              { value: 'all', label: 'Todas' },
              { value: 'custom', label: 'Fecha' },
            ]}
            value={dateFilter}
            onChange={setDateFilter}
          />
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          aria-label="Más filtros"
          className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
            hasExtraFilters
              ? 'bg-[#173c2d] text-white'
              : 'bg-white text-[#4f5a53] ring-1 ring-[#e2e5e0]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {hasExtraFilters && (
            <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#f4f5f3]" />
          )}
        </button>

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

      {dateFilter === 'month_year' && (
        <MonthYearPicker
          value={selectedMonthYear}
          onChange={setSelectedMonthYear}
          years={availableYears}
        />
      )}

      {dateFilter === 'custom' && (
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

      {/* Grouped list */}
      {loading ? (
        <ListSkeleton rows={4} />
      ) : groupedHarvests.length === 0 ? (
        <EmptyState
          icon={Scale}
          title="Sin entregas todavía"
          description="No hay recolecciones para este filtro. Toca «Registrar» para anotar una."
        />
      ) : (
        <div className="space-y-4">
          {groupedHarvests.map((group) => {
            const groupKilos = group.items.reduce(
              (sum, i) => sum + (Number(i.kilos) || 0),
              0
            );
            return (
              <section key={group.date}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="text-xs font-semibold tracking-wide text-[#5a655e] uppercase">
                    {group.label}
                  </h2>
                  <span className="tabular-nums text-xs font-semibold text-[#7c8780]">
                    {formatKilos(groupKilos)}
                  </span>
                </div>

                <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)] divide-y divide-[#f0f2ef]">
                  {group.items.map((item) => {
                    const workerName =
                      workersMap.get(item.worker_id)?.name ?? 'Ayudante';
                    const lotName = item.lot_id
                      ? lotsMap.get(item.lot_id)?.name
                      : null;
                    const batch = item.batch_id
                      ? batchesMap.get(item.batch_id)
                      : null;
                    const isPaid = Boolean(item.paid);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDetailItem(item)}
                        className="flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition active:bg-[#f6f7f5]"
                      >
                        <AvatarInitials name={workerName} size="md" />

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[15px] font-semibold text-[#111814]">
                            {workerName}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#69746d]">
                            {item.coffee_type}
                            {lotName ? ` · ${lotName}` : ''}
                            {batch ? ` · ${batch.code}` : ''}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="tabular-nums text-[15px] font-bold text-[#111814]">
                            {formatKilos(item.kilos)}
                          </p>
                          {canManageMoney ? (
                            <p
                              className={`tabular-nums mt-0.5 text-xs font-semibold ${
                                isPaid ? 'text-[#0f6a44]' : 'text-[#b45309]'
                              }`}
                            >
                              {formatCOP(item.total_to_pay)} ·{' '}
                              {isPaid ? 'Pagado' : 'Pend.'}
                            </p>
                          ) : (
                            <ChevronRight className="ml-auto mt-0.5 h-3.5 w-3.5 text-[#b5bdb7]" />
                          )}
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

      <Fab label="Registrar" onClick={openCreateSheet} />

      {/* Filters Bottom Sheet */}
      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros"
        footer={
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setWorkerFilter('');
                setPaidFilter('all');
              }}
              className="min-h-[48px] rounded-[14px] bg-[#eceee9] text-sm font-semibold text-[#111814]"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="min-h-[48px] rounded-[14px] bg-[#173c2d] text-sm font-semibold text-white"
            >
              Aplicar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="field-label">Ayudante / recolector</label>
            <WorkerPicker
              workers={workers}
              value={workerFilter}
              onChange={setWorkerFilter}
              allowAllLabel="Todos los ayudantes"
              placeholder="Buscar ayudante..."
            />
          </div>

          {canManageMoney && (
            <div>
              <label className="field-label">Estado de pago</label>
              <select
                value={paidFilter}
                onChange={(e) => setPaidFilter(e.target.value as PaidFilter)}
                className="field-base"
              >
                <option value="all">Todas</option>
                <option value="unpaid">Solo pendientes</option>
                <option value="paid">Solo pagadas</option>
              </select>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Row Detail Bottom Sheet */}
      <BottomSheet
        open={detailItem !== null}
        onClose={() => setDetailItem(null)}
        title={detailWorkerName}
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
              {!detailItem.paid && (
                <button
                  type="button"
                  onClick={() =>
                    setPendingConfirm({
                      kind: 'delete',
                      item: detailItem,
                      workerName: detailWorkerName,
                    })
                  }
                  aria-label="Eliminar entrega"
                  className="flex min-h-[50px] w-[54px] items-center justify-center rounded-[14px] bg-rose-50 text-[#be123c] active:bg-rose-100"
                >
                  <Trash2 className="h-4.5 w-4.5" />
                </button>
              )}
            </div>
          )
        }
      >
        {detailItem && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#f4f5f3] p-4 text-center">
              <p className="tabular-nums text-[34px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
                {formatKilos(detailItem.kilos)}
              </p>
              {canManageMoney && (
                <div className="mt-2 flex items-center justify-center gap-2">
                  <span className="tabular-nums text-base font-bold text-[#173c2d]">
                    {formatCOP(detailItem.total_to_pay)}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      detailItem.paid
                        ? 'bg-[#e1f3ea] text-[#0f6a44]'
                        : 'bg-amber-100 text-[#92400e]'
                    }`}
                  >
                    {detailItem.paid ? 'Pagado' : 'Pendiente'}
                  </span>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-2xl bg-[#f8f9f7] divide-y divide-[#eceee9] text-sm">
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Tipo de café</span>
                <span className="font-semibold text-[#111814]">
                  {detailItem.coffee_type}
                </span>
              </div>
              {canManageMoney && (
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-[#5a655e]">Tarifa por kilo</span>
                  <span className="tabular-nums font-semibold text-[#111814]">
                    {formatCOP(detailItem.rate_per_kilo)}/kg
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Lote</span>
                <span className="font-semibold text-[#111814]">
                  {detailLotName || 'Sin lote'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[#5a655e]">Tanda</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#111814]">
                  {detailBatch ? (
                    <>
                      <Package className="h-3.5 w-3.5 text-[#5a655e]" />
                      {detailBatch.code}
                    </>
                  ) : (
                    'Sin tanda'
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
        title={editingItem ? 'Editar entrega' : 'Nueva recolección'}
        subtitle={
          !editingItem && sessionSavedCount > 0
            ? `${sessionSavedCount} ${sessionSavedCount === 1 ? 'guardada' : 'guardadas'} · Mantiene fecha, tarifa, tipo, lote y tanda`
            : undefined
        }
        fullHeight
        footer={
          editingItem ? (
            <button
              type="submit"
              form="harvest-form"
              disabled={saving}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#173c2d] px-4 py-3 text-[15px] font-semibold text-white transition active:scale-[0.99] active:bg-[#102c21] disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void submitHarvest(true)}
                className="flex min-h-[50px] items-center justify-center rounded-[14px] bg-[#e6efe9] px-3 py-2.5 text-[14px] font-semibold text-[#173c2d] transition active:scale-[0.98] active:bg-[#d7e6dd] disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Guardar y seguir'}
              </button>
              <button
                type="submit"
                form="harvest-form"
                disabled={saving}
                className="flex min-h-[50px] items-center justify-center rounded-[14px] bg-[#173c2d] px-3 py-2.5 text-[14px] font-semibold text-white transition active:scale-[0.98] active:bg-[#102c21] disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          )
        }
      >
        <form id="harvest-form" onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {isEditingPaid && (
            <div className="rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
              Esta entrega ya fue pagada. Solo puedes editar fecha, lote, tanda
              o notas. Para cambiar kilos o tarifa, anula primero el pago en{' '}
              <strong>Ayudantes</strong>.
            </div>
          )}

          {/* Kilos prominent hero input */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Kilos (kg)</label>
              <input
                ref={kilosRef}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                disabled={isEditingPaid}
                value={kilosInput}
                onChange={(e) => setKilosInput(e.target.value)}
                placeholder="0.0"
                required
                className="field-base tabular-nums text-xl font-bold"
              />
            </div>

            <div>
              <label className="field-label">Fecha</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="field-base text-sm"
              />
            </div>
          </div>

          {/* Ayudante */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#4f5a53]">
                Ayudante
              </label>
              {canManageMoney && !isEditingPaid && (
                <button
                  type="button"
                  onClick={() => setShowQuickWorker((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#173c2d]"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {showQuickWorker ? 'Cerrar' : 'Agregar nuevo'}
                </button>
              )}
            </div>

            {showQuickWorker && canManageMoney && (
              <div className="mb-2.5 space-y-2 rounded-2xl bg-[#f1f6f3] p-3">
                <input
                  type="text"
                  value={quickWorkerName}
                  onChange={(e) => setQuickWorkerName(e.target.value)}
                  placeholder="Nombre del ayudante"
                  className="field-base bg-white text-sm"
                />
                <div className="flex gap-2">
                  <input
                    type="tel"
                    value={quickWorkerPhone}
                    onChange={(e) => setQuickWorkerPhone(e.target.value)}
                    placeholder="Teléfono (opcional)"
                    className="field-base flex-1 bg-white text-sm"
                  />
                  <button
                    type="button"
                    disabled={creatingWorker}
                    onClick={() => void handleQuickCreateWorker()}
                    className="min-h-[48px] shrink-0 rounded-[14px] bg-[#173c2d] px-4 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {creatingWorker ? '...' : 'Crear'}
                  </button>
                </div>
              </div>
            )}

            <WorkerPicker
              workers={activeWorkers}
              value={workerId}
              onChange={setWorkerId}
              disabled={isEditingPaid}
              placeholder="Buscar o seleccionar ayudante..."
              extraWorker={
                editingItem
                  ? (workersMap.get(editingItem.worker_id) ?? null)
                  : null
              }
            />

            {activeWorkers.length === 0 && (
              <p className="mt-1.5 text-xs text-amber-700">
                {canManageMoney
                  ? 'Usa «Agregar nuevo» para registrar el primer ayudante.'
                  : 'Pide al dueño o encargado que agregue los ayudantes primero.'}
              </p>
            )}
          </div>

          {/* Tarifa por kilo (solo admin/encargado) */}
          {canManageMoney && (
            <div className="rounded-2xl bg-[#f4f5f3] p-3.5">
              <div className="flex items-end gap-3">
                <div className="flex-1">
                  <label className="field-label">Tarifa por kilo (COP)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    step="any"
                    min="0"
                    disabled={isEditingPaid}
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    placeholder="800"
                    required
                    className="field-base tabular-nums bg-white font-semibold"
                  />
                </div>
                <div className="pb-2 text-right">
                  <p className="text-[11px] font-medium text-[#5a655e]">
                    Total a pagar
                  </p>
                  <p className="tabular-nums text-lg font-extrabold text-[#173c2d]">
                    {formatCOP(previewTotal)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Tipo de café: Cereza predeterminado; otros bajo "Cambiar tipo" */}
          <div className="rounded-2xl bg-[#f8f9f7] px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[#5a655e]">
                  Tipo de café
                </span>
                <span className="rounded-full bg-[#e6efe9] px-2.5 py-0.5 text-xs font-semibold text-[#173c2d]">
                  {coffeeType || DEFAULT_HARVEST_TYPE}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowTypePicker((v) => !v)}
                className="text-xs font-semibold text-[#173c2d]"
              >
                {showTypePicker ? 'Ocultar' : 'Cambiar'}
              </button>
            </div>

            {showTypePicker && (
              <div className="mt-3 space-y-2.5 border-t border-[#e8ebe6] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {typeSuggestions.map((t) => {
                    const selected =
                      !showCustomType &&
                      normalizeCoffeeTypeName(coffeeType) ===
                        normalizeCoffeeTypeName(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setShowCustomType(false);
                          setCoffeeType(t);
                        }}
                        className={`min-h-[36px] rounded-full px-3 text-xs font-semibold transition ${
                          selected
                            ? 'bg-[#173c2d] text-white'
                            : 'bg-white text-[#434e47] ring-1 ring-[#e2e5e0]'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setShowCustomType((v) => !v)}
                    className={`min-h-[36px] rounded-full px-3 text-xs font-semibold transition ${
                      showCustomType
                        ? 'bg-[#173c2d] text-white'
                        : 'bg-white text-[#434e47] ring-1 ring-[#e2e5e0]'
                    }`}
                  >
                    Otro
                  </button>
                </div>

                {showCustomType && (
                  <input
                    type="text"
                    value={coffeeType}
                    onChange={(e) => setCoffeeType(e.target.value)}
                    placeholder="Escribe el tipo o estado"
                    required
                    className="field-base bg-white text-sm"
                  />
                )}
              </div>
            )}
          </div>

          {/* Lote y Tanda */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Lote (opcional)</label>
              <select
                value={lotId}
                onChange={(e) => setLotId(e.target.value)}
                className="field-base text-sm"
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
              <label className="field-label">Tanda (opcional)</label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="field-base text-sm"
              >
                <option value="">Sin tanda</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.coffee_type}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="field-label">Notas (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Alguna observación del día"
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
