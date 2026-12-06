# Publicação controlada do Bardo — 05/12/2026

Publicados os quinze blocos implementados do Bardo, até o SHA funcional
`1985f6481187c4572ca51736b36c22694e371670`, na main com push/remoto
conferidos. A classe continua parcial nos limites descritos em
`bardo-phb2014.md`; esta ativação não declara concluída a automação integral.

A referência operacional do Bárbaro foi reproduzida em espelho isolado antes
da sobreposição dos 115 caminhos da entrega. Mantidas as frentes previamente
publicadas, inclusive o histórico persistido de dados: adaptação operacional
em dice.service preserva remember também na publicação final pós-decisão.
Nenhum WIP novo foi incorporado. Os 29 arquivos WIP foram conferidos por hash.

Builds e typechecks exclusivos de /tmp/bardo-publicacao; 51 verificações de
proteção de build aprovadas. Dezessete suítes somaram 780 verificações, com API,
PostgreSQL e fixtures próprios. Após a adaptação final do histórico, repetidas
53 verificações de Palavras e 50 de NPC. Chromium com API simulada conferiu
controles desktop/celular; captura inspecionada. Os erros induzidos nos testes
negativos de transação foram conferidos como falhas controladas das fixtures.
Persistem as duas falhas anteriores da suíte ampla de UI já documentadas.

Backup validado: /opt/rpg/backups/bardo-20261205T180156Z, incluindo artefatos,
Prisma/schema e dump completo do banco. Rollback preparado no mesmo diretório:
frontend pode retornar; backend anterior somente se o estado permanecer igual.
Se houver novos usos/pendências, preservar backend compatível e preparar hotfix,
sem apagar metadados nem restaurar indiscriminadamente o banco.

Ativação autorizada explicitamente pelo responsável, sem sessão em andamento.
Executada em 05/12/2026, 15:27:01–15:27:08 (America/Sao_Paulo). Assets publicados
antes do HTML atômico; bundles antigos preservados. Somente grimorio.service
reiniciado, PID 54644 → 162128. Sem migration, geração Prisma ou alteração do banco.

Verificações posteriores: 341 artefatos frontend por HTTP e SHA256; 124 arquivos
backend por SHA256; nove rotas privadas respondendo 401 sem token; health
status ok/database up; logs sem erros relevantes. Banco ANTES=DEPOIS nas 52
entradas de tabelas/sequências auditadas; schema/migrations/Prisma intactos;
29 WIPs preservados. Manifests e logs em /tmp/bardo-publicacao e no backup.

Aguardar validação manual dos fluxos publicados. Próximos fechamentos continuam
sendo múltiplas ocorrências mágicas, fontes mágicas NPC e consumidores na
exploração; nenhuma nova mecânica foi introduzida nesta publicação.

## Preparação das extensões da Fase 6.10 — 06/12/2026

Candidato em `/tmp/bardo-extensoes.939VCe/candidato`, montado do espelho da
publicação de `1985f64` com os 37 caminhos em `src/` e `client/` do intervalo
até `707f4cfe34a3e1acd859ff285664b0f0ce88b287`. Os 18 módulos de runtime
produzem 36 arquivos JS e mapas. Bundle e HTML completam os 38 artefatos
do manifesto `bardo-extensoes-manifesto.json`. Compilados de testes ficam
fora da publicação.

A mescla a três vias de `dice.service.ts` preservou `prepareOnly`, a
resolução autoritativa da Concentração e `remember(roll)` nos dois conflitos
de publicação. `publishFinalRequestedRoll` continua usando `remember`.
SHA-256 do fonte mesclado:
`26b8c39c7e09c32b1d11c00ca2cca38390cc9333fffcea2c906dfee2b7982548`.
O PostgreSQL descartável confirmou ausência da linha no d20 pendente e
gravação final com o mesmo ID e total após a decisão.

Os 465 artefatos da publicação anterior conferiram no ativo. O rebuild da
referência conferiu 1.116 de 1.117 artefatos. A diferença isolada no mapa de
`narrative.js` está fora da entrega e o JS correspondente coincide. Geografia
e demais fontes operacionais ficaram preservados. O diff dos WIPs rastreados
conferiu por SHA-256. O Prisma Client usado no build coincide com o ativo.
Schema e migrations locais conferem com o backup anterior. Consulta de leitura
ao banco ativo confirmou as tabelas de magias, áreas e histórico. A entrega
dispensa migration e geração Prisma.

