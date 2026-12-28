import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Edit3,
  History,
  Layers,
  Package,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  getAllowedNextPhases,
  getCoffeePhaseInfo,
  validatePhaseTransition,
} from '../lib/coffeePhases';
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
import { BottomSheet } from './ui/BottomSheet';
import { Fab } from './ui/Fab';
import { EmptyState, ListSkeleton } from './ui/ListStates';
import { SegmentedControl } from './ui/SegmentedControl';
import { Toast } from './ui/Toast';

interface CoffeeBatchesSectionProps {
  batches: CoffeeBatch[];
  coffeeTypes: CoffeeType[];
  lots: Lot[];
  workers: Worker[];
  unassignedHarvests: Harvest[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

interface TandaFamily {
  root: CoffeeBatch;
  lotName: string | null;
  totalAvailable: number;
  allBatches: CoffeeBatch[];
  activeBatches: CoffeeBatch[];
  emptyBatches: CoffeeBatch[];
  phaseFlow: Array<{
    key: string;
    label: string;
    phaseNumber: number | null;
    rank: number;
    available: number;
  }>;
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

  const [showOnlyAvailable, setShowOnlyAvailable] = useState<'avail' | 'all'>(
    'avail'
  );
  const [expandedEmptyFamilies, setExpandedEmptyFamilies] = useState<
    Record<string, boolean>
  >({});
  const [showTypeManager, setShowTypeManager] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');

  // Detail sheet
  const [detailBatchId, setDetailBatchId] = useState<string | null>(null);

  // Crear nueva tanda (manual o desde recolecciones)
  const [createMode, setCreateMode] = useState<'none' | 'harvests' | 'manual'>(
    'none'
  );
  const [newCode, setNewCode] = useState(() => suggestBatchCode('T'));
  const [newCoffeeType, setNewCoffeeType] = useState('Cereza');
  const [showNewCustomType, setShowNewCustomType] = useState(false);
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
  const [trType, setTrType] = useState('Despulpado / Lavado');
  const [showTrCustomType, setShowTrCustomType] = useState(false);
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

  const detailBatch = detailBatchId
    ? (batchesMap.get(detailBatchId) ?? null)
    : null;

  const findRootBatch = useMemo(() => {
    return (batch: CoffeeBatch): CoffeeBatch => {
      let current = batch;
      const visited = new Set<string>([current.id]);
      while (current.source_batch_id) {
        const parent = batchesMap.get(current.source_batch_id);
        if (!parent || visited.has(parent.id)) break;
        visited.add(parent.id);
        current = parent;
      }
      return current;
    };
  }, [batchesMap]);

  const sortBatchesByPhase = useMemo(() => {
    return (list: CoffeeBatch[]) =>
      [...list].sort((a, b) => {
        const pa = getCoffeePhaseInfo(a.coffee_type, coffeeTypes);
        const pb = getCoffeePhaseInfo(b.coffee_type, coffeeTypes);
        return (
          pa.rank - pb.rank ||
          a.process_date.localeCompare(b.process_date) ||
          a.created_at.localeCompare(b.created_at)
        );
      });
  }, [coffeeTypes]);

  // Group batches into Tanda families ordered by latest activity and internal phase order.
  const tandaFamilies = useMemo<TandaFamily[]>(() => {
    const groups = new Map<string, { root: CoffeeBatch; items: CoffeeBatch[] }>();

    for (const batch of batches) {
      const root = findRootBatch(batch);
      const existing = groups.get(root.id);
      if (existing) {
        existing.items.push(batch);
      } else {
        groups.set(root.id, { root, items: [batch] });
      }
    }

    const families: TandaFamily[] = [];
    for (const { root, items } of groups.values()) {
      const sorted = sortBatchesByPhase(items);
      const activeBatches = sorted.filter(
        (b) => Number(b.available_kilos) > 0
      );
      const emptyBatches = sorted.filter(
        (b) => Number(b.available_kilos) <= 0
      );
      const totalAvailable = sorted.reduce(
        (acc, b) => acc + (Number(b.available_kilos) || 0),
        0
      );

      // Compact unique phase flow summary for the card header
      const flowMap = new Map<
        string,
        {
          key: string;
          label: string;
          phaseNumber: number | null;
          rank: number;
          available: number;
        }
      >();
      for (const b of sorted) {
        const info = getCoffeePhaseInfo(b.coffee_type, coffeeTypes);
        const key = `${info.rank}-${b.coffee_type.trim().toLowerCase()}`;
        const prev = flowMap.get(key);
        if (prev) {
          prev.available += Number(b.available_kilos) || 0;
        } else {
          flowMap.set(key, {
            key,
            label: b.coffee_type,
            phaseNumber: info.phaseNumber,
            rank: info.rank,
            available: Number(b.available_kilos) || 0,
          });
        }
      }

      const phaseFlow = Array.from(flowMap.values()).sort(
        (a, b) => a.rank - b.rank || a.label.localeCompare(b.label, 'es')
      );

      families.push({
        root,
        lotName: root.lot_id ? (lotsMap.get(root.lot_id)?.name ?? null) : null,
        totalAvailable,
        allBatches: sorted,
        activeBatches,
        emptyBatches,
        phaseFlow,
      });
    }

    // Most recently updated/started family first
    return families.sort((a, b) => {
      const latestA = a.allBatches.reduce(
        (max, item) => (item.process_date > max ? item.process_date : max),
        a.root.process_date
      );
      const latestB = b.allBatches.reduce(
        (max, item) => (item.process_date > max ? item.process_date : max),
        b.root.process_date
      );
      return (
        latestB.localeCompare(latestA) ||
        b.root.created_at.localeCompare(a.root.created_at)
      );
    });
  }, [batches, findRootBatch, sortBatchesByPhase, coffeeTypes, lotsMap]);

  const visibleFamilies = useMemo(() => {
    if (showOnlyAvailable === 'all') return tandaFamilies;
    return tandaFamilies.filter((f) => f.totalAvailable > 0);
  }, [tandaFamilies, showOnlyAvailable]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, CoffeeBatch[]>();
    for (const b of batches) {
      if (!b.source_batch_id) continue;
      const list = map.get(b.source_batch_id) ?? [];
      list.push(b);
      map.set(b.source_batch_id, list);
    }
    for (const [key, list] of map.entries()) {
      map.set(key, sortBatchesByPhase(list));
    }
    return map;
  }, [batches, sortBatchesByPhase]);

  const getBatchTimeline = useMemo(() => {
    return (batchId: string) => {
      const start = batchesMap.get(batchId);
      if (!start) return [];

      const root = findRootBatch(start);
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
  }, [batchesMap, findRootBatch, childrenByParent]);

  const activeTypeNames = useMemo(() => {
    const list = coffeeTypes.filter((t) => t.active).map((t) => t.name);
    const base =
      list.length > 0
        ? list
        : [
            'Cereza',
            'Despulpado / Lavado',
            'Pergamino Seco',
            'Trillado / Excelso',
            'Tostado',
            'Molido',
          ];
    return [...base].sort((a, b) => {
      const pa = getCoffeePhaseInfo(a, coffeeTypes);
      const pb = getCoffeePhaseInfo(b, coffeeTypes);
      return pa.rank - pb.rank || a.localeCompare(b, 'es');
    });
  }, [coffeeTypes]);

  const generalInventory = useMemo(() => {
    const byType = new Map<string, number>();
    let total = 0;

    for (const batch of batches) {
      const avail = Number(batch.available_kilos) || 0;
      if (avail <= 0) continue;
      total += avail;
      byType.set(batch.coffee_type, (byType.get(batch.coffee_type) ?? 0) + avail);
    }

    const breakdown = Array.from(byType.entries()).sort((a, b) => {
      const pa = getCoffeePhaseInfo(a[0], coffeeTypes);
      const pb = getCoffeePhaseInfo(b[0], coffeeTypes);
      return pa.rank - pb.rank || b[1] - a[1];
    });
    return { total, breakdown };
  }, [batches, coffeeTypes]);

  const unassignedKilos = useMemo(
    () => unassignedHarvests.reduce((acc, h) => acc + Number(h.kilos || 0), 0),
    [unassignedHarvests]
  );

  const openCreateMode = (mode: 'harvests' | 'manual') => {
    setError(null);
    setFeedback(null);
    setCreateMode(mode);
    setNewCode(suggestBatchCode('T'));
    setNewCoffeeType(activeTypeNames[0] ?? 'Cereza');
    setShowNewCustomType(false);
    setNewLotId('');
    setNewProcessDate(getBogotaToday());
    setNewInitialKilos('');
    setNewNotes('');
    if (mode === 'harvests') {
      setSelectedHarvestIds(unassignedHarvests.map((h) => h.id));
    }
  };

  const switchCreateMode = (mode: 'manual' | 'harvests') => {
    setError(null);
    setCreateMode(mode);
    if (mode === 'harvests' && selectedHarvestIds.length === 0) {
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
        setError('Selecciona al menos una entrega.');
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
      setError('Ingresa una cantidad inicial válida (0 o mayor).');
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
    setFeedback(`Tanda ${code} creada (${formatKilos(kilos)}).`);
    await onRefresh();
  };

  const allowedNextPhasesForSource = useMemo(() => {
    if (!transformSource) return [];
    return getAllowedNextPhases(transformSource.coffee_type, coffeeTypes);
  }, [transformSource, coffeeTypes]);

  const detailAllowedNextPhases = useMemo(() => {
    if (!detailBatch) return [];
    return getAllowedNextPhases(detailBatch.coffee_type, coffeeTypes);
  }, [detailBatch, coffeeTypes]);

  const openTransform = (batch: CoffeeBatch) => {
    const nextPhases = getAllowedNextPhases(batch.coffee_type, coffeeTypes);
    if (nextPhases.length === 0) {
      setError(
        `«${batch.coffee_type}» ya es la última fase configurada. Si necesitas otra fase posterior, agrégala en Tipos.`
      );
      return;
    }

    const root = findRootBatch(batch);
    const nextType = nextPhases[0];
    const nextInfo = getCoffeePhaseInfo(nextType, coffeeTypes);
    const phaseSuffix = nextInfo.phaseNumber
      ? `F${nextInfo.phaseNumber}`
      : 'P';

    setDetailBatchId(null);
    setError(null);
    setFeedback(null);
    setEditingBatch(null);
    setTransformSource(batch);
    setTrCode(`${root.code}-${phaseSuffix}`);
    setTrType(nextType);
    setShowTrCustomType(false);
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
      setError('Los kilos que entran deben ser mayores a 0.');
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
      setError('Código y nueva fase son obligatorios.');
      return;
    }

    const phaseCheck = validatePhaseTransition(
      transformSource.coffee_type,
      trType,
      coffeeTypes
    );
    if (!phaseCheck.ok) {
      setError(phaseCheck.message);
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
    setDetailBatchId(null);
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
      setError('Código y tipo son obligatorios.');
      return;
    }

    // Also guard manual edits from regressing behind parent batch's phase.
    if (editingBatch.source_batch_id) {
      const parent = batchesMap.get(editingBatch.source_batch_id);
      if (parent) {
        const phaseCheck = validatePhaseTransition(
          parent.coffee_type,
          edType,
          coffeeTypes
        );
        if (!phaseCheck.ok) {
          setError(phaseCheck.message);
          return;
        }
      }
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
          `Listo: ${pendingConfirm.newCode} (${formatKilos(pendingConfirm.outputKilos)} ${pendingConfirm.newType})`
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
        setDetailBatchId(null);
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
        title: 'Confirmar avance de fase',
        message: `¿Descontar ${formatKilos(pendingConfirm.inputKilos)} de ${pendingConfirm.source.code} (${pendingConfirm.source.coffee_type}) y registrar ${pendingConfirm.newCode} con ${formatKilos(pendingConfirm.outputKilos)} de ${pendingConfirm.newType}?`,
        danger: false,
      };
    }
    if (pendingConfirm.kind === 'update_batch') {
      return {
        title: 'Guardar cambios',
        message: `¿Confirmas guardar los cambios de ${pendingConfirm.code} (${formatKilos(pendingConfirm.availableKilos)} disponibles)?`,
        danger: false,
      };
    }
    return {
      title: 'Eliminar tanda',
      message: `¿Eliminar la tanda ${pendingConfirm.batch.code}? Si proviene de otra tanda, los kilos volverán a la fase anterior.`,
      danger: true,
    };
  })();

