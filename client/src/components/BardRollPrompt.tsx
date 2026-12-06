import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { newId } from "../utils";
import type { Character } from "../types";
type Pending = {
  id: string;
  phase: "inspiration" | "peerless" | "indomitable";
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
  useEffect(() => {
    if (!pending) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, [pending?.id, pending?.phase]);
  const refresh = () =>
    api<{ version: number; pendingRoll: Pending | null }>(
      "/api/characters/me/features/bard/options",
    )
      .then((r) => {
        setPending(r.pendingRoll);
        setVersion(r.version);
      })
      .catch(() => {});
  useEffect(() => {
    if (!masterView) void refresh();
  }, [character.id, character.version, masterView]);
  async function decide(use: boolean) {
    if (flight.current || !pending) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const key = pending.id + pending.phase + use;
    ids.current[key] ??= newId();
    try {
      await api("/api/characters/me/features/bard/roll", {
        method: "POST",
        body: { expectedVersion: version, operationId: ids.current[key], use },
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
  if (masterView || !pending) return null;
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
