import type { ClientModalProps } from "@rollforge/extension-api";
import { h, useState } from "../../host";

export interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmDialog({
  close,
  message,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  onConfirm,
}: ClientModalProps & ConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar la acción");
      setSubmitting(false);
    }
  };

  return (
    <div class="cpr-m3-dialog">
      <div class="cpr-m3-dialog-section">
        <p style={{ margin: 0, lineHeight: 1.45 }}>{message}</p>
      </div>
      {error ? <div class="cpr-m3-banner cpr-m3-banner--error">{error}</div> : null}
      <div class="cpr-m3-dialog-footer" style={{ justifyContent: "flex-end" }}>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--low"
          onClick={() => close()}
          disabled={submitting}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          class="cpr-m3-btn cpr-m3-btn--primary"
          onClick={() => void handleConfirm()}
          disabled={submitting}
        >
          {submitting ? "..." : confirmLabel}
        </button>
      </div>
    </div>
  );
}
