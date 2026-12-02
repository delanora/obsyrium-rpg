import type {Prisma} from '@prisma/client';
import {mechanicalStateOf} from '../shared/conditions.js';
import {HttpError} from '../../lib/http-error.js';

/** O fim do primeiro turno encerra surpresa para qualquer classe e instância. */
export async function endSurpriseTurn(db:Prisma.TransactionClient,unit:{id:string;characterId:string|null},combatId:string){
 const row=unit.characterId?await db.character.findUniqueOrThrow({where:{id:unit.characterId}}):await db.combatant.findUniqueOrThrow({where:{id:unit.id}});
 const state=mechanicalStateOf(row.mechanicalState);
 if(state.surprise?.combatId===combatId&&state.surprise.firstTurnEnded)return false;
 state.surprise={combatId,surprised:false,firstTurnEnded:true,feralEscape:false};
 const changed=unit.characterId?await db.character.updateMany({where:{id:unit.characterId,version:(row as {version:number}).version},data:{mechanicalState:state as unknown as Prisma.InputJsonValue,version:{increment:1}}}):await db.combatant.updateMany({where:{id:unit.id,mechanicalVersion:(row as {mechanicalVersion:number}).mechanicalVersion},data:{mechanicalState:state as unknown as Prisma.InputJsonValue,mechanicalVersion:{increment:1}}});
 if(!changed.count)throw new HttpError('O estado de surpresa mudou.',409,'CONFLICT');
 return true;
}
