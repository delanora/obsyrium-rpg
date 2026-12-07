import { objetosDoCombate } from './disarming-attack.js';
import { MANOBRAS_DE_ACERTO } from '../shared/manobras-de-acerto.js';
import {pendingWordsOperation,pendingWordsTest} from './cutting-words-checkpoint.js';
import {cuttingWordsCard} from './cutting-words.service.js';
import {loadCombatById} from './combat.service.js';
import { pendingMagicAttack, magicCheckpoint,magicOccurrenceLabel,magicSourceEntity } from '../spells/execution/magic-inspiration-checkpoint.js';
import { pendingWeaponOperation, weaponCheckpoint } from './weapon-inspiration.js';
import { saveInspirationCheckpoint } from '../effects/save-inspiration.js';
import type { InspirationRoll } from './requested-test-inspiration.js';
import { requestedTestDefinition, type RequestedTestKind } from '../shared/requested-tests.js';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { allSpells } from '../shared/spells/index.js';
import type { AbilityKey } from '../shared/dnd5e.js';
import { deathStateOf, turnKey, type DeathState } from '../shared/death.js';
import type { MechanicalEntity } from '../shared/conditions.js';
import { spellExecutionDefinition } from '../spells/execution/spell-execution-registry.js';
import { definitionLabel } from '../effects/pending-effect-saves.js';
import { appendCombatJournal } from './combat-journal.js';
import { orderCombatants } from './combat.dto.js';
import { cardsProtecao } from './protection.service.js';

/**
 * FASE 6.6I — COMBAT RESOLUTION CARDS (read-model).
 *
 * Toda decisão MECÂNICA que exige ação de alguém durante o combate aparece no
 * REGISTRO lateral como um card interativo. Este módulo é só de APRESENTAÇÃO:
 *
 *  • ele NÃO guarda estado próprio nem cria uma segunda engine de regras;
 *  • a fonte de verdade de uma salvaguarda de magia continua sendo
 *    `PendingEffectSave` (6.5H/6.6E/6.6H);
 *  • a de um Teste contra a Morte continua sendo o `deathState` + o turno reais
 *    (6.3). A oportunidade é DERIVADA (`combat + turnSequence + estado`), o que
 *    sobrevive a refresh/reconnect/restart sem persistir um "card pendente";
 *  • o cliente nunca envia título, descrição, atributo, CD, ações ou bônus: o
 *    servidor deriva tudo e filtra a privacidade ANTES de enviar.
 *
 * Tipos desta fase: `spell-saving-throw` e `death-saving-throw`. Reação,
 * oportunidade de ataque, Counterspell, Shield e escolha genérica ficam para as
 * fases seguintes — a união já está preparada para recebê-los.
 */

/** Tipos implementados nesta fase. */
export type CombatResolutionKind = 'spell-saving-throw' | 'ability-saving-throw' | 'death-saving-throw' | 'requested-test' | 'attack-inspiration' | 'cutting-words' | 'combat-inspiration' | 'protection' | 'ground-equipment';

/** Status de um card (só `pending` é emitido hoje; os demais são histórico). */
export type CombatResolutionStatus =
  | 'pending'
  | 'resolved'
  | 'declined'
  | 'cancelled'
  | 'invalidated';

/** Ações que o card oferece — o servidor decide QUAIS existem. */
export type CombatResolutionActionKind = 'roll' | 'decline';

export interface CombatResolutionActionDto {
  kind: CombatResolutionActionKind;
  /** Quem executa a ação (a autorização real é conferida na rota de origem). */
  actor: 'owner' | 'master';
  /** Só para criatura/NPC: o Mestre escolhe a audiência AO ROLAR. */
  visibility: 'public' | 'private' | null;
}

/** Alvo do card (identidade canônica: personagem é a FICHA). */
export interface CombatResolutionTargetDto {
  kind: MechanicalEntity['kind'];
  id: string;
  name: string;
  ownerUserId: string | null;
}

