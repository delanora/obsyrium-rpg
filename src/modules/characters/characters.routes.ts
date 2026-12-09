import {bardPerformanceSchema,bardPerformanceOptions,useBardPerformance} from './bard-performance.service.js';
import { barbarianFeatureSchema, useBarbarianFeature,barbarianOptions } from './barbarian.service.js';
import { bardicInspirationSchema, bardicInspirationOptions, grantBardicInspiration } from './bardic-inspiration.service.js';
import { layOnHandsSchema, layOnHandsPurifySchema, layOnHandsOptions, useLayOnHands, purifyWithLayOnHands } from './lay-on-hands.service.js';
import { actionSurgeSchema, useActionSurge } from './action-surge.service.js';
import { breathOptionsSchema, breathPreviewSchema, breathUseSchema, breathOptions, previewBreath, useBreath, assertBreathManualUseAllowed } from './dragonborn-breath.service.js';
import { secondWindSchema, useSecondWind } from './second-wind.service.js';
import { alvosDeObservacao, conhecerInimigo, conhecerInimigoSchema } from './know-your-enemy.service.js';
import { executarVinculo, opcoesVinculo, weaponBondSchema } from './weapon-bond.service.js';
import { executarLamina, opcoesLamina, pactoLaminaSchema } from './warlock-blade.service.js';
import { conjuracaoDeInvocacaoSchema, executarConjuracaoDeInvocacao, opcoesConjuracaoDeInvocacao } from './warlock-invocation-spells.service.js';
import { opcoesPresencaFeerica, presencaFeericaSchema, usarPresencaFeerica } from './warlock-fey-presence.service.js';
import { executarArcanum, warlockArcanumSchema } from './warlock-arcanum.service.js';
import { opcoesGrimorio, prepararGrimorio, warlockTomeSchema } from './warlock-tome.service.js';
import { Router, type Request, type Response } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import {
  createCharacterSchema,
  creationRollRequestSchema,
  creationEquipmentOperationSchema,
  creationStepSchema,
  eldritchMasterSchema,
  giveCoinsSchema,
  levelDownSchema,
  levelUpSchema,
  moveInventoryItemSchema,
  recoverSlotsSchema,
  saveHotbarSchema,
  shortRestSessionActionSchema,
  spellbookSchema,
  spendCoinsSchema,
  spendHitDieSchema,
  startShortRestSchema,
  toggleFeatureSchema,
  transferCoinsSchema,
  updateCharacterSchema,
  useInventoryItemSchema,
  useRacialFeatureSchema,
} from './characters.schema.js';
import { exchangeCoinsSchema } from '../shared/coins.js';
import {
  createCharacter,
  deleteCharacter,
  exchangeCoins,
  getSheetByUserId,
  giveCoins,
  levelDownCharacter,
  levelUpCharacter,
  listCharacters,
  listTransferTargets,
  cancelShortRest,
  completeShortRest,
  moveInventoryItem,
  recoverSlots,
  saveHotbar,
  setClassSpellbook,
  spendCoins,
  spendHitDie,
  startShortRest,
  toggleFeature,
  transferCoins,
  useEldritchMaster,
  updateCharacter,
  updateCharacterAsMaster,
  useInventoryItem,
  useRacialFeature,
  type Actor,
} from './characters.service.js';
import {
  creationLevelUp,
  finalizeCreation,
  getCreationState,
  reopenCreation,
  rollCreationAttribute,
  rollCreationWealth,
  saveCreationStep,
} from './creation.service.js';

export const charactersRouter = Router();

/** Extrai o autor da requisição (sempre do token, jamais do corpo). */
function actorFrom(req: {
  user?: { sub: string; username: string; displayName: string };
}): Actor {
  return {
    userId: req.user!.sub,
    username: req.user!.username,
    displayName: req.user!.displayName,
  };
}

/**
 * GET /api/characters/me
 * Devolve a própria ficha (ou `null` se o jogador ainda não criou).
 * O `userId` vem do token, então é impossível ler a ficha de outra pessoa.
 */
charactersRouter.get('/me', authenticate, async (req, res) => {
  res.json({ character: await getSheetByUserId(req.user!.sub) });
});

/** POST /api/characters/me — cria a própria ficha. */
charactersRouter.post('/me', authenticate, async (req, res) => {
  const parsed = createCharacterSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await createCharacter(actorFrom(req), parsed.data);
  res.status(201).json({ character });
});