Typechecks e builds integrais de backend e frontend aprovados. As suítes de
múltiplos ataques (27), conjuradores NPCs (28), exploração (30), salvaguardas
especiais (30) e apresentações (58) somaram 173 verificações. Chromium com API
simulada aprovou exploração, Concentração, morte, escolha de NPC, múltiplos
raios, privacidade, clique duplo e celular. As evidências anteriores de 249 e
214 verificações seguem registradas separadamente.

### Procedimento para a janela autorizada

1. Confirmar SHA, autorização de publicação, janela sem sessão e restart
   exclusivo de `grimorio.service`. Conferir PID, health e hashes anteriores
   do manifesto. Revalidar a composição se houver divergência.
2. Registrar caminhos e hashes dos WIPs, índice Git, Prisma e schema. Aplicar
   apenas artefatos manifestados, preservando os WIPs e os bundles anteriores.
3. Copiar integralmente os artefatos ativos para backup datado e conferir os
   hashes. Criar dump consistente do PostgreSQL e validar seu catálogo.
4. Instalar bundles antes da troca atômica do HTML. Aplicar backend na janela
   controlada e reiniciar o serviço autorizado. Conferir hashes em disco
   e por HTTP, health, logs, rotas privadas com 401 sem token, Geografia e
   painel do histórico do Mestre.
5. Em rollback, restaurar HTML e artefatos verificados. Retornar o backend
   anterior apenas se a janela não tiver produzido estado incompatível,
   inclusive checkpoints e decisões pendentes. Caso contrário, preservar
   os dados e preparar correção compatível. O dump fica reservado à
   recuperação de desastre sob autorização específica.

### Aceite manual pendente

- [ ] Retomar magia de múltiplos raios após uma decisão e recarregamento,
  conferindo dados e custos únicos.
- [ ] Resolver conjuração de NPC sem expor origem oculta ou dados privados.
- [ ] Abrir Palavras na exploração pelo Mestre, responder como Bardo e
  renovar a Reação explicitamente.
- [ ] Usar Inspiração em Concentração e morte, com uma linha final no histórico.
- [ ] Conferir Contra-encanto contra medo ou encanto explícito, audição,
  alcance e uma salvaguarda sem essas condições.
- [ ] Conferir Geografia e histórico persistente no painel do Mestre.

### Ativação das extensões — 06/12/2026

Publicação autorizada e concluída às 10:32 (America/Sao_Paulo), com a
referência Git `5d62d38cfb2631218a21fd78e9524402c06f3b85` e baseline
funcional `707f4cfe34a3e1acd859ff285664b0f0ce88b287`. A verificação da
janela encontrou zero conexões abertas, combates ativos e iniciativas pendentes.
Os 38 artefatos conferiram por SHA-256 após a instalação. O bundle foi instalado
antes da troca atômica do HTML. Os dois conferiram por HTTP. Os demais
artefatos e bundles anteriores foram verificados em disco.

Backup em `/opt/rpg/backups/bardo-extensoes-20261206T133204Z`, com 1.553
arquivos conferidos e dump integral PostgreSQL de 8.539.435 bytes. Catálogo
e leitura dos dados do dump validados. SHA-256 do dump:
`92091315e9a277275abb11d05fbaeee925cfd988281378b498557b4c08d4ae16`.
As 52 entradas de tabelas e sequências conferiram antes e depois, incluindo
Geografia e histórico persistente. Os 30 arquivos WIP verificados, o índice
Git, schema, migrations e Prisma Client permaneceram íntegros.

Somente `grimorio.service` reiniciou, PID `162128` → `196603`. Health
`ok`, PostgreSQL `up` e seis rotas privadas retornaram 401 sem autenticação.
O journal mostrou encerramento e inicialização normais. O aviso de chaves
circulares em `narrative_placements` veio das leituras comparativas de dados
do pg_dump. O backup integral foi validado separadamente. Rollback permaneceu
disponível. O aceite manual segue pendente.
