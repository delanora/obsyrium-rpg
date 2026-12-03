import { useEffect, useState, useRef } from "react";
import {
  fetchBardPerformance,
  useBardPerformance,
  type BardPerformanceOptions,
} from "../bardPerformanceApi";
import { useSheetAccess } from "../readonly";
import type { Character } from "../types";
import { BardicInspirationDialog } from "./BardicInspirationDialog";
export function BardPerformancePanel({
  character,
  master = false,
  onUpdated,
  refreshKey,
}: {
  character: Character;
  master?: boolean;
  onUpdated?: (c: Character) => void;
  refreshKey?: string | number;
}) {
  const { readOnly } = useSheetAccess(),
    id = master ? character.id : undefined;
  const [options, setOptions] = useState<BardPerformanceOptions | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [target, setTarget] = useState(""),
    [inspiration, setInspiration] = useState(false);
  const inFlight = useRef(false);
  const refresh = () =>
    fetchBardPerformance(id)
      .then(setOptions)
      .catch((e) => setError(e.message));
  useEffect(() => {
    void refresh();
  }, [character.id, character.version, master, refreshKey]);
  async function run(action: string, extra: Record<string, unknown> = {}) {
    if (inFlight.current || busy || !options) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await useBardPerformance(options.version, action, extra, id);
      onUpdated?.(r.character);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível concluir.");
      await refresh();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="bard-performance-panel">
      <h3>Arte do Bardo</h3>
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {options ? (
        <>
          {!readOnly ? (
            <button
              className="btn btn-small"
              onClick={() => setInspiration(true)}
            >
              Inspiração de Bardo
            </button>
          ) : null}
          {options.level >= 2 ? (
            <div>
              <h4>Canção de Descanso</h4>
              <p>
                O Bardo indica a apresentação; o Mestre confirma quem ouviu. A
                cura acontece ao concluir a pausa, somente para quem gastou Dado
                de Vida. A Canção não acumula: o Mestre escolhe a apresentação
                ou confirma que não se aplica.
              </p>
              {options.ownRest && !readOnly ? (
                <button
                  className="btn btn-small"
                  disabled={busy || !options.canPresent}
                  onClick={() =>
                    void run(
                      options.ownRest!.declared
                        ? "song-cancel"
                        : "song-declare",
                      { sessionId: options.ownRest!.id },
                    )
                  }
                >
                  {options.ownRest.declared
                    ? "Retirar apresentação desta pausa"
                    : "Indicar apresentação nesta pausa"}
                </button>
              ) : (
                <p className="muted">
                  Inicie seu Descanso Curto para indicar a apresentação.
                </p>
              )}
              {master && !readOnly
                ? options.songListeners.map((l) => (
                    <div key={l.sessionId}>
                      <span>{l.name}</span>
                      <button
                        className="btn btn-small"
                        disabled={busy}
                        onClick={() =>
                          void run("song-listener", {
                            listenerCharacterId: l.characterId,
                            listenerVersion: l.version,
                            sessionId: l.sessionId,
                            applies: true,
                          })
                        }
                      >
                        {l.confirmed
                          ? "Ouvinte confirmado"
                          : "Confirmar que ouviu a apresentação"}
                      </button>
                      <button
                        className="btn btn-small"
                        disabled={busy}
                        onClick={() =>
                          void run("song-listener", {
                            listenerCharacterId: l.characterId,
                            listenerVersion: l.version,
                            sessionId: l.sessionId,
                            applies: false,
                          })
                        }
                      >
                        {l.decision === "declined"
                          ? "Sem Canção confirmado"
                          : "Não recebe Canção nesta pausa"}
                      </button>
                    </div>
                  ))
                : null}
            </div>
          ) : null}
          {options.level >= 6 ? (
            <div>
              <h4>Contra-encanto</h4>
              <p>
                Ação para apresentar, sem Concentração. Concede vantagem em
                salvaguardas contra encanto ou medo a aliados a até 9 m capazes
                de ouvir. A apresentação pode ser encerrada sem gastar Ação.
              </p>
              <p className="muted">
                {options.countercharm
                  ? "Apresentação ativa; até o fim do próximo turno. Na exploração, o Mestre acompanha o tempo."
                  : "Apresentação inativa."}
              </p>
              {!readOnly ? (
                <button
                  className="btn btn-small"
                  disabled={
                    busy || (!options.countercharm && !options.canPresent)
                  }
                  onClick={() =>
                    void run(
                      options.countercharm ? "counter-end" : "counter-start",
                    )
                  }
                >
                  {options.countercharm
                    ? "Encerrar Contra-encanto"
                    : "Iniciar Contra-encanto · Ação"}
                </button>
              ) : null}
              {master && !readOnly && options.countercharm ? (
                <div>
                  <label>
                    Ouvinte
                    <select
                      aria-label="Ouvinte de Contra-encanto"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                    >
                      <option value="">— escolha —</option>
                      {options.targets.map((t) => (
                        <option
                          key={t.kind + ":" + t.id}
                          value={t.kind + ":" + t.id}
                        >
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {[true, false].map((applies) => (
                    <button
                      key={String(applies)}
                      className="btn btn-small"
                      disabled={busy || !target}
                      onClick={() => {
                        const t = options.targets.find(
                          (t) => t.kind + ":" + t.id === target,
                        );
                        if (t)
                          void run("counter-listener", {
                            target: { kind: t.kind, id: t.id },
                            applies,
                          });
                      }}
                    >
                      {applies
                        ? "Confirmar aliado, alcance e audição"
                        : "Benefício não se aplica"}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {master && !readOnly ? (
            <label>
              <input
                type="checkbox"
                checked={options.soundBlocked}
                disabled={busy}
                onChange={(e) =>
                  void run("sound-block", { applies: e.target.checked })
                }
              />{" "}
              Apresentação impedida por silêncio (confirmação do Mestre)
            </label>
          ) : null}
        </>
      ) : (
        <p>Consultando recursos…</p>
      )}
      {inspiration ? (
        <BardicInspirationDialog
          onClose={() => setInspiration(false)}
          onCharacter={(c) => onUpdated?.(c)}
          targetBardId={id}
          master={master}
        />
      ) : null}
    </section>
  );
}
