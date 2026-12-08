import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { appendCombatJournal } from '../combat/combat-journal.js';
import { publishCharacter, refreshCombatForEffects } from '../combat/combat.service.js';
import { publishEffects } from '../effects/effects.service.js';
import { normalizeClassState } from '../shared/classes.js';
import { entitySchema, type MechanicalEntity } from '../shared/conditions.js';
import { loadEntity } from '../mechanical/mechanical.service.js';
import { getSpell } from '../shared/spells/index.js';
import { MAGIAS_DE_INVOCACAO } from '../shared/warlock-invocation-spells.js';
import { invocacoesConhecidas } from '../shared/warlock-invocations.js';
import { castingResourcesForEntity } from '../spells/execution/casting-resource.service.js';
import { characterClassAdjustments } from './characters.dto.js';
import { conjurarMagiaAssistidaDoBruxo } from './warlock-assisted-cast.js';
import { CORRENTES_DE_CARCERE, identidadeDoAlvoCarcere, opcoesAlvosCarcere } from './warlock-carceri.js';

const tipo = 'feature.eldritch-invocation-cast';
type Ator = { userId: string; role: 'MASTER' | 'PLAYER' };
export const conjuracaoDeInvocacaoSchema = z.object({
  operationId: z.string().uuid(),
  expectedVersion: z.number().int().nonnegative(),
  invocacaoId: z.string().trim().min(1).max(70),
  confirmado: z.literal(true),
  alvo: entitySchema.optional(),
}).strict();

async function fichaDasInvocacoes(ator: Ator, fichaId?: string) {
  if (fichaId && ator.role !== 'MASTER') throw new HttpError('Somente o Mestre consulta outra ficha.', 403, 'FORBIDDEN');
  const ficha = await prisma.character.findUnique({ where: fichaId ? { id: fichaId } : { userId: ator.userId } });
  if (!ficha) throw new HttpError('Ficha indisponível.', 404, 'NOT_FOUND');
  return ficha;
}

export async function opcoesConjuracaoDeInvocacao(ator: Ator, fichaId?: string) {
  const ficha = await fichaDasInvocacoes(ator, fichaId);
  const recursos = characterClassAdjustments(ficha).resources;
  const invocacoes = invocacoesConhecidas(ficha);
  const espacos = (await castingResourcesForEntity({ kind: 'character', id: ficha.id })).filter(item => item.kind === 'pact-slot');
  return {
    version: ficha.version,
    ...(ator.role === 'MASTER' && invocacoes.has(CORRENTES_DE_CARCERE) ? {
      alvosCarcere: await opcoesAlvosCarcere(prisma, await loadEntity({ kind: 'character', id: ficha.id })),
    } : {}),
    magias: [...invocacoes].flatMap(id => {
      if (!Object.hasOwn(MAGIAS_DE_INVOCACAO, id)) return [];
      const regra = MAGIAS_DE_INVOCACAO[id];
      const magia = getSpell(regra.magiaId);
      if (!magia) return [];
      const recurso = regra.espacoDePacto ? recursos.find(item => item.id === id) : undefined;
      return [{ id, nome: magia.namePt, tempo: magia.castingTime, espacoDePacto: Boolean(regra.espacoDePacto),
        somenteBruxo: Boolean(regra.somenteBruxo), porAlvo: id === CORRENTES_DE_CARCERE,
        disponivel: !regra.espacoDePacto || Boolean(recurso?.remaining &&
          espacos.some(espaco => espaco.level >= magia.level && espaco.remaining > 0)),
      }];
    }),
  };
}

