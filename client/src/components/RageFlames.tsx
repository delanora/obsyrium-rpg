import type { CSSProperties } from 'react';
/** Apresentação somente: o servidor confirma quando a Fúria começa/termina. */
export function RageFlames() { return <span className="rage-flames" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <i key={index} style={{ '--rage-angle': `${index * 360 / 14}deg`, '--rage-delay': `${-index * .17}s` } as CSSProperties}/>)}</span>; }
