# Guerreiro PHB 2014 — publicação controlada

O candidato cobre a classe base, Campeão, Mestre da Batalha e Cavaleiro
Arcano. O escopo e as adjudicações por característica estão em
[guerreiro-phb2014.md](guerreiro-phb2014.md). A publicação foi concluída em
07/12/2026. O aceite manual está pendente.

## Composição validada

- Funcional `8a94d4a671d143c367f7fa8862ba5ecf6717484b` na branch `main`.
- Referência ativa reproduzida a partir da publicação das extensões do Bardo
  (`707f4cfe34a3e1acd859ff285664b0f0ce88b287`), com a referência documental
  `f5316c063f6b9480551594b56653932fafdcb9c0`.
- Candidato isolado em `/tmp/guerreiro-publicacao.Ox3v4m/candidato`. O
  [manifesto](guerreiro-publicacao-manifesto.json) contém 169 arquivos de
  runtime do backend (JavaScript e mapas), o novo bundle
  `index-1fDX5tV5.js` e o HTML. O CSS, os demais assets e os bundles antigos
  ficam disponíveis no ativo.
- Os 171 caminhos conferiram por SHA-256 no candidato e no pacote
  `/tmp/guerreiro-publicacao.Ox3v4m/artefatos-guerreiro.tar.gz`. A conferência
  comparou os hashes anteriores com o ativo. Os artefatos de runtime fora do
  recorte continuam iguais à referência operacional no build. O mapa
  preexistente de `narrative.js` difere entre o espelho histórico e o ativo e
  fica fora do manifesto, assim como os compilados de testes.
- A sobreposição a três vias conservou a Geografia e a integração publicada
  do histórico. `publishFinalRequestedRoll` usa `remember`. O PostgreSQL
  descartável comprovou que o resultado provisório fica fora do histórico
  e o resultado definitivo é persistido uma única vez com o mesmo ID.
- Nenhuma alteração de schema, migration ou Prisma Client pertence à entrega.
  O schema gerado no Prisma Client isolado coincide com o ativo. As duas
  migrations locais fora do Git permanecem nas respectivas frentes.
  Na conferência pré-publicação, o serviço ativo estava no PID 196603.

## Evidências do candidato

- Typechecks e builds integrais do backend e frontend aprovados em espelho
  isolado. O build do frontend mantém os avisos de tamanho de chunk e de
  imports dinâmicos também importados estaticamente.
- O smoke cumulativo do Guerreiro passou, com níveis 1–20, sete incrementos
  de atributo, os três arquétipos, dados/descansos, escolhas, salvaguardas,
  movimento, reações, inventário e ataques especiais.
- Quinze suítes relacionadas somaram 645 verificações aprovadas em HTTP e/ou
  PostgreSQL descartável. Incluem a composição com o histórico persistente,
  Indomável, ataques e conjuradores NPC, resolução dos recursos do
  Guerreiro, Hotbar, apresentações do Bardo e regressão do Bárbaro.
- Chromium com API simulada conferiu os seletores e cards, a troca de
  manobras, o repertório, a adjudicação de visão e alcance, o trajeto
  reativo, o equipamento no chão e a confirmação de plano. Testes do
  navegador não usaram dados da campanha.
- O teste de `operationId` passou. A suíte ampla de UI aprovou 604
  verificações. As duas falhas também ocorrem no espelho anteriormente
  publicado: `CB138` (checagem estrutural de targeting de criatura morta)
  e `SC14` (checagem da integração de cenas em Localidade). As dez
  checagens novas que dependiam do formato antigo foram ajustadas para
  verificar os contratos atuais.

## Procedimento para uma janela autorizada

1. Confirmar autorização do SHA funcional e do restart, branch e SHA remoto,
   janela sem sessão, serviço efetivamente ativo, health e PID. Conferir o
   manifesto contra os hashes atuais em disco, inclusive os caminhos
   esperados como novos. Se a referência mudar, recompor e validar em
   isolamento antes da instalação.
2. Registrar o inventário de artefatos e hashes, WIPs, índice Git, schema,
   migrations, Prisma Client e estado do banco. Usar somente o pacote
   manifestado. Criar backup datado de `dist`, `client/dist`, metadados do
   Prisma, manifesto e registros de verificação. Gerar um dump PostgreSQL
   consistente e validar com `pg_restore --list` e leitura integral. Conferir
   todos os hashes da cópia antes de proceder.
