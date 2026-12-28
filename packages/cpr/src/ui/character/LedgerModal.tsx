import type { ClientModalProps } from "@rollforge/extension-api";
import { h, useEffect, useState } from "../../host";
import type { CprLedger } from "../../shared/datamodels";

export type LedgerField = "wealth" | "improvementPoints" | "reputation";

export interface LedgerModalProps extends ClientModalProps {
  actorId: string;
  actorName: string;
  field: LedgerField;
  initialLedger: CprLedger;
  onUpdated?: () => void;
}

const FIELD_LABELS: Record<LedgerField, { title: string; unit: string }> = {
  wealth: { title: "Eurobucks Ledger", unit: "eb" },
  improvementPoints: { title: "Improvement Points Ledger", unit: "IP" },
  reputation: { title: "Reputation Ledger", unit: "Rep" },
};

export function LedgerModal({
  api,
  close,
  actorId,
  actorName,
  field,
  initialLedger,
  onUpdated,
}: LedgerModalProps) {
  const [ledger, setLedger] = useState<CprLedger>(
    initialLedger && typeof initialLedger.value === "number" && Array.isArray(initialLedger.transactions)
      ? initialLedger
      : { value: 0, transactions: [] },
  );
  const [mode, setMode] = useState<"add" | "subtract" | "set">("add");
  const [amountText, setAmountText] = useState("0");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currencyLabel, setCurrencyLabel] = useState("eb");

  useEffect(() => {
    if (field !== "wealth") return;
    let active = true;
    void api.worldSettings
      ?.get<string>("currencyLabel")
      .then((val) => {
        if (active && typeof val === "string" && val.trim().length > 0) {
          setCurrencyLabel(val.trim());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [api, field]);

  const meta = FIELD_LABELS[field];
  const unitLabel = field === "wealth" ? currencyLabel : meta.unit;

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    const numeric = Number(amountText);
    if (!Number.isFinite(numeric)) {
      setError("Ingresa un número válido.");
      return;
    }
    if (!api.rpc) {
      setError("RPC no disponible en el cliente.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const value = mode === "subtract" ? -Math.abs(numeric) : mode === "add" ? Math.abs(numeric) : numeric;
      const res = await api.rpc.call<{
        property: string;
        value: number;
        transactions: CprLedger["transactions"];
        ledger?: CprLedger;
      }>("cpr:updateLedger", {
        actorId,
        property: field,
        action: mode === "set" ? "set" : "delta",
        value,
        reason: reason.trim() || `${meta.title} (${mode})`,
      });
      setLedger(
        res.ledger ?? {
          value: res.value,
          transactions: res.transactions,
        },
      );
      setAmountText("0");
      setReason("");
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo actualizar el ledger.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="cpr-dialog cpr-ledger-modal cpr-m3-dialog">
      <div class="cpr-ledger-header">
        <strong>{actorName}</strong> — {meta.title}
        <span class="cpr-ledger-current">
          Actual: <strong>{ledger.value.toLocaleString()} {unitLabel}</strong>
        </span>
      </div>

      <form class="cpr-ledger-form" onSubmit={handleSubmit}>
        <select
          class="cpr-m3-select"
          value={mode}
          onChange={(e) => setMode((e.currentTarget as HTMLSelectElement).value as "add" | "subtract" | "set")}
        >
          <option value="add">Sumar (+)</option>
          <option value="subtract">Restar (-)</option>
          <option value="set">Fijar (=)</option>
        </select>
        <input
          class="cpr-m3-input"
          type="number"
          value={amountText}
          onInput={(e) => setAmountText((e.currentTarget as HTMLInputElement).value)}
          placeholder="Cantidad"
        />
        <input
          class="cpr-m3-input"
          type="text"
          value={reason}
          onInput={(e) => setReason((e.currentTarget as HTMLInputElement).value)}
          placeholder="Motivo / transacción..."
        />
        <button class="cpr-m3-btn cpr-m3-btn--tonal" type="submit" disabled={saving}>
          {saving ? "..." : "Aplicar"}
        </button>
      </form>

      {error ? <div class="cpr-m3-banner cpr-m3-banner--error">{error}</div> : null}

      <div class="cpr-ledger-history">
        <div class="cpr-ledger-history-title">Historial de transacciones ({ledger.transactions.length})</div>
        {ledger.transactions.length === 0 ? (
          <div class="cpr-m3-empty">Sin transacciones registradas.</div>
        ) : (
          <ol class="items-list">
            {[...ledger.transactions].reverse().map((entry, idx) => (
              <li key={idx} class="item flexrow cpr-ledger-row">
                <span class="cpr-ledger-entry-reason">{entry[0]}</span>
                <span class="cpr-ledger-entry-total">{entry[1]}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div class="cpr-ledger-footer">
        <button class="cpr-m3-btn cpr-m3-btn--tonal" type="button" onClick={close}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
