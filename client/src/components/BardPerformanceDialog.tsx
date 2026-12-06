import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Character } from "../types";
import { BardPerformancePanel } from "./BardPerformancePanel";
/** A Hotbar abre os mesmos controles da ficha; os custos pertencem ao servidor. */
export function BardPerformanceDialog({
  character,
  refreshKey,
  onClose,
  onCharacter,
}: {
  character: Character;
  refreshKey: number;
  onClose: () => void;
  onCharacter: (character: Character) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const somenteAtaque = !character.classes.some(entry => entry.classKey === 'bard');
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab" || !box.current) return;
      const controls = [
        ...box.current.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input:not(:disabled),select:not(:disabled)",
        ),
      ];
      const first = controls[0],
        last = controls.at(-1);
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === box.current)
      ) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("keydown", keyboard);
      previous?.focus();
    };
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop">
      <div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={somenteAtaque ? 'Ataque após conjuração' : 'Arte do Bardo'}
        className="modal bard-performance-dialog"
      >
        <button
          type="button"
          className="btn btn-small"
          aria-label={somenteAtaque ? 'Fechar ataque após conjuração' : 'Fechar recursos do Bardo'}
          onClick={onClose}
        >
          Fechar
        </button>
        <BardPerformancePanel
          character={character}
          refreshKey={refreshKey}
          onUpdated={onCharacter}
          onlyAttackAfterCast={somenteAtaque}
        />
      </div>
    </div>,
    document.body,
  );
}
