import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  RefreshCw,
  Shield,
  UserCheck,
  UserX,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS, type Profile, type UserRole } from '../types/database';
import { ConfirmDialog } from './ConfirmDialog';

interface PendingChange {
  user: Profile;
  fullName: string;
  role: UserRole;
  active: boolean;
}

export function UsersPanel() {
  const { user: currentUser, refreshProfile } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editing, setEditing] = useState<PendingChange | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchProfiles = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, active, created_at')
      .order('created_at', { ascending: true });

    if (fetchError) {
      setError(`Error al cargar usuarios: ${fetchError.message}`);
    } else {
      setProfiles((data ?? []) as Profile[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchProfiles();
  }, [fetchProfiles]);

  const handleConfirmSave = async () => {
    if (!supabase || !editing) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        full_name: editing.fullName.trim() || editing.user.full_name,
        role: editing.role,
        active: editing.active,
      })
      .eq('id', editing.user.id);

    setSaving(false);
    setConfirmOpen(false);

    if (updateError) {
      setError(`No se pudo actualizar: ${updateError.message}`);
      return;
    }

    setEditing(null);
    setFeedback('Usuario actualizado correctamente.');
    await fetchProfiles();
    if (editing.user.id === currentUser?.id) {
      await refreshProfile();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Equipo y Roles</h2>
          <p className="text-xs text-stone-600">
            Solo visible para el Dueño (`admin`).
          </p>
        </div>
        <button
          type="button"
          onClick={fetchProfiles}
          disabled={loading}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 active:bg-stone-100"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
        <p className="font-semibold">¿Cómo agregar a alguien del equipo?</p>
        <p className="mt-1">
          Crea su correo y contraseña en{' '}
          <strong>Supabase → Authentication → Users → Add user</strong>.
          Aparecerá aquí automáticamente para asignarle nombre y rol.
        </p>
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

      {loading ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
          Cargando equipo...
        </div>
      ) : (
        <div className="space-y-3">
          {profiles.map((p) => {
            const isSelf = p.id === currentUser?.id;
            const isEditingThis = editing?.user.id === p.id;

            return (
              <div
                key={p.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-stone-900">
                      {p.full_name || 'Sin nombre'}{' '}
                      {isSelf && (
                        <span className="ml-1 rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-medium text-stone-600">
                          Tú
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-stone-500">
                      {p.email ?? 'Sin correo'}
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                      p.active
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {p.active ? (
                      <UserCheck className="h-3.5 w-3.5" />
                    ) : (
                      <UserX className="h-3.5 w-3.5" />
                    )}
                    {p.active ? ROLE_LABELS[p.role] : 'Inactivo'}
                  </span>
                </div>

                {!isEditingThis ? (
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        user: p,
                        fullName: p.full_name,
                        role: p.role,
                        active: p.active,
                      })
                    }
                    className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-800 active:bg-stone-100"
                  >
                    <Shield className="h-4 w-4" />
                    Editar rol o estado
                  </button>
                ) : (
                  <div className="mt-3 space-y-3 border-t border-stone-100 pt-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        Nombre
                      </label>
                      <input
                        type="text"
                        value={editing.fullName}
                        onChange={(e) =>
                          setEditing({ ...editing, fullName: e.target.value })
                        }
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-stone-700">
                        Rol
                      </label>
                      <select
                        value={editing.role}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            role: e.target.value as UserRole,
                          })
                        }
                        disabled={isSelf}
                        className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm disabled:bg-stone-100"
                      >
                        <option value="admin">Dueño (Admin)</option>
                        <option value="encargado">Encargado (Mayordomo)</option>
                        <option value="operativo">Operativo (Auxiliar)</option>
                      </select>
                      {isSelf && (
                        <p className="mt-1 text-[11px] text-stone-500">
                          No puedes quitarte el rol de admin a ti mismo.
                        </p>
                      )}
                    </div>

                    <label className="flex min-h-[44px] items-center justify-between rounded-xl border border-stone-200 px-3 py-2 text-sm">
                      <span className="font-medium text-stone-800">
                        Usuario activo
                      </span>
                      <input
                        type="checkbox"
                        checked={editing.active}
                        disabled={isSelf}
                        onChange={(e) =>
                          setEditing({ ...editing, active: e.target.checked })
                        }
                        className="h-5 w-5 accent-[#1b4332]"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-700"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmOpen(true)}
                        className="min-h-[44px] rounded-xl bg-[#1b4332] px-3 py-2 text-sm font-semibold text-white"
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
        open={confirmOpen}
        title="Confirmar cambios de usuario"
        message={
          editing
            ? `¿Guardar cambios para ${editing.fullName || editing.user.email} (${ROLE_LABELS[editing.role]}, ${editing.active ? 'Activo' : 'Inactivo'})?`
            : ''
        }
        confirmLabel="Sí, guardar"
        loading={saving}
        onConfirm={() => void handleConfirmSave()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
