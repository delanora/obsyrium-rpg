import { Prisma, type Character } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { economyOf, onTurnStart, spendEconomy } from '../shared/action-economy.js';
import { normalizeClassEntries, normalizeClassState } from '../shared/classes.js';
import { deriveConditionEffects, mechanicalStateOf } from '../shared/conditions.js';
import { deathStateOf } from '../shared/death.js';
import { appendCombatJournal } from './combat-journal.js';
import { combatantBaseSpeed, orderCombatants, toCombatDto } from './combat.dto.js';
import { loadCombatById } from './combat-load.js';
import { combatOperationSchema } from './combat.schema.js';
import { publishCharacter, runCombatOperation, type CombatActor } from './combat.service.js';
import { FORMAS_NO_COMBATE } from './familiar-statblocks.js';
import { validateParticipantPositions } from './participants-position.js';
import { surfaceElevation } from './spatial/elevation.js';
import { destinationBlockedByWalls } from './spatial/movement-walls.js';
import { bodiesDistanceFeet, combatSpatialIndex, spatialBodyOf } from './spatial/spatial-distance.service.js';
import { spatialPositionSchema } from './spatial/spatial.types.js';
import { adicionarFamiliar } from './warlock-familiar-combatant.js';

const acao = z.enum(['recolher', 'trazer', 'dispensar']);
export const presencaFamiliarSchema = combatOperationSchema.extend({
  bruxoId: z.string().min(1),
  acao,
  posicao: spatialPositionSchema.optional(),
  localConfirmado: z.literal(true).optional(),
  confirmarDispensa: z.literal(true).optional(),
}).strict();
export const presencaFamiliarExploracaoSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  operationId: z.string().uuid(),
  acao,
  localConfirmado: z.literal(true).optional(),
  confirmarDispensa: z.literal(true).optional(),
}).strict();

const mensagemPresenca = {
  trazer: 'Trouxe o familiar da dimensão de bolso.',
  recolher: 'Recolheu o familiar à dimensão de bolso.',
  dispensar: 'Dispensou o familiar definitivamente.',
};

function estadoDoBruxo(ator: CombatActor, ficha: Character, pedido: { acao: z.infer<typeof acao> }) {
  if (ator.role !== 'MASTER' && ficha.userId !== ator.userId) throw new HttpError('Este familiar pertence a outro jogador.', 403, 'FORBIDDEN');
  const estado = mechanicalStateOf(ficha.mechanicalState);
  const familiar = estado.familiarDoBruxo;
  if (!familiar || familiar.perdido ||
      !normalizeClassEntries(ficha.classes).some(classe => classe.classKey === 'warlock' && classe.level >= 3) ||
      !normalizeClassState(ficha.classState).choices['pact-boon']?.includes('chain')) {
    throw new HttpError('O familiar precisa estar vinculado pelo Pacto da Corrente.', 409, 'CHAIN_FAMILIAR_UNAVAILABLE');
  }
  if (ficha.hpCurrent <= 0 || deathStateOf(ficha.deathState).dead || !deriveConditionEffects(estado).canAct) {
    throw new HttpError('O Bruxo precisa estar apto a agir.', 409, 'FEATURE_INCAPACITATED');
  }
  if (pedido.acao !== 'dispensar' && Boolean(familiar.recolhido) === (pedido.acao === 'recolher')) {
    throw new HttpError('O familiar já está nesse estado.', 409, 'CHAIN_FAMILIAR_PRESENCE');
  }
  return { estado, familiar };
}

function validarConfirmacao(pedido: z.infer<typeof presencaFamiliarExploracaoSchema>) {
  if ((pedido.acao === 'dispensar') !== Boolean(pedido.confirmarDispensa)) {
    throw new HttpError('A confirmação é obrigatória e exclusiva da dispensa definitiva.', 400, 'VALIDATION_ERROR');
  }
}

function aplicarPresenca(estado: ReturnType<typeof mechanicalStateOf>, familiar: NonNullable<typeof estado.familiarDoBruxo>, operacao: z.infer<typeof acao>) {
  if (operacao === 'dispensar') delete estado.familiarDoBruxo;
  else if (operacao === 'recolher') familiar.recolhido = true;
  else delete familiar.recolhido;
}

