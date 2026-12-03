# Publicação do Bárbaro PHB 2014 — 02/12/2026

## Versão e autorização

SHA funcional publicado: `f220c7f0de128b57fb6a9f3cad7d966a3295b5a6`, `main`.
HEAD, origin/main e remoto conferidos antes da ativação. O responsável autorizou
publicação e, separadamente, a breve reinicialização de `grimorio.service`,
confirmando que não havia sessão em andamento.

Inclui níveis 1–20, Berserker e Guerreiro Totêmico, ficha/Hotbar, fogo periférico,
regras compartilhadas de surpresa, Retaliação, Fúria Implacável e os fluxos
assistidos documentados em `barbaro-phb2014.md`. Não inclui uma classe seguinte.

## Composição e build

Espelhos `/tmp/barbaro-publicacao/referencia` e `candidato`, com dependências
próprias. Referência recompilada: os 469 arquivos da publicação anterior
coincidem exatamente com os ativos. A composição integral de referência conferiu
1.272 arquivos. Bundles legados, oito auxiliares históricos e um mapa de fonte
foram preservados; não foram tratados como novos módulos desta entrega.

O candidato sobrepõe apenas os arquivos deste commit à composição operacional,
conservando Geografia e histórico persistido de dados já publicados. Os WIPs
restantes não foram incorporados. Nenhum build ocorreu em `/opt/rpg`.
Auditoria da guarda, typechecks e build integral isolados aprovados, com 51
verificações da proteção e 1.297 hashes no manifesto do candidato.

Publicação selecionada: 87 arquivos JS/maps do backend e 341 arquivos frontend.
Scripts compilados de teste não foram publicados. Assets foram copiados antes
da troca atômica do HTML, mantendo os bundles anteriores para clientes com cache.

## Backup e rollback

Backup validado: `/opt/rpg/backups/barbaro-20261203T003125Z` (nome em UTC).
São 1.497 arquivos conferidos por hash, incluindo artefatos e componentes
protegidos do Prisma; dump completo consistente de 8.513.893 bytes, SHA256 e
listagem `pg_restore`; manifests, estado canônico e 29 caminhos WIP registrados.

`rollback.py` permite retornar o frontend preservando bundles. O retorno do
backend exige conteúdo persistido idêntico ao baseline, por comparação canônica
de tabelas/sequências, ignorando cabeçalhos variáveis de dumps. Se houver novos
estados de Bárbaro, surpresa, efeitos, reações ou pendências, a guarda recusa o
backend antigo: manter os handlers compatíveis e preparar hotfix. Não apagar
metadados/recibos para forçar retorno, nem restaurar indiscriminadamente o banco.
O procedimento foi preparado/revisado; não foi executado na campanha.

## Verificação

- 324 verificações em cluster/schema próprios: Bárbaro (146), Inspiração em
  oportunidades (34), concessão (55), salvaguardas de efeito (35) e ataques de
  arma (54), com sentinelas e limpeza seletiva. Nenhum dado real como fixture.
- Chromium com API simulada: recursos, Fúria/Frenesi, Hotbar ilimitada, fogo,
  movimento reduzido, celular e teste de Fúria Implacável. Regressão de som,
  botões flutuantes animados e Geografia também aprovada.
- A suíte ampla da implementação anterior conservava 604 aprovações e duas
  falhas estruturais CB138/SC14. Não se declara essa suíte integralmente aprovada.
- 341 arquivos frontend conferidos por SHA256 via HTTP; 87 arquivos backend
  conferidos em disco; artefatos anteriores não substituídos preservados.
- Cinco rotas privadas, incluindo o executor e as opções do Bárbaro, devolveram
  401 sem token. Não houve operação autenticada na campanha como teste.
- Frontend externo HTTP 200; health `status:ok`, `database:up`.
- Journal após ativação sem erros/warnings relevantes. O primeiro comando de
  leitura de logs recusou o formato ISO; corrigido para timestamp UTC aceito e
  conferência repetida. Isso não foi falha do serviço.
- 52 tabelas/sequências coincidem antes/depois. Os 29 WIPs, schema, migrations
  e Prisma Client ficaram intactos. Sem migration ou geração Prisma.

## Ativação e continuidade

Somente `grimorio.service` foi parado/iniciado, mantendo a configuração existente.
PID anterior 14901; PID novo 54644, ativo. `rpg.service` continuou inativo.
Sequência de ativação: 02/12/2026, 21:36:14–21:36:17 (UTC−3), aproximadamente
três segundos; sem monitoramento contínuo para prometer ausência absoluta de impacto.

Publicação técnica concluída. Aceite manual da experiência de jogo permanece
pendente. Tutorial no Codex do Aventureiro atualizado para versão publicada.
Próxima classe autorizada: Bardo, com os Colégios do Conhecimento e da Bravura.
Segredos Mágicos poderá selecionar todo o catálogo PHB 2014, sinalizando as magias
ainda assistidas pelo Mestre; a automação segue em lotes, por decisão expressa.