/**
 * PATCH /api/characters/me — edição inline.
 * Aceita qualquer subconjunto dos campos da ficha.
 */
charactersRouter.patch('/me', authenticate, async (req, res) => {
  const parsed = updateCharacterSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Nada para atualizar.' });
    return;
  }

  const character = await updateCharacter(actorFrom(req), parsed.data);
  res.json({ character });
});

/**
 * GET /api/characters/me/creation — estado do assistente de criação.
 *
 * Devolve a ficha (ou `null`, quando ainda não existe), o rascunho (modo,
 * passo alcançado, rolagens e valores-base), os catálogos de raça/antecedente,
 * o nível inicial da mesa e o que ainda falta para finalizar.
 */
charactersRouter.get('/me/creation', authenticate, async (req, res) => {
  res.json(await getCreationState(actorFrom(req)));
});

/**
 * PATCH /api/characters/me/creation — salva o passo concluído do assistente.
 *
 * Cada passo grava o que lhe pertence na própria ficha e avança o rascunho; é
 * o que permite fechar o navegador e retomar de onde parou.
 */
charactersRouter.patch('/me/creation', authenticate, async (req, res) => {
  const parsed = creationStepSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await saveCreationStep(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/creation/roll — rola 4d6 (descartando o menor) para
 * um atributo.
 *
 * A rolagem usa o mesmo mecanismo da janela de dados, não avisa a mesa (só o
 * histórico do mestre) e fica guardada no rascunho. `restart` recomeça os seis
 * valores.
 */
charactersRouter.post('/me/creation/roll', authenticate, async (req, res) => {
  const parsed = creationRollRequestSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.status(201).json(await rollCreationAttribute(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/creation/level-up — aplica um nível durante a criação.
 *
 * É o passo 8 ("nível inicial da mesa") usando o MESMO assistente de Level Up,
 * sem depender da liberação do mestre e sem consumir a liberação dele.
 */
charactersRouter.post('/me/creation/level-up', authenticate, async (req, res) => {
  const parsed = levelUpSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await creationLevelUp(actorFrom(req), parsed.data));
});

/** POST /me/creation/wealth: riqueza inicial rolada e guardada pelo servidor. */
charactersRouter.post('/me/creation/wealth', authenticate, async (req,res)=>{
  const parsed=creationEquipmentOperationSchema.safeParse(req.body??{});
  if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',issues:parsed.error.flatten().fieldErrors});return;}
  res.json(await rollCreationWealth(actorFrom(req),parsed.data));
});

/**
 * POST /api/characters/me/creation/finalize — último passo do assistente.
 *
 * Grava `creationFinalized = true` depois de conferir que nenhum passo ficou
 * para trás. Dali em diante o jogador só mexe no estado de jogo.
 */
charactersRouter.post('/me/creation/finalize', authenticate, async (req, res) => {
  const parsed = creationEquipmentOperationSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({error:'VALIDATION_ERROR',issues:parsed.error.flatten().fieldErrors});return; }
  res.json(await finalizeCreation(actorFrom(req),parsed.data));
});

/**
 * POST /api/characters/me/level-up — sobe um nível pelo assistente.
 *
 * Só funciona quando o mestre liberou o Level Up da mesa e o jogador ainda
 * não usou a liberação atual. O dado de vida é rolado no servidor.
 */
charactersRouter.post('/me/level-up', authenticate, async (req, res) => {
  const parsed = levelUpSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await levelUpCharacter(actorFrom(req), parsed.data);
  res.json({ character });
});

/**
 * PUT /api/characters/me/spellbook — define o livro de magias de UMA classe.
 *
 * Valida a seleção contra o catálogo (lista da classe, nível máximo, limites de
 * truques/conhecidas/preparadas e escolas do CA/TA) e regrava as entradas
 * daquela classe. O dono da ficha e o mestre podem chamar.
 */
charactersRouter.put('/me/spellbook', authenticate, async (req, res) => {
  const parsed = spellbookSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await setClassSpellbook(actorFrom(req), parsed.data);
  res.json({ character });
});

/**
 * POST /api/characters/me/inventory/move — move/equipa um item do inventário.
 *
 * Recebe o id do item dentro do inventário e o destino (slot ou posição na
 * mochila). Em tempo real, o dono e o mestre recebem `sheet:updated`.
 */
charactersRouter.post('/me/inventory/move', authenticate, async (req, res) => {
  const parsed = moveInventoryItemSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await moveInventoryItem(actorFrom(req), parsed.data);
  res.json({ character });
});

/**
 * POST /api/characters/me/inventory/use — usa (consome) 1 unidade de um item.
 *
 * Só vale para Poção e para itens marcados como consumíveis pelo mestre. Se o
 * item tiver `effectRoll`, a resposta traz também a rolagem (`roll`); nenhum
 * efeito é aplicado automaticamente na ficha.
 */
charactersRouter.post('/me/inventory/use', authenticate, async (req, res) => {
  const parsed = useInventoryItemSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await useInventoryItem(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/rest/short/hit-die — gasta UM Dado de Vida.
 *
 * O servidor rola o dado, aplica a cura (dado + mod. de Constituição, limitado
 * ao PV máximo efetivo) e consome o dado na mesma escrita. `expectedVersion`
 * trava a ficha (409 ANTES de rolar) e `operationId` impede que um reenvio role
 * ou consuma de novo. O endpoint gasta EXATAMENTE um dado do tipo escolhido.
 */
/** Área, uso racial e Ação são confirmados pelo servidor. */
charactersRouter.get('/me/breath-weapon/options', authenticate, async (req, res) => {
  const parsed = breathOptionsSchema.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() }); return; }
  res.json(await breathOptions({ ...actorFrom(req), role: req.user!.role }, parsed.data.combatId));
});
charactersRouter.post('/me/breath-weapon/preview', authenticate, async (req, res) => {
  const parsed = breathPreviewSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() }); return; }
  res.json(await previewBreath({ ...actorFrom(req), role: req.user!.role }, parsed.data));
});
charactersRouter.post('/me/breath-weapon/use', authenticate, async (req, res) => {
  const parsed = breathUseSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() }); return; }
  res.json(await useBreath({ ...actorFrom(req), role: req.user!.role }, parsed.data));
});

