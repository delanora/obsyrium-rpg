/** Lote de truques PHB 2014: somente cluster e servidor descartáveis próprios. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { prisma } from '../config/prisma.js';
import { signToken } from '../lib/jwt.js';
import { seedSpellRepertoire } from './spell-slot-fixtures.js';
import { loadEntity } from '../modules/mechanical/mechanical.service.js';
import { resolveAttackDamageSpell } from '../modules/spells/execution/attack-damage-resolution.js';
import { FIRE_BOLT_DEFINITION } from '../modules/spells/execution/damage-cantrips.js';
import { resolveSaveDamagePending } from '../modules/spells/execution/save-damage-resolution.js';
import { loadCombatById } from '../modules/combat/combat.service.js';
import { rangedCloseQuartersDisadvantage } from '../modules/combat/ranged-close-quarters.js';
import { magicCheckpoint } from '../modules/spells/execution/magic-inspiration-checkpoint.js';

const url=new URL(process.env.DATABASE_URL!);
assert.equal(url.port,'55439');assert.equal(url.searchParams.get('schema'),'smoke_cure_wounds');
const sentinel:any[]=await prisma.$queryRawUnsafe("SELECT current_setting('data_directory') AS directory,current_schema() AS schema");
assert.equal(sentinel[0].directory,'/tmp/obsyrium-cura-pg');assert.equal(sentinel[0].schema,'smoke_cure_wounds');
assert.equal(await prisma.user.count(),0);assert.equal(await prisma.combat.count(),0);
const users:string[]=[],chars:string[]=[],combats:string[]=[],casts:string[]=[],creatures:string[]=[];
let checks=0;const check=(label:string,value:unknown)=>{assert.ok(value,label);checks++;};
try {
  const make=async(role:'PLAYER'|'MASTER')=>{
    const user=await prisma.user.create({data:{username:'cantrip_'+randomUUID(),passwordHash:'fixture',displayName:'Truque Fixture',role}});users.push(user.id);
    const c=await prisma.character.create({data:{userId:user.id,name:'Truque Fixture',intelligence:16,hpCurrent:100,hpMax:100,armorClass:18,classes:[{classKey:'wizard',level:5}]}});chars.push(c.id);
    return {user,c,token:signToken({sub:user.id,username:user.username,displayName:user.displayName,role})};
  };
  const owner=await make('PLAYER'),target=await make('PLAYER'),other=await make('PLAYER'),master=await make('MASTER');
  await seedSpellRepertoire({characterId:owner.c.id,classKey:'wizard',spellIds:['fire-bolt','acid-splash','poison-spray']});
  const combat=await prisma.combat.create({data:{status:'ACTIVE',round:1,currentIndex:0,turnSequence:1,combatants:{create:[
    {kind:'CHARACTER',characterId:owner.c.id,ownerUserId:owner.user.id,name:'Conjurador Fixture',initiative:30,dexterityMod:0,turnEconomy:{actionsGranted:1,actionsUsed:0,movementBudget:9}},
    {kind:'CHARACTER',characterId:target.c.id,ownerUserId:target.user.id,name:'Alvo Fixture',initiative:20,dexterityMod:0},
    {kind:'CHARACTER',characterId:other.c.id,ownerUserId:other.user.id,name:'Outro Fixture',initiative:10,dexterityMod:0},
  ]}},include:{combatants:true}});combats.push(combat.id);
  const unit=combat.combatants.find(c=>c.characterId===owner.c.id)!;
  const http=async(path:string,body?:unknown,token=master.token)=>{const r=await fetch('http://127.0.0.1:3309/api'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return{status:r.status,data:await r.json() as any};};
  const hp=async(id=target.c.id)=>(await prisma.character.findUniqueOrThrow({where:{id}})).hpCurrent;
  const economy=async()=>(await prisma.combatant.findUniqueOrThrow({where:{id:unit.id}})).turnEconomy as any;
  const reset=async()=>{
    assert.equal(await prisma.spellCast.count({where:{combatId:combat.id,status:'resolving',resolutionSnapshot:{path:['kind'],equals:'magic-inspiration'}}}),0);
    await prisma.effectInstance.updateMany({where:{targetEntityId:{in:chars},status:'active'},data:{status:'ended',endReason:'manual'}});
    for(const id of chars)await prisma.character.update({where:{id},data:{hpCurrent:100,hpMax:100,hpTemp:0,armorClass:18,mechanicalState:{},deathState:{},raceResistances:[],version:{increment:1}}});
    await prisma.combatant.update({where:{id:unit.id},data:{turnEconomy:{actionsGranted:1,actionsUsed:0,movementBudget:9}}});
  };
  const castBody=(spellId:string,ids=[target.c.id])=>({spellId,operationId:randomUUID(),caster:{kind:'character',id:owner.c.id},targets:ids.map(id=>({kind:'character',id})),spatialConfirmation:{withinRange:true,clearPath:true,sight:true,groupDistance:true}});
  for(const spellId of ['fire-bolt','poison-spray','acid-splash']){
    await reset();const body=castBody(spellId),response=await http('/spells/cast-proof',body);
    assert.equal(response.status,201,JSON.stringify(response.data));casts.push(response.data.cast.id);
    check(spellId+' exige uma Ação',(await economy()).actionsUsed===1);
    check(spellId+' não gasta espaço',response.data.cast.casting.castAtLevel===0 && response.data.cast.casting.resourceKind===null);
    const originalVersion=(await prisma.character.findUniqueOrThrow({where:{id:owner.c.id}})).version;
    const replay=await http('/spells/cast-proof',body);check(spellId+' retry idempotente',replay.status===200&&replay.data.replayed&&(await prisma.character.findUniqueOrThrow({where:{id:owner.c.id}})).version===originalVersion);
    const exhausted=await http('/spells/cast-proof',castBody(spellId));check(spellId+' sem segunda Ação',exhausted.status===409);
    if(spellId!=='fire-bolt'){
      const pending=await prisma.pendingEffectSave.findFirstOrThrow({where:{spellCastId:response.data.cast.id}});
      check(spellId+' usa atributo correto',pending.ability===(spellId==='poison-spray'?'constitution':'dexterity'));
      await resolveSaveDamagePending(pending.id,-100,'Fixture');
      const snap=(await prisma.spellCast.findUniqueOrThrow({where:{id:response.data.cast.id}})).resolutionSnapshot as any;
      check(spellId+' escalona para dois dados',snap.damageRoll.components[0].rolls.length===2&&snap.damageRoll.components[0].sides===(spellId==='poison-spray'?12:6));
      check(spellId+' aplica dano após falha',await hp()<100);
    }
  }
  await reset();const acid=await http('/spells/cast-proof',castBody('acid-splash',[target.c.id,other.c.id]));assert.equal(acid.status,201,JSON.stringify(acid.data));casts.push(acid.data.cast.id);
  const ps=await prisma.pendingEffectSave.findMany({where:{spellCastId:acid.data.cast.id},orderBy:{id:'asc'}});
  check('ácido abre dois saves',ps.length===2);
  await resolveSaveDamagePending(ps[0]!.id,-100,'Fixture');check('ácido aguarda barreira antes de causar dano',await hp()===100&&await hp(other.c.id)===100);
  await resolveSaveDamagePending(ps[1]!.id,100,'Fixture');const acidSnap=(await prisma.spellCast.findUniqueOrThrow({where:{id:acid.data.cast.id}})).resolutionSnapshot as any;
  check('ácido dano compartilhado, sucesso zero',acidSnap.targets.length===2&&acidSnap.targets.filter((t:any)=>t.finalDamage===0).length===1&&acidSnap.targets.filter((t:any)=>t.finalDamage>0).length===1);
  await reset();const duplicate=await http('/spells/cast-proof',castBody('acid-splash',[target.c.id,target.c.id]));check('ácido recusa alvo duplicado sem custo',duplicate.status===400&&(await economy()).actionsUsed===0);
  const tooMany=await http('/spells/cast-proof',castBody('acid-splash',[target.c.id,other.c.id,master.c.id]));check('ácido recusa terceiro alvo',tooMany.status===400);
  const noSight=await http('/spells/cast-proof',{...castBody('poison-spray'),spatialConfirmation:{withinRange:true,clearPath:true}});check('veneno exige ver o alvo',noSight.status>=400);

  // Ataques determinísticos usam a opção interna do serviço; nunca resultado HTTP do cliente.
  const start=async(n=12,ref:{kind:'character'|'combatant';id:string}={kind:'character',id:target.c.id})=>prisma.$transaction(async db=>{
    await db.combatant.update({where:{id:unit.id},data:{turnEconomy:{actionsGranted:1,actionsUsed:1,movementBudget:9}}});
    const cast=await db.spellCast.create({data:{spellId:'fire-bolt',casterEntityKind:'character',casterEntityId:owner.c.id,casterLabel:owner.c.name,targets:[ref],combatId:combat.id,turnSequence:1,castingTimeKind:'action',spellAttackBonus:6,spellLevel:0,castAtLevel:0,operationId:randomUUID(),fingerprint:randomUUID(),committedAt:new Date()}});casts.push(cast.id);
    return resolveAttackDamageSpell(db,cast,{caster:await loadEntity({kind:'character',id:owner.c.id},db),assignments:[await loadEntity(ref,db)]},FIRE_BOLT_DEFINITION,{roll:sides=>sides===20?n:1});
  });
  const inspire=async()=>prisma.effectInstance.create({data:{definitionId:'feature.bardic-inspiration.d8',label:'Inspiração Fixture',sourceType:'feature',sourceId:randomUUID(),sourceEntityKind:'character',sourceEntityId:master.c.id,targetEntityKind:'character',targetEntityId:owner.c.id,createdBy:master.user.id,visibility:'public',modifiers:[],conditions:[],turnTriggers:[]}});
  const choice=async(use=true)=>({useInspiration:use,expectedTestVersion:1,expectedVersion:(await prisma.character.findUniqueOrThrow({where:{id:owner.c.id}})).version,expectedCombatVersion:(await prisma.combat.findUniqueOrThrow({where:{id:combat.id}})).version,operationId:randomUUID()});
  const decide=(id:string,body:unknown,token=owner.token)=>http(`/combat/magic-inspiration/${combat.id}/${id}/decide`,body,token);
  const cancel=async(id:string)=>http(`/combat/magic-inspiration/${combat.id}/${id}/cancel`,{expectedCombatVersion:(await prisma.combat.findUniqueOrThrow({where:{id:combat.id}})).version,operationId:randomUUID()});
  for(const [level,count] of [[1,1],[5,2],[11,3],[17,4]]){
    await reset();await prisma.character.update({where:{id:owner.c.id},data:{classes:[{classKey:'wizard',level}]}});const r=await start(19);check('Raio de Fogo nível '+level,r.snapshot.attacks[0]!.damage?.components[0]?.rolls.length===count);
  }
  await reset();const crit=await start(20);check('crítico dobra todos os dados',crit.snapshot.attacks[0]!.damage?.components[0]?.rolls.length===8);
  await reset();const one=await start(1);check('1 natural não rola dano',one.snapshot.attacks[0]!.attack.autoMiss&&await hp()===100);
  await reset();const effect=await inspire();const pending=await start();check('d20 persistido antes do dano',magicCheckpoint(pending.cast.resolutionSnapshot)?.selection.naturalRoll===12&&await hp()===100);
  const cards=await http(`/combat/${combat.id}/resolution-requests`,undefined,owner.token);const card=cards.data.requests.find((c:any)=>c.inspirationDecision?.magicCastId===pending.cast.id);
  check('card sem CA, PV ou identificador do efeito',card.inspirationDecision.total===18&&!JSON.stringify(card).includes(effect.id)&&!JSON.stringify(card).includes('targetAc'));
  if(process.env.MAGIC_INSPIRATION_CARD_OUTPUT)writeFileSync(process.env.MAGIC_INSPIRATION_CARD_OUTPUT,JSON.stringify(card));
  const cv=(await prisma.combat.findUniqueOrThrow({where:{id:combat.id}})).version;
  check('avanço bloqueado durante decisão',(await http('/combat/next-turn',{combatId:combat.id,expectedVersion:cv,operationId:randomUUID()})).data.error==='ATTACK_INSPIRATION_PENDING');
  const request=await choice();check('Mestre não escolhe pelo dono',(await decide(pending.cast.id,request,master.token)).status===403);
  check('terceiro não escolhe',(await decide(pending.cast.id,request,target.token)).status===403);
  check('resultado de dado forjado recusado',(await decide(pending.cast.id,{...request,value:8})).status===400);
  check('versão obsoleta recusada',(await decide(pending.cast.id,{...request,expectedVersion:999})).status===409);
  const final=await decide(pending.cast.id,request);assert.equal(final.status,200,JSON.stringify(final.data));
  check('retomada mantém d20',final.data.cast.resolution.attacks[0].attack.naturalRoll===12);
  check('retomada acrescenta Inspiração',final.data.cast.resolution.attacks[0].attack.total>18&&(await prisma.effectInstance.findUniqueOrThrow({where:{id:effect.id}})).status==='ended');
  const after=await hp();check('Ação permanece gasta uma vez',(await economy()).actionsUsed===1);
  const retry=await decide(pending.cast.id,request);check('retry não repete dano ou dado',retry.data.replayed&&await hp()===after&&retry.data.cast.resolution.attacks[0].attack.total===final.data.cast.resolution.attacks[0].attack.total);
  check('mesma chave com outra escolha recusada',(await decide(pending.cast.id,{...request,useInspiration:false})).data.error==='IDEMPOTENCY_KEY_REUSED');
  await reset();const keep=await inspire();const skip=await start();const refused=await decide(skip.cast.id,await choice(false));check('recusa preserva Inspiração',(await prisma.effectInstance.findUniqueOrThrow({where:{id:keep.id}})).status==='active'&&refused.data.cast.resolution.attacks[0].attack.total===18);
  await reset();await inspire();const concurrent=await start();const raceBody=await choice();const race=await Promise.all([decide(concurrent.cast.id,raceBody),decide(concurrent.cast.id,raceBody)]);check('retry concorrente único',race.every(r=>r.status===200)&&race.filter(r=>r.data.replayed).length===1);
  await reset();const expiredEffect=await inspire();const expired=await start();await prisma.effectInstance.update({where:{id:expiredEffect.id},data:{status:'ended',endReason:'duration-expired'}});check('expirado recusa consumo',(await decide(expired.cast.id,await choice())).data.error==='INSPIRATION_UNAVAILABLE'&&await hp()===100);check('expirado permite continuar',(await decide(expired.cast.id,await choice(false))).status===200);
  await reset();const cancelEffect=await inspire();const cancelled=await start();check('Mestre cancela sem devolver custo',(await cancel(cancelled.cast.id)).status===200&&(await economy()).actionsUsed===1&&await hp()===100&&(await prisma.effectInstance.findUniqueOrThrow({where:{id:cancelEffect.id}})).status==='active');
  await reset();await inspire();const changed=await start();await prisma.character.update({where:{id:target.c.id},data:{armorClass:40,version:{increment:1}}});check('mudança em voo impede resolver',(await decide(changed.cast.id,await choice())).data.error==='ATTACK_CONTEXT_CHANGED');await cancel(changed.cast.id);
  await reset();const rollbackEffect=await inspire();const failing=await start();const failRequest=await choice();
  assert.match(target.c.id,/^[a-zA-Z0-9-]+$/);
  await prisma.$executeRawUnsafe(`CREATE FUNCTION smoke_cure_wounds.fixture_reject_magic_damage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${target.c.id}' AND NEW."hpCurrent" < OLD."hpCurrent" THEN RAISE EXCEPTION 'falha controlada de ataque mágico'; END IF; RETURN NEW; END $$`);
  try {
    await prisma.$executeRawUnsafe('CREATE TRIGGER fixture_reject_magic_damage BEFORE UPDATE ON smoke_cure_wounds.characters FOR EACH ROW EXECUTE FUNCTION smoke_cure_wounds.fixture_reject_magic_damage()');
    const failed=await decide(failing.cast.id,failRequest);
    check('falha de dano reverte consumo e mantém d20',failed.status===500&&(await prisma.effectInstance.findUniqueOrThrow({where:{id:rollbackEffect.id}})).status==='active'&&magicCheckpoint((await prisma.spellCast.findUniqueOrThrow({where:{id:failing.cast.id}})).resolutionSnapshot)?.selection.naturalRoll===12&&await hp()===100);
  }finally{
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS fixture_reject_magic_damage ON smoke_cure_wounds.characters');
    await prisma.$executeRawUnsafe('DROP FUNCTION smoke_cure_wounds.fixture_reject_magic_damage()');
  }
  check('retry após rollback conclui uma vez',(await decide(failing.cast.id,failRequest)).status===200);
  await reset();await inspire();const actualBody=castBody('fire-bolt');const actual=await http('/spells/cast-proof',actualBody);assert.equal(actual.status,201,JSON.stringify(actual.data));casts.push(actual.data.cast.id);
  const checkpoint=magicCheckpoint((await prisma.spellCast.findUniqueOrThrow({where:{id:actual.data.cast.id}})).resolutionSnapshot);
  check('HTTP não expõe checkpoint ou efeito',!JSON.stringify(actual.data).includes('effectId')&&!JSON.stringify(actual.data).includes('contextHash'));
  const actualRetry=await http('/spells/cast-proof',actualBody);check('retry HTTP mantém cast e custo',actualRetry.status===200&&actualRetry.data.cast.id===actual.data.cast.id&&(await economy()).actionsUsed===1);
  if(checkpoint){check('HTTP suspende antes do dano',actual.data.cast.status==='resolving'&&actual.data.cast.resolution===null&&await hp()===100);await cancel(actual.data.cast.id);}
  else check('automático HTTP conclui sem consumir dado',actual.data.cast.status==='resolved');
  for(const spellId of ['fire-bolt','acid-splash','poison-spray']){
    await reset();const options=await http(`/spells/cast-options/${owner.c.id}/${spellId}`,undefined,owner.token);check(spellId+' disponível ao próprio jogador',options.status===200);
  }
  // Visibilidade e proximidade usam os mesmos dados espaciais das armas/oportunidades.
  await reset();
  const enemy=await prisma.creature.create({data:{name:'Inimigo Fixture',hpCurrent:100,hpMax:100,armorClass:18}});creatures.push(enemy.id);
  const threat=await prisma.combatant.create({data:{combatId:combat.id,kind:'CREATURE',creatureId:enemy.id,name:enemy.name,initiative:1,dexterityMod:0,hpCurrent:100,hpMax:100,sideKey:'hostile',spatialPosition:{xFeet:5,yFeet:0},elevationFeet:0}});
  await inspire();const privateTarget=await start(12,{kind:'combatant',id:threat.id});const privateRequest=await choice();const privateDone=await decide(privateTarget.cast.id,privateRequest);assert.equal(privateDone.status,200,JSON.stringify(privateDone.data));
  const occurrence=privateDone.data.cast.resolution.attacks[0];check('criatura mantém CA e PV privados',occurrence.attack.targetAc===null&&occurrence.damage.hpBefore===null&&occurrence.damage.hpAfter===null);
  const privateReplay=await decide(privateTarget.cast.id,privateRequest);check('replay mantém PV privados',privateReplay.data.cast.resolution.attacks[0].damage.hpAfter===null);
  await reset();await inspire();await prisma.combatant.update({where:{id:threat.id},data:{spatialVisibility:'master-only'}});
  const hidden=await start(12,{kind:'combatant',id:threat.id});check('alvo oculto não abre decisão pública',!magicCheckpoint(hidden.cast.resolutionSnapshot)&&hidden.cast.status==='resolved');
  await prisma.combatant.update({where:{id:threat.id},data:{spatialVisibility:'public'}});
  await prisma.combat.update({where:{id:combat.id},data:{spatialConfig:{mode:'grid-2d',widthFeet:100,heightFeet:100,cellSizeFeet:5}}});
  await prisma.combatant.update({where:{id:unit.id},data:{sideKey:'players',spatialPosition:{xFeet:0,yFeet:0},elevationFeet:0}});
  let loaded=await loadCombatById(combat.id);
  check('inimigo adjacente impõe desvantagem à distância',rangedCloseQuartersDisadvantage(loaded,loaded.combatants.find(u=>u.id===unit.id)!));
  await prisma.combatant.update({where:{id:threat.id},data:{mechanicalState:{conditions:[{id:randomUUID(),condition:'incapacitated',sourceType:'manual',appliedAt:new Date().toISOString()}]}}});
  loaded=await loadCombatById(combat.id);check('incapacitado não ameaça ataque à distância',!rangedCloseQuartersDisadvantage(loaded,loaded.combatants.find(u=>u.id===unit.id)!));
  await prisma.combatant.update({where:{id:threat.id},data:{mechanicalState:{},sideKey:'players'}});
  loaded=await loadCombatById(combat.id);check('aliado adjacente não impõe desvantagem',!rangedCloseQuartersDisadvantage(loaded,loaded.combatants.find(u=>u.id===unit.id)!));
  await prisma.combatant.update({where:{id:threat.id},data:{sideKey:'hostile',spatialPosition:{xFeet:30,yFeet:0}}});
  loaded=await loadCombatById(combat.id);check('inimigo distante não impõe desvantagem',!rangedCloseQuartersDisadvantage(loaded,loaded.combatants.find(u=>u.id===unit.id)!));
  await reset();
  const victimUnit=combat.combatants.find(c=>c.characterId===target.c.id)!;
  const otherUnit=combat.combatants.find(c=>c.characterId===other.c.id)!;
  await prisma.combatant.update({where:{id:victimUnit.id},data:{spatialPosition:{xFeet:20,yFeet:0},elevationFeet:0}});
  await prisma.combatant.update({where:{id:otherUnit.id},data:{spatialPosition:{xFeet:40,yFeet:0},elevationFeet:0}});
  const farPoison=await http('/spells/cast-proof',castBody('poison-spray'));check('alcance de veneno não pode ser sobrescrito pelo Mestre',farPoison.status===409&&farPoison.data.error==='SPELL_TARGET_OUT_OF_RANGE'&&(await economy()).actionsUsed===0);
  const farAcid=await http('/spells/cast-proof',castBody('acid-splash',[target.c.id,other.c.id]));check('ácido exige alvos a até cinco pés',farAcid.status===409&&(await economy()).actionsUsed===0);
  await prisma.combatant.update({where:{id:otherUnit.id},data:{spatialPosition:{xFeet:25,yFeet:0}}});
  const nearAcid=await http('/spells/cast-proof',castBody('acid-splash',[target.c.id,other.c.id]));check('ácido aceita dois alvos adjacentes no grid',nearAcid.status===201);if(nearAcid.status===201){casts.push(nearAcid.data.cast.id);for(const p of await prisma.pendingEffectSave.findMany({where:{spellCastId:nearAcid.data.cast.id}}))await resolveSaveDamagePending(p.id,100,'Fixture');}
  await reset();await inspire();const terminal=await start();const ended=await http('/combat/end',{});
  check('término cancela continuação mágica',ended.status===200&&(await prisma.spellCast.findUniqueOrThrow({where:{id:terminal.cast.id}})).status==='cancelled');
  console.log(`${checks} verificações do lote de truques e Inspiração em ataques mágicos aprovadas.`);
} finally {
  await prisma.effectInstance.deleteMany({where:{targetEntityId:{in:chars}}});
  await prisma.pendingEffectSave.deleteMany({where:{spellCastId:{in:casts}}});
  await prisma.spellCast.deleteMany({where:{casterEntityId:{in:chars}}});
  await prisma.combat.deleteMany({where:{id:{in:combats}}});
  await prisma.character.deleteMany({where:{id:{in:chars}}});await prisma.creature.deleteMany({where:{id:{in:creatures}}});await prisma.user.deleteMany({where:{id:{in:users}}});
  assert.equal(await prisma.user.count(),0);assert.equal(await prisma.combat.count(),0);await prisma.$disconnect();
}
