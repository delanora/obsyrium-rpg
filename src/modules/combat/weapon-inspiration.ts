import { REACOES_DE_RESPOSTA } from './reaction-kinds.js';
import { alcanceDoEmpurraoSchema, manobraDeAcertoSchema, type ManobraDeAcerto } from '../shared/manobras-de-acerto.js';
import {entitySchema,type MechanicalEntity} from '../shared/conditions.js';
import {pendingSharedWords} from '../spells/execution/shared-damage-words.js';
import {pendingWordsOperation,pendingWordsTest} from './cutting-words-checkpoint.js';
import { pendingMagicAttack } from '../spells/execution/magic-inspiration-checkpoint.js';
import { BARDIC_INSPIRATION_IDS } from '../effects/definitions/bardic-inspiration.js';
import { z } from 'zod';
import { attackSchema as weaponAttackSchema } from '../shared/attacks.js';
import { attackSchema as attackIntentSchema } from './combat.schema.js';
import { createHash } from 'node:crypto';
import type { CombatantSourced } from './combat.dto.js';
import { authenticate } from '../auth/auth.middleware.js';
import type { Prisma } from '@prisma/client';
import type { RequestHandler } from 'express';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import type { AttackInput } from './combat.schema.js';
import type { combatantAttacks } from './combat.dto.js';
import type { AttackRollSelection } from './attack-resolution.js';

export interface WeaponInspirationCheckpoint {
  entity?:MechanicalEntity;
  sourceRecordHash?:string;
  valorArmorHandled?:boolean;
  opportunityId?: string;
  status: 'pending'; version: 1; ownerUserId: string; characterId: string;
  attackerId: string; targetId: string; attackerName: string; attackName: string;
  pauseCombatVersion: number; sourceVersion: number; targetRecordHash: string;
  input: AttackInput; turnSequence: number; effectId: string; sides: number;
  attack: ReturnType<typeof combatantAttacks>[number]; selection: AttackRollSelection;
  effectDice: { sides: number; value: number; sign: 1 | -1 }[]; effectBonusTotal: number;
  ammoBonus: { attackBonus: number; damageBonus: number }; targetArmorClass: number; critThreshold: number;
  attackTotal: number;
  manobra?: { id: 'lunging-attack' | 'precision-attack' | 'feinting-attack' | 'riposte' | 'commanders-strike' | ManobraDeAcerto; faces: number; dado: number; cd?: number; alvoSecundarioId?: string; empurrarPes?: number; itemDesarmeId?: string };
  decisao?: 'precision' | 'distracting-strike' | 'on-hit';
  manobrasDeAcerto?: ManobraDeAcerto[];
  alvosDeAtaqueAmplo?: { id: string; nome: string }[];
  aliadosParaAtaqueManobrado?: { id: string; nome: string }[];
  objetosParaDesarmar?: { id: string; nome: string }[];
  precisaoEncerrada?: boolean;
  recibos?: string[];
}
const checkpointSchema=z.object({
  manobra:z.object({id:z.union([z.enum(['lunging-attack','precision-attack','feinting-attack','riposte','commanders-strike']),manobraDeAcertoSchema]),faces:z.number().int(),dado:z.number().int(),cd:z.number().int().optional(),alvoSecundarioId:z.string().min(1).optional(),empurrarPes:alcanceDoEmpurraoSchema.optional(),itemDesarmeId:z.string().min(1).optional()}).optional(),
  decisao:z.enum(['precision','distracting-strike','on-hit']).optional(),
  manobrasDeAcerto: z.array(manobraDeAcertoSchema).optional(),
  alvosDeAtaqueAmplo: z.array(z.object({ id: z.string(), nome: z.string() })).optional(),
  aliadosParaAtaqueManobrado: z.array(z.object({ id: z.string(), nome: z.string() })).optional(),
  objetosParaDesarmar: z.array(z.object({ id: z.string(), nome: z.string() })).optional(),
  precisaoEncerrada:z.boolean().optional(),
  recibos:z.array(z.string()).optional(),
  entity:entitySchema.optional(),
  sourceRecordHash:z.string().optional(),
  valorArmorHandled:z.boolean().optional(),
  opportunityId:z.string().min(1).optional(),
  status:z.literal('pending'),version:z.literal(1),ownerUserId:z.string().min(1),characterId:z.string().min(1),attackerId:z.string().min(1),targetId:z.string().min(1),attackerName:z.string(),attackName:z.string(),
  pauseCombatVersion:z.number().int().nonnegative(),sourceVersion:z.number().int().nonnegative(),targetRecordHash:z.string().regex(/^[a-f0-9]{64}$/),input:attackIntentSchema,turnSequence:z.number().int().nonnegative(),effectId:z.string().min(1),sides:z.union([z.literal(6),z.literal(8),z.literal(10),z.literal(12)]),
  attack:weaponAttackSchema.passthrough(),selection:z.object({rolls:z.array(z.number().int().min(1).max(20)).min(1).max(2),naturalRoll:z.number().int().min(1).max(20),advantage:z.boolean(),disadvantage:z.boolean(),mode:z.enum(['normal','advantage','disadvantage'])}),
  effectDice:z.array(z.object({sides:z.number().int().min(2).max(1000),value:z.number().int().min(1).max(1000),sign:z.union([z.literal(1),z.literal(-1)])})),effectBonusTotal:z.number().finite(),ammoBonus:z.object({attackBonus:z.number().finite(),damageBonus:z.number().finite()}),targetArmorClass:z.number().finite(),critThreshold:z.number().int().min(2).max(20),attackTotal:z.number().finite(),
});
export function weaponCheckpoint(snapshot: unknown): WeaponInspirationCheckpoint | null {
  const value=(snapshot as {pendingWeapon?:unknown}|null)?.pendingWeapon;
  const parsed=checkpointSchema.safeParse(value);
  return parsed.success ? parsed.data as WeaponInspirationCheckpoint : null;
}

