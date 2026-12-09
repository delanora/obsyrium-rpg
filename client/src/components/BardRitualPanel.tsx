import { useRef, useState } from "react";
import { api } from "../api";
import { newId } from "../utils";
import type { Character } from "../types";
import type { CastResourceOption } from "../spellcastingApi";
export interface BardRitualOptions {
  espacos?: CastResourceOption[];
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
    espacoFamiliar?: Pick<CastResourceOption, "kind" | "level">;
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
  fonte?: "bard" | "warlock" | "tome";
  formasFamiliar?: { key: string; nome: string }[];
  naturezasFamiliar?: { key: string; nome: string }[];
}) {
  const [spellId, setSpellId] = useState(fonte === "warlock" ? "find-familiar" : ""),
    [formaFamiliar, setFormaFamiliar] = useState(""),
    [naturezaFamiliar, setNaturezaFamiliar] = useState(""),
    [modoFamiliar, setModoFamiliar] = useState("ritual"),
    [elapsed, setElapsed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const espacoFamiliar = value.espacos?.find(espaco => `${espaco.kind}:${espaco.level}` === modoFamiliar);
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
      modoFamiliar,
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
            ...(action === "start" && espacoFamiliar
              ? { espacoFamiliar: { kind: espacoFamiliar.kind, level: espacoFamiliar.level } } : {}),
            elapsedConfirmed: action === "complete" ? elapsed : undefined,
            ...(action === "complete" && formasFamiliar && elapsed ? { localFamiliarConfirmado: true } : {}),
            expectedVersion: version,
            expectedCombatVersion: combatVersion,
            operationId: ids.current[key],
          },
        },
      );
      if (action !== "continue") setElapsed(false);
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
  const conjuracaoComEspaco = Boolean(current?.espacoFamiliar);
  const nomeDaConjuracao = conjuracaoComEspaco ? "conjuração" : "ritual";
  return (
    <section className="bard-ritual">
      <h4>{formasFamiliar ? "Encontrar Familiar" : "Conjuração Ritual"}</h4>
      {formasFamiliar ? <p>
        Ritual de 1 hora e 10 minutos ou conjuração de 1 hora com espaço de magia.
        As duas opções exigem Concentração. O Mestre confirma a conclusão.
      </p> : <p>
        Tempo normal da magia mais dez minutos, sem
        gastar espaço. O ritual exige Concentração durante a conjuração e
        substitui a anterior. O Mestre conclui ou interrompe; os efeitos da
        magia são resolvidos com sua assistência.
      </p>}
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
            {conjuracaoComEspaco && ` · Espaço de nível ${current.espacoFamiliar?.level} na conclusão`}
          </p>
          {current.status === "casting" && !current.interrupted ? (
            <>
              {combatVersion !== null ? (
                <>
                  <p>
                    Ações dedicadas: {current.steps}/{current.requiredTurns}.
                    Sem dedicar a Ação, a conjuração é interrompida no fim do turno.
                  </p>
                  <button
                    className="btn btn-small"
                    disabled={busy}
                    onClick={() => void act("continue")}
                  >
                    Continuar {nomeDaConjuracao} com Ação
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
                    {conjuracaoComEspaco ? "Concluir conjuração" : "Concluir ritual"}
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
              ? `Encerrar registro ${conjuracaoComEspaco ? "da" : "do"} ${nomeDaConjuracao}`
              : `Interromper ${nomeDaConjuracao}`}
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
          {formasFamiliar && <label className="field">
            <span>Modo de conjuração</span>
            <select value={modoFamiliar} disabled={busy} onChange={evento => setModoFamiliar(evento.target.value)}>
              <option value="ritual">Ritual · 1 h 10 min</option>
              {value.espacos?.map(espaco => <option key={`${espaco.kind}:${espaco.level}`} value={`${espaco.kind}:${espaco.level}`}>
                Conjuração · {espaco.label} · 1 h ({espaco.remaining}/{espaco.max})
              </option>)}
            </select>
          </label>}
          {choice ? (
            <p>
              {formasFamiliar ? choice.description : `${choice.castingTime} + 10 minutos. ${choice.description}`}
            </p>
          ) : null}
          <button
            className="btn btn-small"
            disabled={busy || !choice || Boolean(formasFamiliar &&
              (!formaFamiliar || !naturezaFamiliar || (modoFamiliar !== "ritual" && !espacoFamiliar)))}
            onClick={() => void act("start")}
          >
            {espacoFamiliar ? "Anunciar conjuração" : "Anunciar ritual"}
          </button>
        </>
      )}
    </section>
  );
}
