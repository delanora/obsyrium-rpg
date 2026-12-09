import { abrirContraAtaque } from '../../combat/fighter-riposte.js';
import { apararDisponivel } from '../../combat/parry.js';
import { bonusCaPassosEvasivos } from '../../combat/spatial/evasive-footwork.js';
import { fintaAtiva } from '../../combat/feinting-attack.js';
import { endEffectInstances } from '../../effects/effect-lifecycle.js';
import { ataqueProvocado } from '../../combat/manobra-save.js';
import { consumirAtaqueDistrativo } from '../../combat/distracting-strike.js';
import { frightenedVisibleSource } from '../../combat/frightened-spatial.js';
import { economyOf } from '../../shared/action-economy.js';
import { barbarianAttackAuras } from '../../combat/barbarian-auras.js';
import { rangedCloseQuartersDisadvantage } from '../../combat/ranged-close-quarters.js';
import { loadCombatById } from '../../combat/combat.service.js';
import {hasCuttingWordsCandidate,openCuttingWords} from '../../combat/cutting-words.service.js';
import { activeWeaponInspiration,weaponTargetHash } from '../../combat/weapon-inspiration.js';
import { magicCheckpoint, magicContextHash, magicProtectionCheckpoint, type MagicInspirationCheckpoint, type MagicProtectionCheckpoint } from './magic-inspiration-checkpoint.js';
import { abrirProtecao } from '../../combat/protection.service.js';
import { scaledDice } from '../../shared/spells/cantrip-scaling.js';
import { cantripScalingLevelOf } from './cantrip-scaling.service.js';
import { queueSpellAttackHostility } from '../../combat/hostility.js';
import type { Prisma, SpellCast } from '@prisma/client';
import { HttpError } from '../../../lib/http-error.js';
import { rollDie } from '../../shared/dice.js';
import { conditionAttackMode, type MechanicalEntity } from '../../shared/conditions.js';
import {
  effectArmorClassBonuses,
  publicEffectLabel,
  rollModifierSourceLabels,
  rollModifiersFor,
  emptyEffectModifierSet,
} from '../../effects/effect-modifiers.js';
import { effectModifierSetsFor, publishEffects } from '../../effects/effects.service.js';
import { rollSelectedOptional } from '../../dice/effect-optional.js';
import { resolveDamage } from '../../combat/damage-resolution.js';
import { damageTargetOf } from '../../combat/damage-target.js';
import {
  resolveAttackOutcome,
  rollAttackDamageComponents,
  selectAttackRoll,
  targetArmorClassOf,
  targetDefenseContextOf,
  type AttackRollSource,
} from '../../combat/attack-resolution.js';
import { applyDamageConsequences, publishDeathUpdated } from '../../death/death.service.js';
import { noteDamageConcentration } from '../../concentration/concentration.service.js';
import { publishCharacter, refreshCombatForEffects } from '../../combat/combat.service.js';
import { aplicarRajadaRepulsiva } from './repelling-blast.js';
import { loadEntity, type LoadedEntity } from '../../mechanical/mechanical.service.js';
import {
  assertCoverAllowsDirectTargeting,
  coverFor,
  type CoverSpatialProvider,
} from '../../combat/cover.service.js';
import {
  applyCoverConfirmation,
  coverSnapshotOf,
  type CoverConfirmation,
} from '../../combat/cover.js';
import {
  attackCountOf,
  hasScaledAttackCount,
  type SpellExecutionDefinition,
} from './spell-execution-definition.js';
import {
  attackDamageSnapshotSchema,
  parseSpellResolutionSnapshot,
  type AttackDamageSnapshot,
  type SpellAttackOccurrenceSnapshot,
} from './spell-resolution-snapshot.js';
import type { TargetingSnapshot } from './spell-targeting.service.js';

/**
 * FASE 6.6I.4 / 6.6J.4 — RESOLUÇÃO IMEDIATA DE ATAQUE MÁGICO (`attack-damage`).
 *
 * Estratégia GENÉRICA de execução de magia: o ataque é resolvido no COMMIT, na
 * mesma transação do `SpellCast`, ou aguarda Inspiração após o d20 persistido.
 * Raio de Fogo e definições sintéticas reutilizam esta estratégia genérica
 * (nenhum `if (spellId)` no caminho).
 *
 * 6.6J.4 — MÚLTIPLAS JOGADAS DE ATAQUE:
 *  • UM `SpellCast` produz N OCORRÊNCIAS (`attacks[]`), cada uma com d20, dano,
 *    DamageEvent e consequências PRÓPRIAS;
 *  • `assignments[index]` diz quem aquela jogada ataca — o MESMO alvo pode
 *    aparecer várias vezes ([A, A, B]) e NUNCA é reduzido a um conjunto único;
 *  • o estado mecânico (CA, Conditions, Esquiva, Effects) é RELIDO antes de
 *    CADA jogada: o ataque 1 vê o alvo como o ataque 0 o deixou;
 *  • a SEQUÊNCIA é resolvida em ordem 0..N-1; uma pausa persiste o prefixo
 *    concluído. Erro na continuação reverte somente a transação corrente;
 *    retry não repete o prefixo nem seus eventos de dano.
 *
 * Invariantes que NÃO mudam:
 *  • o resolver é o MESMO dos ataques de arma (`combat/attack-resolution.ts`);
 *  • o bônus de ataque é o SNAPSHOT do `SpellCast` (6.6B) — nunca recalculado;
 *  • dano por hit passa SEMPRE por `resolveDamage` (6.6I.1);
 *  • crítico dobra os dados DAQUELA ocorrência, nunca o bônus fixo;
 *  • miss não rola dano, não mexe em HP e não pede Concentração;
 *  • nenhum EffectInstance/PendingEffectSave/Concentração do conjurador;
 *  • `occurrenceId`/`eventId` são DETERMINÍSTICOS por índice.
 */