async function salvarPresenca(db: Prisma.TransactionClient, ficha: Character, estado: ReturnType<typeof mechanicalStateOf>) {
  const resultado = await db.character.updateMany({ where: { id: ficha.id, version: ficha.version },
    data: { mechanicalState: estado as unknown as Prisma.InputJsonValue, version: { increment: 1 } } });
  if (!resultado.count) throw new HttpError('A ficha mudou. Atualize e tente novamente.', 409, 'CONFLICT');
}

function validarLocalAssistido(ator: CombatActor, confirmado?: true) {
  if (ator.role !== 'MASTER' || !confirmado) {
    throw new HttpError('O Mestre precisa confirmar um espaço desocupado a até 9 m do Bruxo.', 403, 'FAMILIAR_LOCATION_REQUIRED');
  }
}

export async function presencaFamiliarEmCombate(ator: CombatActor, pedido: z.infer<typeof presencaFamiliarSchema>) {
  validarConfirmacao(pedido);
  if (pedido.acao !== 'trazer' && (pedido.posicao || pedido.localConfirmado)) {
    throw new HttpError('A posição só é usada para trazer o familiar de volta.', 400, 'VALIDATION_ERROR');
  }
  if (pedido.localConfirmado && ator.role !== 'MASTER') {
    throw new HttpError('Somente o Mestre pode confirmar um local assistido.', 403, 'FORBIDDEN');
  }
  const resultado = await runCombatOperation(ator, pedido, 'chain-familiar-presence', async (db, combate) => {
    const bruxo = combate.combatants.find(unidade => unidade.id === pedido.bruxoId);
    if (!bruxo?.character) throw new HttpError('O Bruxo não participa deste encontro.', 404, 'NOT_FOUND');
    const ficha = bruxo.character;
    const { estado, familiar } = estadoDoBruxo(ator, ficha, pedido);
    if (orderCombatants(combate.combatants)[combate.currentIndex]?.id !== bruxo.id) {
      throw new HttpError('Use esta Ação no turno do Bruxo.', 409, 'FEATURE_OUT_OF_TURN');
    }
    if (await db.movementIntent.count({ where: { combatId: combate.id, status: { in: ['pending-reaction', 'pending-adjudication'] } } }) ||
        await db.spellCast.count({ where: { combatId: combate.id, status: 'resolving' } })) {
      throw new HttpError('Conclua o movimento ou a conjuração pendente primeiro.', 409, 'CONFLICT');
    }
    const unidade = combate.combatants.find(item => {
      const registro = mechanicalStateOf(item.mechanicalState).familiarNoCombate;
      return registro?.id === familiar.id && registro.manifestacao === familiar.manifestacao &&
        !deathStateOf(item.deathState).dead;
    });
    const economia = economyOf(bruxo.turnEconomy);
    spendEconomy(economia, 'action');
    let elevacao: number | null = null;
    if (pedido.acao === 'trazer') {
      const indice = combatSpatialIndex(combate);
      if (indice.scene.mode === 'grid-2d') {
        const origem = spatialBodyOf(indice, { kind: 'combatant', id: bruxo.id });
        const tamanho = FORMAS_NO_COMBATE[familiar.forma].tamanho ?? 'tiny';
        if (!origem?.position || !pedido.posicao) {
          throw new HttpError('Posicione o Bruxo e escolha um espaço no grid.', 409, 'SPATIAL_POSITION_INVALID');
        }
        elevacao = surfaceElevation(indice.scene, pedido.posicao, tamanho);
        const distancia = elevacao === null ? null : bodiesDistanceFeet(indice.scene, origem, {
          position: pedido.posicao, size: tamanho, elevationFeet: elevacao,
        });
        if (distancia === null || distancia > 30) throw new HttpError('Escolha um espaço a até 9 m do Bruxo.', 409, 'TARGET_OUT_OF_RANGE');
        if (destinationBlockedByWalls(pedido.posicao, tamanho, indice.obstacles ?? []))
          throw new HttpError('Escolha um espaço desocupado.', 409, 'SPATIAL_POSITION_OCCUPIED');
      } else {
        validarLocalAssistido(ator, pedido.localConfirmado);
        if (pedido.posicao) throw new HttpError('O encontro está em modo assistido.', 409, 'SPATIAL_POSITION_INVALID');
      }
    }
    aplicarPresenca(estado, familiar, pedido.acao);
    await salvarPresenca(db, ficha, estado);
    await db.combatant.update({ where: { id: bruxo.id }, data: { turnEconomy: economia } });
    let unidadeId = unidade?.id;
    if (unidade) {
      const estadoUnidade = mechanicalStateOf(unidade.mechanicalState);
      // O registro histórico fica fora do encontro ativo. A ficha mantém o vínculo somente no recolhimento.
      if (pedido.acao !== 'trazer') estadoUnidade.familiarNoCombate!.recolhido = true;
      else delete estadoUnidade.familiarNoCombate!.recolhido;
      await db.combatant.update({ where: { id: unidade.id }, data: {
        mechanicalState: estadoUnidade as unknown as Prisma.InputJsonValue,
        mechanicalVersion: { increment: 1 }, spatialPosition: pedido.posicao ?? Prisma.DbNull, elevationFeet: elevacao,
      } });
    } else if (pedido.acao === 'trazer') {
      const nova = await adicionarFamiliar(db, await loadCombatById(combate.id, db), { fichaId: ficha.id, position: pedido.posicao });
      unidadeId = nova.id;
      await db.combatant.update({ where: { id: nova.id }, data: {
        turnEconomy: onTurnStart(combatantBaseSpeed({ character: null, creature: null, mechanicalState: nova.mechanicalState })),
        elevationFeet: elevacao,
      } });
    }
    if (unidadeId && pedido.posicao) await validateParticipantPositions(await loadCombatById(combate.id, db), [unidadeId]);
    await appendCombatJournal({ combatId: combate.id, actorName: bruxo.name, action: 'chain-familiar-presence',
      message: mensagemPresenca[pedido.acao] }, db);
    return { combat: toCombatDto(await loadCombatById(combate.id, db), ator.role), fichaId: ficha.id };
  });
  if (!resultado.replayed) await publishCharacter(resultado.fichaId);
  return resultado;
}

