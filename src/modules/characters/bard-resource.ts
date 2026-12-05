import type { Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";
import { characterClassAdjustments } from "./characters.dto.js";
import {
  normalizeClassState,
  normalizeClassEntries,
  bardLevel,
} from "../shared/classes.js";
import { bardicInspirationDie } from "../effects/definitions/bardic-inspiration.js";
import { rollDie } from "../shared/dice.js";
/** Reserva única: concessão e características próprias compartilham os usos derivados. */
export async function spendBardDie(
  db: Prisma.TransactionClient,
  id: string,
  expectedVersion: number,
) {
  const row = await db.character.findUniqueOrThrow({ where: { id } }),
    resource = characterClassAdjustments(row).resources.find(
      (r) => r.id === "bardic-inspiration",
    );
  if (row.version !== expectedVersion || !resource || resource.remaining < 1)
    throw new HttpError(
      "Confira a versão e os usos de Inspiração do Bardo.",
      409,
      "CONFLICT",
    );
  const state = normalizeClassState(row.classState);
  state.used["bardic-inspiration"] = resource.used + 1;
  const changed = await db.character.updateMany({
    where: { id, version: expectedVersion },
    data: {
      classState: state as unknown as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
  });
  if (!changed.count) throw new HttpError("A ficha mudou.", 409, "CONFLICT");
  const sides = bardicInspirationDie(
    bardLevel(normalizeClassEntries(row.classes)),
  );
  return { sides, value: rollDie(sides), characterId: id };
}
