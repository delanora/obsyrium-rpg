import { useRef, useState } from "react";
import { api } from "../../api";
import { newId } from "../../utils";
import { notifyResolutionRequestsChanged } from "../resolutionApi";
import type { CombatResolutionCardDto } from "../../types";
/** Apenas intenções: o servidor decide elegibilidade, dado, custos e resultado. */
export function CuttingWordsCard({
  value,
  disabled,
}: {
  value: NonNullable<CombatResolutionCardDto["cuttingWords"]>;
  disabled: boolean;
}) {
  const [componentIndex, setComponentIndex] = useState<number | undefined>(
    undefined,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const flight = useRef(false),
    ids = useRef<Record<string, string>>({});
  async function act(action: string, applies?: boolean) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const key = action + String(applies) + String(componentIndex);
    ids.current[key] ??= newId();
    try {
      await api(`/api/combat/cutting-words/${value.combatId}/${value.id}`, {
        method: "POST",
        body: {
          action,
          applies,
          ...(value.context === "damage" && action === "use"
            ? {
                damageComponentIndex:
                  componentIndex ??
                  (value.damageComponents?.length === 1 ? 0 : undefined),
              }
            : {}),
          expectedVersion: value.characterVersion,
          expectedCombatVersion: value.combatVersion,
          operationId: ids.current[key],
        },
      });
      notifyResolutionRequestsChanged();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível resolver a reação.",
      );
      notifyResolutionRequestsChanged();
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  return (
    <article className="resolution-card" aria-label="Palavras de Interrupção">
      <h3>Palavras de Interrupção · {value.name}</h3>
      <p>
        {value.rollerName} · {value.attackName}
      </p>
      <p>
        {value.privateRoll ? "O Mestre abriu esta oportunidade sem revelar a rolagem ou seu resultado." : value.context === "damage" ? (
          `Dano rolado: ${value.total}. Ainda não aplicado.`
        ) : (
          <>
            d20 {value.natural} · total provisório {value.total}.{" "}
            {value.context === "check"
              ? "O teste ainda não foi concluído."
              : "O acerto ainda não foi revelado."}
          </>
        )}
      </p>
      <p>
        Usar Reação e um uso de Inspiração para subtrair d{value.sides}{" "}
        {value.context === "damage"
          ? "da parcela escolhida, antes das resistências. A parcela pode cair até zero."
          : value.context === "check"
            ? "deste teste."
            : "deste ataque."}
      </p>
      {value.context === "damage" ? (
        <fieldset className="cutting-words-components">
          <legend>Parcela de dano</legend>
          {value.damageComponents?.map((c) => (
            <label key={c.index}>
              <input
                type="radio"
                name={`parcela-${value.id}`}
                checked={
                  (componentIndex ??
                    (value.damageComponents?.length === 1 ? 0 : undefined)) ===
                  c.index
                }
                disabled={disabled || busy || !value.canUse || c.total <= 0}
                onChange={() => setComponentIndex(c.index)}
              />
              {c.type ?? "Sem tipo"} · {c.total}
            </label>
          ))}
        </fieldset>
      ) : null}
      {value.needsConfirmation ? (
        <p>
          O Mestre confirma visão, alcance de 18 m, audição e que o alvo não é
          imune a encanto.
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {value.canConfirm ? (
        <button
          className="btn btn-small"
          disabled={disabled || busy}
          onClick={() => void act("confirm", true)}
        >
          Confirmar elegibilidade
        </button>
      ) : null}
      {value.canUse ? (
        <button
          className="btn btn-small"
          disabled={
            disabled ||
            busy ||
            (value.context === "damage" &&
              value.damageComponents?.length !== 1 &&
              componentIndex === undefined)
          }
          onClick={() => void act("use")}
        >
          Usar Palavras de Interrupção
        </button>
      ) : null}
      {value.canDecline ? (
        <button
          className="btn btn-small"
          disabled={disabled || busy}
          onClick={() => void act("decline")}
        >
          Não reagir
        </button>
      ) : null}
      {value.canCancel ? (
        <button
          className="btn btn-small"
          disabled={disabled || busy}
          onClick={() => void act("cancel")}
        >
          {value.context === "check" ? "Cancelar teste" : "Cancelar ataque"}
        </button>
      ) : null}
    </article>
  );
}
