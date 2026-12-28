import { useCallback, useEffect, useState } from "preact/hooks";
import {
  ALL_USER_ROLES,
  PERMISSION_LABELS,
  type PermissionKey,
  type UserRole,
} from "@rollforge/protocol";
import { currentUser, users as usersSignal, type PublicUser } from "../../state/auth";
import { gmDeleteUser, gmResetPassword, gmSetUserRole, listUsers } from "../../net/auth";
import {
  loadWorldPermissions,
  saveWorldPermissions,
  worldPermissions,
} from "../../state/permissions";

const MIN_PASSWORD_LEN = 8;

export function UsersPermissionsTab() {
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string>("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    await listUsers();
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
    void loadWorldPermissions();
  }, [refresh]);

  const onChangeRole = async (username: string, role: UserRole) => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    const err = await gmSetUserRole(username, role);
    setBusy(false);
    if (err) {
      setFeedback({
        kind: "err",
        text:
          err.code === "cannot-demote-last-gm"
            ? "No puedes quitar el rol GM al último GM."
            : `Error: ${err.code}`,
      });
      return;
    }
    setFeedback({ kind: "ok", text: `Rol de "${username}" cambiado a ${role}.` });
    await refresh();
  };

  const onChangePermission = async (key: PermissionKey, role: UserRole) => {
    const next = { ...worldPermissions.value, [key]: role };
    const ok = await saveWorldPermissions(next);
    setFeedback(
      ok
        ? { kind: "ok", text: `Permiso "${PERMISSION_LABELS[key]}" actualizado.` }
        : { kind: "err", text: "No se pudo guardar la matriz de permisos." },
    );
  };

  const submitReset = async (e: Event) => {
    e.preventDefault();
    if (busy || !selected || newPassword.length < MIN_PASSWORD_LEN) return;
    setBusy(true);
    setFeedback(null);
    const err = await gmResetPassword(selected, newPassword);
    setBusy(false);
    if (err) {
      setFeedback({
        kind: "err",
        text: err.code === "not-found" ? "Usuario no encontrado." : `Error: ${err.status}`,
      });
    } else {
      setFeedback({
        kind: "ok",
        text: `Contraseña para "${selected}" restablecida con éxito.`,
      });
      setNewPassword("");
    }
  };

  const onDelete = async (username: string) => {
    if (busy) return;
    if (
      !window.confirm(
        `¿Eliminar al usuario "${username}"? Esta acción no se puede deshacer.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setFeedback(null);
    const err = await gmDeleteUser(username);
    setBusy(false);
    if (err) {
      const map: Record<string, string> = {
        "cannot-delete-self": "No puedes eliminar tu propia cuenta.",
        "cannot-delete-last-gm": "No puedes eliminar al último GM del sistema.",
        "not-found": "Usuario no encontrado.",
      };
      setFeedback({ kind: "err", text: map[err.code] ?? `Error: ${err.status}` });
      return;
    }
    setFeedback({ kind: "ok", text: `Usuario "${username}" eliminado.` });
    if (selected === username) setSelected("");
    await refresh();
  };

  return (
    <div class="space-y-6">
      {feedback && (
        <p
          class={`rounded-[var(--rf-r-md)] px-4 py-2.5 text-xs font-medium ${
            feedback.kind === "ok"
              ? "bg-[color-mix(in_srgb,var(--rf-success)_18%,transparent)] text-[var(--rf-success)]"
              : "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
          }`}
        >
          {feedback.text}
        </p>
      )}

      {/* Registered User Accounts */}
      <section class="space-y-2.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
          Cuentas registradas
        </h3>
        {loading ? (
          <p class="py-6 text-center text-xs text-[var(--rf-on-surface-variant)]">
            Cargando usuarios…
          </p>
        ) : (
          <UserList
            list={usersSignal.value}
            currentUsername={currentUser.value?.username ?? ""}
            onDelete={(u) => void onDelete(u)}
            onChangeRole={(u, r) => void onChangeRole(u, r)}
            busy={busy}
          />
        )}
      </section>

      {/* World Permissions Matrix */}
      <section class="space-y-2.5">
        <div>
          <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
            Matriz de permisos por rol (Mundo)
          </h3>
          <p class="mt-0.5 text-[11px] text-[var(--rf-on-surface-variant)]">
            Define el rol mínimo necesario para ejecutar cada acción dentro del mundo activo.
          </p>
        </div>
        <div class="divide-y divide-[var(--rf-outline-variant)] overflow-hidden rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)]">
          {(Object.keys(PERMISSION_LABELS) as PermissionKey[]).map((key) => (
            <div
              key={key}
              class="flex flex-col gap-2 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <span class="font-medium text-[var(--rf-on-surface)]">
                {PERMISSION_LABELS[key]}
              </span>
              <select
                value={worldPermissions.value[key]}
                disabled={currentUser.value?.role !== "GM"}
                onChange={(e) =>
                  void onChangePermission(
                    key,
                    (e.currentTarget as HTMLSelectElement).value as UserRole,
                  )
                }
                class="custom-select w-full sm:w-44 rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-3 py-1.5 text-xs font-semibold outline-none focus:border-[var(--rf-primary)]"
              >
                {ALL_USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </section>

      {/* GM Password Reset */}
      <section class="space-y-3 rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-5">
        <div>
          <h3 class="text-xs font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
            Restablecer contraseña de usuario
          </h3>
          <p class="mt-0.5 text-[11px] text-[var(--rf-on-surface-variant)]">
            Asigna una nueva contraseña temporal a un jugador que haya perdido acceso. Sus sesiones activas se cerrarán.
          </p>
        </div>
        <form onSubmit={(e) => void submitReset(e)} class="space-y-3">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <select
              value={selected}
              onChange={(e) => setSelected((e.currentTarget as HTMLSelectElement).value)}
              disabled={busy}
              class="custom-select w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-3 py-2 text-xs outline-none focus:border-[var(--rf-primary)]"
            >
              <option value="">— Seleccionar usuario —</option>
              {usersSignal.value.map((u) => (
                <option key={u.username} value={u.username}>
                  {u.username} ({u.role})
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder={`Nueva contraseña (mín. ${MIN_PASSWORD_LEN} caracteres)`}
              value={newPassword}
              onInput={(e) => setNewPassword((e.currentTarget as HTMLInputElement).value)}
              disabled={busy}
              autocomplete="off"
              spellcheck={false}
              class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-2 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !selected || newPassword.length < MIN_PASSWORD_LEN}
            class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-2 text-xs font-bold text-[var(--rf-on-primary)] hover:brightness-105 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            {busy ? "Actualizando…" : "Restablecer contraseña"}
          </button>
        </form>
      </section>
    </div>
  );
}

function UserList({
  list,
  currentUsername,
  onDelete,
  onChangeRole,
  busy,
}: {
  list: PublicUser[];
  currentUsername: string;
  onDelete: (username: string) => void;
  onChangeRole: (username: string, role: UserRole) => void;
  busy: boolean;
}) {
  if (list.length === 0) {
    return (
      <p class="rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-4 text-xs text-[var(--rf-on-surface-variant)]">
        No hay usuarios registrados aún.
      </p>
    );
  }

  return (
    <div class="divide-y divide-[var(--rf-outline-variant)] overflow-hidden rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)]">
      {list.map((u) => {
        const isSelf = u.username === currentUsername;
        return (
          <div
            key={u.username}
            class="flex flex-col gap-3 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0 space-y-0.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-bold text-[var(--rf-on-surface)]">{u.username}</span>
                {isSelf && (
                  <span class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary-container)] px-2 py-0.5 text-[9.5px] font-bold text-[var(--rf-on-primary-container)]">
                    Tú
                  </span>
                )}
              </div>
              <div class="text-[11px] text-[var(--rf-on-surface-variant)]">
                Creado: {new Date(u.createdAt).toISOString().slice(0, 10)}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={u.role}
                disabled={busy || currentUser.value?.role !== "GM"}
                onChange={(e) =>
                  onChangeRole(
                    u.username,
                    (e.currentTarget as HTMLSelectElement).value as UserRole,
                  )
                }
                class="custom-select rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] px-2.5 py-1.5 text-[11px] font-bold uppercase outline-none focus:border-[var(--rf-primary)]"
              >
                {ALL_USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => onDelete(u.username)}
                disabled={busy || isSelf}
                title={isSelf ? "No puedes eliminar tu propia cuenta" : "Eliminar cuenta"}
                class="rounded-[var(--rf-r-pill)] bg-[var(--rf-error-container)] px-3 py-1.5 text-[11px] font-bold text-[var(--rf-on-error-container)] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
              >
                Eliminar
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
