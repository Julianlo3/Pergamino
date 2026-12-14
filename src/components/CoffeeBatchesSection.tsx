import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  History,
  Layers,
  PackagePlus,
  Settings2,
  Trash2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  formatDateShort,
  formatKilos,
  getBogotaToday,
  parsePositiveNumber,
  suggestBatchCode,
} from '../lib/format';
import type {
  CoffeeBatch,
  CoffeeType,
  Harvest,
  Lot,
  Worker,
} from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';

interface CoffeeBatchesSectionProps {
  batches: CoffeeBatch[];
  coffeeTypes: CoffeeType[];
  lots: Lot[];
  workers: Worker[];
  unassignedHarvests: Harvest[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

type ConfirmState =
  | {
      kind: 'transform';
      source: CoffeeBatch;
      newCode: string;
      newType: string;
      inputKilos: number;
      outputKilos: number;
      processDate: string;
      notes: string;
    }
  | {
      kind: 'update_batch';
      batch: CoffeeBatch;
      code: string;
      coffeeType: string;
      lotId: string | null;
      processDate: string;
      availableKilos: number;
      notes: string | null;
    }
  | { kind: 'delete_batch'; batch: CoffeeBatch };

export function CoffeeBatchesSection({
  batches,
  coffeeTypes,
  lots,
  workers,
  unassignedHarvests,
  loading,
  onRefresh,
}: CoffeeBatchesSectionProps) {
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [showOnlyAvailable, setShowOnlyAvailable] = useState(true);
  const [showTypeManager, setShowTypeManager] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');

  // Crear nueva tanda (manual o desde recolecciones)
  const [createMode, setCreateMode] = useState<'none' | 'harvests' | 'manual'>(
    'none'
  );
  const [newCode, setNewCode] = useState(() => suggestBatchCode('T'));
  const [newCoffeeType, setNewCoffeeType] = useState('Cereza');
  const [newLotId, setNewLotId] = useState('');
  const [newProcessDate, setNewProcessDate] = useState(getBogotaToday());
  const [newInitialKilos, setNewInitialKilos] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [selectedHarvestIds, setSelectedHarvestIds] = useState<string[]>([]);

  // Transformar tanda
  const [transformSource, setTransformSource] = useState<CoffeeBatch | null>(
    null
  );
  const [trCode, setTrCode] = useState('');
  const [trType, setTrType] = useState('Pergamino Seco');
  const [trInputKilos, setTrInputKilos] = useState('');
  const [trOutputKilos, setTrOutputKilos] = useState('');
  const [trDate, setTrDate] = useState(getBogotaToday());
  const [trNotes, setTrNotes] = useState('');

  // Editar tanda
  const [editingBatch, setEditingBatch] = useState<CoffeeBatch | null>(null);
  const [edCode, setEdCode] = useState('');
  const [edType, setEdType] = useState('');
  const [edLotId, setEdLotId] = useState('');
  const [edDate, setEdDate] = useState('');
  const [edAvailableKilos, setEdAvailableKilos] = useState('');
  const [edNotes, setEdNotes] = useState('');

  const [pendingConfirm, setPendingConfirm] = useState<ConfirmState | null>(
    null
  );
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(
    null
  );

  const activeLots = useMemo(() => lots.filter((l) => l.active), [lots]);
  const lotsMap = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
  const workersMap = useMemo(
    () => new Map(workers.map((w) => [w.id, w])),
    [workers]
  );
  const batchesMap = useMemo(
    () => new Map(batches.map((b) => [b.id, b])),
    [batches]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, CoffeeBatch[]>();
    for (const b of batches) {
      if (!b.source_batch_id) continue;
      const list = map.get(b.source_batch_id) ?? [];
      list.push(b);
      map.set(b.source_batch_id, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          a.process_date.localeCompare(b.process_date) ||
          a.created_at.localeCompare(b.created_at)
      );
    }
    return map;
  }, [batches]);

  const getBatchTimeline = useMemo(() => {
    return (batchId: string) => {
      const start = batchesMap.get(batchId);
      if (!start) return [];

      let root = start;
      const upVisited = new Set<string>([root.id]);
      while (root.source_batch_id) {
        const parent = batchesMap.get(root.source_batch_id);
        if (!parent || upVisited.has(parent.id)) break;
        upVisited.add(parent.id);
        root = parent;
      }

      const nodes: Array<{
        batch: CoffeeBatch;
        yieldPct: number | null;
      }> = [];
      const downVisited = new Set<string>();
      const queue: CoffeeBatch[] = [root];

      while (queue.length > 0) {
        const current = queue.shift();
        if (!current || downVisited.has(current.id)) continue;
        downVisited.add(current.id);

        const initial = Number(current.initial_kilos) || 0;
        const input = Number(current.input_kilos) || 0;
        const yieldPct =
          input > 0 ? Math.round((initial / input) * 1000) / 10 : null;

        nodes.push({ batch: current, yieldPct });

        const children = childrenByParent.get(current.id) ?? [];
        for (const child of children) {
          if (!downVisited.has(child.id)) {
            queue.push(child);
          }
        }
      }

      return nodes;
    };
  }, [batchesMap, childrenByParent]);

  const activeTypeNames = useMemo(() => {
    const list = coffeeTypes.filter((t) => t.active).map((t) => t.name);
    return list.length > 0 ? list : ['Cereza', 'Pergamino Seco', 'Molido'];
  }, [coffeeTypes]);

  // Resumen general de kilos disponibles por tipo
  const generalInventory = useMemo(() => {
    const byType = new Map<string, number>();
    let total = 0;

    for (const batch of batches) {
      const avail = Number(batch.available_kilos) || 0;
      if (avail <= 0) continue;
      total += avail;
      byType.set(batch.coffee_type, (byType.get(batch.coffee_type) ?? 0) + avail);
    }

    const breakdown = Array.from(byType.entries()).sort((a, b) => b[1] - a[1]);
    return { total, breakdown };
  }, [batches]);

  const unassignedKilos = useMemo(
    () => unassignedHarvests.reduce((acc, h) => acc + Number(h.kilos || 0), 0),
    [unassignedHarvests]
  );

  const visibleBatches = useMemo(() => {
    if (!showOnlyAvailable) return batches;
    return batches.filter((b) => Number(b.available_kilos) > 0);
  }, [batches, showOnlyAvailable]);

  const openCreateMode = (mode: 'harvests' | 'manual') => {
    setError(null);
    setFeedback(null);
    setCreateMode(mode);
    setNewCode(suggestBatchCode('T'));
    setNewCoffeeType(activeTypeNames[0] ?? 'Cereza');
    setNewLotId('');
    setNewProcessDate(getBogotaToday());
    setNewInitialKilos('');
    setNewNotes('');
    if (mode === 'harvests') {
      setSelectedHarvestIds(unassignedHarvests.map((h) => h.id));
    }
  };

  const toggleHarvestSelection = (id: string) => {
    setSelectedHarvestIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectedHarvestsKilos = useMemo(() => {
    const selectedSet = new Set(selectedHarvestIds);
    return unassignedHarvests
      .filter((h) => selectedSet.has(h.id))
      .reduce((acc, h) => acc + Number(h.kilos || 0), 0);
  }, [unassignedHarvests, selectedHarvestIds]);

  const handleCreateBatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    const code = newCode.trim();
    const type = newCoffeeType.trim();
    if (!code || !type) {
      setError('Código de tanda y tipo de café son obligatorios.');
      return;
    }

    setSaving(true);

    if (createMode === 'harvests') {
      if (selectedHarvestIds.length === 0) {
        setSaving(false);
        setError('Selecciona al menos una recolección para crear la tanda.');
        return;
      }

      const { error: rpcErr } = await supabase.rpc(
        'create_batch_from_harvests',
        {
          p_code: code,
          p_coffee_type: type,
          p_harvest_ids: selectedHarvestIds,
          p_lot_id: newLotId || null,
          p_process_date: newProcessDate || getBogotaToday(),
          p_notes: newNotes.trim() || null,
        }
      );

      setSaving(false);
      if (rpcErr) {
        setError(`No se pudo crear la tanda: ${rpcErr.message}`);
        return;
      }

      setCreateMode('none');
      setFeedback(
        `Tanda ${code} creada con ${formatKilos(selectedHarvestsKilos)} de ${type}.`
      );
      await onRefresh();
      return;
    }

    const kilos = parsePositiveNumber(newInitialKilos);
    if (kilos === null || kilos < 0) {
      setSaving(false);
      setError('Ingresa una cantidad inicial de kilos válida (0 o mayor).');
      return;
    }

    await supabase
      .from('coffee_types')
      .upsert({ name: type, sort_order: 100 }, { onConflict: 'name' });

    const { error: insertErr } = await supabase.from('coffee_batches').insert({
      code,
      coffee_type: type,
      lot_id: newLotId || null,
      process_date: newProcessDate || getBogotaToday(),
      initial_kilos: kilos,
      available_kilos: kilos,
      notes: newNotes.trim() || null,
    });

    setSaving(false);
    if (insertErr) {
      setError(`No se pudo crear la tanda: ${insertErr.message}`);
      return;
    }

    setCreateMode('none');
    setFeedback(`Tanda ${code} (${formatKilos(kilos)} de ${type}) creada.`);
    await onRefresh();
  };

  const openTransform = (batch: CoffeeBatch) => {
    setError(null);
    setFeedback(null);
    setEditingBatch(null);
    setTransformSource(batch);
    setTrCode(`${batch.code}-P`);
    const nextSuggested =
      activeTypeNames.find((t) => t !== batch.coffee_type) ?? 'Pergamino Seco';
    setTrType(nextSuggested);
    setTrInputKilos(String(batch.available_kilos));
    setTrOutputKilos('');
    setTrDate(getBogotaToday());
    setTrNotes('');
  };

  const handleTransformSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!transformSource) return;
    setError(null);