/** Controles compartilhados do Bardo; confirmações pertencem ao Mestre. */
for(const path of ['/me/features/bard','/:characterId/features/bard']){
 charactersRouter.post(path+'/ritual',authenticate,async(req,res)=>{const{bardRitualSchema,useBardRitual}=await import('./bard-ritual.js');const p=bardRitualSchema.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',issues:p.error.issues});return;}res.json(await useBardRitual({...actorFrom(req),role:req.user!.role},p.data,req.params.characterId?String(req.params.characterId):undefined));});
 charactersRouter.post(path+'/roll',authenticate,async(req,res)=>{const{bardRollDecisionSchema,decideBardRoll}=await import('./bard-rolls.js');const p=bardRollDecisionSchema.safeParse(req.body);if(!p.success){res.status(400).json({error:'VALIDATION_ERROR',issues:p.error.issues});return;}res.json(await decideBardRoll({...actorFrom(req),role:req.user!.role},p.data,req.params.characterId?String(req.params.characterId):undefined));});
 charactersRouter.get(path+'/options',authenticate,async(req,res)=>{res.json(await bardPerformanceOptions({...actorFrom(req),role:req.user!.role},req.params.characterId?String(req.params.characterId):undefined));});
 charactersRouter.post(path,authenticate,async(req,res)=>{const parsed=bardPerformanceSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',issues:parsed.error.flatten()});return;}res.json(await useBardPerformance({...actorFrom(req),role:req.user!.role},parsed.data,req.params.characterId?String(req.params.characterId):undefined));});
}

/** Concessão da Inspiração: custo e efeito confirmados juntos. */
charactersRouter.get('/me/features/bardic-inspiration/options', authenticate, async (req, res) => {
  res.json(await bardicInspirationOptions({...actorFrom(req),role:req.user!.role}));
});
charactersRouter.post('/me/features/bardic-inspiration/grant', authenticate, async (req, res) => {
  const parsed = bardicInspirationSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() }); return; }
  res.json(await grantBardicInspiration({...actorFrom(req),role:req.user!.role}, parsed.data));
});

charactersRouter.get('/:characterId/features/bardic-inspiration/options',authenticate,requireRole('MASTER'),async(req,res)=>{res.json(await bardicInspirationOptions({...actorFrom(req),role:req.user!.role},String(req.params.characterId)));});
charactersRouter.post('/:characterId/features/bardic-inspiration/grant',authenticate,requireRole('MASTER'),async(req,res)=>{const parsed=bardicInspirationSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',issues:parsed.error.flatten()});return;}res.json(await grantBardicInspiration({...actorFrom(req),role:req.user!.role},parsed.data,String(req.params.characterId)));});

/** Cura variável e reserva são confirmadas pelo servidor. */
charactersRouter.get('/me/features/lay-on-hands/options', authenticate, async (req, res) => {
  res.json(await layOnHandsOptions({ ...actorFrom(req), role: req.user!.role }));
});
charactersRouter.post('/me/features/lay-on-hands/heal', authenticate, async (req, res) => {
  const parsed = layOnHandsSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() }); return; }
  res.json(await useLayOnHands({ ...actorFrom(req), role: req.user!.role }, parsed.data));
});

