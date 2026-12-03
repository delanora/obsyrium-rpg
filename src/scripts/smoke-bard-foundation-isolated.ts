/** Fundação do Bardo: somente cluster próprio, sem entidades da campanha. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { signToken } from '../lib/jwt.js';
import { getClassDefinition, featureChoiceInfo, resolveFeatureChoices } from '../modules/shared/classes.js';
import { superiorBardicInspirationState } from '../modules/shared/bard.js';
import { toCharacterDto } from '../modules/characters/characters.dto.js';

const url = new URL(process.env.DATABASE_URL!);
assert.equal(url.port,'55439');assert.equal(url.searchParams.get('schema'),'smoke_cure_wounds');
const sentinel:any[]=await prisma.$queryRawUnsafe("SELECT current_setting('data_directory') AS directory,current_schema() AS schema");
assert.equal(sentinel[0].directory,'/tmp/obsyrium-cura-pg');assert.equal(sentinel[0].schema,'smoke_cure_wounds');
assert.equal(await prisma.user.count(),0);assert.equal(await prisma.combat.count(),0);
const users:string[]=[],characters:string[]=[],combats:string[]=[];let checks=0;
const check=(label:string,ok:unknown)=>{assert.ok(ok,label);checks++;};
try {
 const bard=getClassDefinition('bard')!;
 const override={expertise:[{key:'athletics',name:'Atletismo'},{key:'perception',name:'Percepção'},{key:'arcana',name:'Arcanismo'},{key:'stealth',name:'Furtividade'},{key:'tool:Ferramentas de ladrão',name:'Ferramentas de ladrão'}]};
 const choices=featureChoiceInfo(bard,{},'',override,3).find(f=>f.featureId==='expertise')!;
 check('Bardo não oferece ferramentas nem quando a lista dinâmica as contém',choices.options.length===4&&!choices.options.some(o=>o.key.startsWith('tool:')));
 assert.throws(()=>resolveFeatureChoices(bard,3,{expertise:['athletics','tool:Ferramentas de ladrão']},{},'',override));checks++;
 const granted=resolveFeatureChoices(bard,3,{expertise:['athletics','perception']},{},'',override);
 check('Especialização aceita duas perícias proficientes',granted.expertise.length===2);
 const later=featureChoiceInfo(bard,{expertise:['athletics','perception'],'bonus-proficiencies':['arcana','stealth','history']},'lore',override,10).find(f=>f.featureId==='expertise-improvement')!;
 check('A melhoria não repete Especialização nem exclui perícias concedidas pelo Colégio',later.options.map(o=>o.key).join(',')==='arcana,stealth');
 const legacy={active:['fixture'],used:{'bardic-inspiration':99,'outro-recurso':2},choices:{expertise:['athletics','perception']}};
 for(const charismaMax of [1,3,5]){
  const next=superiorBardicInspirationState([{classKey:'bard',level:20}],legacy,{max:charismaMax,remaining:0})!;
  check('Inspiração Superior deixa exatamente um uso com máximo '+charismaMax,next.used['bardic-inspiration']===charismaMax-1);
  check('Outros campos da classe são preservados',next.used['outro-recurso']===2&&next.active[0]==='fixture'&&next.choices.expertise[0]==='athletics');
 }
 check('Nível total 20 não substitui Bardo 20',superiorBardicInspirationState([{classKey:'bard',level:19},{classKey:'fighter',level:1}],legacy,{max:3,remaining:0})===null);
 check('Não recupera quando já há um uso',superiorBardicInspirationState([{classKey:'bard',level:20}],legacy,{max:3,remaining:1})===null);
 check('Não modifica o estado recebido',legacy.used['bardic-inspiration']===99);
 const make=async(role:'PLAYER'|'MASTER')=>{const user=await prisma.user.create({data:{username:'bardo_fixture_'+randomUUID(),displayName:'Bardo Fixture',passwordHash:'fixture',role}});users.push(user.id);const character=await prisma.character.create({data:{userId:user.id,name:'Bardo Fixture',creationFinalized:true,hpCurrent:100,hpMax:100,dexterity:14,charisma:16,classes:[{classKey:'bard',level:20}],classState:{active:[],used:{'bardic-inspiration':3},choices:{}}}});characters.push(character.id);return{user,character,token:signToken({sub:user.id,username:user.username,displayName:user.displayName,role})};};
 const owner=await make('PLAYER'),master=await make('MASTER');
 const http=async(path:string,token=owner.token)=>{const response=await fetch('http://127.0.0.1:3309/api'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});return{status:response.status,data:await response.json() as any};};
 const stage=async(classes:any[],used:number,initiativeBonus=0)=>{
  const character=await prisma.character.update({where:{id:owner.character.id},data:{classes,classState:{active:[],used:{'bardic-inspiration':used},choices:{}},initiativeBonus}});
  const combat=await prisma.combat.create({data:{status:'PENDING_INITIATIVE',combatants:{create:[{kind:'CHARACTER',characterId:character.id,ownerUserId:owner.user.id,name:character.name,dexterityMod:2,initiative:null},{kind:'CHARACTER',characterId:master.character.id,ownerUserId:master.user.id,name:'Segundo Fixture',dexterityMod:0,initiative:null}]}},include:{combatants:true}});combats.push(combat.id);return{character,combat,unit:combat.combatants.find(u=>u.characterId===character.id)!};
 };
 for(const [level,used,recover] of [[19,3,false],[20,3,true],[20,2,false]] as const){
  const fixture=await stage([{classKey:'bard',level}],used);
  const before=fixture.character.version;
  check('Iniciativa rola por HTTP no nível '+level,(await http('/combat/initiative')).status===200);
  const after=await prisma.character.findUniqueOrThrow({where:{id:owner.character.id}}),unit=await prisma.combatant.findUniqueOrThrow({where:{id:fixture.unit.id}});
  const resource=toCharacterDto(after).classAdjustments.resources.find(r=>r.id==='bardic-inspiration')!;
  check('Iniciativa usa o cálculo da ficha com Pau para Toda Obra',(unit.initiative??0)-(unit.initiativeRoll??0)===toCharacterDto(after).derived.initiative);
  check('Recuperação ocorre apenas na elegibilidade correta',resource.remaining===(recover?1:3-used));
  check('Versão da ficha muda somente quando restaura',after.version===before+(recover?1:0));
  const repeated=await http('/combat/initiative');check('Repetir iniciativa não concede outro uso',repeated.status===409&&(await prisma.character.findUniqueOrThrow({where:{id:after.id}})).version===after.version);
  await prisma.combat.update({where:{id:fixture.combat.id},data:{status:'ENDED'}});
 }
 const multi=await stage([{classKey:'bard',level:2},{classKey:'fighter',level:18}],0,1);
 check('Multiclasse recebe iniciativa por proficiência total',(await http('/combat/initiative')).status===200);
 const multiUnit=await prisma.combatant.findUniqueOrThrow({where:{id:multi.unit.id}});
 check('Bardo 2 / Guerreiro 18: Destreza 2, meia proficiência 3 e bônus 1',(multiUnit.initiative??0)-(multiUnit.initiativeRoll??0)===6);
 await prisma.combat.update({where:{id:multi.combat.id},data:{status:'ENDED'}});
 const racing=await stage([{classKey:'bard',level:20}],3);
 const race=await Promise.all([http('/combat/initiative'),http('/combat/initiative')]);
 check('Concorrência da iniciativa possui um único vencedor',race.filter(r=>r.status===200).length===1&&race.filter(r=>r.status===409).length===1);
 check('Concorrência recupera um uso sem duplicação',(await prisma.character.findUniqueOrThrow({where:{id:owner.character.id}})).classState!==null&&toCharacterDto(await prisma.character.findUniqueOrThrow({where:{id:owner.character.id}})).classAdjustments.resources.find(r=>r.id==='bardic-inspiration')!.remaining===1);
 check('Terceiro não rola pelo dono',(await http('/combat/initiative/'+racing.unit.id,owner.token)).status===403);
 console.log(checks+' verificações da fundação do Bardo aprovadas.');
} finally {
 await prisma.combat.deleteMany({where:{id:{in:combats}}});
 await prisma.character.deleteMany({where:{id:{in:characters}}});await prisma.user.deleteMany({where:{id:{in:users}}});
 assert.equal(await prisma.user.count(),0);assert.equal(await prisma.combat.count(),0);await prisma.$disconnect();
}
