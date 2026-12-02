import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Character } from '../types';
import { BarbarianPanel } from './BarbarianPanel';
/** A Hotbar abre os mesmos controles da ficha; os custos pertencem ao servidor. */
export function BarbarianDialog({ character, refreshKey, onClose, onCharacter, onFrenzyAttack }: {
    onFrenzyAttack: () => void;
    character: Character;
    refreshKey: number;
    onClose: () => void;
    onCharacter: (character: Character) => void;
}) {
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        box.current?.focus();
        const keyboard = (event: KeyboardEvent) => {
            if (event.key === 'Escape')
                onClose();
            if (event.key !== 'Tab' || !box.current)
                return;
            const controls = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled)')];
            const first = controls[0], last = controls.at(-1);
            if (event.shiftKey && (document.activeElement === first || document.activeElement === box.current)) {
                event.preventDefault();
                last?.focus();
            }
            else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            }
        };
        window.addEventListener('keydown', keyboard);
        return () => { window.removeEventListener('keydown', keyboard); previous?.focus(); };
    }, [onClose]);
    return createPortal(<div className="modal-backdrop"><div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Caminho da Fúria" className="modal barbarian-dialog">
    <button type="button" className="btn btn-small" aria-label="Fechar recursos do Bárbaro" onClick={onClose}>Fechar</button>
    <BarbarianPanel character={character} refreshKey={refreshKey} onUpdated={onCharacter} onFrenzyAttack={onFrenzyAttack}/>
  </div></div>, document.body);
}
