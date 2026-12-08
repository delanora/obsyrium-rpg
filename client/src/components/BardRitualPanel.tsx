import { useRef, useState } from "react";
import { api } from "../api";
import { newId } from "../utils";
import type { Character } from "../types";
export interface BardRitualOptions {
  known: {
    id: string;
    name: string;
    castingTime: string;
    description: string;
  }[];
  current: {
    id: string;
    spellId: string;
    name: string;
    status: "casting" | "active";
    interrupted: boolean;
    steps: number;
    requiredTurns: number;
    combatId: string | null;
    lastSequence: number;
  } | null;
}
export function BardRitualPanel({
  value,
  version,
  combatVersion,
  master,
  targetId,
  onUpdated,
  refresh,
  fonte = "bard",
  formasFamiliar,
  naturezasFamiliar,
}: {
  value: BardRitualOptions;
  version: number;
  combatVersion: number | null;
  master: boolean;
  targetId?: string;
  onUpdated?: (c: Character) => void;
  refresh: () => Promise<unknown>;
  fonte?: "bard" | "warlock";
  formasFamiliar?: { key: string; nome: string }[];
  naturezasFamiliar?: { key: string; nome: string }[];
}) {
  const [spellId, setSpellId] = useState(fonte === "warlock" ? "find-familiar" : ""),
    [formaFamiliar, setFormaFamiliar] = useState(""),
    [naturezaFamiliar, setNaturezaFamiliar] = useState(""),
    [elapsed, setElapsed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const flight = useRef(false),
    ids = useRef<Record<string, string>>({});
  async function act(action: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const key = [
      version,
      combatVersion,
      action,
      spellId,
      formaFamiliar,
      naturezaFamiliar,
      value.current?.id,
    ].join(":");
    ids.current[key] ??= newId();
    try {
      const r = await api<{ character: Character }>(
        `/api/characters/${targetId ?? "me"}/features/${fonte}/ritual`,
        {
          method: "POST",
          body: {
            action,
            spellId: action === "start" ? spellId : undefined,
            ...(action === "start" && formasFamiliar ? { formaFamiliar, naturezaFamiliar } : {}),
            elapsedConfirmed: action === "complete" ? elapsed : undefined,
            ...(action === "complete" && formasFamiliar && elapsed ? { localFamiliarConfirmado: true } : {}),
            expectedVersion: version,
            expectedCombatVersion: combatVersion,
            operationId: ids.current[key],
          },
        },
      );
      onUpdated?.(r.character);
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível atualizar o ritual.",
      );
      await refresh();
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  if (!value.known.length && !value.current) return null;
  const current = value.current,
    choice = value.known.find((s) => s.id === spellId);
  return (
    <section className="bard-ritual">
      <h4>{formasFamiliar ? "Encontrar Familiar" : "Conjuração Ritual"}</h4>
      <p>
        Tempo normal da magia mais dez minutos, sem
        gastar espaço. O ritual exige Concentração durante a conjuração e
        substitui a anterior. O Mestre conclui ou interrompe; os efeitos da
        magia são resolvidos com sua assistência.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {current ? (
        <>
          <p role="status">
            {current.name} ·{" "}
            {current.interrupted
              ? "Interrompido"
              : current.status === "active"
                ? "Concluído · resolução assistida"
                : "Em conjuração"}
          </p>
          {current.status === "casting" && !current.interrupted ? (
            <>
              {combatVersion !== null ? (
                <>
                  <p>
                    Ações dedicadas: {current.steps}/{current.requiredTurns}.
                    Sem dedicar a Ação, o ritual é interrompido no fim do turno.
                  </p>
                  <button
                    className="btn btn-small"
                    disabled={busy}
                    onClick={() => void act("continue")}
                  >
                    Continuar ritual com Ação
                  </button>
                </>
              ) : null}
              {master ? (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={elapsed}
                      disabled={busy}
                      onChange={(e) => setElapsed(e.target.checked)}
                    />
                    Confirmo que o tempo de conjuração foi cumprido
                    {formasFamiliar ? " e que há um espaço desocupado a até 3 m do Bruxo" : ""}
                  </label>
                  <button
                    className="btn btn-small"
                    disabled={
                      busy ||
                      !elapsed ||
                      (combatVersion !== null &&
                        current.steps < current.requiredTurns)
                    }
                    onClick={() => void act("complete")}
                  >
                    Concluir ritual
                  </button>
                </>
              ) : (
                <p>Aguardando conclusão pelo Mestre.</p>
              )}
            </>
          ) : null}
          <button
            className="btn btn-small"
            disabled={busy}
            onClick={() => void act("end")}
          >
            {current.status === "active"
              ? "Encerrar registro do ritual"
              : "Interromper ritual"}
          </button>
        </>
      ) : (
        <>
          {formasFamiliar ? <label className="field">
            <span>Forma do familiar</span>
            <select value={formaFamiliar} disabled={busy} onChange={evento => setFormaFamiliar(evento.target.value)}>
              <option value="">Escolha a forma</option>
              {formasFamiliar.map(forma => <option key={forma.key} value={forma.key}>{forma.nome}</option>)}
            </select>
          </label> : <label className="field">
            <span>Ritual conhecido</span>
            <select
              value={spellId}
              disabled={busy}
              onChange={(e) => setSpellId(e.target.value)}
            >
              <option value="">Escolha um ritual</option>
              {value.known.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>}
          {naturezasFamiliar && <label className="field">
            <span>Natureza do familiar</span>
            <select value={naturezaFamiliar} disabled={busy} onChange={evento => setNaturezaFamiliar(evento.target.value)}>
              <option value="">Escolha a natureza</option>
              {naturezasFamiliar.map(natureza => <option key={natureza.key} value={natureza.key}>{natureza.nome}</option>)}
            </select>
          </label>}
          {choice ? (
            <p>
              {choice.castingTime} + 10 minutos. {choice.description}
            </p>
          ) : null}
          <button
            className="btn btn-small"
            disabled={busy || !choice || Boolean(formasFamiliar && (!formaFamiliar || !naturezaFamiliar))}
            onClick={() => void act("start")}
          >
            Anunciar ritual
          </button>
        </>
      )}
    </section>
  );
}
