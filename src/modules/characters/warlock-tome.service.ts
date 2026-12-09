import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../lib/http-error.js';
import { publishCharacter } from '../combat/combat.service.js';
import { normalizeClassState } from '../shared/classes.js';
import { allSpells, getSpell } from '../shared/spells/index.js';
import { fillCoins, hasCoinsFor, normalizeCoins, subtractCoins } from '../shared/coins.js';
import { RITUAIS_COPIADOS, RITUAIS_INICIAIS, segredosAntigos, TOME_CHOICES, TOME_DESTROYED_ID, TOME_INVENTORY_ID, warlockTome } from '../shared/warlock-tome.js';
import { deathStateOf } from '../shared/death.js';
import { inventoryItemSchema, inventoryListSchema } from './characters.schema.js';

type Ator = { userId: string; role: 'MASTER' | 'PLAYER' };
const tipo = 'feature.warlock-tome';
const base = {
  operationId: z.string().uuid(),
  expectedVersion: z.number().int().nonnegative(),
};
export const warlockTomeSchema = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('open-book'), cantrips: z.array(z.string().min(1).max(64)).length(3) }).strict(),
  z.object({ ...base, action: z.literal('replace-book'), ceremonyConfirmed: z.literal(true) }).strict(),
  z.object({ ...base, action: z.literal('learn-rituals'), spellIds: z.array(z.string().min(1).max(64)).length(2) }).strict(),
  z.object({ ...base, action: z.literal('copy-ritual'), spellId: z.string().min(1).max(64), copyConfirmed: z.literal(true) }).strict(),
]);
type Input = z.infer<typeof warlockTomeSchema>;
type Snapshot = { version: number; bookId: string; cantrips: string[] };

async function fichaDoGrimorio(ator: Ator, fichaId?: string) {
  if (fichaId && ator.role !== 'MASTER') throw new HttpError('Somente o Mestre administra outra ficha.', 403, 'FORBIDDEN');
  const ficha = await prisma.character.findUnique({ where: fichaId ? { id: fichaId } : { userId: ator.userId } });
  if (!ficha) throw new HttpError('Ficha indisponível.', 404, 'NOT_FOUND');
  return ficha;
}

const resumo = ({ id, namePt }: { id: string; namePt: string }) => ({ id, name: namePt });

export async function opcoesGrimorio(ator: Ator, fichaId?: string) {
  const ficha = await fichaDoGrimorio(ator, fichaId);
  const grimorio = warlockTome(ficha);
  if (!grimorio) throw new HttpError('Pacto do Grimório indisponível.', 403, 'FEATURE_NOT_AVAILABLE');
  const segredos = segredosAntigos(ficha);
  const rituais = allSpells().filter(magia => magia.ritual);
  return {
    segredos: segredos ? {
      iniciais: segredos.iniciais,
      conhecidos: segredos.conhecidos.map(resumo),
      opcoesIniciais: segredos.presente && segredos.iniciais.length === 0
        ? rituais.filter(magia => magia.level === 1).map(resumo) : [],
      opcoesCopia: segredos.presente && segredos.iniciais.length === 2 && ator.role === 'MASTER'
        ? rituais.filter(magia => magia.level <= segredos.circuloMaximo &&
            !segredos.conhecidos.some(conhecida => conhecida.id === magia.id))
          .map(magia => ({ ...resumo(magia), custo: 50 * magia.level, horas: 2 * magia.level }))
        : [],
    } : null,
    version: ficha.version,
    presente: grimorio.presente,
    escolhido: grimorio.magias.length === 3,
    magias: grimorio.magias.map(resumo),
    opcoes: grimorio.magias.length === 3 ? [] : allSpells()
      .filter(magia => magia.level === 0 && magia.classes.length > 0).map(resumo),
  };
}

