import type { Prisma } from '@prisma/client';
import { HttpError } from '../../../lib/http-error.js';
import { loadCombatById } from '../../combat/combat.service.js';
import { evaluateCombatArea } from '../../combat/spatial/area-query.service.js';
import { occupiedSpaceOf } from '../../combat/spatial/occupied-space.js';
import { surfaceElevation } from '../../combat/spatial/elevation.js';
import { gridAreaSpatialProvider, spatialBodyOf, type CombatSpatialIndex } from '../../combat/spatial/spatial-distance.service.js';
import type { LoadedEntity } from '../../mechanical/mechanical.service.js';
import type { AreaPlacement, AreaTargetingDefinition } from './area-targeting.js';
import type { AreaSpatialProvider } from './area-spatial.js';

/** Adapta a direção por referência ao MESMO avaliador das áreas de criaturas. */
export async function selfAreaSpatialProvider(
  db:Prisma.TransactionClient,index:CombatSpatialIndex|null,caster:LoadedEntity,
  targeting:AreaTargetingDefinition,placement:AreaPlacement,
):Promise<AreaSpatialProvider>{
  const assisted=gridAreaSpatialProvider(index);
  if(!index || index.scene.mode!=='grid-2d' || targeting.origin.kind!=='self' || !placement.direction || !['cone','line'].includes(targeting.area.shape.kind))return assisted;
  const source=spatialBodyOf(index,caster.entity),reference=spatialBodyOf(index,placement.direction.entity);
  const origin=source&&occupiedSpaceOf(source.position,source.size),toward=reference&&occupiedSpaceOf(reference.position,reference.size);
  const level=source?.elevationFeet??(source?.position?surfaceElevation(index.scene,source.position,source.size):null);
  if(!origin || !toward || level===null)return assisted;
  const x=(origin.minXFeet+origin.maxXFeet)/2,y=(origin.minYFeet+origin.maxYFeet)/2;
  const dx=(toward.minXFeet+toward.maxXFeet)/2-x,dy=(toward.minYFeet+toward.maxYFeet)/2-y;
  if(Math.hypot(dx,dy)<1e-6)throw new HttpError('Escolha uma referência em outra posição para definir a direção.',400,'AREA_DIRECTION_INVALID');
  const combat=await loadCombatById(index.combatId,db);
  const unit=combat.combatants.find(unit=>unit.id===caster.combat?.combatantId);
  if(!unit)return assisted;
  const evaluated=evaluateCombatArea(combat,{
    casterCombatantId:unit.id,shape:targeting.area.shape,
    origin:{xFeet:x,yFeet:y,elevationFeet:level},angle:Math.atan2(dy,dx),
  },placement.includeOrigin?[]:[unit.id]);
  const byKey=new Map(evaluated.candidates.map(row=>[row.targetKey,row]));
  return {...assisted,mode:'authoritative',
    evaluateMembership:({target})=>target.kind===caster.entity.kind&&target.id===caster.entity.id&&!placement.includeOrigin?'fail':byKey.get(`${target.kind}:${target.id}`)?.geometry??'unknown',
    evaluatePropagation:(_origin,target)=>target.kind===caster.entity.kind&&target.id===caster.entity.id?'pass':byKey.get(`${target.kind}:${target.id}`)?.propagation??'unknown',
  };
}