charactersRouter.post('/me/features/lay-on-hands/purify', authenticate, async (req, res) => {
  const parsed = layOnHandsPurifySchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() }); return; }
  res.json(await purifyWithLayOnHands({ ...actorFrom(req), role: req.user!.role }, parsed.data));
});

/** Uso e concessão da Ação adicional são atômicos no servidor. */
charactersRouter.post('/me/features/action-surge', authenticate, async (req, res) => {
  const parsed = actionSurgeSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() }); return; }
  res.json(await useActionSurge(actorFrom(req), parsed.data));
});

/** Cura, recurso e Ação Bônus são decididos e persistidos juntos no servidor. */
charactersRouter.post('/me/features/second-wind', authenticate, async (req, res) => {
  const parsed = secondWindSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten().fieldErrors });
    return;
  }
  res.json(await useSecondWind(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/features/toggle — liga/desliga uma característica.
 *
 * Ação AUTHORITATIVE do servidor (5.3B): o cliente manda apenas o id do toggle,
 * o estado desejado e a versão da ficha. O servidor deriva a característica das
 * classes atuais, o recurso, o CUSTO do catálogo, valida o saldo e grava
 * `used` + `active` na mesma operação, guardada por versão. Desligar não devolve
 * o recurso gasto e um duplo clique não cobra duas vezes.
 */
charactersRouter.post('/me/features/toggle', authenticate, async (req, res) => {
  const parsed = toggleFeatureSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await toggleFeature(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/features/recovery — Recuperação Arcana/Natural (5.3C).
 *
 * DURANTE um Descanso Curto ACTIVE, o jogador escolhe os espaços gastos a
 * recuperar; o servidor valida a posse da feature, o nível da CLASSE, o
 * orçamento, os máximos/gastos e o limite de nível 5, e grava a recuperação + o
 * consumo da feature na mesma operação.
 */
charactersRouter.post('/me/features/recovery', authenticate, async (req, res) => {
  const parsed = recoverSlotsSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await recoverSlots(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/features/eldritch-master — Mestre Místico (Bruxo 20).
 *
 * Ação PRÓPRIA (não é Descanso Curto): recupera SOMENTE a Magia de Pacto gasta
 * e consome a feature 1x/descanso longo. Sem espaços gastos, não consome nada.
 */
charactersRouter.post('/me/features/eldritch-master', authenticate, async (req, res) => {
  const parsed = eldritchMasterSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await useEldritchMaster(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/racial-features/use — consome UM uso de um recurso
 * RACIAL limitado (5.3E.1): Sopro Dracônico, Resistência Implacável, usos
 * diários do Legado Infernal/Magia Drow.
 *
 * O cliente manda só o `resourceId`, a `expectedVersion` e um `operationId`; o
 * servidor deriva a raça, a posse, o máximo, a recarga e o usado. A ação é
 * INSTANTÂNEA (não cria toggle) e NÃO executa dano/save/magia nesta fase.
 */
charactersRouter.post('/me/racial-features/use', authenticate, async (req, res) => {
  const parsed = useRacialFeatureSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  if (parsed.data.resourceId === 'breath-weapon') await assertBreathManualUseAllowed(actorFrom(req));
  res.json(await useRacialFeature(actorFrom(req), parsed.data));
});

charactersRouter.post('/me/rest/short/hit-die', authenticate, async (req, res) => {
  const parsed = spendHitDieSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await spendHitDie(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/rest/short/start — inicia uma sessão de Descanso Curto.
 *
 * Cria a sessão ACTIVE (não cura, não gasta Dado de Vida, não recupera nada).
 * Só existe UMA sessão ativa por personagem (índice único parcial no banco) e o
 * início é idempotente por `operationId`.
 */
charactersRouter.post('/me/rest/short/start', authenticate, async (req, res) => {
  const parsed = startShortRestSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await startShortRest(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/rest/short/complete — finaliza a sessão de Descanso.
 *
 * Restaura os recursos de recarga curta (regra do SERVIDOR) e marca a sessão
 * COMPLETED. Gastar 0 Dados de Vida continua sendo um descanso válido. Guardado
 * por status/version e idempotente por `operationId`.
 */
charactersRouter.post('/me/rest/short/complete', authenticate, async (req, res) => {
  const parsed = shortRestSessionActionSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await completeShortRest(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/rest/short/cancel — cancela a sessão ativa.
 *
 * Marca CANCELLED sem recuperar recursos nem desfazer o que já aconteceu
 * (Dados de Vida gastos e HP curado permanecem). Idempotente por `operationId`.
 */
charactersRouter.post('/me/rest/short/cancel', authenticate, async (req, res) => {
  const parsed = shortRestSessionActionSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await cancelShortRest(actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/me/coins/spend — gasta moedas do próprio saldo.
 *
 * O gasto é EXATO, denominação por denominação (sem troco automático).
 * Saldo insuficiente é 400 e nada muda.
 */
charactersRouter.post('/me/coins/spend', authenticate, async (req, res) => {
  const parsed = spendCoinsSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await spendCoins(actorFrom(req), parsed.data.amount);
  res.json({ character });
});

/**
 * POST /api/characters/me/coins/exchange — troca entre denominações.
 *
 * Usa as conversões do PHB e preserva o valor total; trocas que exigiriam
 * fração (ex.: 1 cp para PO) são recusadas.
 */
charactersRouter.post('/me/coins/exchange', authenticate, async (req, res) => {
  const parsed = exchangeCoinsSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await exchangeCoins(actorFrom(req), parsed.data);
  res.json({ character });
});

/**
 * POST /api/characters/me/coins/transfer — transfere para OUTRO jogador.
 *
 * Não vale para si mesmo nem para o mestre; as duas fichas mudam na mesma
 * transação e as duas recebem `sheet:updated`.
 */
charactersRouter.post('/me/coins/transfer', authenticate, async (req, res) => {
  const parsed = transferCoinsSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await transferCoins(
    actorFrom(req),
    parsed.data.targetCharacterId,
    parsed.data.amount,
  );
  res.json({ character });
});

/**
 * PUT /api/characters/me/hotbar — personalização das 48 posições da Hotbar.
 *
 * É PREFERÊNCIA DE INTERFACE: guarda só `{ kind, sourceId }` por posição, nunca
 * rótulo/custo/dano. O personagem vem SEMPRE do token (jamais do corpo), então é
 * impossível reescrever a Hotbar de outra pessoa. `expectedVersion` impede que
 * duas abas se sobrescrevam (409 sem gravar) e `operationId` faz o reenvio
 * devolver o mesmo resultado. Salvar organização NÃO executa ação nenhuma.
 */
charactersRouter.put('/me/hotbar', authenticate, async (req, res) => {
  const parsed = saveHotbarSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const result = await saveHotbar(actorFrom(req), parsed.data);
  res.json(result);
});

/**
 * GET /api/characters/players — destinos possíveis de uma transferência.
 *
 * Só os personagens de OUTROS jogadores (sem o mestre e sem a própria ficha).
 */
charactersRouter.get('/players', authenticate, async (req, res) => {
  res.json({ characters: await listTransferTargets(actorFrom(req)) });
});

/**
 * POST /api/characters/:id/coins — o mestre dá ou retira moedas de uma ficha.
 *
 * `delta` aceita valores positivos (dar) e negativos (retirar); retirar mais do
 * que existe é 400. A ficha do jogador recebe `sheet:updated`.
 */
charactersRouter.post('/:id/coins', authenticate, requireRole('MASTER'), async (req, res) => {
  const parsed = giveCoinsSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const character = await giveCoins(String(req.params.id), actorFrom(req), parsed.data.delta);
  res.json({ character });
});

/**
 * GET /api/characters — lista todas as fichas da mesa.
 * Exclusivo do mestre; é a base do painel de controle (Etapa 3).
 */
charactersRouter.get('/', authenticate, requireRole('MASTER'), async (_req, res) => {
  const characters = await listCharacters();
  res.json({ characters });
});

/**
 * PATCH /api/characters/:id — o mestre ajusta a ficha de um jogador.
 *
 * A ficha continua pertencendo ao jogador: o mestre recebe o resultado, o
 * dono é avisado em tempo real (com `editedBy` marcando quem mexeu) e a
 * própria ficha segue sendo a do jogador — nada muda de dono.
 */
charactersRouter.patch('/:id', authenticate, requireRole('MASTER'), async (req, res) => {
  const parsed = updateCharacterSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  if (Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Nada para atualizar.' });
    return;
  }

  const character = await updateCharacterAsMaster(
    String(req.params.id),
    actorFrom(req),
    parsed.data,
  );
  res.json({ character });
});

/**
 * POST /api/characters/:id/level-down — o mestre reduz UM nível do personagem.
 *
 * O inverso do Level Up: tira um nível da classe indicada e desfaz o que aquele
 * nível concedeu (PV, Aumento de Atributo/Talento, escolhas, subclasse, perícia
 * de multiclasse e proficiências), usando o histórico gravado no Level Up.
 *
 * Nível 1 caindo para 0 remove a classe da ficha. A resposta traz também
 * `levelDown` com o que foi revertido e `warnings` dos níveis antigos, sem
 * histórico (só o PV foi estimado).
 */
charactersRouter.post('/:id/level-down', authenticate, requireRole('MASTER'), async (req, res) => {
  const parsed = levelDownSchema.safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.json(await levelDownCharacter(String(req.params.id), actorFrom(req), parsed.data));
});

/**
 * POST /api/characters/:id/creation/reopen — devolve a ficha ao assistente.
 *
 * Exclusivo do mestre: `creationFinalized` volta para `false` e o jogador
 * reencontra o wizard de criação no próximo acesso (com o que já existia
 * preenchido). É o único caminho de volta: o jogador não refaz a criação
 * sozinho.
 */
charactersRouter.post(
  '/:id/creation/reopen',
  authenticate,
  requireRole('MASTER'),
  async (req, res) => {
    res.json({ character: await reopenCreation(String(req.params.id), actorFrom(req)) });
  },
);

/**
 * DELETE /api/characters/:id — exclui o personagem **e a conta do jogador**.
 *
 * Ação exclusiva do mestre e irreversível: o usuário dono da ficha é apagado
 * (a ficha sai em cascata) e ele é desconectado da mesa. A confirmação é da
 * interface — a rota já chega decidida.
 */
charactersRouter.delete('/:id', authenticate, requireRole('MASTER'), async (req, res) => {
  await deleteCharacter(String(req.params.id), actorFrom(req));
  res.status(204).end();
});

charactersRouter.post('/me/features/barbarian', authenticate, async(req,res)=>{const parsed=barbarianFeatureSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',issues:parsed.error.flatten()});return;}res.json(await useBarbarianFeature({...actorFrom(req),role:req.user!.role},parsed.data));});
charactersRouter.post('/:id/features/barbarian', authenticate, requireRole('MASTER'), async(req,res)=>{const parsed=barbarianFeatureSchema.safeParse(req.body);if(!parsed.success){res.status(400).json({error:'VALIDATION_ERROR',issues:parsed.error.flatten()});return;}res.json(await useBarbarianFeature({...actorFrom(req),role:req.user!.role},parsed.data,String(req.params.id)));});

charactersRouter.get('/me/features/barbarian/options',authenticate,async(req,res)=>res.json(await barbarianOptions({...actorFrom(req),role:req.user!.role})));
charactersRouter.get('/:id/features/barbarian/options',authenticate,requireRole('MASTER'),async(req,res)=>res.json(await barbarianOptions({...actorFrom(req),role:req.user!.role},String(req.params.id))));

charactersRouter.get('/:id/features/know-your-enemy/options', authenticate, requireRole('MASTER'), async (req, res) => {
  res.json(await alvosDeObservacao(String(req.params.id)));
});

charactersRouter.post('/:id/features/know-your-enemy', authenticate, requireRole('MASTER'), async (req, res) => {
  const input = conhecerInimigoSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: input.error.flatten() });
    return;
  }
  res.json(await conhecerInimigo(String(req.params.id), input.data));
});

charactersRouter.get('/me/features/weapon-bond/options', authenticate, async (req, res) => {
  res.json(await opcoesVinculo({ ...actorFrom(req), role: req.user!.role }));
});
charactersRouter.get('/:id/features/weapon-bond/options', authenticate, requireRole('MASTER'), async (req, res) => {
  res.json(await opcoesVinculo({ ...actorFrom(req), role: req.user!.role }, String(req.params.id)));
});
async function alterarVinculo(req: Request, res: Response) {
  const parsed = weaponBondSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
    return;
  }
  res.json(await executarVinculo({ ...actorFrom(req), role: req.user!.role }, parsed.data,
    req.params.id ? String(req.params.id) : undefined));
}
charactersRouter.post('/me/features/weapon-bond', authenticate, alterarVinculo);
charactersRouter.post('/:id/features/weapon-bond', authenticate, requireRole('MASTER'), alterarVinculo);

charactersRouter.get('/me/features/warlock/blade', authenticate, async (req, res) => {
  res.json(await opcoesLamina({ ...actorFrom(req), role: req.user!.role }));
});
charactersRouter.get('/:id/features/warlock/blade', authenticate, requireRole('MASTER'), async (req, res) => {
  res.json(await opcoesLamina({ ...actorFrom(req), role: req.user!.role }, String(req.params.id)));
});
async function alterarLamina(req: Request, res: Response) {
  const pedido = pactoLaminaSchema.safeParse(req.body);
  if (!pedido.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: pedido.error.flatten() });
    return;
  }
  res.json(await executarLamina({ ...actorFrom(req), role: req.user!.role }, pedido.data,
    req.params.id ? String(req.params.id) : undefined));
}
charactersRouter.post('/me/features/warlock/blade', authenticate, alterarLamina);
charactersRouter.post('/:id/features/warlock/blade', authenticate, requireRole('MASTER'), alterarLamina);

async function verPresencaFeerica(req: Request, res: Response) {
  res.json(await opcoesPresencaFeerica({ ...actorFrom(req), role: req.user!.role },
    req.params.id ? String(req.params.id) : undefined));
}
async function executarPresencaFeerica(req: Request, res: Response) {
  const pedido = presencaFeericaSchema.safeParse(req.body);
  if (!pedido.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: pedido.error.flatten() });
    return;
  }
  res.json(await usarPresencaFeerica({ ...actorFrom(req), role: req.user!.role }, pedido.data,
    req.params.id ? String(req.params.id) : undefined));
}
charactersRouter.get('/me/features/warlock/fey-presence', authenticate, verPresencaFeerica);
charactersRouter.get('/:id/features/warlock/fey-presence', authenticate, requireRole('MASTER'), verPresencaFeerica);
charactersRouter.post('/me/features/warlock/fey-presence', authenticate, executarPresencaFeerica);
charactersRouter.post('/:id/features/warlock/fey-presence', authenticate, requireRole('MASTER'), executarPresencaFeerica);

async function alterarArcanum(req: Request, res: Response) {
  const parsed = warlockArcanumSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
    return;
  }
  res.json(await executarArcanum({ userId: req.user!.sub, role: req.user!.role }, parsed.data,
    req.params.id ? String(req.params.id) : undefined));
}
charactersRouter.post('/me/features/mystic-arcanum', authenticate, alterarArcanum);
charactersRouter.post('/:id/features/mystic-arcanum', authenticate, requireRole('MASTER'), alterarArcanum);

charactersRouter.get('/me/features/warlock/invocation-spells', authenticate, async (req, res) => {
  res.json(await opcoesConjuracaoDeInvocacao({ ...actorFrom(req), role: req.user!.role }));
});
charactersRouter.get('/:id/features/warlock/invocation-spells', authenticate, requireRole('MASTER'), async (req, res) => {
  res.json(await opcoesConjuracaoDeInvocacao({ ...actorFrom(req), role: req.user!.role }, String(req.params.id)));
});
charactersRouter.post('/:id/features/warlock/invocation-spells', authenticate, requireRole('MASTER'), async (req, res) => {
  const pedido = conjuracaoDeInvocacaoSchema.safeParse(req.body);
  if (!pedido.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: pedido.error.flatten() });
    return;
  }
  res.json(await executarConjuracaoDeInvocacao({ ...actorFrom(req), role: req.user!.role }, pedido.data, String(req.params.id)));
});

async function verGrimorio(req: Request, res: Response) {
  res.json(await opcoesGrimorio({ userId: req.user!.sub, role: req.user!.role },
    req.params.id ? String(req.params.id) : undefined));
}
async function alterarGrimorio(req: Request, res: Response) {
  const parsed = warlockTomeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
    return;
  }
  res.json(await prepararGrimorio({ userId: req.user!.sub, role: req.user!.role }, parsed.data,
    req.params.id ? String(req.params.id) : undefined));
}
charactersRouter.get('/me/features/warlock-tome', authenticate, verGrimorio);
charactersRouter.get('/:id/features/warlock-tome', authenticate, requireRole('MASTER'), verGrimorio);
charactersRouter.post('/me/features/warlock-tome', authenticate, alterarGrimorio);
charactersRouter.post('/:id/features/warlock-tome', authenticate, requireRole('MASTER'), alterarGrimorio);

async function verPactoDaCorrente(req: Request, res: Response) {
  const { pactoDaCorrenteOptions } = await import('./bard-ritual.js');
  res.json(await pactoDaCorrenteOptions({ ...actorFrom(req), role: req.user!.role },
    req.params.id ? String(req.params.id) : undefined));
}

async function alterarPactoDaCorrente(req: Request, res: Response) {
  const { bardRitualSchema, useBardRitual } = await import('./bard-ritual.js');
  const parsed = bardRitualSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
    return;
  }
  res.json(await useBardRitual({ ...actorFrom(req), role: req.user!.role }, parsed.data,
    req.params.id ? String(req.params.id) : undefined, 'warlock'));
}
charactersRouter.get('/me/features/warlock/ritual', authenticate, verPactoDaCorrente);
charactersRouter.get('/:id/features/warlock/ritual', authenticate, requireRole('MASTER'), verPactoDaCorrente);
charactersRouter.post('/me/features/warlock/ritual', authenticate, alterarPactoDaCorrente);
charactersRouter.post('/:id/features/warlock/ritual', authenticate, requireRole('MASTER'), alterarPactoDaCorrente);

async function verRituaisDoGrimorio(req: Request, res: Response) {
  const { rituaisDoGrimorioOptions } = await import('./bard-ritual.js');
  res.json(await rituaisDoGrimorioOptions({ ...actorFrom(req), role: req.user!.role },
    req.params.id ? String(req.params.id) : undefined));
}

async function alterarRituaisDoGrimorio(req: Request, res: Response) {
  const { bardRitualSchema, useBardRitual } = await import('./bard-ritual.js');
  const parsed = bardRitualSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten() });
    return;
  }
  res.json(await useBardRitual({ ...actorFrom(req), role: req.user!.role }, parsed.data,
    req.params.id ? String(req.params.id) : undefined, 'tome'));
}
charactersRouter.get('/me/features/tome/ritual', authenticate, verRituaisDoGrimorio);
charactersRouter.get('/:id/features/tome/ritual', authenticate, requireRole('MASTER'), verRituaisDoGrimorio);
charactersRouter.post('/me/features/tome/ritual', authenticate, alterarRituaisDoGrimorio);
charactersRouter.post('/:id/features/tome/ritual', authenticate, requireRole('MASTER'), alterarRituaisDoGrimorio);

async function alterarPresencaDoFamiliar(req: Request, res: Response) {
  const { presencaFamiliarEmExploracao, presencaFamiliarExploracaoSchema } = await import('../combat/warlock-familiar-presence.js');
  const parsed = presencaFamiliarExploracaoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.flatten().fieldErrors });
    return;
  }
  res.json(await presencaFamiliarEmExploracao({ ...actorFrom(req), role: req.user!.role }, parsed.data,
    req.params.id ? String(req.params.id) : undefined));
}
charactersRouter.post('/me/features/warlock/familiar/presence', authenticate, alterarPresencaDoFamiliar);
charactersRouter.post('/:id/features/warlock/familiar/presence', authenticate, requireRole('MASTER'), alterarPresencaDoFamiliar);
