import { useBardDialogFocus } from "./useBardDialogFocus";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { newId } from "../utils";
import type { MechanicalEntity } from "../types";
type Pending = {
  id: string;
  entity: MechanicalEntity;
  version: number;
  name: string;
  label: string;
  natural: number;
  total: number;
  sides: number;
};
/** Persiste no servidor; recarregar a página não perde a decisão do Mestre. */
export function CreatureInspirationPrompt({
  enabled,
  refreshKey,
}: {
  enabled: boolean;
  refreshKey?: string;
}) {
  const [pending, setPending] = useState<Pending[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const flight = useRef(false),
    ids = useRef<Record<string, string>>({});
  const refresh = () =>
    api<{ pending: Pending[] }>("/api/dice/bard/pending")
      .then((value) => setPending(value.pending))
      .catch(() => {});
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [enabled, refreshKey]);
  async function decide(use: boolean) {
    const current = pending[0];
    if (!current || flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const key = current.id + use;
    ids.current[key] ??= newId();
    try {
      await api("/api/dice/bard/decide", {
        method: "POST",
        body: {
          entity: current.entity,
          expectedVersion: current.version,
          operationId: ids.current[key],
          use,
        },
      });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível decidir.");
      await refresh();
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  const current = pending[0],
    focus = useBardDialogFocus(current?.id);
  if (!enabled || !current) return null;
  return createPortal(
    <div className="modal-backdrop">
      <section
        {...focus}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Inspiração da criatura"
      >
        <h3>Inspiração · {current.name}</h3>
        <p>
          {current.label}: d20 {current.natural} · total provisório{" "}
          {current.total}
        </p>
        <p>
          Decida antes de determinar sucesso ou falha. O d20 será preservado.
        </p>
        {error ? <p role="alert">{error}</p> : null}
        <button
          className="btn"
          disabled={busy}
          onClick={() => void decide(true)}
        >
          Usar d{current.sides}
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() => void decide(false)}
        >
          Continuar sem usar
        </button>
      </section>
    </div>,
    document.body,
  );
}
