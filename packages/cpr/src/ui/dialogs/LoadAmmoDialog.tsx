import type { ClientModalProps } from "@rollforge/extension-api";
import type { Document } from "@rollforge/protocol";
import { h, useCallback, useEffect, useState } from "../../host";
import type { CprAmmoSystem, CprWeaponSystem } from "../../shared/datamodels";
import { getLoadedAmmo, getMagazineCapacity } from "../../shared/items";

export interface LoadAmmoDialogProps {
  actorId: string;
  weaponId: string;
  onChanged?: () => Promise<void> | void;
}

export function LoadAmmoDialog({
  api,
  close,
  actorId,
  weaponId,
  onChanged,
}: ClientModalProps & LoadAmmoDialogProps) {
  const [actor, setActor] = useState<Document | null>(() => api.documents.get(actorId));
  const [ownedItems, setOwnedItems] = useState<readonly Document[]>(() =>
    api.documents.listChildren(actorId),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const syncData = useCallback(async () => {
    try {
      const list = await api.documents.fetchChildren(actorId);
      setOwnedItems(list);
    } catch {
      setOwnedItems(api.documents.listChildren(actorId));
    }
    setActor(api.documents.get(actorId));
  }, [api, actorId]);

  useEffect(() => {
    void syncData();
    const unsubWeapon = api.documents.subscribe(weaponId, () => {
      void syncData();
    });
    return unsubWeapon;
  }, [api, syncData, weaponId]);

  const weapon = ownedItems.find(
    (d): d is Document<CprWeaponSystem> => d.id === weaponId && d.type === "cpr-weapon",
  ) ?? (api.documents.get<Document<CprWeaponSystem>>(weaponId) ?? undefined);

  const allDocs: Document[] = actor ? [actor, ...ownedItems] : [...ownedItems];

  if (!weapon || weapon.type !== "cpr-weapon") {
    return (
      <div class="cpr-m3-dialog">
        <div class="cpr-m3-empty">No se encontró el arma.</div>
        <div class="cpr-m3-flex-wrap" style={{ justifyContent: "flex-end" }}>
          <button type="button" class="cpr-m3-btn cpr-m3-btn--low" onClick={close}>
            Cerrar
          </button>
        </div>
      </div>
    );
  }

  const loadedAmmo = getLoadedAmmo(weapon, allDocs);
  const magCap = getMagazineCapacity(weapon, allDocs);
  const magVal = weapon.system.magazine?.value ?? 0;
  const allowedVarieties = weapon.system.ammoVariety ?? [];

  const compatibleAmmo = ownedItems.filter((item): item is Document<CprAmmoSystem> => {
    if (item.type !== "cpr-ammo") return false;
    if (allowedVarieties.length === 0) return true;
    return allowedVarieties.includes(item.system.variety);
  });

  const handleSelectAmmo = async (ammoId: string | null) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.rpc.call("cpr:loadWeaponAmmo", {
        actorId,
        weaponId: weapon.id,
        ammoId,
      });
      await syncData();
      await onChanged?.();
      setNotice(ammoId ? "Munición vinculada al arma." : "Arma descargada.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReload = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = (await api.rpc.call("cpr:reloadWeapon", {
        actorId,
        weaponId: weapon.id,
      })) as { loaded?: number; magazineValue?: number; magazineMax?: number };
      await syncData();
      await onChanged?.();
      const loaded = res?.loaded ?? 0;
      if (loaded > 0) {
        setNotice(`Recargadas ${loaded} bala(s) (${res.magazineValue}/${res.magazineMax}).`);
      } else {
        setError("No quedan balas en reserva de esta munición.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="cpr-m3-dialog">
      <div class="cpr-m3-card cpr-m3-card--compact">
        <div class="cpr-m3-flex-between">
          <strong style={{ fontFamily: "var(--rf-font-display)", fontSize: "1rem" }}>
            {weapon.name}
          </strong>
          <span class="cpr-m3-badge cpr-m3-badge--secondary">
            Cargador: {magVal} / {magCap}
          </span>
        </div>

        {loadedAmmo ? (
          <div class="cpr-m3-flex-between">
            <span style={{ fontSize: "0.84rem" }}>
              Cargada: <strong>{loadedAmmo.name}</strong> ({loadedAmmo.system.variety}) · Reserva:{" "}
              <strong>{loadedAmmo.system.amount ?? 0}</strong>
            </span>
            <div class="cpr-m3-flex-wrap">
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm"
                disabled={busy}
                onClick={() => void handleSelectAmmo(null)}
              >
                Descargar
              </button>
              <button
                type="button"
                class="cpr-m3-btn cpr-m3-btn--primary cpr-m3-btn--sm"
                disabled={busy || magVal >= magCap || (loadedAmmo.system.amount ?? 0) <= 0}
                onClick={() => void handleReload()}
              >
                {busy ? "Recargando…" : "Recargar"}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: "0.84rem", color: "var(--rf-on-surface-variant)" }}>
            No hay munición cargada actualmente.
          </div>
        )}
      </div>

      {error ? (
        <div class="cpr-m3-banner cpr-m3-banner--error" style={{ borderRadius: "var(--rf-r-sm)" }}>
          {error}
        </div>
      ) : null}
      {notice ? (
        <div class="cpr-m3-banner cpr-m3-banner--success" style={{ borderRadius: "var(--rf-r-sm)" }}>
          {notice}
        </div>
      ) : null}

      <div class="cpr-m3-card cpr-m3-card--compact">
        <span class="cpr-m3-eyebrow">Munición compatible en inventario</span>
        {compatibleAmmo.length === 0 ? (
          <div style={{ fontSize: "0.84rem", color: "var(--rf-on-surface-variant)" }}>
            No tienes munición compatible en el inventario.
            {allowedVarieties.length > 0 ? ` (${allowedVarieties.join(", ")})` : ""}
          </div>
        ) : (
          <div class="cpr-m3-stack">
            {compatibleAmmo.map((ammo) => {
              const isLoaded = loadedAmmo?.id === ammo.id;
              return (
                <div key={ammo.id} class="cpr-m3-flex-between">
                  <span style={{ fontSize: "0.84rem" }}>
                    <strong>{ammo.name}</strong> ({ammo.system.variety}) · x{ammo.system.amount ?? 0}
                  </span>
                  <button
                    type="button"
                    class={isLoaded ? "cpr-m3-btn cpr-m3-btn--low cpr-m3-btn--sm" : "cpr-m3-btn cpr-m3-btn--tonal cpr-m3-btn--sm"}
                    disabled={busy || isLoaded}
                    onClick={() => void handleSelectAmmo(ammo.id)}
                  >
                    {isLoaded ? "Cargada" : "Cargar"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div class="cpr-m3-flex-wrap" style={{ justifyContent: "flex-end" }}>
        <button type="button" class="cpr-m3-btn cpr-m3-btn--low" disabled={busy} onClick={close}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
