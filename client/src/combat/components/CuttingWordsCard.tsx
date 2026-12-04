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
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const flight = useRef(false),
    ids = useRef<Record<string, string>>({});
  async function act(action: string, applies?: boolean) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    const key = action + String(applies);
    ids.current[key] ??= newId();
    try {
      await api(`/api/combat/cutting-words/${value.combatId}/${value.id}`, {
        method: "POST",
        body: {
          action,
          applies,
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
        d20 {value.natural} · total provisório {value.total}. {value.context==='check'?'O teste ainda não foi concluído.':'O acerto ainda não foi revelado.'}
      </p>
      <p>
        Usar Reação e um uso de Inspiração para subtrair d{value.sides} {value.context==='check'?'deste teste.':'deste ataque.'}
      </p>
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
          disabled={disabled || busy}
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
          {value.context==='check'?'Cancelar teste':'Cancelar ataque'}
        </button>
      ) : null}
    </article>
  );
}
