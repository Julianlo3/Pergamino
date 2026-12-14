import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  MapPin,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { parsePositiveNumber } from '../lib/format';
import type { Lot } from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';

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

  const [newName, setNewName] = useState('');
  const [newVariety, setNewVariety] = useState('');
  const [newArea, setNewArea] = useState('');

  const [editingLotId, setEditingLotId] = useState<string | null>(null);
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
    setFeedback(`Lote "${cleanName}" creado.`);
    await onRefresh();
  };

  const startEdit = (lot: Lot) => {
    setEditingLotId(lot.id);
    setEditName(lot.name);
    setEditVariety(lot.variety ?? '');
    setEditArea(lot.area_ha !== null ? String(lot.area_ha) : '');
    setEditActive(lot.active);
    setError(null);
    setFeedback(null);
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

    setEditingLotId(null);
    setFeedback(`Lote "${pendingUpdate.name}" actualizado.`);
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleAddLot}
        className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
      >
        <p className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
          <MapPin className="h-4 w-4 text-[#1b4332]" />
          Nuevo lote de la finca
        </p>

        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Nombre (ej. Lote La Loma)"
          required
          className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
        />

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={newVariety}
            onChange={(e) => setNewVariety(e.target.value)}
            placeholder="Variedad (ej. Castillo)"
            className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
          />
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={newArea}
            onChange={(e) => setNewArea(e.target.value)}
            placeholder="Hectáreas (opcional)"
            className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="min-h-[46px] w-full rounded-xl bg-[#1b4332] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          Agregar lote
        </button>
      </form>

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

      {lots.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-500">
          Aún no hay lotes creados.
        </div>
      ) : (
        <div className="space-y-2.5">
          {lots.map((lot) => {
            const isEditing = editingLotId === lot.id;
            return (
              <div
                key={lot.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-stone-900">
                      {lot.name}
                      {!lot.active && (
                        <span className="ml-2 rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                          Inactivo
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-stone-500">
                      {lot.variety || 'Sin variedad'}
                      {lot.area_ha !== null ? ` · ${lot.area_ha} ha` : ''}
                    </p>
                  </div>

                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => startEdit(lot)}
                      className="flex min-h-[40px] items-center gap-1 rounded-xl border border-stone-300 bg-stone-50 px-3 text-xs font-semibold text-stone-800"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar
                    </button>
                  )}
                </div>

                {isEditing && (
                  <div className="mt-3 space-y-2.5 border-t border-stone-100 pt-3">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={editVariety}
                        onChange={(e) => setEditVariety(e.target.value)}
                        placeholder="Variedad"
                        className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={editArea}
                        onChange={(e) => setEditArea(e.target.value)}
                        placeholder="Hectáreas"
                        className="min-h-[42px] w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <label className="flex min-h-[42px] items-center justify-between rounded-xl border border-stone-200 px-3 text-sm">
                      <span>Lote activo</span>
                      <input
                        type="checkbox"
                        checked={editActive}
                        onChange={(e) => setEditActive(e.target.checked)}
                        className="h-5 w-5 accent-[#1b4332]"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingLotId(null)}
                        className="min-h-[42px] rounded-xl border border-stone-300 bg-white text-xs font-semibold text-stone-700"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!editName.trim()) {
                            setError('El nombre del lote es obligatorio.');
                            return;
                          }
                          const parsedArea = editArea.trim()
                            ? parsePositiveNumber(editArea)
                            : null;
                          if (
                            editArea.trim() &&
                            (parsedArea === null || parsedArea < 0)
                          ) {
                            setError('Área inválida.');
                            return;
                          }
                          setPendingUpdate({
                            lot,
                            name: editName.trim(),
                            variety: editVariety.trim() || null,
                            areaHa: parsedArea,
                            active: editActive,
                          });
                        }}
                        className="min-h-[42px] rounded-xl bg-[#1b4332] text-xs font-bold text-white"
                      >
                        Guardar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={pendingUpdate !== null}
        title="Confirmar cambios"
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
