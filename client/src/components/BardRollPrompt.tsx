import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { newId } from "../utils";
import type { Character } from "../types";
type Pending = {
  id: string;
  phase: "inspiration" | "peerless" | "indomitable" | "save-adjudication";
  label: string;
  total: number;
  natural: number;
  sides: number;
};
/** Decisão própria persistida; não recebe nem calcula dados locais. */
export function BardRollPrompt({
  character,
  masterView = false,
}: {
  character: Character;
  masterView?: boolean;
}) {
  const [pending, setPending] = useState<Pending | null>(null),
    [version, setVersion] = useState(character.version),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const flight = useRef(false),
    ids = useRef<Record<string, string>>({});
  const dialog = useRef<HTMLElement>(null);
  const alvo = masterView ? character.id : "me";
  useEffect(() => {
    if (!pending || masterView || pending.phase === "save-adjudication") return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, [pending?.id, pending?.phase, masterView]);
  const refresh = () =>
    api<{ version: number; pendingRoll: Pending | null }>(
      `/api/characters/${alvo}/features/bard/options`,
    )
      .then((r) => {
        setPending(r.pendingRoll);
        setVersion(r.version);
      })
      .catch(() => {});
  useEffect(() => {
    if (!masterView || character.classes?.some(c => c.classKey === "fighter" && c.level >= 9)) void refresh();
  }, [character.id, character.version, masterView]);
  async function decide(use: boolean, adjudication?: "failure" | "success") {
    if (flight.current || !pending) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const key = pending.id + pending.phase + use + (adjudication ?? "");
    ids.current[key] ??= newId();
    try {
      await api(`/api/characters/${alvo}/features/bard/roll`, {
        method: "POST",
        body: { expectedVersion: version, operationId: ids.current[key], use,
          ...(adjudication ? { adjudication, pendingId: pending.id } : {}), },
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
  if (!pending) return null;
  if (pending.phase === "save-adjudication") {
    if (!masterView) return <p role="status">Salvaguarda aguardando adjudicação do Mestre.</p>;
    return <section aria-label="Adjudicar salvaguarda" className="bard-performance-panel">
      <h3>Adjudicar salvaguarda</h3>
      <p>{pending.label}: d20 {pending.natural} · total {pending.total}</p>
      {error ? <p role="alert">{error}</p> : null}
      <button className="btn" disabled={busy} onClick={() => void decide(false, "success")}>Confirmar sucesso</button>{" "}
      <button className="btn" disabled={busy} onClick={() => void decide(false, "failure")}>Confirmar falha</button>
    </section>;
  }
  if (masterView) return null;
  const indomavel = pending.phase === "indomitable";
  const titulo = indomavel ? "Indomável" : pending.phase === "peerless" ? "Perícia Inigualável" : "Inspiração de Bardo";
  return createPortal(
    <div className="modal-backdrop bard-roll-prompt">
      <section
        ref={dialog}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const buttons = Array.from(
            dialog.current?.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ) ?? [],
          );
          if (!buttons.length) {
            event.preventDefault();
            return;
          }
          const first = buttons[0],
            last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
      >
        <h3>{titulo}</h3>
        <p>
          {pending.label}: d20 {pending.natural} · total provisório{" "}
          {pending.total}
        </p>
        <p>
          {indomavel
            ? "A salvaguarda falhou. Se usar Indomável, o novo resultado será obrigatório."
            : "Decida antes de conhecer o resultado. Os dados já rolados serão preservados."}
        </p>
        {error ? <p role="alert">{error}</p> : null}
        <button
          className="btn"
          disabled={busy}
          onClick={() => void decide(true)}
        >
          {indomavel ? "Rerrolar salvaguarda" : `Usar d${pending.sides}`}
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
