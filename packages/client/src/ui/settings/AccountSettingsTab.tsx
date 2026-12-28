import { useMemo, useState } from "preact/hooks";
import { minidenticon } from "minidenticons";
import { FaKey, FaRightFromBracket } from "react-icons/fa6";
import { currentUser } from "../../state/auth";
import { changeOwnPassword, logout } from "../../net/auth";
import { closeSettings } from "../../state/ui";
import { addToast } from "../../state/toasts";

const MIN_PASSWORD_LEN = 8;

export function AccountSettingsTab() {
  const user = currentUser.value;
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const identiconUri = useMemo(() => {
    if (!user?.username) return "";
    return `data:image/svg+xml;utf8,${encodeURIComponent(minidenticon(user.username, 90, 50))}`;
  }, [user?.username]);

  if (!user) return null;

  const isGM = user.role === "GM";

  const handlePasswordSubmit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setFeedback(null);

    if (newPw.length < MIN_PASSWORD_LEN) {
      setFeedback({
        kind: "err",
        text: `La nueva contraseña debe tener al menos ${MIN_PASSWORD_LEN} caracteres.`,
      });
      return;
    }
    if (newPw !== confirmPw) {
      setFeedback({
        kind: "err",
        text: "La confirmación de la nueva contraseña no coincide.",
      });
      return;
    }

    setBusy(true);
    const err = await changeOwnPassword(currentPw, newPw);
    setBusy(false);

    if (err) {
      const msg =
        err.code === "invalid-credentials"
          ? "La contraseña actual no es correcta."
          : err.code === "weak-password"
            ? `La nueva contraseña debe tener al menos ${MIN_PASSWORD_LEN} caracteres.`
            : `No se pudo actualizar la contraseña (${err.code}).`;
      setFeedback({ kind: "err", text: msg });
      return;
    }

    setCurrentPw("");
    setNewPw("");
    setConfirmPw("");
    setFeedback({ kind: "ok", text: "Contraseña actualizada correctamente." });
    addToast({ text: "Contraseña actualizada", kind: "info" });
  };

  const handleLogout = async () => {
    closeSettings();
    await logout();
  };

  return (
    <div class="space-y-6">
      {/* Profile summary banner */}
      <section class="overflow-hidden rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)]">
        <div class="h-16 bg-gradient-to-r from-[var(--rf-primary-container)] via-[var(--rf-secondary-container)] to-[var(--rf-tertiary-container)] opacity-85" />
        <div class="flex flex-col gap-4 px-5 pb-5 sm:flex-row sm:items-end sm:justify-between -mt-8">
          <div class="flex items-end gap-3.5">
            <div class="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-[var(--rf-r-pill)] bg-[var(--rf-surface-low)] ring-4 ring-[var(--rf-surface-high)]">
              <img
                src={identiconUri}
                alt={user.username}
                class="h-14 w-14 rounded-[var(--rf-r-pill)] object-contain"
              />
              <span
                class={`absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-2 border-[var(--rf-surface-high)] ${
                  isGM ? "bg-[var(--rf-warning)]" : "bg-[var(--rf-success)]"
                }`}
              />
            </div>
            <div class="pb-0.5">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="rf-display-title text-base font-bold text-[var(--rf-on-surface)]">
                  {user.username}
                </h3>
                <span
                  class={`rounded-[var(--rf-r-pill)] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                    isGM
                      ? "bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]"
                      : "bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]"
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
                Cuenta local autenticada en este servidor Rollforge
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            class="inline-flex items-center justify-center gap-2 self-start sm:self-auto rounded-[var(--rf-r-pill)] bg-[var(--rf-error-container)] px-4 py-2 text-xs font-bold text-[var(--rf-on-error-container)] transition-all hover:brightness-105 cursor-pointer"
          >
            <FaRightFromBracket className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </section>

      {/* Self-service password change */}
      <section class="space-y-3 rounded-[var(--rf-r-lg)] bg-[var(--rf-surface-high)] p-5">
        <div class="flex items-center gap-2.5">
          <span class="grid h-8 w-8 place-items-center rounded-[var(--rf-r-pill)] bg-[var(--rf-secondary-container)] text-[var(--rf-on-secondary-container)]">
            <FaKey className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div>
            <h3 class="text-sm font-bold text-[var(--rf-on-surface)]">
              Seguridad y contraseña
            </h3>
            <p class="text-[11px] text-[var(--rf-on-surface-variant)]">
              Al actualizar tu contraseña se cerrarán tus sesiones abiertas en otros dispositivos.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handlePasswordSubmit(e)} class="space-y-3 pt-1">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label class="space-y-1">
              <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                Contraseña actual
              </span>
              <input
                type="password"
                required
                value={currentPw}
                disabled={busy}
                autocomplete="current-password"
                onInput={(e) => setCurrentPw((e.currentTarget as HTMLInputElement).value)}
                class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-2 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
              />
            </label>

            <label class="space-y-1">
              <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                Nueva contraseña
              </span>
              <input
                type="password"
                required
                minLength={MIN_PASSWORD_LEN}
                placeholder={`Mín. ${MIN_PASSWORD_LEN} caracteres`}
                value={newPw}
                disabled={busy}
                autocomplete="new-password"
                onInput={(e) => setNewPw((e.currentTarget as HTMLInputElement).value)}
                class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-2 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
              />
            </label>

            <label class="space-y-1">
              <span class="block text-[11px] font-semibold text-[var(--rf-on-surface-variant)]">
                Confirmar nueva contraseña
              </span>
              <input
                type="password"
                required
                minLength={MIN_PASSWORD_LEN}
                value={confirmPw}
                disabled={busy}
                autocomplete="new-password"
                onInput={(e) => setConfirmPw((e.currentTarget as HTMLInputElement).value)}
                class="w-full rounded-[var(--rf-r-sm)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-low)] px-3 py-2 text-xs text-[var(--rf-on-surface)] outline-none focus:border-[var(--rf-primary)]"
              />
            </label>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={busy || !currentPw || newPw.length < MIN_PASSWORD_LEN || !confirmPw}
              class="rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] px-4 py-2 text-xs font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              {busy ? "Actualizando…" : "Actualizar contraseña"}
            </button>
          </div>

          {feedback && (
            <p
              class={`rounded-[var(--rf-r-sm)] px-3.5 py-2 text-xs font-medium ${
                feedback.kind === "ok"
                  ? "bg-[color-mix(in_srgb,var(--rf-success)_18%,transparent)] text-[var(--rf-success)]"
                  : "bg-[var(--rf-error-container)] text-[var(--rf-on-error-container)]"
              }`}
            >
              {feedback.text}
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
