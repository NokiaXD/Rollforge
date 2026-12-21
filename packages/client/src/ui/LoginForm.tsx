import { useState } from "preact/hooks";
import { LuBox } from "react-icons/lu";
import { login, register, type AuthError } from "../net/auth";

type Mode = "login" | "register";

const ERROR_MESSAGES: Record<string, string> = {
  "invalid-username": "El usuario debe tener 3-32 caracteres: letras, dígitos, _ o -.",
  "weak-password": "La contraseña debe tener al menos 8 caracteres.",
  "username-taken": "Ese nombre de usuario ya está en uso.",
  "invalid-credentials": "Usuario o contraseña incorrectos.",
  "rate-limited": "Demasiados intentos. Espera e inténtalo de nuevo.",
};

function describeError(err: AuthError | null): string | null {
  if (!err) return null;
  if (err.code === "rate-limited" && err.retryAfterSeconds !== undefined) {
    return `${ERROR_MESSAGES["rate-limited"]} (${err.retryAfterSeconds}s)`;
  }
  return ERROR_MESSAGES[err.code] ?? `Error en la solicitud (${err.status}).`;
}

export function LoginForm() {
  const [mode, setMode] = useState<Mode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const fn = mode === "login" ? login : register;
    const err = await fn(username, password);
    setBusy(false);
    if (err) setError(err);
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  return (
    <div
      class="fixed inset-0 grid place-items-center bg-[var(--rf-map-void)] p-4"
      style={{
        backgroundImage:
          "radial-gradient(ellipse at 50% -10%, color-mix(in srgb, var(--rf-primary) 14%, transparent) 0%, transparent 60%)",
      }}
    >
      <form
        onSubmit={submit}
        class="rf-modal-surface w-full max-w-sm overflow-hidden"
      >
        <div class="rf-stripe-top" />
        <div class="p-6 sm:p-7">
          <div class="mb-5 flex items-center gap-3">
            <div class="grid h-11 w-11 shrink-0 place-items-center rounded-[var(--rf-r-lg)] bg-[var(--rf-primary-container)] text-[var(--rf-on-primary-container)]">
              <LuBox className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 class="rf-display-title text-xl font-bold text-[var(--rf-on-surface)]">
                RollForge
              </h1>
              <p class="text-xs text-[var(--rf-on-surface-variant)]">
                {mode === "login"
                  ? "Inicia sesión para entrar a la mesa."
                  : "La primera cuenta será GM; el resto, Jugadores."}
              </p>
            </div>
          </div>

          <div class="space-y-3">
            <label class="block text-[11px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
              Usuario
              <input
                type="text"
                value={username}
                onInput={(e) => setUsername((e.target as HTMLInputElement).value)}
                autocomplete="username"
                autocapitalize="off"
                spellcheck={false}
                disabled={busy}
                class="mt-1.5 block h-11 w-full rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-3.5 text-sm font-normal normal-case tracking-normal text-[var(--rf-on-surface)] outline-none transition-colors focus:border-[var(--rf-primary)]"
              />
            </label>

            <label class="block text-[11px] font-bold uppercase tracking-wider text-[var(--rf-on-surface-variant)]">
              Contraseña
              <input
                type="password"
                value={password}
                onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
                autocomplete={mode === "login" ? "current-password" : "new-password"}
                disabled={busy}
                class="mt-1.5 block h-11 w-full rounded-[var(--rf-r-md)] border border-[var(--rf-outline-variant)] bg-[var(--rf-surface-high)] px-3.5 text-sm font-normal normal-case tracking-normal text-[var(--rf-on-surface)] outline-none transition-colors focus:border-[var(--rf-primary)]"
              />
            </label>
          </div>

          {error && (
            <p class="mt-3 rounded-[var(--rf-r-sm)] bg-[var(--rf-error-container)] px-3 py-2 text-xs font-medium text-[var(--rf-on-error-container)]">
              {describeError(error)}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !username || !password}
            class="mt-5 block h-11 w-full rounded-[var(--rf-r-pill)] bg-[var(--rf-primary)] text-sm font-bold text-[var(--rf-on-primary)] transition-all hover:brightness-105 active:scale-[0.98] disabled:opacity-45 cursor-pointer"
          >
            {busy ? "Entrando…" : mode === "login" ? "Iniciar sesión" : "Crear cuenta"}
          </button>

          <p class="mt-4 text-center text-xs text-[var(--rf-on-surface-variant)]">
            {mode === "login" ? (
              <>
                ¿Sin cuenta?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("register")}
                  class="font-bold text-[var(--rf-primary)] hover:underline cursor-pointer"
                >
                  Registrarse
                </button>
              </>
            ) : (
              <>
                ¿Ya tienes cuenta?{" "}
                <button
                  type="button"
                  onClick={() => switchMode("login")}
                  class="font-bold text-[var(--rf-primary)] hover:underline cursor-pointer"
                >
                  Iniciar sesión
                </button>
              </>
            )}
          </p>
        </div>
      </form>
    </div>
  );
}
