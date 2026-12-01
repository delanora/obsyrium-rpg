# Publicação do motor de magias e recursos — 01/12/2026

## Escopo e composição

SHA funcional: `4ee59088927a7e53f9459ada692fdf56045a2d61`, branch `main`, push
anterior e igualdade com `origin/main` e remoto conferidos antes da ativação.
O responsável ampliou explicitamente o pedido de magias para o conjunto completo
do motor e autorizou o reinício, sem sessão em andamento.

Inclui Curar Ferimentos; Raio de Fogo, Rajada de Veneno e Respingo Ácido;
Mãos Flamejantes, Raio e Cone de Frio; Retomar o Fôlego, Surto de Ação,
Arma de Sopro, Mãos Consagradas e neutralização por origem; Inspiração de Bardo
e suas integrações a testes, salvaguardas, dano, ataques e oportunidades.
Inclui a integração dos recursos à Hotbar. Não inclui o novo Grimório animado.
Limites mecânicos de cada entrega permanecem nos relatórios anteriores.

A composição operacional preserva os overlays **já publicados** de Geografia e
histórico persistido de dados. Não se trata de um build puro da main: o espelho
reaplica esses contratos existentes, sem versionar ou introduzir os WIPs restantes.
Os fontes locais não foram substituídos pela composição de publicação.

## Preparação e isolamento

Espelhos: `/tmp/motor-publicacao/referencia` e `candidato`. A referência parte
de `1395aa8` com os overlays operacionais anteriores. O HTML foi reproduzido
exatamente; 847 arquivos backend coincidem byte a byte. As 11 diferenças são oito
scripts auxiliares antigos ausentes no Git, um mapa de fonte histórico e o par
JS/map de rotas com comentário deslocado, sem diferença funcional. Os auxiliares
e mapas não pertencentes à entrega foram preservados. A composição integral
anterior foi reproduzida a partir do backup e validada por hash antes da ativação.

Auditoria da guarda, typechecks e builds somente nos espelhos. O candidato completo
gerou 1.281 hashes; a publicação selecionou 64 módulos runtime (128 JS/maps) e
341 arquivos frontend. Os scripts de testes compilados não foram publicados.
Assets precederam o HTML atômico; bundles anteriores permanecem disponíveis.

Backup integral validado em
`/opt/rpg/backups/motor-magias-20261201T234427Z`: 1.453 artefatos, manifest,
fontes de comparação, dump consistente completo de 8.513.893 bytes, hash do dump,
listagem `pg_restore`, manifests do candidato e WIPs, procedimento de rollback.
O aviso de referências circulares no dump **somente de comparação** não afeta o
backup completo; nenhum dump de dados foi restaurado na campanha.

## Verificações

- 620 verificações em HTTP/PostgreSQL descartáveis, com sentinela de porta,
  schema, diretório e fixtures próprias. Contagens vazias antes/depois.
- Chromium/API simulada: áreas, Hotbar, Inspiração, decisão pós-d20, desktop e
  celular; regressão de atalhos animados, Som/player e Geografia aprovada.
- Suíte ampla: 604 aprovadas e falhas anteriores CB138/SC14. Avisos existentes
  de chunks/importação dinâmica continuam registrados; não foram declarados resolvidos.
- Frontend externo respondeu HTTP 200. Todos os 341 arquivos conferidos por
  SHA256 via HTTP local, e 128 arquivos de backend conferidos no disco.
- Cinco rotas de escrita privadas retornaram 401 sem token. Uma conferência
  inicial usou dois caminhos incompletos e recebeu 404; os caminhos reais foram
  corrigidos no verificador e conferidos. Nenhuma operação autenticada de
  campanha foi usada como teste.
- Health: `status:ok`, `database:up`. Journal do serviço sem warnings/erros novos
  na janela conferida.
- 29 caminhos WIP preservados byte a byte contra o snapshot desta publicação.
  Schema, migrations e Prisma Client preservados por hash. Sem geração ou migration.
- Dados e sequências do banco coincidem com o backup, comparados por blocos COPY
  e linhas ordenadas. Hash bruto de um dump textual não é usado como prova:
  cabeçalhos/tokens variáveis podem mudar sem alteração de dados.

## Ativação e rollback

O processo que atendia a porta 3000 pertencia a **grimorio.service**, PID 802.
Esse foi o único serviço reiniciado: novo PID 14901, ativo e saudável.
`rpg.service` permaneceu inativo; nenhuma unit foi alterada, habilitada ou desabilitada.
A janela de parada/início foi aproximadamente dois segundos, sem monitoramento
contínuo que permita afirmar ausência absoluta de impacto.

`rollback.py` no backup restaura frontend mantendo bundles e o backend compatível.
A opção de retorno do backend exige igualdade do conteúdo persistido com o backup;
se houver qualquer alteração, recusa o retorno conservadoramente. Isso protege
afecções e continuações de Inspiração que o backend antigo desconhece. Não apaga
JSON, recibos ou preferências e não restaura indiscriminadamente o banco.
O rollback foi preparado e suas guardas revisadas; não foi executado em produção.

Publicação técnica concluída. Aceite manual de jogo e experiência visual segue
pendente. O Grimório visual, conteúdo PHB restante e as dívidas já registradas
não são declarados concluídos por esta publicação.