    const inputK = parsePositiveNumber(trInputKilos);
    const outputK = parsePositiveNumber(trOutputKilos);
    if (!inputK || inputK <= 0) {
      setError('Los kilos que entran al proceso deben ser mayores a 0.');
      return;
    }
    if (inputK > Number(transformSource.available_kilos)) {
      setError(
        `Solo hay ${formatKilos(transformSource.available_kilos)} disponibles en ${transformSource.code}.`
      );
      return;
    }
    if (!outputK || outputK <= 0) {
      setError('Los kilos resultantes deben ser mayores a 0.');
      return;
    }
    if (!trCode.trim() || !trType.trim()) {
      setError('El código y el nuevo tipo/estado son obligatorios.');
      return;
    }

    setPendingConfirm({
      kind: 'transform',
      source: transformSource,
      newCode: trCode.trim(),
      newType: trType.trim(),
      inputKilos: inputK,
      outputKilos: outputK,
      processDate: trDate || getBogotaToday(),
      notes: trNotes.trim(),
    });
  };

  const openEditBatch = (batch: CoffeeBatch) => {
    setError(null);
    setFeedback(null);
    setTransformSource(null);
    setEditingBatch(batch);
    setEdCode(batch.code);
    setEdType(batch.coffee_type);
    setEdLotId(batch.lot_id ?? '');
    setEdDate(batch.process_date);
    setEdAvailableKilos(String(batch.available_kilos));
    setEdNotes(batch.notes ?? '');
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingBatch) return;
    setError(null);

    const avail = parsePositiveNumber(edAvailableKilos);
    if (avail === null || avail < 0) {
      setError('Los kilos disponibles deben ser 0 o mayores.');
      return;
    }
    if (!edCode.trim() || !edType.trim()) {
      setError('Código y tipo de café son obligatorios.');
      return;
    }

    setPendingConfirm({
      kind: 'update_batch',
      batch: editingBatch,
      code: edCode.trim(),
      coffeeType: edType.trim(),
      lotId: edLotId || null,
      processDate: edDate,
      availableKilos: avail,
      notes: edNotes.trim() || null,
    });
  };

  const executeConfirm = async () => {
    if (!supabase || !pendingConfirm) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    if (pendingConfirm.kind === 'transform') {
      const { error: rpcErr } = await supabase.rpc('transform_coffee_batch', {
        p_source_batch_id: pendingConfirm.source.id,
        p_new_code: pendingConfirm.newCode,
        p_new_coffee_type: pendingConfirm.newType,
        p_input_kilos: pendingConfirm.inputKilos,
        p_output_kilos: pendingConfirm.outputKilos,
        p_process_date: pendingConfirm.processDate,
        p_notes: pendingConfirm.notes || null,
      });

      if (rpcErr) {
        setError(`No se pudo transformar la tanda: ${rpcErr.message}`);
      } else {
        setTransformSource(null);
        setFeedback(
          `Transformación lista: ${formatKilos(pendingConfirm.inputKilos)} de ${pendingConfirm.source.coffee_type} -> ${formatKilos(pendingConfirm.outputKilos)} de ${pendingConfirm.newType} (${pendingConfirm.newCode}).`
        );
      }
    } else if (pendingConfirm.kind === 'update_batch') {
      await supabase
        .from('coffee_types')
        .upsert(
          { name: pendingConfirm.coffeeType, sort_order: 100 },
          { onConflict: 'name' }
        );

      const { error: updateErr } = await supabase
        .from('coffee_batches')
        .update({
          code: pendingConfirm.code,
          coffee_type: pendingConfirm.coffeeType,
          lot_id: pendingConfirm.lotId,
          process_date: pendingConfirm.processDate,
          available_kilos: pendingConfirm.availableKilos,
          notes: pendingConfirm.notes,
        })
        .eq('id', pendingConfirm.batch.id);

      if (updateErr) {
        setError(`No se pudo actualizar la tanda: ${updateErr.message}`);
      } else {
        setEditingBatch(null);
        setFeedback(`Tanda ${pendingConfirm.code} actualizada.`);
      }
    } else if (pendingConfirm.kind === 'delete_batch') {
      const { error: rpcErr } = await supabase.rpc('delete_coffee_batch_safe', {
        p_batch_id: pendingConfirm.batch.id,
      });

      if (rpcErr) {
        setError(rpcErr.message);
      } else {
        setFeedback(`Tanda ${pendingConfirm.batch.code} eliminada.`);
      }
    }

    setSaving(false);
    setPendingConfirm(null);
    await onRefresh();
  };

  const handleAddType = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    const clean = newTypeName.trim();
    if (!clean) return;
    setError(null);

    const { error: insertErr } = await supabase
      .from('coffee_types')
      .insert({ name: clean, sort_order: 100, active: true });

    if (insertErr) {
      setError(`No se pudo agregar el tipo: ${insertErr.message}`);
      return;
    }

    setNewTypeName('');
    setFeedback(`Tipo "${clean}" agregado.`);
    await onRefresh();
  };

  const handleToggleType = async (t: CoffeeType) => {
    if (!supabase) return;
    await supabase
      .from('coffee_types')
      .update({ active: !t.active })
      .eq('id', t.id);
    await onRefresh();
  };

  const trYieldPct = (() => {
    const i = parsePositiveNumber(trInputKilos);
    const o = parsePositiveNumber(trOutputKilos);
    if (!i || !o || i <= 0) return null;
    return Math.round((o / i) * 1000) / 10;
  })();

  const confirmCopy = (() => {
    if (!pendingConfirm) return { title: '', message: '', danger: false };
    if (pendingConfirm.kind === 'transform') {
      return {
        title: 'Confirmar paso de proceso',
        message: `¿Descontar ${formatKilos(pendingConfirm.inputKilos)} de ${pendingConfirm.source.code} (${pendingConfirm.source.coffee_type}) y crear la tanda ${pendingConfirm.newCode} con ${formatKilos(pendingConfirm.outputKilos)} de ${pendingConfirm.newType}?`,
        danger: false,
      };
    }
    if (pendingConfirm.kind === 'update_batch') {
      return {
        title: 'Guardar cambios en tanda',
        message: `¿Confirmas guardar los cambios de la tanda ${pendingConfirm.code} (${formatKilos(pendingConfirm.availableKilos)} disponibles)?`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar tanda',
      message: `¿Eliminar la tanda ${pendingConfirm.batch.code}? Si proviene de otra tanda, sus kilos de entrada volverán al saldo de la tanda origen.`,
      danger: true,
    };
  })();

  return (
    <div className="space-y-4">
      {/* Resumen general de inventario */}
      <section className="rounded-2xl border border-emerald-900/15 bg-[#1b4332] p-4 text-white shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-[#b7e4c7]">
              Inventario general disponible
            </p>
            <p className="mt-1 text-2xl font-extrabold">
              {formatKilos(generalInventory.total)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowTypeManager((v) => !v)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2d6a4f] px-3 py-1.5 text-xs font-semibold text-white active:bg-[#245540]"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Tipos
          </button>
        </div>

        {generalInventory.breakdown.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {generalInventory.breakdown.map(([type, kilos]) => (
              <div
                key={type}
                className="rounded-xl bg-[#143326] px-2.5 py-1.5 text-xs"
              >
                <span className="text-[#b7e4c7]">{type}: </span>
                <span className="font-bold text-white">
                  {formatKilos(kilos)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-[#d8f3dc]">
            Aún no hay kilos disponibles en tandas activas.
          </p>
        )}
      </section>

      {/* Gestor rápido de tipos configurables */}
      {showTypeManager && (
        <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-stone-900">
              Tipos / estados configurables
            </h3>
            <button
              type="button"
              onClick={() => setShowTypeManager(false)}
              className="text-xs font-semibold text-stone-500"
            >
              Cerrar
            </button>
          </div>

          <form onSubmit={handleAddType} className="flex gap-2">
            <input
              type="text"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="Ej. Pasilla, Seco al sol..."
              className="min-h-[42px] flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="min-h-[42px] rounded-xl bg-[#1b4332] px-3.5 text-xs font-semibold text-white"
            >
              Agregar
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {coffeeTypes.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void handleToggleType(t)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  t.active
                    ? 'bg-emerald-100 text-emerald-900'
                    : 'bg-stone-100 text-stone-400 line-through'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Aviso de recolecciones sin tanda */}
      {unassignedHarvests.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-amber-950">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold">
                {formatKilos(unassignedKilos)} recogidos sin tanda asignada
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800">
                {unassignedHarvests.length}{' '}
                {unassignedHarvests.length === 1
                  ? 'entrega pendiente'
                  : 'entregas pendientes'}{' '}
                por agrupar en inventario.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openCreateMode('harvests')}
              className="min-h-[40px] shrink-0 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-bold text-white active:bg-amber-800"
            >
              Agrupar en tanda
            </button>
          </div>
        </section>
      )}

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

      {/* Botones para crear tanda */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => openCreateMode('manual')}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#1b4332] px-3 py-2 text-xs font-bold text-white active:bg-[#143326]"
        >
          <PackagePlus className="h-4 w-4" />
          Nueva tanda manual
        </button>
        <button
          type="button"
          disabled={unassignedHarvests.length === 0}
          onClick={() => openCreateMode('harvests')}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-stone-800 active:bg-stone-100 disabled:opacity-45"
        >
          <Layers className="h-4 w-4" />
          Desde recolección
        </button>
      </div>

      {/* Formulario nueva tanda */}
      {createMode !== 'none' && (
        <form
          onSubmit={handleCreateBatch}
          className="space-y-3 rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-stone-900">
              {createMode === 'harvests'
                ? 'Agrupar recolecciones en tanda'
                : 'Crear tanda manual'}
            </h3>
            <button
              type="button"
              onClick={() => setCreateMode('none')}
              className="text-xs font-semibold text-stone-500"
            >
              Cancelar
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Código
              </label>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Fecha
              </label>
              <input
                type="date"
                value={newProcessDate}
                onChange={(e) => setNewProcessDate(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              Tipo / estado del café
            </label>
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              {activeTypeNames.slice(0, 5).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewCoffeeType(t)}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    newCoffeeType === t
                      ? 'bg-[#1b4332] text-white'
                      : 'bg-stone-100 text-stone-700'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={newCoffeeType}
              onChange={(e) => setNewCoffeeType(e.target.value)}
              required
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
            />
          </div>

          {createMode === 'manual' ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Kilos iniciales
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={newInitialKilos}
                  onChange={(e) => setNewInitialKilos(e.target.value)}
                  placeholder="Ej. 100"
                  required
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Lote (opcional)
                </label>
                <select
                  value={newLotId}
                  onChange={(e) => setNewLotId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Sin lote</option>
                  {activeLots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-stone-700">
                  Recolecciones a incluir ({selectedHarvestIds.length})
                </span>
                <span className="font-bold text-[#1b4332]">
                  Total: {formatKilos(selectedHarvestsKilos)}
                </span>
              </div>
              <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-2">
                {unassignedHarvests.map((h) => {
                  const checked = selectedHarvestIds.includes(h.id);
                  const wName = workersMap.get(h.worker_id)?.name ?? 'Recolector';
                  return (
                    <label
                      key={h.id}
                      className="flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleHarvestSelection(h.id)}
                          className="h-4 w-4 accent-[#1b4332]"
                        />
                        <span className="truncate font-medium text-stone-800">
                          {wName} · {formatDateShort(h.date)}
                        </span>
                      </span>
                      <span className="shrink-0 font-bold text-[#1b4332]">
                        {formatKilos(h.kilos)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <input
            type="text"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Notas de la tanda (opcional)"
            className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
          />

          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] w-full rounded-xl bg-[#1b4332] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {saving ? 'Creando...' : 'Crear tanda'}
          </button>
        </form>
      )}

      {/* Formulario transformar tanda */}
      {transformSource && (
        <form
          onSubmit={handleTransformSubmit}
          className="space-y-3 rounded-2xl border border-emerald-300 bg-emerald-50/40 p-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-stone-900">
                Pasar tanda {transformSource.code} a siguiente proceso
              </h3>
              <p className="text-xs text-stone-600">
                Disponible en origen:{' '}
                <strong>
                  {formatKilos(transformSource.available_kilos)}
                </strong>{' '}
                de {transformSource.coffee_type}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTransformSource(null)}
              className="text-xs font-semibold text-stone-500"
            >
              Cerrar
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Kilos que entran ({transformSource.coffee_type})
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={transformSource.available_kilos}
                value={trInputKilos}
                onChange={(e) => setTrInputKilos(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Kilos resultantes
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                value={trOutputKilos}
                onChange={(e) => setTrOutputKilos(e.target.value)}
                placeholder="Ej. 22.5"
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold text-[#1b4332]"
              />
            </div>
          </div>

          {trYieldPct !== null && (
            <p className="text-xs font-semibold text-[#1b4332]">
              Rendimiento del proceso: {trYieldPct}%
            </p>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              Nuevo estado / tipo de café
            </label>
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              {activeTypeNames
                .filter((t) => t !== transformSource.coffee_type)
                .slice(0, 5)
                .map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTrType(t)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      trType === t
                        ? 'bg-[#1b4332] text-white'
                        : 'bg-white text-stone-700'
                    }`}
                  >
                    {t}
                  </button>
                ))}
            </div>
            <input
              type="text"
              value={trType}
              onChange={(e) => setTrType(e.target.value)}
              required
              className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Código nueva tanda
              </label>
              <input
                type="text"
                value={trCode}
                onChange={(e) => setTrCode(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Fecha proceso
              </label>
              <input
                type="date"
                value={trDate}
                onChange={(e) => setTrDate(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          <input
            type="text"
            value={trNotes}
            onChange={(e) => setTrNotes(e.target.value)}
            placeholder="Notas del secado / molienda (opcional)"
            className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
          />

          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] w-full rounded-xl bg-[#1b4332] px-4 py-2.5 text-sm font-bold text-white"
          >
            Confirmar transformación
          </button>
        </form>
      )}

      {/* Formulario editar tanda */}
      {editingBatch && (
        <form
          onSubmit={handleEditSubmit}
          className="space-y-3 rounded-2xl border border-stone-300 bg-white p-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-stone-900">
              Editar tanda {editingBatch.code}
            </h3>
            <button
              type="button"
              onClick={() => setEditingBatch(null)}
              className="text-xs font-semibold text-stone-500"
            >
              Cancelar
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Código
              </label>
              <input
                type="text"
                value={edCode}
                onChange={(e) => setEdCode(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Fecha
              </label>
              <input
                type="date"
                value={edDate}
                onChange={(e) => setEdDate(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              Tipo / estado
            </label>
            <input
              type="text"
              value={edType}
              onChange={(e) => setEdType(e.target.value)}
              required
              className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Kilos disponibles
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={edAvailableKilos}
                onChange={(e) => setEdAvailableKilos(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                Lote
              </label>
              <select
                value={edLotId}
                onChange={(e) => setEdLotId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Sin lote</option>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <input
            type="text"
            value={edNotes}
            onChange={(e) => setEdNotes(e.target.value)}
            placeholder="Notas"
            className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />

          <button
            type="submit"
            className="min-h-[46px] w-full rounded-xl bg-[#1b4332] px-4 py-2 text-sm font-bold text-white"
          >
            Guardar cambios
          </button>
        </form>
      )}

      {/* Filtro de tandas */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-stone-900">
          Tandas ({visibleBatches.length})
        </h3>
        <div className="flex rounded-xl bg-stone-200/70 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setShowOnlyAvailable(true)}
            className={`rounded-lg px-2.5 py-1.5 ${
              showOnlyAvailable
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600'
            }`}
          >
            Con saldo
          </button>
          <button
            type="button"
            onClick={() => setShowOnlyAvailable(false)}
            className={`rounded-lg px-2.5 py-1.5 ${
              !showOnlyAvailable
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600'
            }`}
          >
            Todas
          </button>
        </div>
      </div>

      {/* Listado de tandas */}
      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Cargando tandas...
        </div>
      ) : visibleBatches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          No hay tandas en esta vista.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleBatches.map((batch) => {
            const parent = batch.source_batch_id
              ? batchesMap.get(batch.source_batch_id)
              : null;
            const lot = batch.lot_id ? lotsMap.get(batch.lot_id) : null;
            const avail = Number(batch.available_kilos) || 0;
            const initial = Number(batch.initial_kilos) || 0;
            const yieldPct =
              batch.input_kilos && Number(batch.input_kilos) > 0
                ? Math.round((initial / Number(batch.input_kilos)) * 1000) / 10
                : null;
            const timeline = getBatchTimeline(batch.id);
            const hasChain = timeline.length > 1;
            const isHistoryOpen = expandedHistoryId === batch.id;

            return (
              <article
                key={batch.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-extrabold text-stone-900">
                        {batch.code}
                      </span>
                      <span className="rounded-full bg-[#e9f5ee] px-2.5 py-0.5 text-xs font-semibold text-[#1b4332]">
                        {batch.coffee_type}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      {formatDateShort(batch.process_date)}
                      {lot ? ` · ${lot.name}` : ''}
                    </p>
                  </div>

                  <div className="text-right">
                    <p
                      className={`text-lg font-extrabold ${
                        avail > 0 ? 'text-[#1b4332]' : 'text-stone-400'
                      }`}
                    >
                      {formatKilos(avail)}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      Inicial: {formatKilos(initial)}
                    </p>
                  </div>
                </div>

                {(parent || yieldPct !== null) && (
                  <p className="mt-2 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs text-stone-600">
                    {parent ? `Viene de ${parent.code}` : 'Transformación'}
                    {batch.input_kilos
                      ? ` · Entraron ${formatKilos(batch.input_kilos)}`
                      : ''}
                    {yieldPct !== null ? ` · Rendimiento ${yieldPct}%` : ''}
                  </p>
                )}

                {batch.notes && (
                  <p className="mt-1.5 text-xs text-stone-600">{batch.notes}</p>
                )}

                {hasChain && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1 text-[11px]">
                    {timeline.map((node, idx) => {
                      const isCurrent = node.batch.id === batch.id;
                      return (
                        <span
                          key={node.batch.id}
                          className="inline-flex items-center gap-1"
                        >
                          {idx > 0 && (
                            <span className="text-stone-400">→</span>
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              isCurrent
                                ? 'bg-[#1b4332] text-white'
                                : Number(node.batch.available_kilos) > 0
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-stone-100 text-stone-500'
                            }`}
                          >
                            {node.batch.coffee_type}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                )}

                {isHistoryOpen && (
                  <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
                    <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-stone-800">
                      <History className="h-3.5 w-3.5 text-[#1b4332]" />
                      Historial completo de la tanda ({timeline.length}{' '}
                      {timeline.length === 1 ? 'etapa' : 'etapas'})
                    </p>
                    <ol className="space-y-2.5 border-l-2 border-emerald-200 pl-3">
                      {timeline.map((node, idx) => {
                        const stepBatch = node.batch;
                        const isCurrent = stepBatch.id === batch.id;
                        const stepAvail = Number(stepBatch.available_kilos) || 0;
                        const stepInit = Number(stepBatch.initial_kilos) || 0;
                        return (
                          <li key={stepBatch.id} className="relative text-xs">
                            <span
                              className={`absolute -left-[17px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white ${
                                isCurrent
                                  ? 'bg-[#1b4332]'
                                  : stepAvail > 0
                                    ? 'bg-emerald-500'
                                    : 'bg-stone-300'
                              }`}
                            />
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-bold text-stone-900">
                                  {idx + 1}. {stepBatch.coffee_type}{' '}
                                  <span className="font-medium text-stone-500">
                                    ({stepBatch.code})
                                  </span>
                                  {isCurrent && (
                                    <span className="ml-1.5 rounded-md bg-[#1b4332] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                      Viendo esta
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-stone-500">
                                  {formatDateShort(stepBatch.process_date)}
                                  {stepBatch.input_kilos
                                    ? ` · Entraron ${formatKilos(stepBatch.input_kilos)} → Salieron ${formatKilos(stepInit)}`
                                    : ` · Inicial: ${formatKilos(stepInit)}`}
                                  {node.yieldPct !== null
                                    ? ` (${node.yieldPct}%)`
                                    : ''}
                                </p>
                                {stepBatch.notes && (
                                  <p className="mt-0.5 text-[11px] italic text-stone-500">
                                    {stepBatch.notes}
                                  </p>
                                )}
                              </div>
                              <span
                                className={`shrink-0 font-bold ${
                                  stepAvail > 0
                                    ? 'text-[#1b4332]'
                                    : 'text-stone-400'
                                }`}
                              >
                                {formatKilos(stepAvail)} disp.
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {avail > 0 && (
                    <button
                      type="button"
                      onClick={() => openTransform(batch)}
                      className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1b4332] px-3 py-1.5 text-xs font-bold text-white active:bg-[#143326]"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      Pasar a proceso
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedHistoryId(isHistoryOpen ? null : batch.id)
                    }
                    className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
                  >
                    <History className="h-3.5 w-3.5" />
                    Historial{hasChain ? ` (${timeline.length})` : ''}
                    {isHistoryOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditBatch(batch)}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-800 active:bg-stone-100"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setPendingConfirm({ kind: 'delete_batch', batch })
                    }
                    aria-label={`Eliminar tanda ${batch.code}`}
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
        confirmLabel={confirmCopy.danger ? 'Sí, eliminar' : 'Confirmar'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
