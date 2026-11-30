# Primeiro lote de truques de dano e Inspiração em ataque mágico

Entrega de 30/11/2026, sobre `a9ba693`. Referência primária: [Regras Básicas 2014 — magias](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/spells). O responsável preferiu implementar lotes por mecânica em vez de interromper o trabalho a cada magia.

## Conteúdo executável

- **Raio de Fogo:** uma criatura a até 120 pés, ataque mágico à distância, 1d10 Fogo. Crítico dobra os dados. O texto não exige enxergar o alvo; invisibilidade/cegueira continuam no resolvedor de modo do ataque e caminho livre no targeting. Objetos e ignição permanecem assistidos: não há entidade de objeto inflamável na engine.
- **Rajada de Veneno:** uma criatura visível a até 10 pés, Constituição; sucesso evita o dano, falha causa 1d12 Veneno. Não impõe a condição Envenenado.
- **Respingo Ácido:** uma ou duas criaturas visíveis a até 60 pés; quando duas, devem estar a até 5 pés entre si. Destreza, sem dano no sucesso e 1d6 Ácido na falha. Há um dano compartilhado com resultados/defesas individuais; a barreira aguarda as duas salvaguardas.

Os três usam Ação, V/S e nenhum espaço. Os dados aumentam para dois/três/quatro nos níveis totais 5/11/17. A fonte continua determinando atributo, bônus e CD. NPCs precisam declarar o nível de escalonamento no perfil; não se infere por ND. Repertório, componentes, autorização, custo, alcance, cobertura, resistências, morte e concentração reutilizam os motores existentes. Ficha/Hotbar recebem as novas opções pelo registro executável; não foi criado outro executor na interface.

A desvantagem de ataque à distância por inimigo a até 5 pés, capaz de enxergar o atacante e não incapacitado, passou a um helper compartilhado entre armas e magias. Ele usa relações, footprints, visão e estado existentes. Sem geometria/visão confiável, essa avaliação continua assistida. Isso não encerra todas as dívidas de visibilidade, cobertura ou Conditions do motor anterior.

## Inspiração após o d20

Ataques mágicos **de uma ocorrência no turno normal** persistem um checkpoint privado no SpellCast, após pagar os custos e antes de publicar acerto/erro ou causar dano. O dono escolhe usar ou continuar; o Mestre pode cancelar sem devolver custos. A decisão mantém o combate pausado, conforme escolha anterior do responsável. O dado de Inspiração é rolado exclusivamente no servidor.

A retomada chama o mesmo resolvedor de ataque/dano, sem passar de novo pelo consumo de Ação/espaço/componentes. Preserva d20, vantagem/desvantagem, modificadores já rolados, CA, cobertura e dados de dano escalonados. Uma mudança de fonte, alvo, turno, combate ou definição faz recusar a continuação, mantendo a opção de cancelamento pelo Mestre. O hash do alvo é conservador.

O consumo comum de Inspiração, dano, consequências, registro do desfecho e recibo entram na mesma transação. Versões e operationId protegem a concorrência; retry não repete dado nem dano. Expiração permite continuar sem usar o dado. 1 natural e crítico automático seguem direto. O encerramento do combate cancela a continuação. O checkpoint não sai no DTO; criaturas/NPCs não expõem CA/PV nos resultados ou retries. O card existente foi reutilizado e seu rótulo identifica uma decisão de ataque.

Ataques mágicos múltiplos e conjurações de Reação não recebem essa janela nesta entrega. Não há magia real de múltiplos ataques habilitada por este lote. Ataques de oportunidade/preparados, consumo por NPC, concentração, morte e testes livres permanecem frentes próprias.

## Validação e limites

- 67 verificações novas em serviço/HTTP/PostgreSQL: três truques, custo, replay, exaustão de Ação, escalonamento, crítico, 1 natural, salvaguardas/barreira, alvo duplicado, alcance e distância autoritativos, opções privadas do jogador, decisão exclusiva do dono, dado forjado, versões, concorrência, expiração, cancelamento, privacidade, término e rollback.
- Uma falha de PV é injetada somente no ID da fixture, no schema descartável; comprova reversão conjunta do consumo/dano sem perder o d20 comprometido. O erro esperado aparece no log do servidor próprio.
- 237 regressões selecionadas: armas/Inspiração (54), dano/áreas (37), saves de efeito (35), testes solicitados (32), concessão (55) e Surto (24).
- Chromium com componente real e API simulada: payload, clique duplo, recusa, observador, cancelamento pelo Mestre e celular; capturas conferidas. Não constitui uma sessão manual de campanha nem um smoke WebSocket.
- Typecheck/build frontend e backend em `/root/validacao-sopro`, composição operacional de validação e 1.273 hashes. Sem incorporar overlays de geografia ou WIPs ao commit. Suíte ampla: 604 aprovadas, duas falhas anteriores CB138/SC14. Avisos anteriores de chunks/importação dinâmica continuam registrados.
- Cluster PostgreSQL exclusivo na porta 55439, schema `smoke_cure_wounds`, servidor próprio na 3309. Fixtures próprias e cleanup seletivo, com contagens vazias antes/depois. Nenhum teste usa a campanha como fixture.

Sem schema, migration, geração Prisma, deploy ou restart de produção. Artefatos ativos preservados. Rollback futuro deve concluir/cancelar continuações ou preservar handlers compatíveis; não apagar preferências, recibos ou restaurar indiscriminadamente o banco. A consulta JSON das pendências e o custo adicional da avaliação de proximidade não foram perfilados em combates extensos. Aceite manual e publicação permanecem separados de commit/push.
