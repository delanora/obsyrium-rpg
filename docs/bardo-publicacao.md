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