export async function pendingWeaponOperation(db: Prisma.TransactionClient | typeof prisma = prisma, combatId?: string) {
  return db.combatOperation.findFirst({where:{...(combatId?{combatId}:{}),combat:{status:'ACTIVE'},snapshot:{path:['pendingWeapon','status'],equals:'pending'}},orderBy:{id:'asc'}});
}
/** Guardas dentro das transações canônicas; a decisão é a única exceção. */
export async function assertNoPendingWeapon(db: Prisma.TransactionClient | typeof prisma, combatId: string) {
  if (await pendingWeaponOperation(db,combatId) || await pendingMagicAttack(db,combatId) || await pendingWordsOperation(db,combatId) || await pendingWordsTest(db,combatId)||await pendingBardCheck(db,combatId)||await pendingSharedWords(db,combatId)) throw new HttpError('Aguarde as decisões do ataque no registro de combate.',409,'ATTACK_INSPIRATION_PENDING');
}
/** Pausa as escritas mecânicas HTTP; leitura, música e navegação permanecem disponíveis. */
export const weaponInspirationWriteGuard: RequestHandler = async (req,res,next) => {
  if (req.path.startsWith('/dice/bard/')||req.path.endsWith('/features/bard/roll')||['GET','HEAD','OPTIONS'].includes(req.method) || req.path === '/combat/end' || (req.path.startsWith('/combat/valor-inspiration/')||req.path.startsWith('/combat/cutting-words/') || req.path.startsWith('/combat/weapon-inspiration/') || req.path.startsWith('/combat/magic-inspiration/')) || req.path.endsWith('/preview')) return next();
  const root=req.path.split('/')[1];
  const mechanical=['combat','characters','creatures','custom-races','items','scenes','localities','regions','game','users','spells','effects','mechanical','death','rest','encounters'];
  if (!mechanical.includes(root) && req.path !== '/dice/roll') return next();
  const retaliation=await prisma.reactionOpportunity.findFirst({where:{kind:{in:REACOES_DE_RESPOSTA},status:'pending',combat:{status:'ACTIVE'}},select:{id:true}});
  const reactionAnswer=req.path==='/combat/protection/decision'||(
    /^\/combat\/[^/]+\/spatial\/movement$/.test(req.path) && typeof req.body?.manobraMovimentoId === 'string'
  )||/^\/combat\/[^/]+\/reaction-opportunities\/[^/]+\/(attack|decline|visibility|spell)$/.test(req.path);
  const deathAnswer=req.path.startsWith('/death/')||req.path.startsWith('/effects/')&&req.path.includes('pending')&&/(cancel|decline)$/.test(req.path)||req.path==='/dice/roll'&&(req.body?.pendingEffectSaveId||req.body?.kind==='concentration');
  const adjudication=req.path.endsWith('/features/barbarian')&&['totem-adjudicate','danger-sense'].includes(req.body?.action)||req.path==='/mechanical/mutate'&&req.body?.action==='fear-immunity';
  if(retaliation&&!reactionAnswer&&!deathAnswer&&!adjudication){
    await authenticate(req,res,error=>{if(error)return next(error);next(new HttpError('O combate aguarda a decisão da Reação.',409,'BARBARIAN_REACTION_PENDING'));});return;
  }
  const freeCheck=await pendingBardCheck();
  if(freeCheck&&req.path==='/dice/roll'&&['skill','save','concentration','death-save'].includes(req.body?.kind)){
    const pending=(freeCheck.mechanicalState as {bard?:{pendingRoll?:{roll?:{clientId?:string}}}}|null)?.bard?.pendingRoll;
    if(pending?.roll?.clientId&&pending.roll.clientId===req.body?.clientId)return next();
  }
  const test=await pendingWordsTest();
  if(test){
    const originalRoll=test.result as {clientId?:string;inspirationPending?:boolean}|null;
    const inspirationPath=req.path===`/combat/${test.combatId}/tests/${test.id}/inspiration`;
    const cancelledPath=req.path===`/combat/${test.combatId}/tests/${test.id}/cancel`;
    if(req.path===`/combat/${test.combatId}/tests/${test.id}/peerless`)return next();
    if(cancelledPath||inspirationPath&&originalRoll?.inspirationPending)return next();
    if(inspirationPath&&typeof req.body?.operationId==='string'&&await prisma.characterOperation.findFirst({where:{operationId:req.body.operationId,type:'bardic-inspiration-decision'}}))return next();
    if(inspirationPath&&typeof req.body?.operationId==='string'&&await prisma.combatOperation.findFirst({where:{combatId:test.combatId,operationId:req.body.operationId,snapshot:{path:['npcInspirationRequestId'],equals:test.id}}}))return next();
    if(req.path==='/dice/roll'&&req.body?.pendingCombatTestId===test.id&&req.body?.clientId===originalRoll?.clientId)return next();
  }
  const pending=await pendingWeaponOperation();
  const magic=await pendingMagicAttack();
  if(magic && ['/spells/cast','/spells/cast-proof'].includes(req.path) && req.body?.operationId===magic.operationId)return next();
  if (pending && req.path==='/combat/attack' && req.body?.operationId===pending.operationId && req.body?.combatId===pending.combatId) return next();
  if (pending || magic || test || await pendingWordsOperation()||await pendingBardCheck()||await pendingSharedWords()) {
    await authenticate(req,res,error=>{if(error)return next(error);next(new HttpError('O combate aguarda as decisões do ataque no registro.',409,'ATTACK_INSPIRATION_PENDING'));});
    return;
  }
  next();
};

