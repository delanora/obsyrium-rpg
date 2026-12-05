import { useBardDialogFocus } from "./useBardDialogFocus";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { newId } from "../utils";
type Invite = {
  id: string;
  bardName: string;
  version: number;
  canUse: boolean;
  canCancel: boolean;
  privateRoll: boolean;
  label: string;
  total: number | null;
  natural: number | null;
};
type Bard = {
  id: string;
  name: string;
  version: number;
  reactionUsed: boolean;
};
type Roll = {
  reference: { storage: "character" | "mechanical"; id: string };
  id: string;
  label: string;
  name: string;
  total: number;
  privateRoll: boolean;
};
type Options = { pending: Invite[]; bards: Bard[]; rolls: Roll[] };
/** Abertura assistida pelo Mestre; o jogador nunca recebe valores de teste privado. */
export function BardExplorationWords({
  master,
  refreshKey,
  controlsVisible = false,
}: {
  master: boolean;
  refreshKey?: string;
  controlsVisible?: boolean;
}) {
  const [options, setOptions] = useState<Options>({
      pending: [],
      bards: [],
      rolls: [],
    }),
    [expanded, setExpanded] = useState(false),
    [bardId, setBard] = useState(""),
    [rollId, setRoll] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const flight = useRef(false),
    ids = useRef<Record<string, string>>({});
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(
      controlsVisible
        ? document.getElementById("dice-bard-exploration-slot")
        : null,
    );
  }, [controlsVisible]);
  const refresh = () =>
    api<Options>("/api/dice/bard/exploration")
      .then(setOptions)
      .catch(() => {});
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2500);
    return () => clearInterval(timer);
  }, [master, refreshKey]);
  async function run(path: string, body: object, key: string) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    ids.current[key] ??= newId();
    try {
      await api("/api/dice/bard/exploration/" + path, {
        method: "POST",
        body: { ...body, operationId: ids.current[key] },
      });
      setConfirmed(false);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível concluir.");
      await refresh();
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }
  const chosen = options.bards.find((b) => b.id === bardId),
    roll = options.rolls.find((r) => r.reference.id === rollId),
    invite = options.pending.find((p) => p.canUse);
  const focus = useBardDialogFocus(invite?.id);
  return (
    <>
      {master && slot
        ? createPortal(
            <div className="dice-exploration-controls">
              <button
                className="btn btn-small"
                onClick={() => setExpanded(!expanded)}
              >
                Palavras na exploração
              </button>
              {expanded ? (
                <section className="section">
                  <h3>Oportunidade de Palavras</h3>
                  <label>
                    Bardo
                    <select
                      value={bardId}
                      onChange={(e) => setBard(e.target.value)}
                    >
                      <option value="">Selecione</option>
                      {options.bards.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                          {b.reactionUsed ? " · Reação gasta" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Teste já rolado
                    <select
                      value={rollId}
                      onChange={(e) => setRoll(e.target.value)}
                    >
                      <option value="">Selecione</option>
                      {options.rolls.map((r) => (
                        <option key={r.reference.id} value={r.reference.id}>
                          {r.name} · {r.label} · {r.total}
                          {r.privateRoll ? " · privado" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    Confirmo que ainda não determinei sucesso/falha, que o Bardo
                    vê o alvo a até 18 m, que ele ouve e não é imune a encanto,
                    e que a Reação está disponível.
                  </label>
                  <button
                    className="btn"
                    disabled={
                      busy ||
                      !chosen ||
                      chosen.reactionUsed ||
                      !roll ||
                      !confirmed
                    }
                    onClick={() =>
                      chosen &&
                      roll &&
                      void run(
                        "open",
                        {
                          reference: roll.reference,
                          bardId: chosen.id,
                          expectedBardVersion: chosen.version,
                          confirmation: {
                            beforeVerdict: true,
                            canSee: true,
                            canHear: true,
                            withinRange: true,
                            notCharmImmune: true,
                            reactionAvailable: true,
                          },
                        },
                        "open" + roll.reference.id + chosen.id + chosen.version,
                      )
                    }
                  >
                    Abrir oportunidade
                  </button>
                  {chosen?.reactionUsed ? (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          "reset-reaction",
                          {
                            bardId: chosen.id,
                            expectedVersion: chosen.version,
                            confirmNewReaction: true,
                          },
                          "reset" + chosen.id + chosen.version,
                        )
                      }
                    >
                      Confirmar renovação da Reação
                    </button>
                  ) : null}
                  {options.pending
                    .filter((p) => p.canCancel)
                    .map((p) => (
                      <p key={p.id}>
                        {p.bardName}: aguardando decisão{" "}
                        <button
                          className="btn btn-small"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              "decide",
                              {
                                id: p.id,
                                expectedVersion: p.version,
                                action: "cancel",
                              },
                              p.id + "cancel",
                            )
                          }
                        >
                          Cancelar oportunidade
                        </button>
                      </p>
                    ))}
                  {error ? <p role="alert">{error}</p> : null}
                </section>
              ) : null}
            </div>,
            slot,
          )
        : null}
      {invite
        ? createPortal(
            <div className="modal-backdrop">
              <section
                {...focus}
                className="modal"
                role="dialog"
                aria-modal="true"
                aria-label="Palavras na exploração"
              >
                <h3>Palavras de Interrupção</h3>
                <p>
                  {invite.label}
                  {invite.privateRoll
                    ? ""
                    : ` · d20 ${invite.natural} · total provisório ${invite.total}`}
                </p>
                <p>
                  O Mestre confirmou a elegibilidade. Usar consome um uso de
                  Inspiração e sua Reação.
                </p>
                {error ? <p role="alert">{error}</p> : null}
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      "decide",
                      {
                        id: invite.id,
                        expectedVersion: invite.version,
                        action: "use",
                      },
                      invite.id + "use",
                    )
                  }
                >
                  Usar Palavras de Interrupção
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      "decide",
                      {
                        id: invite.id,
                        expectedVersion: invite.version,
                        action: "decline",
                      },
                      invite.id + "decline",
                    )
                  }
                >
                  Não reagir
                </button>
              </section>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