3. Instalar o bundle antes da troca atômica de `client/dist/index.html`.
   Preservar os bundles anteriores para clientes com cache. Instalar somente
   JS e mapas do manifesto na janela controlada, reiniciar o serviço
   autorizado e registrar o PID novo.
4. Conferir os 171 hashes em disco, os hashes do HTML e bundle por HTTP e
   a integridade dos caminhos fora do manifesto. Conferir health e banco,
   rotas privadas com 401 sem token, o journal desde o início da janela,
   Geografia, histórico, WIPs e Prisma. Fazer a verificação manual com
   sessão controlada e fixtures próprias.
5. Se houver falha, restaurar o HTML e os arquivos da versão anterior da
   cópia verificada. Restaurar o backend anterior somente depois de conferir
   que não ficou estado incompatível, como decisões de Indomável e
   Proteção, reações de manobra, objetos no chão ou concessões arcanas.
   Se houver estado incompatível, preservar os registros e manter um
   backend capaz de interpretá-los até corrigir a falha. Usar o dump somente
   para recuperação de desastre sob autorização específica.

## Ativação e validação operacional — 07/12/2026

A composição do SHA funcional `8a94d4a671d143c367f7fa8862ba5ecf6717484b`
foi publicada após confirmação de janela sem sessão. A referência
`147a7f5a374e138a459e7ca89b5000b8ca4533e8` conferiu com `HEAD`,
`origin/main` e a `main` remota antes da instalação.

- Os 171 artefatos do manifesto conferiram por SHA-256 em disco. O bundle
  foi instalado antes da troca atômica do HTML. HTML, bundle novo e bundle
  anterior também conferiram por HTTP. O CSS, os demais assets e os
  arquivos fora da entrega conferiram com a referência anterior.
- O backup em `/opt/rpg/backups/guerreiro-20261207T162813Z` contém 1.560
  arquivos de runtime e Prisma conferidos por hash, o manifesto, o programa
  operacional com procedimento de rollback e os registros da validação.
  O dump integral do PostgreSQL passou no catálogo e na leitura integral,
  com SHA-256 `766e7cf762787b373647dc1549dce8bd1f9a3621a0c4179a2e06704fb3cf3b3c`.
- Somente `grimorio.service` reiniciou. O PID passou de 196603 para 256217.
  Às 13:28:51 (America/Sao_Paulo), o health retornava `ok` e PostgreSQL
  `up`. Oito rotas privadas retornaram 401 sem token e o journal apresentou
  inicialização normal.
- As 52 tabelas conferiram por conteúdo antes e depois, incluindo
  Geografia e histórico persistente de dados. A composição preservou
  as funcionalidades publicadas do Bárbaro e do Bardo. As verificações
  em produção foram de leitura e autorização sem token. A validação
  jogável desses fluxos continua no aceite manual.
- Os 30 arquivos WIP auditados, o índice Git durante a instalação, o
  schema, as migrations e o Prisma Client permaneceram íntegros. A
  comparação de tabelas exibiu o aviso conhecido de chaves estrangeiras
  circulares em `narrative_placements`. O backup é um dump integral. O
  aviso surgiu na leitura comparativa restrita a dados. As falhas
  estruturais preexistentes `CB138` e `SC14` seguem registradas.

## Aceite manual

- [ ] Conferir os níveis 1–20 e as escolhas dos três arquétipos na ficha e no Level Up.
- [ ] Usar Indomável em salvaguarda de efeito, livre adjudicada e reservada,
  verificando retomada, visibilidade e uma única rolagem definitiva.
- [ ] Usar Proteção em arma, magia com raios e ataque de NPC, confirmando
  que a decisão antecede o d20 e a aceitação consome só a Reação.
- [ ] Usar Sobrevivente no primeiro turno e após avanço e verificar a
  ausência de cura a 0 PV.
- [ ] Conferir as manobras ofensivas e defensivas pelo seletor e pela
  Hotbar, incluindo salvaguarda, desarme e limite de uma manobra.
- [ ] Executar Ataque de Comando e Ataque Manobrado com um aliado
  e conferir reações e orçamento de movimento.
- [ ] Usar Conheça seu Inimigo por confirmação do Mestre e conferir
  Implacável com e sem dados disponíveis.
- [ ] Fazer ritual de Vínculo, invocar a mesma arma e conferir o plano
  após um desarme com o Cavaleiro incapacitado.
- [ ] Conferir repertório multiclasse e a troca de magia, Magia de Guerra,
  Golpe Místico e Carga Arcana com Surto de Ação.
- [ ] Conferir Geografia, histórico persistente e as frentes publicadas do
  Bárbaro e Bardo.
