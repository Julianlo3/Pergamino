import { useState, type FormEvent } from 'react';
import { AlertCircle, ChevronRight, MapPin } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { parsePositiveNumber } from '../lib/format';
import type { Lot } from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';
import { BottomSheet } from './ui/BottomSheet';
import { Fab } from './ui/Fab';
import { EmptyState } from './ui/ListStates';
import { Toast } from './ui/Toast';

interface LotsSectionProps {
  lots: Lot[];
  onRefresh: () => Promise<void>;
}

interface PendingLotUpdate {
  lot: Lot;
  name: string;
  variety: string | null;
  areaHa: number | null;
  active: boolean;
}

export function LotsSection({ lots, onRefresh }: LotsSectionProps) {
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newVariety, setNewVariety] = useState('');
  const [newArea, setNewArea] = useState('');

  const [editingLot, setEditingLot] = useState<Lot | null>(null);
  const [editName, setEditName] = useState('');
  const [editVariety, setEditVariety] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editActive, setEditActive] = useState(true);

  const [pendingUpdate, setPendingUpdate] = useState<PendingLotUpdate | null>(
    null
  );

  const handleAddLot = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError(null);
    setFeedback(null);

    const cleanName = newName.trim();
    if (!cleanName) {
      setError('Escribe el nombre del lote.');
      return;
    }

    const parsedArea = newArea.trim() ? parsePositiveNumber(newArea) : null;
    if (newArea.trim() && (parsedArea === null || parsedArea < 0)) {
      setError('El área debe ser un número positivo.');
      return;
    }

    setSaving(true);
    const { error: insertErr } = await supabase.from('lots').insert({
      name: cleanName,
      variety: newVariety.trim() || null,
      area_ha: parsedArea,
      active: true,
    });
    setSaving(false);

    if (insertErr) {
      setError(`No se pudo crear el lote: ${insertErr.message}`);
      return;
    }

    setNewName('');
    setNewVariety('');
    setNewArea('');
    setCreateOpen(false);
    setFeedback(`Lote "${cleanName}" creado.`);
    await onRefresh();
  };

  const startEdit = (lot: Lot) => {
    setEditingLot(lot);
    setEditName(lot.name);
    setEditVariety(lot.variety ?? '');
    setEditArea(lot.area_ha !== null ? String(lot.area_ha) : '');
    setEditActive(lot.active);
    setError(null);
    setFeedback(null);
  };

  const handleEditSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingLot) return;
    if (!editName.trim()) {
      setError('El nombre del lote es obligatorio.');
      return;
    }
    const parsedArea = editArea.trim() ? parsePositiveNumber(editArea) : null;
    if (editArea.trim() && (parsedArea === null || parsedArea < 0)) {
      setError('Área inválida.');
      return;
    }
    setPendingUpdate({
      lot: editingLot,
      name: editName.trim(),
      variety: editVariety.trim() || null,
      areaHa: parsedArea,
      active: editActive,
    });
  };

  const confirmEdit = async () => {
    if (!supabase || !pendingUpdate) return;
    setSaving(true);
    setError(null);

    const { error: updateErr } = await supabase
      .from('lots')
      .update({
        name: pendingUpdate.name,
        variety: pendingUpdate.variety,
        area_ha: pendingUpdate.areaHa,
        active: pendingUpdate.active,
      })
      .eq('id', pendingUpdate.lot.id);

    setSaving(false);
    setPendingUpdate(null);

    if (updateErr) {
      setError(`No se pudo actualizar el lote: ${updateErr.message}`);
      return;
    }

    setEditingLot(null);
    setFeedback(`Lote "${pendingUpdate.name}" actualizado.`);
    await onRefresh();
  };

  const anySheetOpen = createOpen || editingLot !== null;

  return (
    <div className="space-y-4">
      {lots.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title="Sin lotes registrados"
          description="Agrega los lotes de tu finca para ubicar cada recolección y tanda."
        />
      ) : (
        <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(17,24,20,0.04)] divide-y divide-[#f0f2ef]">
          {lots.map((lot) => (
            <button
              key={lot.id}
              type="button"
              onClick={() => startEdit(lot)}
              className="flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition active:bg-[#f6f7f5]"
            >
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                  lot.active
                    ? 'bg-[#e6efe9] text-[#173c2d]'
                    : 'bg-[#f1f3f0] text-[#8d9791]'
                }`}
              >
                <MapPin className="h-4.5 w-4.5" />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-[15px] font-semibold text-[#111814]">
                    {lot.name}
                  </p>
                  {!lot.active && (
                    <span className="shrink-0 rounded-full bg-[#eceee9] px-2 py-0.5 text-[10px] font-semibold text-[#69746d]">
                      Inactivo
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-[#69746d]">
                  {lot.variety || 'Sin variedad'}
                  {lot.area_ha !== null ? ` · ${lot.area_ha} ha` : ''}
                </p>
              </div>

              <ChevronRight className="h-4 w-4 shrink-0 text-[#b5bdb7]" />
            </button>
          ))}
        </div>
      )}

      <Fab
        label="Nuevo lote"
        onClick={() => {
          setError(null);
          setCreateOpen(true);
        }}
      />

      {/* Create lot sheet */}
      <BottomSheet
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setError(null);
        }}
        title="Nuevo lote"
        footer={
          <button
            type="submit"
            form="create-lot-form"
            disabled={saving}
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21] disabled:opacity-50"
          >
            {saving ? 'Creando...' : 'Agregar lote'}
          </button>
        }
      >
        <form
          id="create-lot-form"
          onSubmit={handleAddLot}
          className="space-y-4"
        >
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="field-label">Nombre del lote</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ej. Lote La Loma"
              required
              className="field-base text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Variedad (opcional)</label>
              <input
                type="text"
                value={newVariety}
                onChange={(e) => setNewVariety(e.target.value)}
                placeholder="Ej. Castillo"
                className="field-base text-sm"
              />
            </div>
            <div>
              <label className="field-label">Hectáreas (opcional)</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={newArea}
                onChange={(e) => setNewArea(e.target.value)}
                placeholder="0.0"
                className="field-base tabular-nums text-sm"
              />
            </div>
          </div>
        </form>
      </BottomSheet>

      {/* Edit lot sheet */}
      <BottomSheet
        open={editingLot !== null}
        onClose={() => {
          setEditingLot(null);
          setError(null);
        }}
        title={editingLot?.name ?? 'Editar lote'}
        footer={
          <button
            type="submit"
            form="edit-lot-form"
            className="flex min-h-[52px] w-full items-center justify-center rounded-[16px] bg-[#173c2d] px-4 text-[15px] font-semibold text-white active:bg-[#102c21]"
          >
            Guardar cambios
          </button>
        }
      >
        <form
          id="edit-lot-form"
          onSubmit={handleEditSubmit}
          className="space-y-4"
        >
          {error && (
            <div className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="field-label">Nombre</label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
              className="field-base text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label">Variedad</label>
              <input
                type="text"
                value={editVariety}
                onChange={(e) => setEditVariety(e.target.value)}
                placeholder="Ej. Castillo"
                className="field-base text-sm"
              />
            </div>
            <div>
              <label className="field-label">Hectáreas</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={editArea}
                onChange={(e) => setEditArea(e.target.value)}
                placeholder="0.0"
                className="field-base tabular-nums text-sm"
              />
            </div>
          </div>

          <label className="flex min-h-[50px] cursor-pointer items-center justify-between rounded-2xl bg-[#f4f5f3] px-4 text-sm">
            <span className="font-medium text-[#111814]">Lote activo</span>
            <input
              type="checkbox"
              checked={editActive}
              onChange={(e) => setEditActive(e.target.checked)}
              className="h-5 w-5 accent-[#173c2d]"
            />
          </label>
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
        open={pendingUpdate !== null}
        title="Guardar cambios"
        message={
          pendingUpdate
            ? `¿Guardar los cambios del lote "${pendingUpdate.name}"?`
            : ''
        }
        loading={saving}
        onConfirm={() => void confirmEdit()}
        onCancel={() => setPendingUpdate(null)}
      />
    </div>
  );
}