  const detailTimeline = detailBatch ? getBatchTimeline(detailBatch.id) : [];
  const detailLot = detailBatch?.lot_id ? lotsMap.get(detailBatch.lot_id) : null;
  const detailAvail = detailBatch ? Number(detailBatch.available_kilos) || 0 : 0;
  const detailInitial = detailBatch ? Number(detailBatch.initial_kilos) || 0 : 0;
  const detailPhase = detailBatch
    ? getCoffeePhaseInfo(detailBatch.coffee_type, coffeeTypes)
    : null;
  const detailCanAdvance =
    detailAvail > 0 && detailAllowedNextPhases.length > 0;

  const anySheetOpen =
    createMode !== 'none' || transformSource !== null || editingBatch !== null;

  return (
    <div className="space-y-4">
      {/* General Inventory Summary */}
      <section className="rounded-[22px] bg-white p-4 shadow-[0_1px_3px_rgba(17,24,20,0.04)]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-[#5a655e]">
              Disponible en inventario
            </p>
            <p className="tabular-nums mt-1 text-[30px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
              {formatKilos(generalInventory.total)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowTypeManager(true)}
            className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#f4f5f3] px-3 text-xs font-semibold text-[#434e47] transition active:bg-[#e6e9e4]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Fases
          </button>
        </div>

        {generalInventory.breakdown.length > 0 ? (
          <div className="no-scrollbar -mx-1 mt-3.5 flex gap-1.5 overflow-x-auto px-1">
            {generalInventory.breakdown.map(([type, kilos]) => {
              const info = getCoffeePhaseInfo(type, coffeeTypes);
              return (
                <span
                  key={type}
                  className="shrink-0 rounded-full bg-[#e6efe9] px-3 py-1 text-xs text-[#173c2d]"
                >
                  {info.phaseNumber ? `F${info.phaseNumber} · ` : ''}
                  {type}{' '}
                  <strong className="tabular-nums font-bold">
                    {formatKilos(kilos)}
                  </strong>
                </span>
              );
            })}
          </div>
        ) : (
          <p className="mt-2.5 text-xs text-[#7c8780]">
            Aún no hay kilos disponibles en tandas activas.
          </p>
        )}
      </section>

      {/* Unassigned harvests alert row */}
      {unassignedHarvests.length > 0 && (
        <button
          type="button"
          onClick={() => openCreateMode('harvests')}
          className="flex w-full items-center gap-3 rounded-[20px] bg-amber-50 p-3.5 text-left ring-1 ring-amber-200/70 transition active:bg-amber-100/70"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <Layers className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="tabular-nums text-[14px] font-bold text-amber-950">
              {formatKilos(unassignedKilos)} sin agrupar
            </p>
            <p className="text-xs text-amber-800">
              {unassignedHarvests.length}{' '}
              {unassignedHarvests.length === 1
                ? 'entrega pendiente'
                : 'entregas pendientes'}{' '}
              · Toca para crear tanda
            </p>
          </div>
          <ChevronRight className="h-4.5 w-4.5 shrink-0 text-amber-700" />
        </button>
      )}

      {/* Filter row */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold tracking-wide text-[#5a655e] uppercase">
          Tandas ({visibleFamilies.length})
        </h2>
        <div className="w-40">
          <SegmentedControl
            size="sm"
            options={[
              { value: 'avail', label: 'Con saldo' },
              { value: 'all', label: 'Todas' },
            ]}
            value={showOnlyAvailable}
            onChange={setShowOnlyAvailable}
          />
        </div>
      </div>

      {/* Grouped by Tanda family -> Phases */}
      {loading ? (
        <ListSkeleton rows={4} />
      ) : visibleFamilies.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No hay tandas aquí"
          description="Crea una tanda manual o agrupa recolecciones pendientes."
        />
      ) : (
        <div className="space-y-3.5">
          {visibleFamilies.map((family) => {
            const showEmpty =
              showOnlyAvailable === 'all' ||
              Boolean(expandedEmptyFamilies[family.root.id]);
            const rowsToRender = showEmpty
              ? family.allBatches
              : family.activeBatches;
            const hasHiddenEmpty =
              showOnlyAvailable === 'avail' && family.emptyBatches.length > 0;

            return (
              <section
                key={family.root.id}
                className="overflow-hidden rounded-[22px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)]"
              >
                {/* Tanda family header */}
                <div className="border-b border-[#f0f2ef] px-4 pt-3.5 pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-extrabold tracking-[-0.01em] text-[#111814]">
                        Tanda {family.root.code}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[#69746d]">
                        Inicio {formatDateShort(family.root.process_date)}
                        {family.lotName ? ` · ${family.lotName}` : ''}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p
                        className={`tabular-nums text-[15px] font-extrabold ${
                          family.totalAvailable > 0
                            ? 'text-[#173c2d]'
                            : 'text-[#9aa39d]'
                        }`}
                      >
                        {family.totalAvailable > 0
                          ? formatKilos(family.totalAvailable)
                          : 'Agotada'}
                      </p>
                      <p className="text-[11px] text-[#7c8780]">
                        {family.allBatches.length}{' '}
                        {family.allBatches.length === 1 ? 'registro' : 'fases'}
                      </p>
                    </div>
                  </div>

                  {/* Phase progression strip */}
                  {family.phaseFlow.length > 1 && (
                    <div className="no-scrollbar mt-2.5 flex items-center gap-1 overflow-x-auto pb-0.5 text-[11px]">
                      {family.phaseFlow.map((step, idx) => (
                        <span
                          key={step.key}
                          className="inline-flex shrink-0 items-center gap-1"
                        >
                          {idx > 0 && (
                            <span className="text-[#c0c7c2]">→</span>
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              step.available > 0
                                ? 'bg-[#e6efe9] text-[#173c2d]'
                                : 'bg-[#f1f3f0] text-[#8d9791]'
                            }`}
                          >
                            {step.phaseNumber ? `F${step.phaseNumber} ` : ''}
                            {step.label}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Phase rows inside this Tanda */}
                <div className="divide-y divide-[#f0f2ef]">
                  {rowsToRender.map((batch) => {
                    const info = getCoffeePhaseInfo(
                      batch.coffee_type,
                      coffeeTypes
                    );
                    const avail = Number(batch.available_kilos) || 0;
                    const initial = Number(batch.initial_kilos) || 0;
                    const badgeText = info.phaseNumber
                      ? `F${info.phaseNumber}`
                      : '•';

                    return (
                      <button
                        key={batch.id}
                        type="button"
                        onClick={() => setDetailBatchId(batch.id)}
                        className="flex min-h-[62px] w-full items-center gap-3 px-4 py-2.5 text-left transition active:bg-[#f6f7f5]"
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${
                            avail > 0
                              ? 'bg-[#e6efe9] text-[#173c2d]'
                              : 'bg-[#f1f3f0] text-[#8d9791]'
                          }`}
                        >
                          {badgeText}
                        </span>

                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate text-[14px] font-semibold ${
                              avail > 0 ? 'text-[#111814]' : 'text-[#7c8780]'
                            }`}
                          >
                            {info.phaseNumber ? `${info.phaseLabel} · ` : ''}
                            {batch.coffee_type}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#7c8780]">
                            {batch.code} · {formatDateShort(batch.process_date)}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p
                            className={`tabular-nums text-[14px] font-bold ${
                              avail > 0 ? 'text-[#111814]' : 'text-[#9aa39d]'
                            }`}
                          >
                            {avail > 0 ? formatKilos(avail) : '0 kg'}
                          </p>
                          <p className="tabular-nums text-[11px] text-[#8d9791]">
                            de {formatKilos(initial)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {hasHiddenEmpty && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedEmptyFamilies((prev) => ({
                        ...prev,
                        [family.root.id]: !prev[family.root.id],
                      }))
                    }
                    className="flex min-h-[40px] w-full items-center justify-center gap-1 border-t border-[#f0f2ef] bg-[#fafbfa] text-xs font-semibold text-[#5a655e] active:bg-[#f0f2ef]"
                  >
                    {expandedEmptyFamilies[family.root.id] ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        Ocultar fases ya procesadas
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        Ver {family.emptyBatches.length}{' '}
                        {family.emptyBatches.length === 1
                          ? 'fase anterior'
                          : 'fases anteriores'}
                      </>
                    )}
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}

      <Fab label="Nueva tanda" onClick={() => openCreateMode('manual')} />

      {/* Batch Detail & Timeline Bottom Sheet */}
      <BottomSheet
        open={detailBatch !== null}
        onClose={() => setDetailBatchId(null)}
        title={
          detailBatch
            ? `${detailPhase?.phaseNumber ? `${detailPhase.phaseLabel} · ` : ''}${detailBatch.coffee_type}`
            : 'Tanda'
        }
        subtitle={
          detailBatch
            ? `${detailBatch.code} · ${formatDateShort(detailBatch.process_date)}`
            : ''
        }
        fullHeight
        footer={
          detailBatch && (
            <div className="flex gap-2">
              {detailCanAdvance && (
                <button
                  type="button"
                  onClick={() => openTransform(detailBatch)}
                  className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-[14px] bg-[#173c2d] px-4 text-sm font-semibold text-white active:bg-[#102c21]"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  Pasar a proceso
                </button>
              )}
              <button
                type="button"
                onClick={() => openEditBatch(detailBatch)}
                aria-label="Editar tanda"
                className={`flex min-h-[50px] items-center justify-center gap-1.5 rounded-[14px] bg-[#eceee9] px-4 text-sm font-semibold text-[#111814] active:bg-[#dfe2dc] ${
                  detailCanAdvance ? '' : 'flex-1'
                }`}
              >
                <Edit3 className="h-4 w-4" />
                {detailCanAdvance ? '' : 'Editar'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setPendingConfirm({ kind: 'delete_batch', batch: detailBatch })
                }
                aria-label="Eliminar tanda"
                className="flex min-h-[50px] w-[52px] items-center justify-center rounded-[14px] bg-rose-50 text-[#be123c] active:bg-rose-100"
              >
                <Trash2 className="h-4.5 w-4.5" />
              </button>
            </div>
          )
        }
      >
        {detailBatch && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#f4f5f3] p-4 text-center">
              <p className="text-xs font-medium text-[#5a655e]">
                Disponible en esta fase
              </p>
              <p className="tabular-nums mt-1 text-[34px] font-extrabold leading-none tracking-[-0.03em] text-[#111814]">
                {formatKilos(detailAvail)}
              </p>
              <p className="tabular-nums mt-1.5 text-xs text-[#69746d]">
                Inicial: {formatKilos(detailInitial)}
                {detailLot ? ` · ${detailLot.name}` : ''}
              </p>
            </div>

            {detailAvail > 0 && !detailCanAdvance && (
              <div className="rounded-2xl bg-[#f1f6f3] px-4 py-3 text-xs font-medium text-[#173c2d]">
                Esta es la última fase del proceso. Ya está lista para venta.
              </div>
            )}

            {detailBatch.notes && (
              <div className="rounded-2xl bg-[#f8f9f7] px-4 py-3 text-sm text-[#434e47]">
                <p className="text-[11px] font-semibold text-[#7c8780] uppercase">
                  Notas
                </p>
                <p className="mt-1">{detailBatch.notes}</p>
              </div>
            )}

            {/* Complete stage timeline */}
            <div>
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#5a655e] uppercase">
                <History className="h-3.5 w-3.5" />
                Historial de la tanda ({detailTimeline.length}{' '}
                {detailTimeline.length === 1 ? 'fase' : 'fases'})
              </p>
              <ol className="space-y-3 border-l-2 border-[#d4e3da] pl-4">
                {detailTimeline.map((node) => {
                  const sb = node.batch;
                  const sbInfo = getCoffeePhaseInfo(sb.coffee_type, coffeeTypes);
                  const isCurrent = sb.id === detailBatch.id;
                  const sbAvail = Number(sb.available_kilos) || 0;
                  const sbInit = Number(sb.initial_kilos) || 0;
                  return (
                    <li key={sb.id} className="relative">
                      <span
                        className={`absolute -left-[22px] top-1 h-3 w-3 rounded-full border-2 border-white ${
                          isCurrent
                            ? 'bg-[#173c2d]'
                            : sbAvail > 0
                              ? 'bg-[#45946d]'
                              : 'bg-[#cbd1cd]'
                        }`}
                      />
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#111814]">
                            {sbInfo.phaseNumber ? `${sbInfo.phaseLabel} · ` : ''}
                            {sb.coffee_type}{' '}
                            <span className="font-normal text-[#7c8780]">
                              {sb.code}
                            </span>
                            {isCurrent && (
                              <span className="ml-1.5 rounded-full bg-[#e6efe9] px-2 py-0.5 text-[10px] font-semibold text-[#173c2d]">
                                Actual
                              </span>
                            )}
                          </p>
                          <p className="tabular-nums mt-0.5 text-xs text-[#69746d]">
                            {formatDateShort(sb.process_date)}
                            {sb.input_kilos
                              ? ` · Entraron ${formatKilos(sb.input_kilos)} → ${formatKilos(sbInit)}`
                              : ` · Inicial ${formatKilos(sbInit)}`}
                            {node.yieldPct !== null
                              ? ` (${node.yieldPct}%)`
                              : ''}
                          </p>
                          {sb.notes && (
                            <p className="mt-0.5 text-xs italic text-[#7c8780]">
                              {sb.notes}
                            </p>
                          )}
                        </div>
                        <span
                          className={`tabular-nums shrink-0 text-xs font-bold ${
                            sbAvail > 0 ? 'text-[#173c2d]' : 'text-[#9aa39d]'
                          }`}
                        >
                          {formatKilos(sbAvail)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Coffee Types Manager Bottom Sheet */}
      <BottomSheet
        open={showTypeManager}
        onClose={() => setShowTypeManager(false)}
        title="Fases y tipos de café"
        subtitle="Orden: Cereza → Lavado → Pergamino → Trillado → Tostado → Molido"
      >
        <div className="space-y-4">
          <form onSubmit={handleAddType} className="flex gap-2">
            <input
              type="text"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="Ej. Pasilla, Seco al sol..."
              className="field-base flex-1 text-sm"
            />
            <button
              type="submit"
              className="min-h-[48px] shrink-0 rounded-[14px] bg-[#173c2d] px-4 text-sm font-semibold text-white"
            >
              Agregar
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {coffeeTypes.map((t) => {
              const info = getCoffeePhaseInfo(t.name, coffeeTypes);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleToggleType(t)}
                  className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition ${
                    t.active
                      ? 'bg-[#e6efe9] text-[#173c2d]'
                      : 'bg-[#f1f3f0] text-[#8d9791] line-through'
                  }`}
                >
                  {info.phaseNumber ? `F${info.phaseNumber} · ` : ''}
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      {/* Create Batch Bottom Sheet */}
      <BottomSheet
        open={createMode !== 'none'}
        onClose={() => {
          setCreateMode('none');
          setError(null);
        }}
        title="Nueva tanda"
        fullHeight
        footer={
          <button
            type="submit"
            form="create-batch-form"
            disabled={saving}
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21] disabled:opacity-50"
          >
            {saving ? 'Creando...' : 'Crear tanda'}
          </button>
        }
      >
        <form
          id="create-batch-form"
          onSubmit={handleCreateBatch}
          className="space-y-4"
        >
          {unassignedHarvests.length > 0 && (
            <SegmentedControl
              size="sm"
              options={[
                { value: 'manual', label: 'Manual' },
                {
                  value: 'harvests',
                  label: `Desde entregas (${unassignedHarvests.length})`,
                },
              ]}
              value={createMode === 'harvests' ? 'harvests' : 'manual'}
              onChange={(val) =>
                switchCreateMode(val as 'manual' | 'harvests')
              }
            />
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Código</label>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                required
                className="field-base text-sm font-semibold"
              />
            </div>

            <div>
              <label className="field-label">Fecha</label>
              <input
                type="date"
                value={newProcessDate}
                onChange={(e) => setNewProcessDate(e.target.value)}
                required
                className="field-base text-sm"
              />
            </div>
          </div>

          <div>
            <label className="field-label">Fase inicial del café</label>
            <div className="flex flex-wrap gap-1.5">
              {activeTypeNames.slice(0, 6).map((t) => {
                const info = getCoffeePhaseInfo(t, coffeeTypes);
                const selected = !showNewCustomType && newCoffeeType === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setShowNewCustomType(false);
                      setNewCoffeeType(t);
                    }}
                    className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition ${
                      selected
                        ? 'bg-[#173c2d] text-white'
                        : 'bg-[#f1f3f0] text-[#434e47]'
                    }`}
                  >
                    {info.phaseNumber ? `F${info.phaseNumber} · ` : ''}
                    {t}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setShowNewCustomType((v) => !v)}
                className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition ${
                  showNewCustomType
                    ? 'bg-[#173c2d] text-white'
                    : 'bg-[#f1f3f0] text-[#434e47]'
                }`}
              >
                Otro
              </button>
            </div>
            {showNewCustomType && (
              <input
                type="text"
                value={newCoffeeType}
                onChange={(e) => setNewCoffeeType(e.target.value)}
                placeholder="Escribe la fase o tipo"
                required
                className="field-base mt-2.5 text-sm"
              />
            )}
          </div>

          {createMode === 'manual' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="field-label">Kilos iniciales</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={newInitialKilos}
                  onChange={(e) => setNewInitialKilos(e.target.value)}
                  placeholder="0.0"
                  required
                  className="field-base tabular-nums font-bold"
                />
              </div>

              <div>
                <label className="field-label">Lote (opcional)</label>
                <select
                  value={newLotId}
                  onChange={(e) => setNewLotId(e.target.value)}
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
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#4f5a53]">
                  Entregas seleccionadas ({selectedHarvestIds.length})
                </span>
                <span className="tabular-nums font-bold text-[#173c2d]">
                  {formatKilos(selectedHarvestsKilos)}
                </span>
              </div>
              <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-2xl bg-[#f4f5f3] p-2">
                {unassignedHarvests.map((h) => {
                  const checked = selectedHarvestIds.includes(h.id);
                  const wName = workersMap.get(h.worker_id)?.name ?? 'Ayudante';
                  return (
                    <label
                      key={h.id}
                      className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleHarvestSelection(h.id)}
                          className="h-4.5 w-4.5 shrink-0 accent-[#173c2d]"
                        />
                        <span className="truncate font-medium text-[#111814]">
                          {wName} · {formatDateShort(h.date)}
                        </span>
                      </span>
                      <span className="tabular-nums shrink-0 font-bold text-[#173c2d]">
                        {formatKilos(h.kilos)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="field-label">Notas (opcional)</label>
            <input
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Observación de la tanda"
              className="field-base text-sm"
            />
          </div>
        </form>
      </BottomSheet>

      {/* Transform Batch Bottom Sheet — strictly forward-only phases */}
      <BottomSheet
        open={transformSource !== null}
        onClose={() => {
          setTransformSource(null);
          setError(null);
        }}
        title={
          transformSource
            ? `Avanzar fase · ${transformSource.code}`
            : 'Avanzar fase'
        }
        subtitle={
          transformSource
            ? `Desde ${transformSource.coffee_type} (${formatKilos(transformSource.available_kilos)} disp.)`
            : ''
        }
        fullHeight
        footer={
          <button
            type="submit"
            form="transform-batch-form"
            disabled={saving}
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21] disabled:opacity-50"
          >
            Pasar a siguiente fase
          </button>
        }
      >
        {transformSource && (
          <form
            id="transform-batch-form"
            onSubmit={handleTransformSubmit}
            className="space-y-4"
          >
            {error && (
              <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="field-label">
                  Entran ({transformSource.coffee_type})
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
                  className="field-base tabular-nums text-lg font-bold"
                />
              </div>

              <div>
                <label className="field-label">Kilos resultantes</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={trOutputKilos}
                  onChange={(e) => setTrOutputKilos(e.target.value)}
                  placeholder="0.0"
                  required
                  className="field-base tabular-nums text-lg font-bold text-[#173c2d]"
                />
              </div>
            </div>

            {trYieldPct !== null && (
              <div className="flex items-center justify-between rounded-2xl bg-[#f1f6f3] px-4 py-2.5 text-xs">
                <span className="font-medium text-[#4f5a53]">Rendimiento</span>
                <span className="tabular-nums text-sm font-extrabold text-[#173c2d]">
                  {trYieldPct}%
                </span>
              </div>
            )}

            <div>
              <label className="field-label">
                Siguiente fase (no se permite retroceder)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {allowedNextPhasesForSource.map((t) => {
                  const info = getCoffeePhaseInfo(t, coffeeTypes);
                  const selected = !showTrCustomType && trType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setShowTrCustomType(false);
                        setTrType(t);
                        setError(null);
                      }}
                      className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition ${
                        selected
                          ? 'bg-[#173c2d] text-white'
                          : 'bg-[#f1f3f0] text-[#434e47]'
                      }`}
                    >
                      {info.phaseNumber ? `F${info.phaseNumber} · ` : ''}
                      {t}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setShowTrCustomType((v) => !v)}
                  className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition ${
                    showTrCustomType
                      ? 'bg-[#173c2d] text-white'
                      : 'bg-[#f1f3f0] text-[#434e47]'
                  }`}
                >
                  Otro
                </button>
              </div>
              {showTrCustomType && (
                <input
                  type="text"
                  value={trType}
                  onChange={(e) => setTrType(e.target.value)}
                  placeholder="Escribe la fase posterior"
                  required
                  className="field-base mt-2.5 text-sm"
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="field-label">Código nueva fase</label>
                <input
                  type="text"
                  value={trCode}
                  onChange={(e) => setTrCode(e.target.value)}
                  required
                  className="field-base text-sm font-semibold"
                />
              </div>
              <div>
                <label className="field-label">Fecha proceso</label>
                <input
                  type="date"
                  value={trDate}
                  onChange={(e) => setTrDate(e.target.value)}
                  required
                  className="field-base text-sm"
                />
              </div>
            </div>

            <div>
              <label className="field-label">Notas (opcional)</label>
              <input
                type="text"
                value={trNotes}
                onChange={(e) => setTrNotes(e.target.value)}
                placeholder="Detalle del lavado, secado o molienda"
                className="field-base text-sm"
              />
            </div>
          </form>
        )}
      </BottomSheet>

      {/* Edit Batch Bottom Sheet */}
      <BottomSheet
        open={editingBatch !== null}
        onClose={() => {
          setEditingBatch(null);
          setError(null);
        }}
        title={editingBatch ? `Editar ${editingBatch.code}` : 'Editar tanda'}
        footer={
          <button
            type="submit"
            form="edit-batch-form"
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21]"
          >
            Guardar cambios
          </button>
        }
      >
        <form
          id="edit-batch-form"
          onSubmit={handleEditSubmit}
          className="space-y-4"
        >
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Código</label>
              <input
                type="text"
                value={edCode}
                onChange={(e) => setEdCode(e.target.value)}
                required
                className="field-base text-sm font-semibold"
              />
            </div>
            <div>
              <label className="field-label">Fecha</label>
              <input
                type="date"
                value={edDate}
                onChange={(e) => setEdDate(e.target.value)}
                required
                className="field-base text-sm"
              />
            </div>
          </div>

          <div>
            <label className="field-label">Tipo / fase de café</label>
            <input
              type="text"
              value={edType}
              onChange={(e) => setEdType(e.target.value)}
              required
              className="field-base text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Kilos disponibles</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={edAvailableKilos}
                onChange={(e) => setEdAvailableKilos(e.target.value)}
                required
                className="field-base tabular-nums font-bold"
              />
            </div>

            <div>
              <label className="field-label">Lote</label>
              <select
                value={edLotId}
                onChange={(e) => setEdLotId(e.target.value)}
                className="field-base text-sm"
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

          <div>
            <label className="field-label">Notas</label>
            <input
              type="text"
              value={edNotes}
              onChange={(e) => setEdNotes(e.target.value)}
              placeholder="Observaciones"
              className="field-base text-sm"
            />
          </div>
        </form>
      </BottomSheet>

      <Toast
        message={feedback ?? (!anySheetOpen ? error : null)}
        tone={feedback ? 'success' : 'error'}
        onDismiss={() => {
          setFeedback(null);
          if (!anySheetOpen) setError(null);
        }}
      />

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.danger ? 'Eliminar' : 'Confirmar'}
        danger={confirmCopy.danger}
        loading={saving}
        onConfirm={() => void executeConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
