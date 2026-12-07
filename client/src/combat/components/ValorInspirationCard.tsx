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
  const aparar = value.kind === 'parry';
  const parcelas = aparar ? value.components.filter(parcela => parcela.total > 0) : value.components;
  const escolheParcela = value.kind !== 'armor';
  const titulo = aparar ? "Aparar" : "Inspiração de Combate";
  const [busy, setBusy] = useState(false),
    [index, setIndex] = useState<number | undefined>(),
    [error, setError] = useState("");
  const selecionada = index ?? (parcelas.length === 1 ? parcelas[0]!.index : undefined);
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
              escolheParcela && action === "use"
                ? selecionada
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
    <article className="resolution-card" aria-label={titulo}>
      <h3>
        {titulo} · {value.kind === "damage" ? "Dano" : "Defesa"}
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
          : aparar ? "Use sua Reação para reduzir o dano pelo dado de superioridade mais seu modificador de Destreza."
          : `Gastar o dado recebido para somar ${value.critical ? "2d" : "d"}${value.sides} à parcela escolhida antes das resistências. Não usa Ação Bônus nem Reação.`}
      </p>
      {(value.kind === "damage" || aparar && parcelas.length > 1) ? (
        <fieldset className="cutting-words-components">
          <legend>{aparar ? "Qual parcela reduzir primeiro?" : "Parcela de dano de arma"}</legend>
          {parcelas.map((c) => (
            <label key={c.index}>
              <input
                type="radio"
                name={`valor-${value.operationId}`}
                disabled={!value.canDecide || disabled || busy}
                checked={
                  selecionada === c.index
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
            (escolheParcela && selecionada === undefined)
          }
          onClick={() => void act("use")}
        >
          Usar {titulo}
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