/**
 * Identidade de RESOLUÇÃO: o card não inventa um id próprio para a mecânica —
 * ele aponta para a pendência persistida ou para a entidade do Teste de morte.
 */
export interface CombatResolutionReferenceDto {
  pendingId: string | null;
  entity: MechanicalEntity | null;
}

export interface CombatResolutionCountersDto {
  successes: number;
  failures: number;
  stabilized: boolean;
}

export interface CombatResolutionCardDto {
  groundItem?: { id: string; combatId: string; combatVersion: number; canRecover: boolean };
  protection?: Awaited<ReturnType<typeof cardsProtecao>>[number];
  cuttingWords?: import('./cutting-words.service.js').CuttingWordsCardDto;
  combatInspiration?:NonNullable<Awaited<ReturnType<typeof import('./valor-inspiration.js').valorCard>>>;
  inspirationDecision?: { manobras?: { id: string; nome: string; salvaguarda: boolean; alvos?: { id: string; nome: string }[] }[]; distractingStrike?: boolean; precision?: boolean; indomitable?: boolean; reserved?: boolean; npc?:boolean;peerless?:boolean;magicCastId?: string; weaponOperationId?: string; combatVersion?: number; canCancel?: boolean; saveId?: string; version?: number; combatId: string; total: number; natural: number; sides: number; characterVersion: number; canDecide: boolean };
  requestedTest?: { id: string; version: number; kind: RequestedTestKind; key: string; dc: number | null };
  /** Id determinístico do card (nunca aleatório: o mesmo pedido tem o mesmo id). */
  id: string;
  kind: CombatResolutionKind;
  status: CombatResolutionStatus;
  target: CombatResolutionTargetDto;
  /** Nome da magia (catálogo/cast) ou "Salvaguarda contra a Morte". */
  title: string;
  /** Descrição CURTA de apresentação (metadata da execução, nunca o texto da magia). */
  shortDescription: string | null;
  /** Atributo da salvaguarda — vem do SERVIDOR; o jogador nunca escolhe. */
  ability: AbilityKey | null;
  /** `initial` = barreira da conjuração; `ongoing` = fim do turno do alvo. */
  phase: 'initial' | 'ongoing' | null;
  /** PHB: `ongoing` de Hold Person diz "can" — recusar é legítimo. */
  optional: boolean;
  canResolve: boolean;
  actions: CombatResolutionActionDto[];
  presentation: { tone: 'arcane' | 'peril'; icon: 'sparkle' | 'skull' };
  counters: CombatResolutionCountersDto | null;
  reference: CombatResolutionReferenceDto;
  createdAt: string;
}

export interface ResolutionRequestsPayload {
  combatId: string;
  requests: CombatResolutionCardDto[];
  at: string;
}

/** Autor carimbado do token (mesma forma usada no domínio de combate). */
export interface ResolutionActor {
  userId: string;
  username: string;
  role: 'MASTER' | 'PLAYER';
}

/** Título humano do atributo (só apresentação; a regra usa a chave). */
const ABILITY_LABELS: Record<AbilityKey, string> = {
  strength: 'Força',
  dexterity: 'Destreza',
  constitution: 'Constituição',
  intelligence: 'Inteligência',
  wisdom: 'Sabedoria',
  charisma: 'Carisma',
};

export function abilityLabel(ability: AbilityKey): string {
  return ABILITY_LABELS[ability];
}

interface CombatTarget {
  entity: MechanicalEntity;
  combatantId: string;
  name: string;
  ownerUserId: string | null;
  hpCurrent: number;
  death: DeathState;
  inOwnTurn: boolean;
}

/**
 * Nome de exibição da magia: o catálogo é a única fonte. Um `spellId` sem
 * entrada (catálogo mudou) cai no rótulo da definição — nunca no cliente.
 */
function spellDisplayName(spellId: string | null): string | null {
  if (!spellId) return null;
  const spell = allSpells().find((item) => item.id === spellId);
  return spell ? spell.namePt : null;
}

