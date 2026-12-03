import { SPELLS, getSpell, SPELL_SCHOOL_LABELS } from "./index.js";
import { maxSpellLevelFor } from "./class-tables.js";
/** Concessões PHB 2014. O nível da escolha não aumenta retroativamente. */
export const MAGICAL_SECRET_GRANTS = [
  { id: "additional-magical-secrets", level: 6, additional: true },
  { id: "magical-secrets", level: 10, additional: false },
  { id: "magical-secrets-14", level: 14, additional: false },
  { id: "magical-secrets-18", level: 18, additional: false },
] as const;
export function magicalSecretChoice(level: number) {
  return {
    count: 2,
    excludeChosen: true,
    prompt: level === 6 ? "Segredos Mágicos Adicionais" : "Segredos Mágicos",
    options: SPELLS.filter(
      (s) => s.level <= maxSpellLevelFor("bard", level),
    ).map((s) => ({
      key: s.id,
      name: s.namePt,
      description: `${s.level === 0 ? "Truque" : `${s.level}º nível`} · ${SPELL_SCHOOL_LABELS[s.school]}. ${s.description.slice(0, 180)}`,
    })),
  };
}
/** Só escolhas válidas da classe/subclasse atual autorizam a fonte Bardo. */
export function bardMagicalSecrets(classes: unknown, state: unknown) {
  const entries = Array.isArray(classes)
    ? (classes as { classKey: string; level: number; subclass?: string }[])
    : [];
  const bard = entries.find((e) => e.classKey === "bard");
  if (!bard) return [];
  const choices =
    (state as { choices?: Record<string, string[]> } | null)?.choices ?? {};
  const seen = new Set<string>();
  return MAGICAL_SECRET_GRANTS.flatMap((g) => {
    if (
      bard.level < g.level ||
      (g.additional &&
        !["lore", "Colégio do Conhecimento"].includes(bard.subclass ?? ""))
    )
      return [];
    const keys = choices[g.id];
    if (!Array.isArray(keys) || keys.length !== 2 || new Set(keys).size !== 2)
      return [];
    return keys.flatMap((key) => {
      const s = getSpell(key);
      if (!s || seen.has(key) || s.level > maxSpellLevelFor("bard", g.level))
        return [];
      seen.add(key);
      return [{ spell: s, grantId: g.id, additional: g.additional }];
    });
  });
}