export interface AttackDamageContext {
  caster: LoadedEntity;
  /**
   * Assignments na ORDEM do índice. Repetições são legítimas: `[A, A, B]`
   * significa duas jogadas contra A e uma contra B.
   */
  assignments: LoadedEntity[];
}

export interface AttackDamageOptions {
  /** Continuação interna; nunca aceita pelo corpo HTTP. */
  inspirationContinuation?: { checkpoint: MagicInspirationCheckpoint; die?: { sides:number;value:number;sign:1|-1 } };
  protectionContinuation?: { checkpoint: MagicProtectionCheckpoint; usou: boolean };
  /**
   * Fonte de aleatoriedade INJETÁVEL — usada por testes determinísticos de
   * nat 1/nat 20/crítico/advantage. NUNCA vem de HTTP.
   */
  roll?: AttackRollSource;
  /**
   * IDs de modificadores OPCIONAIS oferecidos (`effectId:key`). O cliente só
   * devolve identidades; o servidor revalida (6.5G).
   */
  selectedEffectModifiers?: string[];
  /**
   * 6.6J.4: seleção POR OCORRÊNCIA. Usar o mesmo d4 em todos os raios seria
   * rerrolar por acidente; cada jogada tem a própria escolha.
   */
  selectedEffectModifiersByAttack?: Record<number, readonly string[]>;
  /**
   * 6.6J.5 — provider de COBERTURA injetável (assistido por padrão). A cobertura
   * é da RELAÇÃO caster ↔ alvo e é reavaliada em CADA jogada.
   */
  coverProvider?: CoverSpatialProvider;
  /** Confirmações do Mestre por alvo (só preenchem `unknown`/`not-assessed`). */
  coverConfirmations?: readonly CoverConfirmation[];
}

export interface AttackDamageResult {
  cast: SpellCast;
  snapshot: AttackDamageSnapshot;
  replayed: boolean;
  publications: string[];
  deathTargets: MechanicalEntity[];
  /** Alvo cujo teste de Concentração nasceu (publicar depois do commit). */
  concentrationTarget: MechanicalEntity | null;
  affectedEffects: MechanicalEntity[];
}

/** Identidade do ataque DENTRO do cast (índice estável, começa em 0). */
export function attackOccurrenceIdOf(castId: string, index = 0): string {
  return `spell-cast:${castId}:attack:${index}`;
}

/** Identidade do EVENTO de dano do ataque (Concentração usa esta mesma). */
export function attackDamageEventIdOf(castId: string, index = 0): string {
  return `${attackOccurrenceIdOf(castId, index)}:damage`;
}

function invalidResolution(): never {
  throw new HttpError(
    'Definição de execução inconsistente para ataque mágico.',
    409,
    'SPELL_EXECUTION_NOT_IMPLEMENTED',
  );
}

function replayOf(row: SpellCast): AttackDamageResult {
  const snapshot = parseSpellResolutionSnapshot(row.resolutionSnapshot);
  if (!snapshot || snapshot.kind !== 'attack-damage') invalidResolution();
  return {
    cast: row,
    snapshot,
    replayed: true,
    publications: [],
    deathTargets: [],
    concentrationTarget: null,
    affectedEffects: [],
  };
}

function entityKey(entity: MechanicalEntity): string {
  return `${entity.kind}:${entity.id}`;
}

