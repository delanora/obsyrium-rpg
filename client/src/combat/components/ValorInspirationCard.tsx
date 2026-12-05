import { useRef, useState } from "react";
import { api } from "../../api";
import { newId } from "../../utils";
import { notifyResolutionRequestsChanged } from "../resolutionApi";
import type { CombatResolutionCardDto } from "../../types";
export function ValorInspirationCard({
  value,
  disabled,
}: {
  value: NonNullable<CombatResolutionCardDto["combatInspiration"]>;
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [index, setIndex] = useState<number | undefined>(),
    [error, setError] = useState("");
  const flight = useRef(false),
    ids = useRef<Record<string, string>>({});
  async function act(action: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const key = action + index;
    ids.current[key] ??= newId();
    try {
      await api(
        `/api/combat/valor-inspiration/${value.combatId}/${value.operationId}`,
        {
          method: "POST",
          body: {
            action,
            damageComponentIndex:
              value.kind === "damage" && action === "use"
                ? (index ?? (value.components.length === 1 ? 0 : undefined))
                : undefined,
            expectedCombatVersion: value.combatVersion,
            expectedVersion: value.characterVersion,
            operationId: ids.current[key],
          },
        },
      );
      notifyResolutionRequestsChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível decidir.");
      notifyResolutionRequestsChanged();
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  return (
    <article className="resolution-card" aria-label="Inspiração de Combate">
      <h3>
        Inspiração de Combate · {value.kind === "armor" ? "Defesa" : "Dano"}
      </h3>
      <p>{value.label}</p>
      <p>
        {value.kind === "armor"
          ? `d20 ${value.natural} · total provisório ${value.total}. O acerto ainda não foi revelado.`
          : `Dano rolado: ${value.total}. Ainda não aplicado.`}
      </p>
      <p>
        {value.kind === "armor"
          ? `Gastar o dado recebido e sua Reação para somar d${value.sides} à CA contra este ataque.`
          : `Gastar o dado recebido para somar ${value.critical ? "2d" : "d"}${value.sides} à parcela escolhida antes das resistências. Não usa Ação Bônus nem Reação.`}
      </p>
      {value.kind === "damage" ? (
        <fieldset className="cutting-words-components">
          <legend>Parcela de dano de arma</legend>
          {value.components.map((c) => (
            <label key={c.index}>
              <input
                type="radio"
                name={`valor-${value.operationId}`}
                disabled={!value.canDecide || disabled || busy}
                checked={
                  (index ?? (value.components.length === 1 ? 0 : undefined)) ===
                  c.index
                }
                onChange={() => setIndex(c.index)}
              />
              {c.type ?? "Sem tipo"} · {c.total}
            </label>
          ))}
        </fieldset>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {value.canDecide ? (
        <button
          className="btn btn-small"
          disabled={
            busy ||
            disabled ||
            (value.kind === "damage" &&
              value.components.length > 1 &&
              index === undefined)
          }
          onClick={() => void act("use")}
        >
          Usar Inspiração de Combate
        </button>
      ) : null}
      {value.canDecide || value.canCancel ? (
        <button
          className="btn btn-small"
          disabled={busy || disabled}
          onClick={() => void act("decline")}
        >
          Continuar sem usar
        </button>
      ) : null}
      {value.canCancel ? (
        <button
          className="btn btn-small"
          disabled={busy || disabled}
          onClick={() => void act("cancel")}
        >
          Cancelar ataque
        </button>
      ) : null}
    </article>
  );
}
