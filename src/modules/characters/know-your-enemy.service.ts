import type { Character, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { targetArmorClassOf } from '../combat/attack-resolution.js';
import { effectArmorClassBonuses } from '../effects/effect-modifiers.js';
import { effectModifierSetFor } from '../effects/effects.service.js';
import { getMulticlassFeatures, normalizeClassEntries } from '../shared/classes.js';
import { effectiveAbilitiesOf } from './armor-class.js';
import { characterClassAdjustments } from './characters.dto.js';

const criterio = z.enum([
  'strength', 'dexterity', 'constitution', 'armorClass', 'hpCurrent', 'classLevels', 'fighterLevels',
]);
export const conhecerInimigoSchema = z.object({
  alvo: z.object({ kind: z.enum(['character', 'creature']), id: z.string().trim().min(1).max(120) }),
  criterios: z.tuple([criterio, criterio]).refine(([a, b]) => a !== b, 'Escolha duas características diferentes.'),
  minutoConfirmado: z.literal(true),
});

async function guerreiroElegivel(db: Prisma.TransactionClient, id: string) {
  const guerreiro = await db.character.findUnique({ where: { id } });
  if (!guerreiro || !getMulticlassFeatures(normalizeClassEntries(guerreiro.classes))
    .some(recurso => recurso.id === 'know-your-enemy')) {
    throw new HttpError('Conheça seu Inimigo exige Mestre da Batalha de nível 7 ou superior.', 409, 'CONFLICT');
  }
  return guerreiro;
}

/** Disponível exclusivamente na visão do Mestre. Entidades da exploração, sem instâncias do grid. */
export async function alvosDeObservacao(id: string) {
  return prisma.$transaction(async db => {
    await guerreiroElegivel(db, id);
    const selecao = { select: { id: true, name: true }, orderBy: { name: 'asc' as const } };
    const [personagens, criaturas] = await Promise.all([
      db.character.findMany({ ...selecao, where: { id: { not: id }, creationFinalized: true } }),
      db.creature.findMany(selecao),
    ]);
    return {
      alvos: [
        ...personagens.map(alvo => ({ ...alvo, kind: 'character' as const })),
        ...criaturas.map(alvo => ({ ...alvo, kind: 'creature' as const })),
      ],
    };
  });
}

function medidasDaFicha(ficha: Character) {
  const classes = normalizeClassEntries(ficha.classes);
  return {
    ...effectiveAbilitiesOf(ficha, characterClassAdjustments(ficha)),
    hpCurrent: ficha.hpCurrent,
    classLevels: classes.reduce((total, classe) => total + classe.level, 0),
    fighterLevels: classes.find(classe => classe.classKey === 'fighter')?.level ?? 0,
  };
}

/** O Mestre confirma o tempo e lê apenas a comparação para os dois critérios escolhidos. */
export async function conhecerInimigo(id: string, input: z.infer<typeof conhecerInimigoSchema>) {
  const { alvo, criterios } = input;
  if (alvo.kind === 'character' && alvo.id === id)
    throw new HttpError('Escolha outra criatura para observar.', 400, 'VALIDATION_ERROR');

  return prisma.$transaction(async db => {
    const guerreiro = await guerreiroElegivel(db, id);
    const emCombate = await db.combatant.findFirst({
      where: {
        combat: { status: { in: ['ACTIVE', 'PENDING_INITIATIVE'] } },
        OR: [{ characterId: id }, alvo.kind === 'character' ? { characterId: alvo.id } : { creatureId: alvo.id }],
      },
      select: { id: true },
    });
    if (emCombate) throw new HttpError('Conclua a observação fora de combate.', 409, 'CONFLICT');

    const estatisticas = alvo.kind === 'character'
      ? await db.character.findFirst({ where: { id: alvo.id, creationFinalized: true } })
      : await db.creature.findUnique({ where: { id: alvo.id } });
    if (!estatisticas) throw new HttpError('Alvo indisponível.', 404, 'NOT_FOUND');
    const dadosGuerreiro = medidasDaFicha(guerreiro);
    const dadosAlvo = 'classes' in estatisticas ? medidasDaFicha(estatisticas) : {
      strength: estatisticas.strength,
      dexterity: estatisticas.dexterity,
      constitution: estatisticas.constitution,
      hpCurrent: estatisticas.hpCurrent,
      classLevels: null,
      fighterLevels: null,
    };
    const observador = { kind: 'character' as const, id };
    const ca = async (entidade: typeof alvo) =>
      targetArmorClassOf(db, entidade, effectArmorClassBonuses(await effectModifierSetFor(entidade, db)));
    const resultados = await Promise.all(criterios.map(async chave => {
      const proprio = chave === 'armorClass' ? await ca(observador) : dadosGuerreiro[chave];
      const outro = chave === 'armorClass' ? await ca(alvo) : dadosAlvo[chave];
      const comparacao = outro === null ? 'indisponivel' : outro === proprio ? 'igual'
        : outro > proprio ? 'superior' : 'inferior';
      return { criterio: chave, comparacao };
    }));
    return { resultados };
  }, { isolationLevel: 'RepeatableRead' });
}