export async function prepararGrimorio(ator: Ator, input: Input, fichaId?: string) {
  if ((input.action === 'replace-book' || input.action === 'copy-ritual') && ator.role !== 'MASTER') {
    throw new HttpError('O Mestre confirma a cerimônia ou a cópia do ritual.', 403, 'FORBIDDEN');
  }
  const ficha = await fichaDoGrimorio(ator, fichaId);
  const chave = { characterId_operationId: { characterId: ficha.id, operationId: input.operationId } };
  const fingerprint = JSON.stringify({
    autor: ator.userId, acao: input.action,
    ...(input.action === 'open-book' ? { truques: [...input.cantrips].sort() } : {}),
    ...(input.action === 'learn-rituals' ? { rituais: [...input.spellIds].sort() } : {}),
    ...(input.action === 'copy-ritual' ? { ritual: input.spellId } : {}),
  });
  const replay = (recibo: { type: string; requestFingerprint: string; result: unknown }) => {
    if (recibo.type !== tipo || recibo.requestFingerprint !== fingerprint) {
      throw new HttpError('A chave já foi usada para outra escolha.', 409, 'IDEMPOTENCY_KEY_REUSED');
    }
    return { ...(recibo.result as Snapshot), replayed: true };
  };
  const anterior = await prisma.characterOperation.findUnique({ where: chave });
  if (anterior) return replay(anterior);
  let resultado;
  try {
    resultado = await prisma.$transaction(async db => {
      const atual = await db.character.findUniqueOrThrow({ where: { id: ficha.id } });
      if (atual.version !== input.expectedVersion) throw new HttpError('A ficha mudou. Atualize o grimório.', 409, 'CONFLICT');
      if (deathStateOf(atual.deathState).dead) {
        throw new HttpError('A cerimônia exige que o Bruxo esteja vivo.', 409, 'FEATURE_INCAPACITATED');
      }
      const grimorio = warlockTome(atual);
      if (!grimorio) throw new HttpError('Pacto do Grimório indisponível.', 403, 'FEATURE_NOT_AVAILABLE');
      const estado = normalizeClassState(atual.classState);
      let cantrips = grimorio.magias.map(magia => magia.id);
      let bookId = grimorio.id;
      let dados: Prisma.CharacterUpdateManyMutationInput = {};
      if (input.action === 'learn-rituals' || input.action === 'copy-ritual') {
        const segredos = segredosAntigos(atual);
        if (!segredos?.presente || !bookId) {
          throw new HttpError('É necessário possuir o Livro das Sombras e conhecer Livro dos Segredos Antigos.', 409, 'TOME_RITUAL_UNAVAILABLE');
        }
        if (input.action === 'learn-rituals') {
          const ids = [...new Set(input.spellIds)];
          if (segredos.iniciais.length > 0 || ids.length !== 2 || ids.some(id => {
            const magia = getSpell(id);
            return magia?.level !== 1 || !magia.ritual;
          })) throw new HttpError('Escolha dois rituais diferentes de primeiro círculo na primeira concessão.', 409, 'INVALID_TOME_RITUALS');
          estado.choices[RITUAIS_INICIAIS] = ids;
        } else {
          const magia = getSpell(input.spellId);
          if (segredos.iniciais.length !== 2 || !magia?.ritual || magia.level > segredos.circuloMaximo ||
              segredos.conhecidos.some(conhecida => conhecida.id === magia.id)) {
            throw new HttpError('Este ritual não pode ser copiado.', 409, 'INVALID_TOME_RITUALS');
          }
          const moedas = normalizeCoins(atual.coins);
          const custo = fillCoins({ gp: 50 * magia.level });
          if (!hasCoinsFor(moedas, custo)) throw new HttpError('O custo da cópia deve estar disponível em peças de ouro.', 409, 'INSUFFICIENT_COINS');
          dados = { coins: subtractCoins(moedas, custo) as unknown as Prisma.InputJsonValue };
          estado.choices[RITUAIS_COPIADOS] = [...segredos.copiados, magia.id];
        }
      } else {
        if (input.action === 'open-book') {
          if (grimorio.id || cantrips.length) throw new HttpError('O Livro das Sombras já foi concedido.', 409, 'FEATURE_ALREADY_CHOSEN');
          cantrips = [...new Set(input.cantrips)];
          if (cantrips.length !== 3 || cantrips.some(id => {
            const magia = getSpell(id);
            return !magia || magia.level !== 0 || magia.classes.length === 0;
          })) throw new HttpError('Escolha três truques diferentes das listas de classes.', 400, 'INVALID_TOME_CANTRIPS');
          estado.choices[TOME_CHOICES] = cantrips;
        } else if (!grimorio.id || grimorio.presente || cantrips.length !== 3) {
          throw new HttpError('Só é possível substituir um Livro das Sombras perdido.', 409, 'TOME_NOT_LOST');
        }
        const inventario = inventoryListSchema.parse(atual.inventory);
        if (inventario.length >= 300) throw new HttpError('Abra espaço na mochila para receber o livro.', 409, 'INVENTORY_FULL');
        bookId = randomUUID();
        estado.choices[TOME_INVENTORY_ID] = [bookId];
        delete estado.choices[TOME_DESTROYED_ID];
        const livro = inventoryItemSchema.parse({
          id: bookId, name: 'Livro das Sombras', category: 'Item Geral',
          description: 'Grimório recebido do patrono do Bruxo.',
        });
        dados = { inventory: [...inventario, livro] as unknown as Prisma.InputJsonValue };
      }
      const salvo = await db.character.updateMany({
        where: { id: atual.id, version: input.expectedVersion },
        data: { ...dados, version: { increment: 1 }, classState: estado as unknown as Prisma.InputJsonValue },
      });
      if (!salvo.count || !bookId) throw new HttpError('A ficha mudou. Atualize o grimório.', 409, 'CONFLICT');
      const snapshot: Snapshot = { version: atual.version + 1, bookId, cantrips };
      await db.characterOperation.create({ data: {
        characterId: atual.id, operationId: input.operationId, requestFingerprint: fingerprint, type: tipo, result: snapshot,
      } });
      return { ...snapshot, replayed: false };
    });
  } catch (erro) {
    const recibo = await prisma.characterOperation.findUnique({ where: chave });
    if (!recibo) throw erro;
    return replay(recibo);
  }
  await publishCharacter(ficha.id);
  return resultado;
}