/** Detecta alterações que chegaram em voo ou por administração externa. */
export function weaponTargetHash(target: CombatantSourced): string {
  return createHash('sha256').update(JSON.stringify({character:target.character,creature:target.creature,hpCurrent:target.hpCurrent,legendaryState:target.legendaryState,mechanicalVersion:target.mechanicalVersion,mechanicalState:target.mechanicalState,deathState:target.deathState,armorClass:target.armorClass,turnEconomy:target.turnEconomy,position:target.spatialPosition,elevation:target.elevationFeet})).digest('hex');
}

/** A elegibilidade da feature fica fora do pipeline genérico de ataques. */
export async function activeWeaponInspiration(db: Prisma.TransactionClient, characterId: string,entity:MechanicalEntity={kind:'character',id:characterId}) {
  const effect=await db.effectInstance.findFirst({where:{targetEntityKind:entity.kind,targetEntityId:entity.id,status:'active',definitionId:{in:[...BARDIC_INSPIRATION_IDS]}},orderBy:{createdAt:'asc'}});
  return effect ? {effectId:effect.id,sides:Number(effect.definitionId!.split('.d')[1])} : null;
}

export async function pendingBardCheck(db:Prisma.TransactionClient|typeof prisma=prisma,combatId?:string){
 const id=combatId??(await db.combat.findFirst({where:{status:'ACTIVE'},select:{id:true}}))?.id;if(!id)return null;
 const where={AND:[{OR:[{mechanicalState:{path:['bard','pendingRoll','context'],equals:'check'}},{mechanicalState:{path:['bard','pendingRoll','context'],equals:'save'}}]},{mechanicalState:{path:['bard','pendingRoll','combatId'],equals:id}}]};
 return (await db.character.findFirst({where,select:{id:true,mechanicalState:true}}))??db.combatant.findFirst({where,select:{id:true,mechanicalState:true}});
}
