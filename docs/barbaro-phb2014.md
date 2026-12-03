# Bárbaro PHB 2014 — execução por classe

Estado em 02/12/2026: implementação validada em espelho isolado e integrada em commit próprio.
Publicada com autorização em 02/12/2026, com reinício controlado de grimorio.service.
Não houve migration ou geração Prisma. Relatório: `publicacao-barbaro-20261202.md`.
O catálogo não equivale a automação irrestrita: os limites assistidos abaixo fazem
parte do contrato acordado com o responsável.

## Escopo mecânico

| Níveis | Implementação |
|---|---|
| 1–2 | Fúria com Ação Bônus, usos derivados, duração/manutenção, bônus de dano apenas em ataques corpo a corpo com arma usando Força; Defesa sem Armadura existente; Ataque Descuidado e Senso de Perigo. |
| 3–6 | Berserker: Frenesi opcional ao entrar em Fúria, ataque com Ação Bônus nos turnos seguintes, Exaustão ao terminar, Fúria Inconsciente suprime medo/encanto. Totêmico: escolhas independentes nos níveis 3 e 6, rituais de falar com animais/sentidos de besta, resistência do Urso, Disparada da Águia, vantagem aliada do Lobo e capacidade de carga. Ataque Extra e Movimento Rápido reutilizam os cálculos existentes. |
| 7–10 | Instinto Selvagem, surpresa compartilhada; Crítico Brutal acrescenta um dado da arma por patamar, sem multiplicar dados adicionais; Presença Intimidante e sua manutenção com Ação; Comunhão com a Natureza assistida. |
| 11–16 | Fúria Implacável com teste de Constituição e CD crescente; Retaliação como oportunidade de Reação após dano adjacente; Sintonia Totêmica no nível 14, queda do Lobo, voo assistido da Águia e aura do Urso; Fúria Persistente mantém o limite de um minuto. |
| 17–20 | Crítico Brutal nos três patamares, Força Indomável em testes de Força inclusive após Inspiração, Campeão Primitivo com atributos efetivos/PV retroativos e preservação de ferimentos no level up/down, Fúrias ilimitadas sem persistir máximo. |

Ficha e Hotbar consomem elegibilidade do servidor. O fogo periférico acompanha a
Fúria confirmada no servidor, preserva cliques e respeita movimento reduzido.
Fúria Implacável abre a bandeja canônica também fora de combate.

## Decisões explícitas do responsável

- Fora de combate, o Mestre confirma passagem de tempo e conclusão dos rituais;
  em combate, durações contam turnos. Não existe cronômetro global novo.
- Automatizar fatos comprováveis; visão, audição e situações desconhecidas
  exigem decisão explícita do Mestre. Evidência totêmica vale para alvo,
  posições, sentidos e turno atuais; não se torna aprovação permanente.
- Comunhão com a Natureza renova no Descanso Longo, aproximação autorizada de um dia.
- Frenesi registra Exaustão mesmo quando sua regra opcional está desligada;
  penalidades respeitam a configuração da mesa. O Mestre reduz Exaustão
  manualmente, inclusive após descanso; não se presume comida e água.
- Meio-Orc com dois recursos de sobrevivência escolhe qual tentar. Falha de
  Fúria Implacável mantém a opção racial disponível, sem gasto automático.
- O Mestre marca surpresa antes do primeiro turno. Instinto Selvagem permite
  a exceção ao entrar em Fúria antes de agir; Reação segue bloqueada até o fim
  desse primeiro turno.
- Imunidade de 24 horas à Presença Intimidante expira por confirmação do Mestre,
  sem depender de descanso.
- Voo da Águia usa o movimento e a elevação existentes. O Mestre confirma
  trajeto/altura e resolução de pouso, suporte ou queda antes de encerrar o turno.

## Contratos e segurança

Operações usam `expectedVersion`, `operationId`, fingerprint, rolagem no servidor
e transação. Reações, morte, salvaguardas, concentração, efeitos e movimento são
os motores existentes. Retaliação aninhada numa oportunidade mantém movimento
pausado até a decisão e retoma a mesma intenção ao concluir a fila.

Metadados privados de confirmação totêmica e histórico de acertos contra NPCs
não entram nos DTOs públicos. Alvos `master-only` permanecem privados.
Deslocamento persistido continua em metros; a geometria conserva pés e footprints.
O máximo dos recursos é derivado do catálogo; não se cria coluna de máximo.

Estados antigos com Fúria ativa sem metadados de execução exibem orientação ao
Mestre para confirmar encerramento; não se inventa duração nem restaura usos.
Há compatibilidade com o nome legado da subclasse Berserker.

## Validação e limites

- 146 verificações do Bárbaro: HTTP e regras em PostgreSQL próprio descartável,
  sentinela de diretório/schema, IDs próprios, limpeza seletiva e tabelas sem
  usuários/combates antes/depois. Inclui concorrência/idempotência, recursos,
  turnos, surpresa, críticos, nível 20, morte, rituais, auras e privacidade.
- Chromium com API simulada: desktop/celular, Fúria/Frenesi, versões/operationId,
  Hotbar ilimitada, fogo periférico, movimento reduzido e abertura do teste de
  Fúria Implacável pela bandeja existente. Não é aceite manual da mesa.
- 34 verificações de regressão de Inspiração em ataques de oportunidade aprovadas,
  também no cluster descartável. `test:operation-id` aprovado.
- Typechecks e build integral executados exclusivamente no espelho isolado;
  51 verificações da guarda de build e 1.297 hashes no manifesto.
- Auditoria antes/depois: 52 tabelas/sequências, 1.272 artefatos ativos e PID
  14901 de `grimorio.service` inalterados. Os 29 WIPs anteriores foram preservados;
  quatro arquivos compartilhados conservam seus trechos alheios fora do staging.
- Suíte ampla de UI conserva duas falhas anteriores: CB138 (asserção estrutural
  de targeting) e SC14 (composição de geografia). Não são declaradas corrigidas.

Rituais longos começam na exploração. Não foi criado motor geral de rituais em
combate, calendário, visão remota, audição, viagem, voo ou queda automáticos.
Senso de Perigo depende da percepção do perigo confirmada pelo Mestre. Aspectos
narrativos (visão da Águia, rastreamento/viagem do Lobo e situações específicas
com objetos do Urso) permanecem descritos para adjudicação. Não se declara o
PHB completo nem a classe aceita em produção antes da validação do responsável. O aceite manual desta publicação ainda está pendente.

A publicação exige autorização específica do SHA e do restart necessário,
com backup, composição operacional preservada e rollback compatível.
