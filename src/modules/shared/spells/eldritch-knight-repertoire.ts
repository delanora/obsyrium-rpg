import { getSpell } from './index.js';
import { THIRD_CASTER_FREE_LEVELS, THIRD_CASTER_SCHOOLS } from './class-lists.js';
import { thirdCasterSpellcastingLimits } from './class-tables.js';

export interface ConcessaoArcana {
  indice: number;
  substituidaNoNivel?: number;
}

type MagiaAnterior = { id: string; fighterGrant?: ConcessaoArcana };
type Concessao = { indice: number; nivel: number; livre: boolean; circuloMaximo: number };

export function concessoesArcanas(nivel: number): Concessao[] {
  const resultado: Concessao[] = [];
  for (let atual = 3; atual <= nivel; atual++) {
    const limites = thirdCasterSpellcastingLimits('eldritch-knight', atual);
    const quantidade = limites.spellsKnown ?? 0;
    while (resultado.length < quantidade) {
      resultado.push({
        indice: resultado.length,
        nivel: atual,
        livre: resultado.length === quantidade - 1 && THIRD_CASTER_FREE_LEVELS['eldritch-knight'].includes(atual),
        circuloMaximo: limites.maxSpellLevel,
      });
    }
  }
  return resultado;
}

function podeOcupar(id: string, concessao: Concessao, retroativo: boolean) {
  const magia = getSpell(id);
  return !!magia && magia.level > 0 && (retroativo || magia.level <= concessao.circuloMaximo) &&
    (concessao.livre || THIRD_CASTER_SCHOOLS['eldritch-knight'].includes(magia.school));
}

function distribuir(ids: string[], disponiveis: Concessao[], retroativo: boolean) {
  const vagas = [...disponiveis].sort((a, b) => Number(a.livre) - Number(b.livre) || a.nivel - b.nivel);
  const alocadas = new Map<number, string>();
  function alocar(id: string, visitadas: Set<number>): boolean {
    for (const vaga of vagas) {
      if (visitadas.has(vaga.indice) || !podeOcupar(id, vaga, retroativo)) continue;
      visitadas.add(vaga.indice);
      const outra = alocadas.get(vaga.indice);
      if (outra && !alocar(outra, visitadas)) continue;
      alocadas.set(vaga.indice, id);
      return true;
    }
    return false;
  }
  // Um caminho alternativo pode liberar a vaga de círculo/escola requerida
  // sem mudar as concessões já persistidas das magias conhecidas.
  for (const id of ids) if (!alocar(id, new Set())) return null;
  return new Map<string, ConcessaoArcana>([...alocadas].map(([indice, id]) => [id, { indice }]));
}

/** Concessões já gravadas mantêm a escola e uma substituição por nível de Guerreiro. */
export function reconciliarConcessoesArcanas(nivel: number, anteriores: MagiaAnterior[], selecao: string[]) {
  const concessoes = concessoesArcanas(nivel);
  const atribuicoes = new Map<string, ConcessaoArcana>();
  const indices = new Set<number>();
  const legadas: string[] = [];
  const idsNovos = new Set(selecao);
  const selecaoDeCirculo = selecao.filter(id => (getSpell(id)?.level ?? 0) > 0);
  const erro = (error: string) => ({ error, grants: new Map<string, ConcessaoArcana>() });

  for (const magia of anteriores) {
    const catalogo = getSpell(magia.id);
    if (!catalogo) continue;
    if (catalogo.level === 0) {
      if (!idsNovos.has(magia.id)) return erro('Os truques já conhecidos do Cavaleiro Arcano são mantidos.');
      continue;
    }
    const indice = magia.fighterGrant?.indice;
    if (indice !== undefined && !concessoes[indice]) continue;
    if (indice !== undefined && !indices.has(indice) && podeOcupar(magia.id, concessoes[indice], true)) {
      indices.add(indice);
      atribuicoes.set(magia.id, magia.fighterGrant!);
    } else {
      legadas.push(magia.id);
    }
  }

  // Fichas antigas tinham apenas a lista. Inferimos as concessões uma vez
  // usando as escolas e mantemos as que forem salvas no formato novo.
  const disponiveis = concessoes.filter(concessao => !indices.has(concessao.indice));
  const inferidas = distribuir(legadas, disponiveis, true) ??
    distribuir(legadas.filter(id => idsNovos.has(id)), disponiveis, true);
  if (!inferidas) return erro('Revise as magias legadas que ultrapassam as concessões do Cavaleiro Arcano.');
  for (const [id, concessao] of inferidas) {
    indices.add(concessao.indice);
    atribuicoes.set(id, concessao);
  }
  const removidas = [...atribuicoes].filter(([id]) => !idsNovos.has(id));
  const novas = selecaoDeCirculo.filter(id => !atribuicoes.has(id));
  const vagas = concessoes.filter(concessao => !indices.has(concessao.indice));

  if (!removidas.length) {
    const novasConcessoes = distribuir(novas, vagas, false);
    if (!novasConcessoes) return erro('As novas magias precisam respeitar a escola e o círculo de cada concessão.');
    return { error: null, grants: new Map([...atribuicoes, ...novasConcessoes]) };
  }
  if (nivel === 3 || removidas.length !== 1 ||
      [...atribuicoes.values()].some(concessao => concessao.substituidaNoNivel === nivel))
    return erro('Você pode substituir somente uma magia conhecida a cada novo nível de Guerreiro após o 3º.');

  const [idAnterior, anterior] = removidas[0];
  for (const candidata of novas) {
    const concessao = concessoes[anterior.indice];
    if (!concessao || concessao.nivel >= nivel || !podeOcupar(candidata, concessao, true)) continue;
    const aprendidas = distribuir(novas.filter(id => id !== candidata), vagas, false);
    if (!aprendidas) continue;
    atribuicoes.delete(idAnterior);
    atribuicoes.set(candidata, { indice: anterior.indice, substituidaNoNivel: nivel });
    return { error: null, grants: new Map([...atribuicoes, ...aprendidas]) };
  }
  return erro('Substitua a magia por outra permitida na concessão original. Apenas uma concessão livre aceita outras escolas.');
}
