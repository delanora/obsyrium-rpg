import { useEffect, useState } from "react";
import { fetchCompendium } from "../gameApi";
import type { FeatureChoiceInfo, CompendiumSpell } from "../types";
/** Escolha de progressão, reaproveitada pelo Level Up e pelo Mestre. */
export function MagicalSecretsChoice({
  info,
  values,
  disabled,
  onChange,
}: {
  info: FeatureChoiceInfo;
  values: string[];
  disabled: boolean;
  onChange: (keys: string[]) => void;
}) {
  const [query, setQuery] = useState(""),
    [catalog, setCatalog] = useState<CompendiumSpell[]>([]);
  useEffect(() => {
    let current = true;
    fetchCompendium()
      .then((v) => {
        if (current) setCatalog(v.spells);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  const byId = new Map(catalog.map((s) => [s.key, s]));
  return (
    <section className="magical-secrets-choice">
      <p>
        Escolha duas magias ou truques de qualquer classe. As magias passam a
        usar sua conjuração de Bardo. As opções sem execução no motor serão
        resolvidas pelo Mestre.
      </p>
      <label>
        Buscar magia
        <input
          type="search"
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nome da magia"
        />
      </label>
      {Array.from({ length: info.count }, (_, i) => (
        <label className="field" key={i}>
          {info.prompt} · {i + 1}/{info.count}
          <select
            aria-label={`${info.prompt} ${i + 1}`}
            value={values[i] ?? ""}
            disabled={disabled}
            onChange={(e) => {
              const next = Array.from(
                { length: info.count },
                (_, slot) => values[slot] ?? "",
              );
              next[i] = e.target.value;
              onChange(next);
            }}
          >
            <option value="">— escolha —</option>
            {info.options
              .filter(
                (o) =>
                  o.key === values[i] ||
                  o.name
                    .toLocaleLowerCase("pt-BR")
                    .includes(query.toLocaleLowerCase("pt-BR")),
              )
              .map((o) => (
                <option
                  key={o.key}
                  value={o.key}
                  disabled={values.some((v, slot) => slot !== i && v === o.key)}
                >
                  {o.name} ·{" "}
                  {byId.get(o.key)?.level === 0
                    ? "Truque"
                    : byId.get(o.key)
                      ? `${byId.get(o.key)!.level}º`
                      : ""}
                </option>
              ))}
          </select>
          {values[i] ? (
            <small>
              {byId.get(values[i])?.executionAvailable
                ? "Execução disponível no motor (requisitos conferidos ao conjurar)"
                : "Resolução assistida pelo Mestre"}{" "}
              · {info.options.find((o) => o.key === values[i])?.description}
            </small>
          ) : null}
        </label>
      ))}
    </section>
  );
}
