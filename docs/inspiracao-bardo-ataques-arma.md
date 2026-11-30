# Inspiração de Bardo — ataques de arma

Entrega de 30/11/2026, sobre `5a0dc5d`. Referência: [Bardo — Regras Básicas 2014](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/classes).

## Decisão de comportamento

O responsável escolheu aguardar a decisão de Inspiração antes de continuar o combate. Esta entrega integra ataques de arma de personagens no turno normal, inclusive a continuação por Ataque Extra. Ação/ataque e munição são comprometidos antes do d20, como no executor anterior. Havendo Inspiração, o servidor persiste a rolagem e aguarda a escolha do dono; ainda não publica veredito nem aplica dano.

O registro mostra o d20 e total provisórios, com **Usar Inspiração dN** ou **Continuar sem usar**. A consulta reconstruída após recarga/reconexão vem do servidor. Observadores veem que o combate aguarda; o Mestre pode cancelar o ataque. Os detalhes do resultado concluído mostram o dado de Inspiração enviado pelo servidor.

Enquanto a decisão está aberta, a API pausa escritas mecânicas relevantes: ataques, avanço de turno, movimento, magias, recursos e alterações de ficha/equipamento/cadastros. Leitura, navegação, música, apresentação e Fichário permanecem disponíveis. A proteção também entra nas operações transacionais de combate, cena e economia de conjuração. Um retry do ataque original continua permitido e confere o fingerprint, sem rolar novamente.

Cancelar pelo Mestre não devolve Ação, ataque ou munição já gastos e não consome a Inspiração. Encerrar o combate cancela a continuação e seus retries passam a devolver o estado encerrado. Uma Inspiração expirada pode ser recusada para concluir o ataque sem o dado.

## Motor e persistência

Reutiliza `resolveAttack`, o resolvedor compartilhado de d20/CA e o consumo comum de Inspiração. A continuação é interna, nunca recebida no corpo HTTP. Ela preserva dados de vantagem, bônus, dados de efeitos já rolados, arma, munição, CA e limiar de crítico. Retomar não cobra outro ataque/Ação nem outra munição. Dano, defesas, Ataque Furtivo, morte, concentração e hostilidade continuam no pipeline existente.

Resultados automáticos que não podem se beneficiar do dado — 1 natural e crítico garantido pelo resolvedor — seguem diretamente, sem gastar Inspiração. A detecção consulta o mesmo resolvedor de acerto; não há uma segunda regra de crítico. Um ataque público iniciado pelo Mestre pode ser retomado pelo dono, preservando a cobertura já adjudicada pelo servidor.

O checkpoint fica no recibo original de CombatOperation, em envelope privado validado por Zod. A decisão tem operação própria, fingerprint e versões de combate/ficha. Fonte, turno, versão da pausa e hash do registro do alvo são conferidos. Mudanças que cheguem em voo ou por administração externa fazem a continuação recusar; o Mestre pode cancelar. O hash é conservador e também pode recusar alterações administrativas sem impacto numérico.

Consumo, dano, consequências, recibo da decisão e substituição do checkpoint original entram na mesma transação. Retry do ataque original devolve a conclusão; retry da decisão não repete dado ou dano. O `eventId` continua sendo a operação original do ataque. A resposta inicial tem `result: null` e `inspirationPending`; o evento de ataque concluído só sai após a decisão.

O checkpoint, CA/PV privados e identificador da instância de Inspiração não são enviados ao cliente. Resultados e retries preservam a privacidade de criaturas/NPCs. Alvo oculto não cria escolha pública: ataques privados do Mestre continuam assistidos, e um jogador não pode acessar criatura oculta usando seu ID.

## Validação

- 54 verificações de serviço/HTTP/PostgreSQL com fixtures próprias. O d20 é determinístico por opção interna do serviço; o HTTP de produção não aceita esse RNG nem resultados do cliente.
- Cobertura: custo inicial, munição única, Ataque Extra pendente, vantagem, 1/20 natural, Campeão, decisão exclusiva do dono, bloqueios de pausa, versões, reconexão, expiração, cancelamento, término, concorrência, privacidade e replay.
- Falha controlada na escrita de PV comprova rollback conjunto do consumo e dano, mantendo o d20/custos iniciais. Trigger restrito ao ID da fixture, criado/removido somente no schema descartável; o erro esperado aparece no log desse servidor de teste.
- Regressões: dano/áreas (37), salvaguardas de efeito (35), testes solicitados (32), concessão (55) e Surto de Ação (24).
- Chromium com componentes reais e API simulada: decisão, payload, clique duplo, observador, cancelamento pelo Mestre, celular e valor de Inspiração nos detalhes do resultado; capturas conferidas.
- Typechecks e builds frontend/backend exclusivamente no espelho `/root/validacao-sopro`. A composição operacional de geografia opcional continua restrita à validação. Permanecem os avisos anteriores de tamanho de chunks/importação dinâmica.
- Suíte ampla: 604 verificações aprovadas e as duas falhas anteriores CB138/SC14. Os checks de pipeline genérico e resolvedor compartilhado passaram sem alteração dos testes estruturais.
- 29 WIPs e 977 artefatos protegidos conferidos por hashes/diff; nenhum WIP incluído nesta entrega.

Cluster/schema descartáveis na porta 55439 e servidor próprio na 3309. Nenhum dado real usado como fixture. Sem migrations, schema novo, geração Prisma, publicação ou restart de produção. A consulta da pausa usa recibos JSON existentes; desempenho com histórico extenso não foi medido.

## Limites e continuidade

Ataques mágicos, ataques de oportunidade, preparados, lendários e de NPCs ainda não recebem esta janela. Concentração, morte, testes livres e consumo fora de combate continuam pendentes. Isso não conclui toda a Inspiração nem o motor de combate.

Uma publicação futura precisa combinar backend/frontend compatíveis. Antes de rollback, preservar o handler/guarda ou concluir/cancelar as decisões abertas; o backend anterior não reconhece esse resultado provisório. Não apagar recibos nem restaurar o banco indiscriminadamente. Roadmaps Git e Drive atualizados; commit/push não constituem publicação.
