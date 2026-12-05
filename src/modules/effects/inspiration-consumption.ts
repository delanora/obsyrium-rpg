import type {MechanicalEntity} from '../shared/conditions.js';
import type { Prisma } from '@prisma/client';
import { HttpError } from '../../lib/http-error.js';
import type { DiceRollDto } from '../dice/dice.dto.js';
import { rollDie } from '../shared/dice.js';
import { BARDIC_INSPIRATION_IDS } from './definitions/bardic-inspiration.js';
import { endEffectInstances } from './effect-lifecycle.js';

/** Uma única aplicação do dado pós-d20 para todos os resolvedores. */
export async function consumeInspirationForRoll(db: Prisma.TransactionClient, characterId: string, expectedVersion: number, effectId: string, original: DiceRollDto): Promise<DiceRollDto> {return consumeEntityInspirationForRoll(db,{kind:'character',id:characterId},expectedVersion,effectId,original);}
/** Mesma cobrança para ficha, instância NPC e cadastro fora de combate. */
export async function consumeEntityInspirationForRoll(db:Prisma.TransactionClient,entity:MechanicalEntity,expectedVersion:number,effectId:string,original:DiceRollDto):Promise<DiceRollDto>{
  await db.$queryRaw`SELECT id FROM effect_instances WHERE id = ${effectId} FOR UPDATE`;
  const effect = await db.effectInstance.findFirst({ where: { id: effectId, status: 'active', targetEntityKind: entity.kind, targetEntityId: entity.id, definitionId: { in: [...BARDIC_INSPIRATION_IDS] } } });
  if (!effect) throw new HttpError('A Inspiração expirou ou já foi utilizada. Você pode continuar sem ela.', 409, 'INSPIRATION_UNAVAILABLE');
  const changed=entity.kind==='character'?await db.character.updateMany({where:{id:entity.id,version:expectedVersion},data:{version:{increment:1}}}):entity.kind==='creature'?await db.creature.updateMany({where:{id:entity.id,version:expectedVersion},data:{version:{increment:1}}}):await db.combatant.updateMany({where:{id:entity.id,mechanicalVersion:expectedVersion},data:{mechanicalVersion:{increment:1}}});
  if (changed.count !== 1) throw new HttpError('A ficha mudou.', 409, 'CONFLICT');
  await endEffectInstances({ id: effect.id }, 'consumed', db);
  const sides = Number(effect.definitionId!.split('.d')[1]);
  const value = rollDie(sides);
  return withPostRollDie(original,{sides,value,sign:1,label:'Inspiração de Bardo'});
}
/** Modificador pós-d20 pelo mesmo pipeline, inclusive o piso de Força Indomável. */
export function withPostRollDie(original:DiceRollDto,die:{sides:number;value:number;sign:1|-1;label:string}):DiceRollDto{
  const baseTotal=(original.minimumTotal?.baseTotal??original.total)+die.value*die.sign;
  const total=original.minimumTotal?Math.max(baseTotal,original.minimumTotal.value):baseTotal;
  const modifierView=original.modifierView?{...original.modifierView,cards:original.modifierView.cards.map(card=>card.id==='barbarian-indomitable-might'?{...card,value:total-baseTotal,applied:total>baseTotal}:card)}:undefined;
  return {...original,total,...(modifierView?{modifierView}:{}),...(original.minimumTotal?{minimumTotal:{...original.minimumTotal,baseTotal}}:{}),effectModifiers:{bonus:original.effectModifiers?.bonus??0,sources:[...(original.effectModifiers?.sources??[]),die.label],dice:[...(original.effectModifiers?.dice??[]),die]}};
}
