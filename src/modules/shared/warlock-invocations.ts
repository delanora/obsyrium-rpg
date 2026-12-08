import { HttpError } from '../../lib/http-error.js';
import { featureChoiceInfo, getClassDefinition, getMulticlassFeatures, normalizeClassEntries, normalizeClassState } from './classes/index.js';

type Escolhas = Record<string, string[]>;
type Troca = { anterior: string; nova: string };

const bruxo = () => getClassDefinition('warlock')!;
const eInvocacao = (id: string) => id === 'eldritch-invocations' || /^eldritch-invocations-(5|7|9|12|15|18)$/.test(id);

/** Considera somente concessões e pré-requisitos vigentes. */
export function invocacoesConhecidas(ficha: { classes: unknown; classState: unknown }) {
  const classes = normalizeClassEntries(ficha.classes);
  const nivel = classes.find(classe => classe.classKey === 'warlock')?.level ?? 0;
  const { choices } = normalizeClassState(ficha.classState);
  return new Set(getMulticlassFeatures(classes)
    .filter(feature => feature.classKey === 'warlock' && eInvocacao(feature.id))
    .flatMap(feature => (feature.choice?.options ?? []).filter(opcao =>
      choices[feature.id]?.includes(opcao.key) && (opcao.requiresLevel ?? 0) <= nivel &&
      (!opcao.requiresPact || choices['pact-boon']?.includes(opcao.requiresPact)),
    ).map(opcao => opcao.key)));
}

export function concessoesDeInvocacao(nivel: number, escolhas: Escolhas) {
  return bruxo().features.filter(caracteristica => caracteristica.level < nivel &&
    eInvocacao(caracteristica.id) && escolhas[caracteristica.id]?.length);
}

function candidatas(nivel: number, escolhas: Escolhas, magias: ReadonlySet<string>) {
  const conhecidas = new Set(Object.entries(escolhas).filter(([id]) => eInvocacao(id)).flatMap(([, chaves]) => chaves));
  return (featureChoiceInfo(bruxo(), escolhas, '', { knownSpells: magias }, nivel)
    .find(item => item.featureId === 'eldritch-invocations')?.options ?? [])
    .filter(opcao => !conhecidas.has(opcao.key));
}

export function opcoesTrocaInvocacao(nivel: number, escolhas: Escolhas, magias: ReadonlySet<string>) {
  const concessoes = concessoesDeInvocacao(nivel, escolhas);
  if (!concessoes.length || nivel > 20) return undefined;
  const conhecidas = concessoes.flatMap(concessao =>
    (escolhas[concessao.id] ?? []).map(key => ({
      key, name: concessao.choice?.options.find(opcao => opcao.key === key)?.name ?? key,
    })));
  const pactos = nivel === 3 && !escolhas['pact-boon']?.length
    ? Object.fromEntries(['blade', 'chain', 'tome'].map(pacto =>
        [pacto, candidatas(nivel, { ...escolhas, 'pact-boon': [pacto] }, magias)]))
    : undefined;
  return { conhecidas, opcoes: candidatas(nivel, escolhas, magias), pactos };
}

export function trocarInvocacaoNoLevelUp(
  classe: string, nivel: number, anteriores: Escolhas, atuais: Escolhas, pedido: Troca, magias: ReadonlySet<string>,
) {
  const concessao = classe === 'warlock' && nivel <= 20
    ? concessoesDeInvocacao(nivel, anteriores).find(item => anteriores[item.id]?.includes(pedido.anterior)) : undefined;
  if (!concessao || !candidatas(nivel, atuais, magias).some(opcao => opcao.key === pedido.nova)) {
    throw new HttpError('Escolha uma invocação conhecida e uma substituta elegível e ainda desconhecida.', 400, 'INVALID_INVOCATION_REPLACEMENT');
  }
  return {
    escolhas: {
      ...atuais,
      [concessao.id]: atuais[concessao.id]!.map(chave => chave === pedido.anterior ? pedido.nova : chave),
    },
    registro: { ...pedido, concessao: concessao.id },
  };
}