function uniqueTargets(occurrences: readonly SpellAttackOccurrenceSnapshot[]) {
  const seen = new Set<string>();
  const targets: { kind: string; id: string }[] = [];
  for (const occurrence of occurrences) {
    const key = `${occurrence.target.kind}:${occurrence.target.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push(occurrence.target);
  }
  return targets;
}

export async function resolveAttackDamageSpell(
  db: Prisma.TransactionClient,
  cast: SpellCast,
  context: AttackDamageContext,
  execution: SpellExecutionDefinition,
  options: AttackDamageOptions = {},
): Promise<AttackDamageResult> {
  const resolution = execution.resolution;
  if (resolution.kind !== 'attack-damage') invalidResolution();

  // Quantidade é da DEFINIÇÃO, nunca do cliente. Divergência recusa ANTES de
  // rolar qualquer coisa (e antes de qualquer consequência): nada de "executar
  // dois raios e ignorar o terceiro".
  const assignments = (cast.targetingSnapshot as Partial<TargetingSnapshot> | null)?.attackAssignments;
  const scaledAttacks = hasScaledAttackCount(execution);
  const attackCount = scaledAttacks ? assignments?.length ?? 0 : attackCountOf(execution);
  if (scaledAttacks && (!assignments?.length || assignments.some(({ index, target }, position) =>
    index !== position || target.kind !== context.assignments[position]?.entity.kind ||
    target.id !== context.assignments[position]?.entity.id))) {
    throw new HttpError('O plano de raios não corresponde ao snapshot da conjuração.', 409, 'ATTACK_CONTEXT_CHANGED');
  }
  if (context.assignments.length !== attackCount) {
    throw new HttpError(
      `Esta conjuração exige exatamente ${attackCount} jogada(s) de ataque.`,
      400,
      'SPELL_ATTACK_COUNT_INVALID',
      { expected: attackCount, received: context.assignments.length },
    );
  }
  if (cast.status !== 'resolving') return replayOf(cast);

  // Serializa a resolução do MESMO cast (retry concorrente não rola duas vezes).
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cast.id}))`;
  const fresh = await db.spellCast.findUniqueOrThrow({ where: { id: cast.id } });
  if (fresh.status !== 'resolving') return replayOf(fresh);
  const waiting = magicCheckpoint(fresh.resolutionSnapshot);
  const esperandoProtecao = magicProtectionCheckpoint(fresh.resolutionSnapshot);
  if ((waiting && !options.inspirationContinuation) || (esperandoProtecao && !options.protectionContinuation)) {
    return { cast:fresh, snapshot: {kind:'attack-damage',attacks:[],targets:[],casterName:context.caster.name,noEffectReason:null,at:new Date().toISOString()}, replayed:true, publications:[],deathTargets:[],concentrationTarget:null,affectedEffects:[] };
  }
  const continuation=options.inspirationContinuation;
  if (continuation && (!waiting || waiting.definitionHash!==magicContextHash(execution))) throw new HttpError('A definição da magia mudou; o Mestre deve cancelar a continuação.',409,'ATTACK_CONTEXT_CHANGED');
  const protecao = options.protectionContinuation;
  if (protecao && (!esperandoProtecao || esperandoProtecao.definitionHash !== magicContextHash(execution)))
    throw new HttpError('O ataque mágico aguardando Proteção mudou.', 409, 'ATTACK_CONTEXT_CHANGED');
  const progresso = continuation?.checkpoint ?? protecao?.checkpoint;

  const attackBonus = fresh.spellAttackBonus;
  if (attackBonus === null || attackBonus === undefined) {
    throw new HttpError(
      'Esta conjuração não tem bônus de ataque mágico no snapshot.',
      409,
      'SPELLCASTING_ATTACK_BONUS_REQUIRED',
    );
  }

  const scalingLevel = resolution.damage.components.some(component => component.scaling)
    ? (await cantripScalingLevelOf(context.caster, db)).level : 1;
  const targeting = fresh.targetingSnapshot as Partial<TargetingSnapshot> | null;
  const damageBonus = targeting?.attackDamageBonus;
  const damageComponents = progresso?.damageComponents ?? resolution.damage.components.map((component, index) => ({ ...component,
    ...(component.dice ? { dice: scaledDice(component.dice, component.scaling, scalingLevel) } : {}),
    ...(index === 0 && typeof damageBonus === 'number' ? { bonus: (component.bonus ?? 0) + damageBonus } : {}),
  }));
  const roll: AttackRollSource = options.roll ?? ((sides: number) => rollDie(sides));
  const publications = new Set<string>();
  const deathTargets: MechanicalEntity[] = [];
  const affectedEffects: MechanicalEntity[] = [];
  let concentrationTarget: MechanicalEntity | null = null;
  const occurrences: SpellAttackOccurrenceSnapshot[] = [...(progresso?.completed??[])];
  const startIndex=progresso?.index??0;
  if(startIndex>=attackCount||occurrences.length!==startIndex||occurrences.some((item,index)=>item.index!==index)||progresso?.assignments&&magicContextHash(context.assignments.map(a=>a.entity))!==magicContextHash(progresso.assignments))throw new HttpError('Sequência de ataques inconsistente.',409,'ATTACK_CONTEXT_CHANGED');
  const selectedByAttack=progresso?.selectedByAttack??Object.fromEntries(context.assignments.map((_,index)=>[index,[...(options.selectedEffectModifiersByAttack?.[index]??options.selectedEffectModifiers??[])]]));
  const sequence=()=>({assignments:context.assignments.map(a=>a.entity),completed:[...occurrences],selectedByAttack,receipts:progresso?.receipts??[]});

  // ORDEM DE RESOLUÇÃO: 0 → 1 → 2. Cada jogada relê o estado ATUAL, porque a
  // anterior pode ter mudado HP/Conditions/Concentração do alvo.
  for (let index = startIndex; index < attackCount; index += 1) {
    const assignment = context.assignments[index]!;
    const currentCaster = await loadEntity(context.caster.entity, db);
    const currentTarget = await loadEntity(assignment.entity, db);
    // COVER (6.6J.5): total cover recusa a jogada ANTES do d20 (nunca "+999 CA");
    // parcial vira +2/+5 na CA situacional, nunca no valor gravado da ficha.
    const coverEvaluation = applyCoverConfirmation(
      await coverFor(
        {
          origin: currentCaster.entity,
          target: currentTarget.entity,
          interaction: 'attack',
        },
        options.coverProvider,
      ),
      options.coverConfirmations?.find(
        (item) => item.targetKey === `${currentTarget.entity.kind}:${currentTarget.entity.id}`,
      )?.level,
    );
    assertCoverAllowsDirectTargeting(
      coverEvaluation,
      'SPELL_TARGET_TOTAL_COVER',
      'O alvo está em cobertura total e não pode ser escolhido diretamente.',
    );
    const cover = coverSnapshotOf(coverEvaluation);

    // Modificadores de Effect: consulta em lote, canonicalizando combatente de
    // personagem para a FICHA (mesma regra da 6.5A/6.5B). Refeita por ocorrência
    // porque dano pode encerrar Concentração/Effects entre as jogadas.
    const sets = await effectModifierSetsFor(
      [currentCaster.entity, currentTarget.entity],
      db,
    );
    const attackerSet = sets.get(entityKey(currentCaster.entity)) ?? emptyEffectModifierSet();
    const targetSet = sets.get(entityKey(currentTarget.entity)) ?? emptyEffectModifierSet();
    const attackerMods = rollModifiersFor(attackerSet, 'attack');
    const armorBonuses = effectArmorClassBonuses(targetSet);

    // Esquiva/Caído/visão: MESMA derivação dos ataques de arma, com o estado
    // atualizado do alvo NESTA jogada.
    const defense = await targetDefenseContextOf(db, currentTarget, targetSet.speedBonus);
    const combatContext=fresh.combatId ? await loadCombatById(fresh.combatId,db) : null;
    const casterUnit=combatContext?.combatants.find(unit=>unit.id===currentCaster.combat?.combatantId);
    const targetUnit=combatContext?.combatants.find(unit=>unit.id===currentTarget.combat?.combatantId);
    const totemAuras=combatContext&&casterUnit&&targetUnit?barbarianAttackAuras(combatContext,casterUnit,targetUnit,resolution.attack.kind==='ranged'):{advantages:[],disadvantages:[],unknown:[]};
    if(totemAuras.unknown.length)throw new HttpError('O Mestre precisa adjudicar a aura totêmica.',409,'BARBARIAN_AURA_UNKNOWN');
    const frozen=index===startIndex?continuation?.checkpoint:undefined;
    const decidiuProtecao = protecao && index === startIndex;
    if (!frozen && !decidiuProtecao && combatContext && casterUnit && targetUnit &&
        await abrirProtecao(db, combatContext, {
          kind: 'magic', parentId: attackOccurrenceIdOf(fresh.id, index), castId: fresh.id, indice: index,
        }, casterUnit, targetUnit)) {
      const checkpoint: MagicProtectionCheckpoint = {
        kind: 'magic-protection', version: 1, index, ...sequence(), damageComponents,
        combatId: combatContext.id, turnSequence: combatContext.turnSequence ?? 0,
        definitionHash: magicContextHash(execution),
        ...(options.coverConfirmations ? { coverConfirmations: [...options.coverConfirmations] } : {}),
      };
      const paused = await db.spellCast.update({
        where: { id: fresh.id }, data: { resolutionSnapshot: checkpoint as unknown as Prisma.InputJsonValue },
      });
      return { cast: paused, snapshot: { kind: 'attack-damage', attacks: [], targets: [],
        casterName: context.caster.name, noEffectReason: null, at: new Date().toISOString() }, replayed: false,
        publications: [...publications], deathTargets, concentrationTarget, affectedEffects };
    }
    if (!frozen && casterUnit) {
      const unit=await db.combatant.findUniqueOrThrow({where:{id:casterUnit.id}});
      const economy=economyOf(unit.turnEconomy);economy.attacksAttempted++;
      await db.combatant.update({where:{id:unit.id},data:{turnEconomy:economy}});
    }
    const closeQuarters=resolution.attack.kind==='ranged' && !!combatContext && !!casterUnit && rangedCloseQuartersDisadvantage(combatContext,casterUnit);
    const distracoes = !frozen && combatContext && casterUnit && targetUnit
      ? await consumirAtaqueDistrativo(db, combatContext.id, casterUnit, targetUnit) : [];
    affectedEffects.push(...distracoes.map(efeito => efeito.target));
    const provocado = !frozen && combatContext && casterUnit && targetUnit &&
      await ataqueProvocado(db, combatContext.id, casterUnit, targetUnit);
    const marcaDeFinta = !frozen && combatContext && casterUnit && targetUnit
      ? await fintaAtiva(db, combatContext, casterUnit, targetUnit) : null;
    if (marcaDeFinta) affectedEffects.push(...(await endEffectInstances({ id: marcaDeFinta.id }, 'consumed', db)).map(item => item.target));
    const finta = frozen?.finta ?? marcaDeFinta?.dados;
    const { advantage, disadvantage } = conditionAttackMode(
      currentCaster.state,
      currentTarget.state,
      !!finta || distracoes.length > 0,
      !!provocado || !!(decidiuProtecao && protecao.usou) || closeQuarters || !!combatContext&&!!casterUnit&&frightenedVisibleSource(combatContext,casterUnit),
      {
        targetDodging: defense.targetDodging,
        targetSpeed: defense.targetSpeed,
        attackRanged: resolution.attack.kind === 'ranged',
        effectAdvantages: [...attackerMods.advantage,...totemAuras.advantages],
        effectDisadvantages: [...attackerMods.disadvantage,...totemAuras.disadvantages],
      },
    );

    const selection = frozen?.selection ?? selectAttackRoll({ advantage, disadvantage, roll });
    const selected =
      frozen?.selected ?? selectedByAttack[index] ??
      options.selectedEffectModifiers ??
      [];
    // O d4 opcional (ex.: Bless) usa a MESMA fonte de aleatoriedade e é rolado
    // DEPOIS do(s) d20: a ordem dos dados de UMA jogada é sempre d20, dados de
    // efeito, dados de dano.
    const optional = frozen ? {bonus:0,dice:[]} : rollSelectedOptional(attackerMods, [...selected], false, roll);

    // Dados de EFEITO no ATAQUE (ex.: Bless +1d4): nunca dobrados no crítico.
    const effectDice = frozen ? [...frozen.effectDice, ...(frozen&&continuation?.die ? [{...continuation.die,label:'Inspiração de Bardo'}] : [])] : [
      ...attackerMods.dice.flatMap((modifier) =>
        Array.from({ length: modifier.count }, () => ({
          sides: modifier.sides,
          value: roll(modifier.sides),
          sign: modifier.sign,
          label: publicEffectLabel(modifier.source),
        })),
      ),
      ...optional.dice.map((die) => ({
        sides: die.sides,
        value: die.value,
        sign: die.sign,
        label: die.label,
      })),
    ];
    const effectBonus = frozen?.effectBonus ?? attackerMods.bonus + optional.bonus;
    const effectDiceTotal = effectDice.reduce((sum, die) => sum + die.value * die.sign, 0);

    // Bônus de ataque = SNAPSHOT do commit, igual em todas as jogadas.
    const total = selection.naturalRoll + attackBonus + effectBonus + effectDiceTotal;
    const baseTargetAc = await targetArmorClassOf(db, currentTarget.entity, armorBonuses);
    // COBERTURA situacional: só a interação deste ataque, nunca a ficha.
    const bonusEvasivo = !frozen && combatContext && targetUnit?.characterId
      ? await bonusCaPassosEvasivos(db, combatContext.id, targetUnit.id) : 0;
    const targetAc = frozen?.targetAc ?? baseTargetAc + cover.acBonus + bonusEvasivo;
    const outcome = resolveAttackOutcome({
      naturalRoll: selection.naturalRoll,
      total,
      targetAc,
      critThreshold: resolution.attack.critThreshold ?? 20,
    });

    // Cada ocorrência mantém seu d20 e suas decisões antes da próxima jogada.
    if ((!frozen || !frozen.phase) && (currentCaster.entity.kind==='character'||currentCaster.entity.kind==='combatant') && fresh.combatId && !outcome.autoMiss && !outcome.autoHit && !outcome.critical && fresh.castingTimeKind!=='reaction') {
      const combat=await loadCombatById(fresh.combatId,db);
      const casterUnit=combat.combatants.find(u=>currentCaster.entity.kind==='character'?u.characterId===currentCaster.entity.id:u.id===currentCaster.entity.id);
      const visible=casterUnit?.spatialVisibility==='master-only'||combat.combatants.some(u=>u.spatialVisibility==='master-only' && (currentTarget.entity.kind==='character'?u.characterId===currentTarget.entity.id:currentTarget.entity.kind==='creature'?u.creatureId===currentTarget.entity.id:u.id===currentTarget.entity.id));
      const inspiration=frozen||(visible&&currentCaster.entity.kind==='character')?null:await activeWeaponInspiration(db,currentCaster.entity.id,currentCaster.entity);
      const words=!visible&&casterUnit&&hasCuttingWordsCandidate(combat,casterUnit.id);
      if(inspiration||words){
        const character=await loadEntity(currentCaster.entity,db);
        const sourceStateHash=currentCaster.entity.kind==='combatant'?weaponTargetHash(combat.combatants.find(u=>u.id===currentCaster.entity.id)!):undefined;
        const targetRecord=currentTarget.entity.kind==='character' ? await db.character.findUniqueOrThrow({where:{id:currentTarget.entity.id}}) : currentTarget.entity.kind==='combatant' ? await db.combatant.findUniqueOrThrow({where:{id:currentTarget.entity.id}}) : await db.creature.findUniqueOrThrow({where:{id:currentTarget.entity.id}});
        const checkpoint:MagicInspirationCheckpoint={kind:'magic-inspiration',version:1,...(finta ? { finta } : {}),...sequence(),combatId:combat.id,sourceEntity:currentCaster.entity,sourceStateHash,ownerUserId:character.ownerUserId??fresh.createdBy??'master',characterId:character.entity.id,sourceVersion:character.version,combatVersion:combat.version,turnSequence:combat.turnSequence??0,effectId:inspiration?.effectId??null,sides:inspiration?.sides as 6|8|10|12??null,definitionHash:magicContextHash(execution),contextHash:magicContextHash(targetRecord),index,target:currentTarget.entity,selection,effectBonus,effectDice,sources:frozen?.sources??rollModifierSourceLabels(attackerMods),targetAc,cover,selected:[...selected],damageComponents,...(!inspiration?{phase:'cutting-words',wordsSourceHash:weaponTargetHash(casterUnit!),wordsTargetHash:targetUnit?weaponTargetHash(targetUnit):null}:{})};
        if(inspiration||await openCuttingWords(db,combat,casterUnit!.id,fresh.id,{actor:{userId:character.ownerUserId??fresh.createdBy??'master',username:character.name,role:currentCaster.entity.kind==='character'?'PLAYER':'MASTER'}},{spellCastId:fresh.id})){
          const paused=await db.spellCast.update({where:{id:fresh.id},data:{resolutionSnapshot:checkpoint as unknown as Prisma.InputJsonValue}});
          return {cast:paused,snapshot:{kind:'attack-damage',attacks:[],targets:[],casterName:context.caster.name,noEffectReason:null,at:new Date().toISOString()},replayed:false,publications:[...publications],deathTargets,concentrationTarget,affectedEffects};
        }
      }
    }

    // Depois da Inspiração do atacante e de Palavras: defesa com o dado recebido.
    if(!frozen?.valorArmorHandled && fresh.combatId && (currentCaster.entity.kind==='character'||currentCaster.entity.kind==='combatant') && !outcome.autoMiss && !outcome.autoHit && !outcome.critical && fresh.castingTimeKind!=='reaction'){
      const combat=await loadCombatById(fresh.combatId,db);
      const defender=combat.combatants.find(u=>currentTarget.entity.kind==='character'?u.characterId===currentTarget.entity.id:u.id===currentTarget.entity.id);
      const attacker=combat.combatants.find(u=>currentCaster.entity.kind==='character'?u.characterId===currentCaster.entity.id:u.id===currentCaster.entity.id);
      if(defender && attacker?.spatialVisibility!=='master-only' && defender.spatialVisibility!=='master-only' && (await import('../../combat/combat.dto.js')).combatantCanReact(defender) && economyOf(defender.turnEconomy).reactionAvailable){
        const held=await (await import('../../combat/valor-inspiration.js')).heldValor(db,defender.character?.id??defender.id,defender.character?{kind:'character',id:defender.character.id}:{kind:'combatant',id:defender.id});
        if(held){
          const character=await loadEntity(currentCaster.entity,db);
        const sourceStateHash=currentCaster.entity.kind==='combatant'?weaponTargetHash(combat.combatants.find(u=>u.id===currentCaster.entity.id)!):undefined;
          const record=currentTarget.entity.kind==='character'?await db.character.findUniqueOrThrow({where:{id:currentTarget.entity.id}}):await db.combatant.findUniqueOrThrow({where:{id:currentTarget.entity.id}});
          const checkpoint:MagicInspirationCheckpoint={kind:'magic-inspiration',version:1,...(finta ? { finta } : {}),...sequence(),combatId:combat.id,sourceEntity:currentCaster.entity,sourceStateHash,ownerUserId:character.ownerUserId??fresh.createdBy??'master',characterId:character.entity.id,sourceVersion:character.version,combatVersion:combat.version,turnSequence:combat.turnSequence??0,effectId:null,sides:null,phase:'valor-armor',valor:{effectId:held.id,characterId:defender.character?.id??defender.id,unitId:defender.id,sides:Number(held.definitionId!.split('.d')[1])},definitionHash:magicContextHash(execution),contextHash:magicContextHash(record),index,target:currentTarget.entity,selection,effectBonus,effectDice,sources:frozen?.sources??rollModifierSourceLabels(attackerMods),targetAc,cover,selected:[...selected],damageComponents,valorArmorHandled:frozen?.valorArmorHandled};
          const paused=await db.spellCast.update({where:{id:fresh.id},data:{resolutionSnapshot:checkpoint as unknown as Prisma.InputJsonValue}});
          return {cast:paused,snapshot:{kind:'attack-damage',attacks:[],targets:[],casterName:context.caster.name,noEffectReason:null,at:new Date().toISOString()},replayed:false,publications:[...publications],deathTargets,concentrationTarget,affectedEffects};
        }
      }
    }

    if (!outcome.hit && resolution.attack.kind === 'melee' && combatContext && casterUnit && targetUnit)
      await abrirContraAtaque(db, combatContext, casterUnit, targetUnit, attackOccurrenceIdOf(fresh.id, index));
    if(!outcome.hit)await queueSpellAttackHostility(db, fresh.combatId, currentCaster.entity, currentTarget.entity, execution.spellId, attackOccurrenceIdOf(fresh.id, index));
    const occurrenceId = attackOccurrenceIdOf(fresh.id, index);
    const eventId = attackDamageEventIdOf(fresh.id, index);
    let damageSnapshot: SpellAttackOccurrenceSnapshot['damage'] = null;
    let occurrenceReason: SpellAttackOccurrenceSnapshot['noEffectReason'] = outcome.hit
      ? null
      : 'attack-miss';

    if (outcome.hit) {
      // Crítico: TODOS os dados da jogada rolam duas vezes; bônus fixo, uma vez.
      const rolled = frozen?.rolledDamage ?? rollAttackDamageComponents(
        damageComponents,
        outcome.critical,
        roll,
      ).map((parcela, indice) => {
        if (!finta || indice !== 0) return parcela;
        const dados = outcome.critical ? [finta.dado, roll(finta.faces)] : [finta.dado];
        return { ...parcela, finta: { faces: finta.faces, dados },
          rawAmount: parcela.rawAmount + dados.reduce((soma, dado) => soma + dado, 0) };
      });
      // Guarda o dano uma única vez, antes de resistências, PV ou concentração.
      if(!frozen?.rolledDamage&&fresh.combatId&&(currentCaster.entity.kind==='character'||currentCaster.entity.kind==='combatant')&&fresh.castingTimeKind!=='reaction'&&rolled.some(c=>c.rawAmount>0&&c.rolls.length>0)){
        const combat=await loadCombatById(fresh.combatId,db),casterUnit=combat.combatants.find(u=>currentCaster.entity.kind==='character'?u.characterId===currentCaster.entity.id:u.id===currentCaster.entity.id);
        const targetUnit=combat.combatants.find(u=>currentTarget.entity.kind==='character'?u.characterId===currentTarget.entity.id:currentTarget.entity.kind==='creature'?u.creatureId===currentTarget.entity.id:u.id===currentTarget.entity.id);
        if(casterUnit&&targetUnit?.spatialVisibility!=='master-only'&&hasCuttingWordsCandidate(combat,casterUnit.id)){
          const character=await loadEntity(currentCaster.entity,db);
        const sourceStateHash=currentCaster.entity.kind==='combatant'?weaponTargetHash(combat.combatants.find(u=>u.id===currentCaster.entity.id)!):undefined;
          const targetRecord=currentTarget.entity.kind==='character'?await db.character.findUniqueOrThrow({where:{id:currentTarget.entity.id}}):currentTarget.entity.kind==='combatant'?await db.combatant.findUniqueOrThrow({where:{id:currentTarget.entity.id}}):await db.creature.findUniqueOrThrow({where:{id:currentTarget.entity.id}});
          const checkpoint:MagicInspirationCheckpoint={kind:'magic-inspiration',version:1,...(finta ? { finta } : {}),...sequence(),combatId:combat.id,sourceEntity:currentCaster.entity,sourceStateHash,ownerUserId:character.ownerUserId??fresh.createdBy??'master',characterId:character.entity.id,sourceVersion:character.version,combatVersion:combat.version,turnSequence:combat.turnSequence??0,effectId:null,sides:null,phase:'cutting-words-damage',definitionHash:magicContextHash(execution),contextHash:magicContextHash(targetRecord),wordsSourceHash:weaponTargetHash(casterUnit),wordsTargetHash:targetUnit?weaponTargetHash(targetUnit):null,index, target:currentTarget.entity,selection,effectBonus,effectDice,sources:frozen?.sources??rollModifierSourceLabels(attackerMods),targetAc,cover,selected:[...selected],damageComponents,rolledDamage:rolled,valorArmorHandled:frozen?.valorArmorHandled};
          if(await openCuttingWords(db,combat,casterUnit.id,fresh.id,{actor:{userId:character.ownerUserId??fresh.createdBy??'master',username:character.name,role:currentCaster.entity.kind==='character'?'PLAYER':'MASTER'}},{spellCastId:fresh.id})){
            const paused=await db.spellCast.update({where:{id:fresh.id},data:{resolutionSnapshot:checkpoint as unknown as Prisma.InputJsonValue}});
            return{cast:paused,snapshot:{kind:'attack-damage',attacks:[],targets:[],casterName:context.caster.name,noEffectReason:null,at:new Date().toISOString()},replayed:false,publications:[...publications],deathTargets,concentrationTarget,affectedEffects};
          }
        }
      }
      const defesaDeAparar = frozen?.phase !== 'parry' && resolution.attack.kind === 'melee' && casterUnit && targetUnit &&
        rolled.some(parcela => parcela.rawAmount > 0) ? apararDisponivel(targetUnit) : null;
      if (defesaDeAparar && combatContext && casterUnit && targetUnit) {
        const liveCombat = await loadCombatById(combatContext.id, db);
        const fonteAtual = liveCombat.combatants.find(unit => unit.id === casterUnit.id)!;
        const atacante = await loadEntity(currentCaster.entity, db);
        const registro = await db.character.findUniqueOrThrow({ where: { id: targetUnit.characterId! } });
        const checkpoint: MagicInspirationCheckpoint = {
          kind: 'magic-inspiration', version: 1, ...(finta ? { finta } : {}), ...sequence(), combatId: combatContext.id,
          sourceEntity: currentCaster.entity, sourceVersion: atacante.version,
          ...(currentCaster.entity.kind === 'combatant' ? { sourceStateHash: weaponTargetHash(fonteAtual) } : {}),
          ownerUserId: atacante.ownerUserId ?? fresh.createdBy ?? 'master', characterId: atacante.entity.id,
          combatVersion: combatContext.version, turnSequence: combatContext.turnSequence ?? 0,
          effectId: null, sides: null, phase: 'parry',
          valor: { effectId: 'parry', characterId: registro.id, unitId: targetUnit.id, sides: defesaDeAparar.perfil.faces },
          apararFonteOculta: casterUnit.spatialVisibility === 'master-only',
          ...(frozen?.receipts ? { receipts: frozen.receipts } : {}),
          definitionHash: magicContextHash(execution), contextHash: magicContextHash(registro),
          index, target: currentTarget.entity, selection, effectBonus, effectDice,
          sources: frozen?.sources ?? rollModifierSourceLabels(attackerMods), targetAc, cover,
          selected: [...selected], damageComponents, rolledDamage: rolled, valorArmorHandled: true,
        };
        const paused = await db.spellCast.update({ where: { id: fresh.id },
          data: { resolutionSnapshot: checkpoint as unknown as Prisma.InputJsonValue } });
        return { cast: paused, snapshot: { kind: 'attack-damage', attacks: [], targets: [],
          casterName: context.caster.name, noEffectReason: null, at: new Date().toISOString() }, replayed: false,
          publications: [...publications], deathTargets, concentrationTarget, affectedEffects };
      }
      await queueSpellAttackHostility(db, fresh.combatId, currentCaster.entity, currentTarget.entity, execution.spellId, attackOccurrenceIdOf(fresh.id, index));
      const damage = await resolveDamage(db, {
        eventId,
        source: { kind: 'spell', spellCastId: fresh.id, label: execution.spellId, entity: currentCaster.entity },
        target: await damageTargetOf(db, currentTarget.entity),
        components: rolled.map((component) => ({
          type: component.type,
          rawAmount: component.rawAmount,
        })),
        publications,
      });
      if (damage.reflexo) {
        if (damage.reflexo.morteAlterada) deathTargets.push(damage.reflexo.alvo);
        affectedEffects.push(...damage.reflexo.efeitosEncerrados);
      }
      damageSnapshot = {
        eventId,
        components: rolled.map((component, componentIndex) => ({
          type: component.type,
          count: component.count,
          sides: component.sides,
          rolls: component.rolls,
          bonus: component.bonus,
          raw: component.rawAmount,
          ...('aparar' in component ? { aparar: component.aparar as { faces: number; dado: number; destreza: number; abatido: number } } : {}),
          ...('finta' in component ? { finta: component.finta as { faces: number; dados: number[] } } : {}),
          ...('reductions' in component ? {reductions:component.reductions as {sides:number;value:number;applied:number}[]} : {}),
          applied: damage.components[componentIndex]?.applied ?? 0,
          modifier: damage.components[componentIndex]?.modifier ?? null,
        })),
        rawDamage: damage.rawDamage,
        finalDamage: damage.finalDamage,
        hpBefore: damage.hpBefore,
        hpAfter: damage.hpAfter,
        critical: outcome.critical,
      };

      if (damage.finalDamage > 0 && damage.hpAfter !== null) {
        // Ciclo de morte: criatura SOLTA do bestiário não abre Testes contra a
        // Morte (a instância de combate abre) — mesma regra da 6.6I.2.
        if (currentTarget.entity.kind !== 'creature') {
          const consequence = await applyDamageConsequences(
            currentTarget.entity,
            {
              damage: damage.finalDamage,
              hpBefore: damage.hpBefore ?? 0,
              hpTempBefore: damage.hpTempBefore,
              critical: outcome.critical,
              sourceName: currentCaster.name,
            },
            db,
            currentCaster.name,
          );
          if (consequence.changed) deathTargets.push(currentTarget.entity);
        }

        // UM teste por EVENTO, com o dano FINAL — hits separados no mesmo alvo
        // NUNCA são somados num único save.
        const concentration = await noteDamageConcentration(
          currentTarget.entity,
          damage.finalDamage,
          db,
          { eventId, sourceName: currentCaster.name },
        );
        if (concentration.changed) {
          concentrationTarget = concentrationTarget ?? currentTarget.entity;
        }
        affectedEffects.push(...concentration.endedEffectTargets);
      } else if (damage.finalDamage === 0) {
        // Acertou, mas resistência/imunidade zeraram tudo: sem consequência.
        occurrenceReason = 'zero-damage';
      }
    }

    const empurraoPes = targeting?.attackAssignments?.[index]?.empurraoPes ?? 0;
    const empurrao = outcome.hit && empurraoPes > 0
      ? await aplicarRajadaRepulsiva(db, combatContext, casterUnit, targetUnit, empurraoPes, fresh.visibility === 'private')
      : undefined;
    occurrences.push({
      index,
      occurrenceId,
      target: { kind: currentTarget.entity.kind, id: currentTarget.entity.id },
      attack: {
        kind: resolution.attack.kind,
        naturalRoll: selection.naturalRoll,
        rolls: selection.rolls,
        mode: selection.mode,
        attackBonus,
        effectBonus,
        effectDice,
        sources: frozen?.sources ?? rollModifierSourceLabels(attackerMods),
        total,
        targetAc,
        hit: outcome.hit,
        critical: outcome.critical,
        autoMiss: outcome.autoMiss,
        autoHit: outcome.autoHit,
      },
      damage: damageSnapshot,
      ...(empurrao ? { empurrao } : {}),
      selectedModifiers: [...selected],
      cover: frozen?.cover ?? cover,
      noEffectReason: occurrenceReason,
    });
  }

  const anyEffect = occurrences.some(occurrence =>
    (occurrence.damage?.finalDamage ?? 0) > 0 || occurrence.empurrao?.status === 'movido');
  const anyHit = occurrences.some((occurrence) => occurrence.attack.hit);
  const noEffectReason: AttackDamageSnapshot['noEffectReason'] = anyEffect
    ? null
    : anyHit
      ? 'zero-damage'
      : 'attack-miss';

  const snapshot: AttackDamageSnapshot = {
    kind: 'attack-damage',
    attacks: occurrences,
    // Resumo do conjunto canônico ÚNICO. Nunca reconstrói as ocorrências.
    targets: uniqueTargets(occurrences),
    casterName: context.caster.name,
    noEffectReason,
    at: new Date().toISOString(),
  };
  // Revalida antes de persistir: leitura e escrita usam o mesmo contrato.
  attackDamageSnapshotSchema.parse(snapshot);

  const updated = await db.spellCast.update({
    where: { id: fresh.id },
    data: {
      status: 'resolved',
      outcome: anyEffect ? 'effect' : 'no-effect',
      resolutionSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      resolutionReason: noEffectReason,
      resolvedAt: new Date(),
    },
  });

  return {
    cast: updated,
    snapshot,
    replayed: false,
    publications: [...publications],
    deathTargets,
    concentrationTarget,
    affectedEffects,
  };
}

/**
 * Publica DEPOIS do commit: HP/concentração/Effects do alvo e o combate (HP da
 * instância). Nenhum cliente aplica dano otimista.
 */
export async function publishAttackDamageResult(result: AttackDamageResult): Promise<void> {
  if (result.replayed) return;
  for (const id of result.publications) await publishCharacter(id);
  for (const entity of result.deathTargets) await publishDeathUpdated(entity);
  if (result.concentrationTarget?.kind === 'character') {
    await publishCharacter(result.concentrationTarget.id);
  }
  if (result.affectedEffects.length > 0) {
    await publishEffects([
      ...result.affectedEffects,
      ...(result.concentrationTarget ? [result.concentrationTarget] : []),
    ]);
  }
  if (result.cast.combatId) await refreshCombatForEffects();
}