/**
 * Lista as solicitações ATIVAS do combate para quem está pedindo.
 *
 * PLAYER recebe só o que pode resolver (o próprio personagem) e só o que é
 * público. MASTER recebe todas, inclusive as privadas de criatura/NPC — a
 * filtragem é do SERVIDOR, nunca de CSS.
 */
export async function resolutionRequestsForCombat(
  actor: ResolutionActor,
  combatId: string,
): Promise<ResolutionRequestsPayload> {
  const combat = await prisma.combat.findUnique({
    where: { id: combatId },
    include: {
      combatants: {
        include: {
          character: {
            select: { id: true, name: true, deathState: true, hpCurrent: true, userId: true },
          },
        },
      },
    },
  });
  if (!combat) throw new HttpError('Combate não encontrado.', 404);
  if (combat.status === 'ENDED') {
    return { combatId, requests: [], at: new Date().toISOString() };
  }

  const ordered = orderCombatants(combat.combatants as never);
  const current = combat.status === 'ACTIVE' && !combat.legendaryWindow ? ordered[combat.currentIndex] : null;
  const currentKey = current ? turnKey(combat.id, combat.round, combat.currentIndex) : null;

  // Alvos canônicos: personagem resolve para a FICHA; criatura/NPC para a
  // INSTÂNCIA de combate (duas cópias do mesmo Goblin são alvos diferentes).
  const targets: CombatTarget[] = [];
  for (const combatant of ordered) {
    const isCurrent = current?.id === combatant.id;
    if (combatant.characterId && combatant.character) {
      targets.push({
        entity: { kind: 'character', id: combatant.characterId },
        combatantId: combatant.id,
        name: combatant.character.name,
        ownerUserId: combatant.ownerUserId ?? combatant.character.userId,
        hpCurrent: combatant.character.hpCurrent,
        death: deathStateOf(combatant.character.deathState),
        inOwnTurn: isCurrent,
      });
      continue;
    }
    targets.push({
      entity: { kind: 'combatant', id: combatant.id },
      combatantId: combatant.id,
      name: combatant.name,
      ownerUserId: combatant.ownerUserId,
      hpCurrent: combatant.hpCurrent ?? 0,
      death: deathStateOf(combatant.deathState),
      inOwnTurn: isCurrent,
    });
  }

  // A privacidade é decidida AQUI: o jogador só recebe o próprio personagem.
  const visible =
    actor.role === 'MASTER'
      ? targets
      : targets.filter((target) => target.ownerUserId === actor.userId);

  const requests: CombatResolutionCardDto[] = [];
  const at = new Date().toISOString();

  // ---------------------------------------------------------------- spell save
  const pendings =
    visible.length === 0
      ? []
      : await prisma.pendingEffectSave.findMany({
          where: {
            status: 'pending',
            ...(actor.role === 'MASTER' ? {} : { AND: [{ OR: [
              { visibility: 'public' },
              { resolutionSnapshot: { path: ['inspirationSave', 'roll', 'isPrivate'], equals: true } },
            ] }] }),
            OR: visible.map((target) => ({
              targetEntityKind: target.entity.kind,
              targetEntityId: target.entity.id,
            })),
          },
          orderBy: { createdAt: 'asc' },
        });

  const castIds = [
    ...new Set(
      pendings
        .map((row) => row.spellCastId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  ];
  const casts =
    castIds.length === 0
      ? []
      : await prisma.spellCast.findMany({
          where: { id: { in: castIds } },
          select: { id: true, spellId: true },
        });
  const spellIdByCast = new Map(casts.map((row) => [row.id, row.spellId]));

  for (const row of pendings) {
    const target = visible.find(
      (item) =>
        item.entity.kind === row.targetEntityKind && item.entity.id === row.targetEntityId,
    );
    if (!target) continue;

    const spellId = row.spellCastId ? (spellIdByCast.get(row.spellCastId) ?? null) : null;
    const execution = spellId ? spellExecutionDefinition(spellId) : null;
    // Hold Person (e futuras magias com save) declaram os prompts; sem
    // metadata, o card continua legível com o rótulo da definição.
    const prompt =
      row.phase === 'ongoing'
        ? (execution?.ongoingPrompt ?? null)
        : (execution?.combatPrompt ?? null);
    const actions: CombatResolutionActionDto[] = [];
    if (actor.role === 'MASTER') {
      actions.push(
        { kind: 'roll', actor: 'master', visibility: 'public' },
        { kind: 'roll', actor: 'master', visibility: 'private' },
      );
    } else {
      actions.push({ kind: 'roll', actor: 'owner', visibility: null });
    }
    // PHB 2014: só a salvaguarda REPETIDA e OPCIONAL pode ser recusada.
    if (row.phase === 'ongoing' && row.optional) {
      actions.push({ kind: 'decline', actor: actor.role === 'MASTER' ? 'master' : 'owner', visibility: null });
    }

    const inspiration = saveInspirationCheckpoint(row.resolutionSnapshot);
    const conviteReservado = !!inspiration?.roll.isPrivate && actor.role !== 'MASTER';
    if (row.visibility === 'private' && actor.role !== 'MASTER' && !conviteReservado) continue;
    const owner = inspiration && target.entity.kind === 'character' ? await prisma.character.findUnique({where:{id:target.entity.id},select:{version:true,userId:true}}) : null;
    requests.push({
      ...(inspiration ? { inspirationDecision: { npc:target.entity.kind==='combatant',combatVersion:combat.version,saveId: row.id, version: inspiration.version, combatId: inspiration.combatId,
        indomitable: inspiration.version === 2, reserved: conviteReservado,
        total: conviteReservado ? 0 : inspiration.roll.total, natural: conviteReservado ? 0 : inspiration.roll.dice.find(d=>d.sides===20&&!d.dropped)?.value ?? 0,
        sides: inspiration.sides, characterVersion: owner?.version ?? (target.entity.kind==='combatant'?(await prisma.combatant.findUniqueOrThrow({where:{id:target.entity.id}})).mechanicalVersion:0),canDecide:owner?owner.userId===actor.userId:actor.role==='MASTER' } } : {}),
      id: `spell-save:${row.id}`,
      kind: row.creatureAreaUseId ? 'ability-saving-throw' : 'spell-saving-throw',
      status: 'pending',
      target: {
        kind: target.entity.kind,
        id: target.entity.id,
        name: target.name,
        ownerUserId: target.ownerUserId,
      },
      title: conviteReservado ? 'Salvaguarda reservada' : row.sourceLabel ?? spellDisplayName(spellId) ?? definitionLabel(row.definitionId),
      shortDescription: inspiration?.version === 2 ? 'A salvaguarda falhou. Decida sobre Indomável.' : inspiration ? 'D20 rolado — decida sobre a Inspiração antes de concluir a salvaguarda.' : prompt,
      ability: conviteReservado ? null : row.ability as AbilityKey,
      phase: row.phase === 'ongoing' ? 'ongoing' : 'initial',
      optional: row.optional,
      canResolve: true,
      actions: inspiration ? [] : actions,
      presentation: { tone: 'arcane', icon: 'sparkle' },
      counters: null,
      reference: { pendingId: row.id, entity: target.entity },
      createdAt: row.createdAt.toISOString(),
    });
  }

  // ---------------------------------------------------------------- death save
  for (const target of visible) {
    const death = target.death;
    if (target.hpCurrent > 0) continue;
    if (death.dead || death.pending || death.relentless || death.stabilized) continue;
    if (!death.deathSaves) continue;
    // A oportunidade é do INÍCIO do próprio turno (PHB 2014) e só existe com o
    // combate ATIVO — nunca em `PENDING_INITIATIVE`.
    if (!target.inOwnTurn || !currentKey) continue;
    if (death.saveTurnKey && death.saveTurnKey === currentKey) continue;

    requests.push({
      id: `combat:${combat.id}:turn:${combat.turnSequence}:${target.entity.kind}:${target.entity.id}:death-save`,
      kind: 'death-saving-throw',
      status: 'pending',
      target: {
        kind: target.entity.kind,
        id: target.entity.id,
        name: target.name,
        ownerUserId: target.ownerUserId,
      },
      title: 'Salvaguarda contra a Morte',
      shortDescription: 'Seu destino está por um fio.',
      ability: null,
      phase: null,
      optional: false,
      canResolve: actor.role === 'MASTER' || target.ownerUserId === actor.userId,
      // Teste contra a Morte NUNCA tem "não tentar": é obrigatório quando devido.
      actions: [
        {
          kind: 'roll',
          actor: actor.role === 'MASTER' ? 'master' : 'owner',
          visibility: actor.role === 'MASTER' && target.entity.kind !== 'character' ? 'private' : null,
        },
      ],
      presentation: { tone: 'peril', icon: 'skull' },
      counters: {
        successes: death.successes,
        failures: death.failures,
        stabilized: death.stabilized,
      },
      reference: { pendingId: null, entity: target.entity },
      createdAt: at,
    });
  }

  const manual = await prisma.combatTestRequest.findMany({ where: { combatId, status: 'pending' }, orderBy: { createdAt: 'asc' } });
  for (const request of manual) {
    const target = visible.find(item => item.combatantId === request.combatantId);
    const definition = requestedTestDefinition(request.kind as RequestedTestKind, request.key);
    if (!target || !definition) continue;
    const isCharacter = target.entity.kind === 'character';
    const pending = request.result as unknown as InspirationRoll | null;
    const conviteReservado = !!pending?.isPrivate && actor.role !== 'MASTER';
    if (conviteReservado && !pending?.reservedSaveDecisionInvited) continue;
    if(pending?.cuttingWordsPending)continue;
    const peerless=pending?.peerlessPending;
    const indomavel = pending?.indomitablePending;
    const choice = indomavel ? { sides: 20 } : peerless?{sides:(await import('../effects/definitions/bardic-inspiration.js')).bardicInspirationDie((await import('../shared/classes.js')).bardLevel((await import('../shared/classes.js')).normalizeClassEntries((await prisma.character.findUniqueOrThrow({where:{id:target.entity.id}})).classes)))}:pending?.inspirationPending && pending.inspiration;
    const owner = isCharacter ? await prisma.character.findUnique({ where: { id: target.entity.id }, select: { version: true, userId: true } }) : null;
    const canDecide=owner?owner.userId===actor.userId:actor.role==='MASTER';
    requests.push({ ...(choice ? { inspirationDecision: { npc:!isCharacter,combatVersion:combat.version,peerless:!!peerless,indomitable:!!indomavel,reserved:conviteReservado,combatId, total: conviteReservado ? 0 : pending!.total,
      natural: conviteReservado ? 0 : pending!.dice.find(d => d.sides === 20 && !d.dropped)?.value ?? 0,
      sides: choice.sides, characterVersion: owner?.version ?? (await prisma.combatant.findUniqueOrThrow({where:{id:request.combatantId}})).mechanicalVersion, canDecide } } : {}), id: `requested-test:${request.id}`, kind: 'requested-test', status: 'pending',
      target: { ...target.entity, name: target.name, ownerUserId: target.ownerUserId },
      title: conviteReservado ? 'Salvaguarda reservada' : definition.label, shortDescription: indomavel ? 'A salvaguarda falhou. Decida sobre Indomável.' : choice ? 'D20 rolado — aguardando decisão de Inspiração antes de concluir.' : (actor.role==='MASTER'?`Solicitado pelo Mestre — CD ${request.dc}`:'Solicitado pelo Mestre'),
      ability: conviteReservado ? null : definition.ability, phase: null, optional: false, canResolve: true,
      actions: choice ? (actor.role === 'MASTER' ? [{ kind: 'decline', actor: 'master', visibility: null }] : []) : [ { kind: 'roll', actor: actor.role === 'MASTER' ? 'master' : 'owner', visibility: isCharacter ? null : 'public' },
        ...(actor.role === 'MASTER' && !isCharacter ? [{ kind: 'roll' as const, actor: 'master' as const, visibility: 'private' as const }] : []),
        ...(actor.role === 'MASTER' ? [{ kind: 'decline' as const, actor: 'master' as const, visibility: null }] : []) ],
      presentation: { tone: 'arcane', icon: 'sparkle' }, counters: null,
      reference: { pendingId: null, entity: target.entity }, createdAt: request.createdAt.toISOString(),
      requestedTest: { id: request.id, version: request.version, kind: request.kind as RequestedTestKind, key: request.key, dc: actor.role==='MASTER'?request.dc:null } });
  }
  const pendingAttack=await pendingWeaponOperation(prisma,combatId);
  const weapon=weaponCheckpoint(pendingAttack?.snapshot);
  if (weapon && pendingAttack && (actor.role === 'MASTER' || (!weapon.entity && (!['distracting-strike', 'on-hit'].includes(weapon.decisao ?? '') || weapon.ownerUserId === actor.userId)))){
    const sourceVersion=weapon.entity?(await prisma.combatant.findUniqueOrThrow({where:{id:weapon.entity.id}})).mechanicalVersion:(await prisma.character.findUnique({where:{id:weapon.characterId},select:{version:true}}))?.version??0;
    requests.push({id:`weapon-inspiration:${pendingAttack.operationId}`,kind:'attack-inspiration',status:'pending',
      target:{...(weapon.entity??{kind:'character' as const,id:weapon.characterId}),name:weapon.attackerName,ownerUserId:weapon.entity?null:weapon.ownerUserId},title:weapon.decisao === 'on-hit' ? 'Manobras de acerto' : weapon.decisao === 'distracting-strike' ? 'Ataque Distrativo' : weapon.attackName,
      shortDescription:weapon.decisao === 'on-hit' ? 'Você acertou. Pode gastar um dado de superioridade em uma manobra ou continuar o ataque.' : weapon.decisao === 'distracting-strike' ? 'Você acertou. Gaste um dado de superioridade para aumentar o dano e abrir o alvo ao próximo ataque de outra criatura.' : weapon.decisao === 'precision' ? 'O d20 já foi rolado. Decida sobre Ataque Preciso antes do resultado.' : 'Combate pausado — decida sobre a Inspiração antes de concluir o ataque.',ability:null,phase:null,optional:false,canResolve:true,actions:[],presentation:{tone:'arcane',icon:'sparkle'},counters:null,
      reference:{pendingId:null,entity:weapon.entity??{kind:'character',id:weapon.characterId}},createdAt:at,
      inspirationDecision:{...(weapon.manobrasDeAcerto ? { manobras: weapon.manobrasDeAcerto.map(id => ({
        id, nome: MANOBRAS_DE_ACERTO[id].nome, salvaguarda: MANOBRAS_DE_ACERTO[id].salvaguarda !== null,
        ...(id === 'sweeping-attack' && weapon.alvosDeAtaqueAmplo ? { alvos: weapon.alvosDeAtaqueAmplo } : {}),
        ...(id === 'maneuvering-attack' && weapon.aliadosParaAtaqueManobrado ? { alvos: weapon.aliadosParaAtaqueManobrado } : {}),
        ...(id === 'disarming-attack' && weapon.objetosParaDesarmar ? { alvos: weapon.objetosParaDesarmar } : {}),
      })) } : {}),distractingStrike:weapon.decisao === 'distracting-strike',precision:weapon.decisao === 'precision',weaponOperationId:pendingAttack.operationId,combatId,combatVersion:combat.version,version:1,total:weapon.attackTotal,natural:weapon.selection.naturalRoll,sides:weapon.sides,characterVersion:sourceVersion,canDecide:weapon.entity?actor.role==='MASTER':weapon.ownerUserId===actor.userId,canCancel:actor.role==='MASTER'}});
  }
  const magicCast=await pendingMagicAttack(prisma,combatId);
  const magic=magicCheckpoint(magicCast?.resolutionSnapshot);
  if(magicCast && magic && !magic.phase && magic.sides&&(magicSourceEntity(magic).kind==='character'||actor.role==='MASTER')){
    const source=await (await import('../mechanical/mechanical.service.js')).loadEntity(magicSourceEntity(magic));
    requests.push({id:`magic-inspiration:${magicCast.id}`,kind:'attack-inspiration',status:'pending',
      target:{...source.entity,name:magicCast.casterLabel??'Conjurador',ownerUserId:source.ownerUserId},title:magicOccurrenceLabel(magic,allSpells().find(spell=>spell.id===magicCast.spellId)?.namePt??'Ataque mágico'),
      shortDescription:'Combate pausado — decida sobre a Inspiração antes de concluir o ataque mágico.',ability:null,phase:null,optional:false,canResolve:true,actions:[],presentation:{tone:'arcane',icon:'sparkle'},counters:null,
      reference:{pendingId:null,entity:source.entity},createdAt:magicCast.createdAt.toISOString(),
      inspirationDecision:{magicCastId:magicCast.id,combatId,combatVersion:combat.version,version:1,total:magic.selection.naturalRoll+(magicCast.spellAttackBonus??0)+magic.effectBonus+magic.effectDice.reduce((total,die)=>total+die.sign*die.value,0),natural:magic.selection.naturalRoll,sides:magic.sides,characterVersion:source.version,canDecide:source.entity.kind==='character'?source.ownerUserId===actor.userId:actor.role==='MASTER',canCancel:actor.role==='MASTER'}});
  }
  const words=(await pendingWordsOperation(prisma,combatId)||await pendingWordsTest(prisma,combatId)||!!magic?.phase||await (await import('../spells/execution/shared-damage-words.js')).pendingSharedWords(prisma,combatId))?await cuttingWordsCard(actor,await loadCombatById(combatId)):null;
  if(words)requests.push({id:`cutting-words:${words.id}`,kind:'cutting-words',status:'pending',target:{kind:'character',id:words.characterId,name:words.name,ownerUserId:words.ownerUserId},title:'Palavras de Interrupção',shortDescription:words.context==='damage'?'O dano aguarda a reação antes de ser aplicado.':words.context==='check'?'O teste aguarda a reação, sem revelar o veredito.':'O ataque aguarda a reação, sem revelar o veredito.',ability:null,phase:null,optional:true,canResolve:true,actions:[],presentation:{tone:'arcane',icon:'sparkle'},counters:null,reference:{pendingId:null,entity:{kind:'character',id:words.characterId}},createdAt:at,cuttingWords:words});
  const valor=await (await import('./valor-inspiration.js')).valorCard(actor,await loadCombatById(combatId));
  if(valor)requests.push({id:`valor:${valor.operationId}`,kind:'combat-inspiration',status:'pending',target:{kind:'character',id:valor.beneficiaryId,name:'Beneficiário',ownerUserId:valor.ownerUserId},title:valor.kind === 'parry' ? 'Aparar' : 'Inspiração de Combate',shortDescription:'Decida antes de concluir esta resolução.',ability:null,phase:null,optional:true,canResolve:valor.canDecide||actor.role==='MASTER',actions:[],presentation:{tone:'arcane',icon:'sparkle'},counters:null,reference:{pendingId:null,entity:{kind:'character',id:valor.beneficiaryId}},createdAt:at,combatInspiration:valor});
  for (const protecao of await cardsProtecao(actor, combatId, combat.version)) {
    const unidade = combat.combatants.find(item => item.id === protecao.unidadeId);
    if (!unidade?.character) continue;
    const entity = { kind: 'character' as const, id: unidade.character.id };
    requests.push({
      id: `protection:${protecao.id}`, kind: 'protection', status: 'pending',
      target: { ...entity, name: unidade.name, ownerUserId: protecao.ownerUserId },
      title: 'Proteção', shortDescription: 'Uma criatura próxima foi atacada. Decida antes da rolagem.',
      ability: null, phase: null, optional: true, canResolve: true, actions: [],
      presentation: { tone: 'arcane', icon: 'sparkle' }, counters: null,
      reference: { pendingId: null, entity }, createdAt: protecao.createdAt, protection: protecao,
    });
  }
  const objetos = await objetosDoCombate(prisma, combatId, actor.role === 'MASTER' ? undefined
    : combat.combatants.flatMap(unidade => unidade.character?.userId === actor.userId ? [unidade.character.id] : []));
  for (const objeto of objetos) requests.push({
    id: 'ground:' + objeto.id, kind: 'ground-equipment', status: 'pending',
    target: { id: objeto.fichaId, kind: objeto.tipo, name: objeto.nome, ownerUserId: null },
    title: objeto.nome + ' no chão', shortDescription: 'O Mestre confirma quando o portador recolher o objeto.',
    ability: null, phase: null, optional: true, canResolve: actor.role === 'MASTER', actions: [],
    presentation: { tone: 'arcane', icon: 'sparkle' }, counters: null,
    reference: { pendingId: null, entity: { id: objeto.fichaId, kind: objeto.tipo } }, createdAt: objeto.criadoEm,
    groundItem: { id: objeto.id, combatId, combatVersion: combat.version, canRecover: actor.role === 'MASTER' },
  });
  return { combatId, requests, at };
}

/**
 * Registra no REGISTRO do combate o desfecho de uma salvaguarda resolvida.
 *
 * É o que mantém o card "vivo" no histórico: quando a pendência deixa de estar
 * `pending`, o card interativo sai do topo e o resultado continua legível na
 * MESMA superfície (o log lateral), com o breakdown rolado pelo servidor.
 */
export async function journalSpellSaveOutcome(input: {
  target: MechanicalEntity;
  label: string;
  ability: AbilityKey;
  dc: number;
  total: number;
  success: boolean;
  phase: 'initial' | 'ongoing';
  privateRoll: boolean;
  actorName: string;
  /**
   * Dano instantâneo da resolução (save-damage) — resumido na MESMA linha.
   * `afterSave` é o valor DEPOIS da consequência do save e ANTES das defesas
   * (6.6J.1): é o que distingue "metade pela salvaguarda" de "resistência".
   */
  damage?: { type: string; raw: number; afterSave?: number; final: number; rolls: number[] };
}): Promise<void> {
  try {
    const combat = await prisma.combat.findFirst({
      where: {
        status: { in: ['PENDING_INITIATIVE', 'ACTIVE'] },
        combatants: {
          some:
            input.target.kind === 'character'
              ? { characterId: input.target.id }
              : { id: input.target.id },
        },
      },
      select: { id: true },
    });
    if (!combat) return;
    const phaseLabel = input.phase === 'ongoing' ? ' — fim do turno' : '';
    const outcome = input.success ? 'SUCESSO' : 'FALHA';
    // Sem linha extra de "internals": o desfecho mecânico entra na MESMA linha.
    const damageLine = input.damage
      ? ` Dano ${input.damage.type.toLowerCase()}: ${input.damage.final}` +
        (input.damage.afterSave !== undefined && input.damage.afterSave !== input.damage.final
          ? ` (${input.damage.afterSave} após a salvaguarda)`
          : '') +
        '.'
      : '';
    await appendCombatJournal({
      combatId: combat.id,
      actorName: input.actorName,
      message: `${input.label} — Salvaguarda de ${abilityLabel(input.ability)}${phaseLabel}: ${input.total} vs CD ${input.dc} → ${outcome}.${damageLine}`,
      action: 'spell-save',
      private: input.privateRoll,
    });
  } catch (error) {
    // Log nunca derruba uma resolução já persistida.
    console.error('[combat] falha ao registrar o resultado da salvaguarda:', error);
  }
}