export async function executarConjuracaoDeInvocacao(
  ator: Ator, input: z.infer<typeof conjuracaoDeInvocacaoSchema>, fichaId?: string,
) {
  if (ator.role !== 'MASTER') throw new HttpError('Somente o Mestre confirma esta conjuração assistida.', 403, 'FORBIDDEN');
  const anterior = await fichaDasInvocacoes(ator, fichaId);
  const { expectedVersion, operationId, invocacaoId, alvo } = input;
  if ((invocacaoId === CORRENTES_DE_CARCERE) !== Boolean(alvo)) {
    throw new HttpError('Informe o alvo apenas para Correntes de Cárcere.', 400, 'VALIDATION_ERROR');
  }
  const chave = { characterId_operationId: { characterId: anterior.id, operationId } };
  const fingerprint = JSON.stringify({ atorId: ator.userId, invocacaoId, alvo });
  const replay = (recibo: { type: string; requestFingerprint: string; result: unknown }) => {
    if (recibo.type !== tipo || recibo.requestFingerprint !== fingerprint)
      throw new HttpError('A chave já pertence a outra decisão.', 409, 'IDEMPOTENCY_KEY_REUSED');
    return { ...(recibo.result as { version: number; spellCastId: string }), replayed: true };
  };
  const anteriorRecibo = await prisma.characterOperation.findUnique({ where: chave });
  if (anteriorRecibo) return replay(anteriorRecibo);

  let resultado;
  let efeitos: MechanicalEntity[] = [];
  try {
    resultado = await prisma.$transaction(async db => {
      const ficha = await db.character.findUniqueOrThrow({ where: { id: anterior.id } });
      if (ficha.version !== expectedVersion || !ficha.creationFinalized) throw new HttpError('A ficha mudou ou está em criação.', 409, 'CONFLICT');
      if (!Object.hasOwn(MAGIAS_DE_INVOCACAO, invocacaoId) || !invocacoesConhecidas(ficha).has(invocacaoId)) {
        throw new HttpError('Esta invocação de conjuração está indisponível.', 403, 'FEATURE_NOT_AVAILABLE');
      }
      const regra = MAGIAS_DE_INVOCACAO[invocacaoId];
      const magia = getSpell(regra.magiaId);
      if (!magia) throw new HttpError('A magia da invocação está indisponível.', 409, 'SPELL_NOT_FOUND');
      const recurso = regra.espacoDePacto ? characterClassAdjustments(ficha).resources.find(item => item.id === invocacaoId) : undefined;
      if (regra.espacoDePacto && !recurso?.remaining) {
        throw new HttpError('Esta invocação recupera no descanso longo.', 409, 'INSUFFICIENT_RESOURCE');
      }
      const identidadeAlvo = alvo ? await identidadeDoAlvoCarcere(db, ficha.id, alvo) : undefined;
      const conjuracao = await conjurarMagiaAssistidaDoBruxo(db, {
        ficha, magia, atorId: ator.userId, operationId: `invocacao:${ficha.id}:${operationId}`, fingerprint,
        origem: { tipo: 'eldritch-invocation', id: invocacaoId,
          espacoDePacto: regra.espacoDePacto, semMateriais: regra.semMateriais, somenteBruxo: regra.somenteBruxo,
          alvo, identidadeAlvo },
      });
      const atual = await db.character.findUniqueOrThrow({ where: { id: ficha.id }, select: { version: true } });
      const alteracoes: Prisma.CharacterUpdateManyMutationInput = conjuracao.alteracoes;
      if (recurso) {
        const estado = normalizeClassState(ficha.classState);
        estado.used[invocacaoId] = recurso.used + 1;
        alteracoes.classState = estado as unknown as Prisma.InputJsonValue;
      }
      const salvo = await db.character.updateMany({
        where: { id: ficha.id, version: atual.version }, data: { ...alteracoes, version: { increment: 1 } },
      });
      if (!salvo.count) throw new HttpError('A ficha mudou durante a conjuração.', 409, 'CONFLICT');
      if (conjuracao.combateId) await appendCombatJournal({ combatId: conjuracao.combateId,
        actorName: ficha.name, action: tipo, message: `Invocação Mística: ${magia.namePt} · resolução pelo Mestre.` }, db);
      const snapshot = { version: atual.version + 1, spellCastId: conjuracao.spellCastId };
      await db.characterOperation.create({ data: {
        characterId: ficha.id, operationId, type: tipo, requestFingerprint: fingerprint, result: snapshot,
      } });
      efeitos = conjuracao.efeitosEncerrados;
      return { ...snapshot, replayed: false };
    });
  } catch (erro) {
    const recibo = await prisma.characterOperation.findUnique({ where: chave });
    if (!recibo) throw erro;
    return replay(recibo);
  }
  await publishCharacter(anterior.id);
  await publishEffects(efeitos);
  await refreshCombatForEffects();
  return resultado;
}