export async function presencaFamiliarEmExploracao(ator: CombatActor, pedido: z.infer<typeof presencaFamiliarExploracaoSchema>, fichaId?: string) {
  if (fichaId && ator.role !== 'MASTER') throw new HttpError('Este familiar pertence a outro jogador.', 403, 'FORBIDDEN');
  validarConfirmacao(pedido);
  if (pedido.acao === 'trazer') validarLocalAssistido(ator, pedido.localConfirmado);
  else if (pedido.localConfirmado) throw new HttpError('O local só é usado para trazer o familiar de volta.', 400, 'VALIDATION_ERROR');
  const anterior = await prisma.character.findUnique({ where: fichaId ? { id: fichaId } : { userId: ator.userId }, select: { id: true } });
  if (!anterior) throw new HttpError('Ficha indisponível.', 404, 'NOT_FOUND');
  const tipo = 'feature.chain-familiar-presence';
  const fingerprint = JSON.stringify({ autor: ator.userId, acao: pedido.acao });
  const chave = { characterId_operationId: { characterId: anterior.id, operationId: pedido.operationId } };
  const resultado = await prisma.$transaction(async db => {
    await db.$queryRaw`SELECT id FROM characters WHERE id = ${anterior.id} FOR UPDATE`;
    const recibo = await db.characterOperation.findUnique({ where: chave });
    if (recibo) {
      if (recibo.type !== tipo || recibo.requestFingerprint !== fingerprint)
        throw new HttpError('A chave já foi usada para outra operação.', 409, 'IDEMPOTENCY_KEY_REUSED');
      return { ...(recibo.result as { recolhido: boolean; dispensado?: true }), replayed: true };
    }
    const ficha = await db.character.findUniqueOrThrow({ where: { id: anterior.id } });
    if (ficha.version !== pedido.expectedVersion || await db.combatant.findFirst({
      where: { characterId: ficha.id, combat: { status: { in: ['ACTIVE', 'PENDING_INITIATIVE'] } } }, select: { id: true },
    })) throw new HttpError('A ficha mudou ou está em combate.', 409, 'CONFLICT');
    const { estado, familiar } = estadoDoBruxo(ator, ficha, pedido);
    aplicarPresenca(estado, familiar, pedido.acao);
    await salvarPresenca(db, ficha, estado);
    const snapshot = { recolhido: Boolean(estado.familiarDoBruxo?.recolhido),
      ...(pedido.acao === 'dispensar' ? { dispensado: true } : {}) };
    await db.characterOperation.create({ data: { characterId: ficha.id, operationId: pedido.operationId,
      type: tipo, requestFingerprint: fingerprint, result: snapshot } });
    return { ...snapshot, replayed: false };
  });
  if (!resultado.replayed) await publishCharacter(anterior.id);
  return resultado;
}
