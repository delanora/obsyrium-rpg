# Roadmap de desenvolvimento — Obsyrium RPG

> **Guia de contexto para agentes que trabalham no repositório `delanora/rpg`.**
> Estado consolidado em **10/11/2026**, com base no código da `main` e na aba **Roadmap** do documento *Codex do Aventureiro*.
> Este arquivo resume **o que existe, o que está parcial e o que vem depois**. Não substitui a inspeção do código.

## 1. Leitura obrigatória e fontes de verdade

1. **`AGENTS.md`** — arquitetura, convenções, comandos e cuidados de implementação.
2. **Este `roadmap.md`** — orientação sintética de histórico, status e prioridades.
3. **GitHub `main`** — verdade sobre o que foi realmente implementado; confirme `HEAD` e `origin/main` no início de cada tarefa.
4. **[Codex do Aventureiro — aba Roadmap](https://docs.google.com/document/d/1eaAVzlqM3YPcCnI74AN95io8HRiku94f3LrPL8HIgCI/edit)** — planejamento compartilhado, atualizado com as entregas aceitas; pode evoluir antes deste arquivo.
5. **`README.md`, `prisma/schema.prisma` e `docs/`** — contratos funcionais, persistência e auditorias específicas.
6. **PHB D&D 5e 2014** — referência mecânica principal. **O Mestre tem a decisão final na mesa.**

**Legenda:** ✅ concluída/validada no escopo descrito; 🟡 parcial, fundação ou hardening; ⬜ planejada; **P0** bloqueia jogabilidade/integridade. Uma fundação ✅ não significa que todo o domínio PHB esteja executável.

**Atualização deste documento:** ao finalizar uma fase, conferir o commit remoto e os testes, atualizar **somente as linhas afetadas** aqui e no Roadmap compartilhado, sem apagar trabalho de outros agentes. Não transformar uma ideia em ✅ apenas porque há código.

### Bardo — continuidade de 05/12/2026

**Publicação em 05/12/2026:** os quinze blocos até `1985f64` foram ativados com
backup validado e restart autorizado de grimorio.service. 780 verificações
isoladas, builds e Chromium aprovados; 465 artefatos conferidos, health/logs
saudáveis, banco e 29 WIPs preservados. Sem migrations/geração Prisma.
Os registros “sem publicação” abaixo descrevem o momento de cada implementação.
Classe ainda parcial; aceite manual pendente. Ver `docs/bardo-publicacao.md`.

Nono bloco nos fontes, sem publicação: Perícia Inigualável em testes públicos,
exploração e iniciativa provisória; Inspiração de Combate no dano de arma e CA,
incluindo ataques mágicos únicos; Magia de Batalha na Hotbar/Arte do Bardo;
Palavras no dano compartilhado público de magias e habilidades de área. Mantidas
as ordens de decisão e escolhas de parcela aprovadas. 56 verificações novas,
744 regressões, Chromium com API simulada e builds/typechecks isolados aprovados.
Rituais, beneficiários NPCs e demais contextos especiais permanecem em conclusão;
não declarar a classe inteira pronta. Ver `docs/bardo-phb2014.md`.

Conjuração Ritual do Bardo: anúncio, Concentração, componentes e conclusão pelo
Mestre implementados nos fontes; em combate exige Ação por turno e interrompe
quando ela falta. Efeitos finais continuam explicitamente assistidos. Corrigidos
metadados materiais de oito rituais, com 24 verificações novas e Chromium.
Sem publicação; NPCs e contextos especiais continuam em conclusão.

Ataques especiais do Bardo: janelas de Palavras e Bravura integradas a preparado,
Ataques Múltiplos, lendário, oportunidade e Retaliação, conservando custos e o
movimento pausado até concluir as decisões. 19 verificações novas e 376 regressões
aprovadas; typecheck/build backend isolado. Sem publicação. NPCs, raios múltiplos
e adjudicações privadas/externas continuam pendentes de fechamento.

Teste reservado do Mestre: autorização explícita para oferecer Palavras, convite
sem d20/total/CD, resultado e replay privados, custos no servidor. Sem convite
para origem oculta; salvaguardas não entram. 11 verificações novas e 227 regressões,
Chromium e builds/typechecks isolados aprovados. Sem publicação. Beneficiários
NPCs e múltiplos ataques mágicos continuam em conclusão.

**Bardo — próximo fechamento nos fontes:** continuação por ocorrência em ataques
mágicos, preservando prefixo, alvos repetidos, decisões e replay; cards identificam
o raio pendente. 27 verificações novas, 203 regressões e Chromium aprovados;
typecheck/build backend isolados. Ainda não publicado. Não adiciona magias reais
ao catálogo executável; fontes NPC/exploração continuam pendentes. Registro no
Drive pendente por indisponibilidade da conexão. Ver `docs/bardo-phb2014.md`.

**Bardo — fontes mágicas NPC nos fontes:** Inspiração, Palavras e defesa da
Bravura integradas ao conjurador por instância, com mesmo d20/custos, hash do
statblock e proteção de origem oculta. 28 verificações novas, 206 regressões,
typecheck/build backend isolados e Chromium aprovados. Ainda não publicado;
exploração e rolagens livres permanecem em conclusão. Drive pendente.

## 2. Estado atual em poucas linhas

- **Núcleo jogável:** ficha, inventário, recursos/descansos, iniciativa, Action Economy, ataques, movimento, grid, cobertura parcial, condições, concentração, morte e realtime já têm fundações operacionais.
- **UI de combate:** workspace com grid central, iniciativa, Registro e Testes em blocos separados e **dock do jogador com Hotbar personalizável 2 × 24 (48 slots)**; fluxo de pré-iniciativa, espera, targeting em tokens e Death Saves consolidado.
- **6.6M.9–9.2:** Golden Path de sessão jogável e consistência de deslocamento foram marcados como ✅ no Roadmap compartilhado; há teste integrado `src/scripts/smoke-combat-playable.ts`.
- **Trabalho recente:** paredes com bloqueios independentes de movimento e ataques/magias; caminho livre validado nos casos claros, além do editor, ping e menus dos tokens.
- **Áreas de criaturas:** cadastro e execução com salvaguardas no Registro e dano compartilhado implementados, testados e publicados. A elevação vem do grid: mesmo nível entra, outro nível só por exceção do Mestre. Paredes que bloqueiam ataques barram a área. Recarga em 1d6 publicada. Prévia com cor do dano e compartilhamento aos jogadores implementada, testada e publicada. Ataques Múltiplos implementados, testados e publicados. Próximo: validar sopro e composição na mesa.
- **Não concluir que “PHB completo” está pronto:** existem lacunas de magias especiais, características, reações avançadas, passagem do tempo fora de combate e ferramentas do Mestre.

## 3. Regras de arquitetura que nenhuma etapa deve violar

- **Servidor é a autoridade mecânica.** O cliente pode apresentar preview, animações e intenções; não arbitra dano, salvaguarda, custo, economia, alvos, recursos ou movimento válido.
- **Reutilizar os motores:** Action Economy, Movement Engine, Spell Engine, Effect Engine, Reaction Foundation, Damage/Healing, Concentration, Resolution Cards, realtime, controle de versão e idempotência. Hotbar, Tomo e HUD são superfícies, não engines.
- **Não misturar silenciosamente** D&D 2024, regras opcionais do DMG, house rules ou convenções de outro VTT. Quando o PHB 2014 não determinar uma decisão de interface/VTT, documentar regra, lacuna, opções e **adjudicação do Obsyrium**.
- **Geometria espacial:** quadrados; diagonal custa o mesmo que ortogonal; sem distância Euclidiana; distância entre footprints; Tiny 2,5 ft, Small/Medium 5 ft, Large 10 ft, Huge 15 ft, Gargantuan 20 ft; `baseSize` ≠ `effectiveSize`.
- **Direct Drag:** origem autoritativa → ponteiro/ghost visual → destino mecânico snapado → caminho derivado → preview → commit. Pan/zoom da câmera não gastam Movimento.
- **Unidades:** padrão arquitetural desejado: **FEET nos cálculos espaciais/mecânicos, METERS na UI** (5 ft = 1,5 m; 30 ft = 9 m). **Atenção ao legado:** `Character.speed`, `Creature.speed` e parte da `TurnEconomy` ainda possuem contratos persistidos em **metros**. Não reinterpretar valores históricos (`9` não vira `9 ft`) nem fazer migração parcial; converter explicitamente na fronteira correta. Ver `docs/auditoria-unidades-movimento-6.6M.9.1.md`.
- **Combate e Scene:** publicar DTO completo e coerente por HTTP e Socket.io; nunca remover a Scene do evento e cair implicitamente em `assisted`. Fluxos de morte e outros produtores devem consumir o carregador canônico.

## 4. Visão geral das fases

| Fase | Estado | Entrega / escopo restante |
|---|---|---|
| **0 — Fundação técnica** | ✅ | Aplicação, autenticação, banco, API, realtime e base de testes. |
| **1 — Fundação das regras** | ✅ | Cálculos essenciais de D&D 5e 2014. |
| **2 — Personagem, classes e antecedentes** | ✅ estrutural | Ficha, criação e progressão; ampliar características executáveis na Fase 6/10. |
| **3 — Inventário, equipamentos e economia** | 🟡 quase fechada | Itens, moedas, armas e recursos; completar integrações restantes. |
| **4 — Catálogos / compêndio operacional** | 🟡 | Conteúdo consultável; ampliar cadastros, busca e vínculo com execuções. |
| **5 — Recursos, descansos e lifecycle** | ✅ escopo atual | Descanso Curto/Longo, recursos por classe/raça e Camp Supplies. |
| **6 — Motor de combate e regras** | 🟡 muito avançada | Núcleo jogável integrado; ampliar regras especiais, conteúdo e geometria. |
| **7 — Reações e combate avançado** | 🟡 fundação | Opportunity Attacks existentes; faltam reações/fluxos especiais. |
| **8 — Compêndio e ferramentas do Mestre** | 🟡 | Gestão de criaturas, itens, localidades e conteúdo operacional; ampliar. |
| **8.5 — Arquivo do Mestre** | 🟡 8.5.3 publicada / aceite pendente | Fundação da Expansão Orgânica concluída no escopo funcional; 8.5.2.4 aceita em 25/11/2026 (20/20), incluindo margem 1120 e composição vigente. Dívidas de desempenho/escala preservadas. Hardening operacional de build em validação; 8.5.3 publicada controladamente com migration e composição seletiva; aceite manual pendente. Ver `docs/arquivo-mestre.md`, `docs/build-seguro.md` e `docs/fichario-agrupamentos-filtros.md`. |
| **9 — Compatibilidade / conteúdo complementar** | ⬜ | Importação, exportação, compatibilidade e ferramentas administrativas. |
| **10 — Segurança, produção e escala** | 🟡 fundação | Backups, autorização, recuperação, observabilidade e deploy. |
| **11 — UX, acessibilidade e acabamento** | 🟡 | Responsividade, feedback, navegação, gestos e polimento. |

### Fases anteriores ao combate — referência rápida

| Marco | Estado | O que o agente deve saber |
|---|---|---|
| **0–2** | ✅ | Base técnica, regras e ficha estrutural existem. Não criar sistemas paralelos de usuário, ficha ou progressão. |
| **3** | 🟡 | Inventário/equipamento e moedas são persistidos e alimentam ataques e recursos. Expandir a partir dos DTOs existentes. |
| **4** | 🟡 | Há catálogo/compêndio; “constar do catálogo” não significa ter handler executável. |
| **5.1–5.2** | ✅ | Descansos Curto e Longo e recursos no escopo atual; sessões, operações, permissões e idempotência já existem. |
| **5 — Camp Supplies** | ✅ fundação | Recurso de Acampamento é categoria real; valor por unidade; contribuição individual de 10 pontos por personagem no Long Rest, com aprovação coletiva. |
| **5 — culinária** | ⬜ expansão | Receitas cadastráveis (ingredientes, rendimento, pontos de suprimento); preparo simples/complexo; Cook's Utensils pertinentes; sem buffs automáticos iniciais. |

## 5. Fase 6 — Histórico de implementação

### 5.1 Economia, condições, morte e efeitos

| Etapa | Estado | Descrição breve |
|---|---|---|
| **6.1 — Action Economy** | ✅ | Ação, Ação Bônus, Reação, Movimento, Disparada, Esquiva, Preparar, Extra Attack e economia autoritativa. |
| **6.2 — Condições e Exaustão** | ✅ | Modificadores de ataques, testes, salvaguardas, CA e deslocamento conforme os estados mecânicos. |
| **6.3 — Zero PV / Death Lifecycle** | ✅ | Inconsciente, Death Saves, estabilização, cura, morte e decisões do Mestre. |
| **6.3.5 — Reaction Foundation** | ✅ | Gestão do recurso de Reação e oportunidades; expandir reações especiais na Fase 7. |
| **6.3.6 — Barra de ações** | ✅ fundação | Superfície evoluiu para a dock/Hotbar moderna; não manter duas economias. |
| **6.4 — Concentração** | ✅ | Estado, salvaguardas após dano, término e efeitos dependentes. |
| **6.5 — Effect Engine** | 🟡 fundação entregue | Efeitos, fontes, condições e modificadores; aumentar cobertura de magias/itens/habilidades. |

### 5.2 Conjuração e resolução

| Etapa | Estado | Descrição breve |
|---|---|---|
| **6.6 — Spell Engine** | 🟡 avançada | Conjuração, custos, alvos, execução e integração com combate. |
| **6.6A–H — Fundamentos** | ✅ | Perfil/repertório, espaços, casting time, targeting, componentes e duração. |
| **6.6I — Resolution Cards** | ✅ | Apresentação e resolução de rolagens, dano, cura e salvaguardas. |
| **6.6J.0 — Testes isolados** | ✅ | Padrões de fixtures e verificações sem tocar na campanha. |
| **6.6J.1 — Salvaguarda e dano** | ✅ | Dano completo, parcial ou anulado, incluindo defesas. |
| **6.6J.2 — Múltiplos alvos** | ✅ | Saves e resultados separados por alvo na mesma conjuração. |
| **6.6J.3 — Áreas** | ✅ fundação | Seleção de área com assistência/confirmação quando o motor ainda não cobre geometria integral. |
| **6.6J.4 — Múltiplos ataques/raios** | ✅ | Magias com várias rolagens de ataque. |
| **6.6J.5 — Cobertura** | ✅ casos claros | Grau definido no obstáculo, aplicado pelo servidor a ataques e salvaguardas de Destreza; cantos e frestas seguem assistidos. |
| **6.6K — Resultados especiais** | ⬜ | Encadear dano, cura, condições, PV temporários e resultados incomuns. |

### 5.3 Regras espaciais, grid e cenas

| Etapa | Estado | Descrição breve |
|---|---|---|
| **6.6L — Spatial Rules** | 🟡 avançada | Distância, reach, footprints, tamanhos, movimento, obstáculos e Opportunity Attacks. |
| **6.6L.4.1 — Paredes/obstáculos** | ✅ fundação | Barreira de cena e bloqueio de movimento, inclusive diagonal e tokens grandes. |
| **6.6L.4.1.1 — Cenas por localidade** | ✅ | Scene e mapa vinculados à localidade e ao combate. |
| **6.6M.3.1.4.3 — Movimento integrado** | ✅ | Direct Drag, preview/commit, custos e feedback entre clientes. |
| **6.6M.3.1.4.3.1 — Registro de movimento** | ✅ | Distância, custo e restante mostrados em metros no log. |
| **6.6M.3.1.4.4 — Tamanhos** | ✅ | Base/effective size e ocupação dos tokens. |
| **6.6M.4.1–4.1.4 — Editor e alinhamento** | ✅ | Cenas, imagem, grid SVG, preview, snapping, geometria e arraste consistente. |
| **6.6M.4.2 — Editor de paredes** | ✅ | Traçados com múltiplos cantos, desfazer, persistência e barreiras de movimento. |
| **6.6M — Ping no grid** | ✅ | Alt+clique sincronizado, bandeira temática e etiqueta arredondada com nome do personagem ou Mestre; sem consumir economia. |

### 5.4 Interface, Hotbar e estabilidade

| Etapa | Estado | Descrição breve |
|---|---|---|
| **6.6M.5–5.2 — Workspace** | ✅ | Combate em aba própria, grid central, iniciativa/log e menus do Mestre no token, com economia visível fora do turno e recuperação automática de movimento. Registro e Testes separados, com altura reservada e rolagens independentes; morte, salvaguardas e concentração ficam somente em Testes, sem aviso sobre o grid. Jogador recebe só os próprios testes; Mestre recebe todos. Solicitação pelo token com perícias, atributos, salvaguardas e CD, rolagem na bandeja e cancelamento: implementada, testada e publicada. |
| **6.6M.6–6.1.5.1 — Dock do jogador** | ✅ | Retrato, recursos, Hotbar, deslocamento, câmera e utilitários. |
| **6.6M.6.2–6.2.2 — Estados/filtros** | ✅ | Filtros Ação/Bônus/Reação, espera, tooltip, seleção/desseleção de atalhos. |
| **6.6M.6.3–6.3.1 — Hotbar 48 slots** | ✅ | Grade 2×24, edição, troca/remoção, salvamento e persistência por personagem. |
| **6.6M.6.4 — Targeting por token** | ✅ | Escolha de alvo no grid, modo de rolagem e execução pelo fluxo autoritativo existente. |
| **Habilidades do bestiário** | ✅ fundação | Cadastro de ações, bônus, reações assistidas e passivas; usos por cópia e execução na economia existente. Nome e descrição do uso no registro público; saldos privados. Áreas com salvaguarda e dano publicadas. Recarga em 1d6 implementada, testada e publicada. Ataques Múltiplos com quantidades por ataque, uma Ação e alvos por golpe implementados, testados e publicados. Ações Lendárias implementadas, testadas e publicadas: pausa entre turnos, saldo por cópia, ataques automáticos e efeitos assistidos. Ampliação genérica testada e publicada: salvaguardas com dano e/ou condições, seleção de alvos e áreas lendárias; duração e exceções assistidas. Marcações do terreno ocultas por padrão, com alternância exclusiva do Mestre no radial. Bônus fixo no dano de área testado e publicado. Composição com habilidades especiais testada e publicada. Cadastro unificado em Ações, com categoria Ações Lendárias exibida pelo custo e seleção conjunta das ações. |
| **Bestiário e tokens** | ✅ | Cadastro em etapas com rolagem interna, campos sem cortes e atributos em bandeirinhas; ataques por cards e galeria com imagens por cópia e números só nas criaturas repetidas. Olho clicável para ocultar/revelar. Ocultação no grid/iniciativa e sinal de inconsciência; mortos e incapazes não geram oportunidade. |
| **Preparação e encontros salvos** | ✅ | Aba Combate com encontros salvos, criação e início no cabeçalho. Wizard ampliado com zoom no mapa, jogadores e NPCs únicos por botão; batalha em aba temporária Combate em andamento. Reforços incluem jogadores, aguardam iniciativa no topo e permitem antecipação explícita do Mestre. |
| **Participantes durante o combate** | ✅ | Incluir criaturas/NPCs pelo grid e remover pelo token, preservando cadastros e turno. Iniciativa do jogador com rolagem interna. |
| **6.6M.7 — Pré-iniciativa** | ✅ | Mesma dock, CTA de iniciativa sobre Hotbar indisponível e transição para espera/turno. |
| **6.6M.8–8.3 — Death UI/realtime** | ✅ | Hooks React, dock no estado de morte, Scene preservada, contadores sem F5 e End Turn correto. Dado tem arremesso, saltos e pouso suave dentro do círculo da bandeja, com animação própria de morte para autor e espectador. Giro acompanha os saltos até o pouso. Antes de rolar, exibe a face de oração na vertical, sem selo D20. Frases conforme contadores e resultado, com adorno acima do círculo, implementadas, testadas e publicadas. Título ilustrado compacto e centralizado abaixo da bandeja, antes de rolar, sem divisórias e com dourado harmonizado. |
| **6.6M.9 — Golden Path** | ✅ | Smoke de sessão contínua Mestre + jogadores, combate, ataque, movimento, morte, realtime e encerramento. |
| **6.6M.9.1 — Contrato de unidades** | ✅ | Fixture e testes alinhados ao contrato histórico; velocidades fracionárias como 7,5 m. |
| **6.6M.9.2 — Consistência do saldo** | ✅ | Unifica consumo/reconciliação entre grid, Ação Mover, Disparada e Levantar, incluindo bônus e Exaustão. |

**Cuidado com o Golden Path:** `src/scripts/smoke-combat-playable.ts` usa schema descartável. Não interpretar velocidade histórica `speed=9` como `9 ft`; não alterar as asserções para esconder falhas mecânicas. A 6.6M.9.2 é integração validada no escopo, **não** uma conversão global de toda a persistência para pés.

## 6. Próximas etapas e prioridades

A **sequência abaixo é direcional**, não autorização para antecipar fases. Escolha **uma única microfase** por implementação, verificando antes os contratos reais no GitHub e atualizando o Roadmap compartilhado.

### Prioridade atual — Retomar o motor jogável (27/11/2026)

**Execução por classe — Bárbaro PHB 2014 (02/12/2026):** implementação de níveis
1–20, Berserker e Guerreiro Totêmico, validada em ambiente isolado e integrada em commit próprio.
Inclui ações/recursos na ficha e Hotbar, Fúria e Frenesi, surpresa/Instinto Selvagem,
Fúria Implacável, Presença Intimidante, Retaliação, escolhas totêmicas independentes,
rituais assistidos e fogo periférico no token/avatar. Servidor conserva custos,
versão, idempotência e resolvedores existentes. Decisões sensoriais/tempo de
exploração, voo/pouso e exceções narrativas continuam com o Mestre.
Publicado com autorização em 02/12/2026 no SHA `f220c7f`, sem migration/geração
Prisma; restart somente de `grimorio.service`. 324 verificações isoladas, Chromium,
integridade HTTP, health e preservação de banco/WIPs aprovados; aceite manual
pendente. Relatório: `docs/publicacao-barbaro-20261202.md`. Escopo e limites em
`docs/barbaro-phb2014.md`. Próxima classe autorizada: Bardo (Conhecimento e Bravura).
Segredos Mágicos permitirá todo o catálogo PHB 2014, com indicação explícita das
magias que ainda exigem resolução assistida pelo Mestre.

**Bardo — em implementação (02/12/2026):** primeiro bloco com Especialização,
iniciativa canônica e Inspiração Superior (`d6830af`). Segundo bloco acrescenta
Canção de Descanso individual/coletiva com apresentação indicada e ouvintes
confirmados pelo Mestre, Contra-encanto nos saves tipados de encanto/medo e
concessão assistida de Inspiração na exploração. 55 verificações novas, 234 de
regressão de Bardo/Bárbaro, Chromium com API simulada, typechecks e build isolado
aprovados; duas falhas anteriores na suíte ampla de UI permanecem registradas.
Terceiro bloco: Segredos Mágicos no Level Up (Conhecimento 6; Bardo 10/14/18),
catálogo completo com suporte indicado, limites e fonte Bardo. 38 verificações
novas, 289 regressões, Chromium e build isolado aprovados. Bardo ainda não
publicado. Reações dos Colégios, NPCs e demais checkpoints seguem pendentes.
Quarto bloco (04/12): Palavras de Interrupção em ataques comuns, com Inspiração
primeiro, fila de Reações e continuação sem novo d20/custo de ataque. 43 verificações
novas, 293 regressões, Chromium e build isolado aprovados. Testes de habilidade,
ataques mágicos, redução de dano e casos especiais dessa reação seguem pendentes.
Quinto bloco (04/12): Palavras de Interrupção em testes públicos de atributo/perícia
solicitados em combate, após a Inspiração e antes do veredito. 42 verificações
novas, 391 regressões, Chromium e build isolado aprovados. Salvaguardas e rolagens
privadas preservadas; ataques mágicos, redução de dano e exploração ainda pendentes.
Sexto bloco (04/12): Palavras de Interrupção em ataques mágicos únicos de personagens
no resolvedor automático, após Inspiração; prova com Raio de Fogo. 52 verificações
novas, 500 regressões, Chromium e build isolado aprovados. Mesmo d20/custos, fila,
rollback e recibos finais; múltiplos raios, conjuradores criaturas, Reações,
redução de dano e exploração permanecem pendentes.
Sétimo bloco (04/12): Palavras no dano rolado de ataques comuns, incluindo criaturas
públicas. Bardo escolhe a parcela antes das resistências (adjudicação aprovada),
sem transferir sobra; dados e custos preservados. 43 verificações novas, 552
regressões, Chromium e build isolado aprovados. Dano mágico, áreas, reações e
outros contextos continuam pendentes.
Oitavo bloco (05/12): Palavras no dano de ataques mágicos únicos, com prova em
Raio de Fogo; dados congelados, parcela escolhida antes das resistências,
continuação e recibos finais. 45 verificações novas, 595 regressões, Chromium e
build isolado aprovados. Dano por salvaguarda, áreas, dano compartilhado e demais
contextos especiais permanecem pendentes.
Bardo continua sem publicação. Escopo e limites em `docs/bardo-phb2014.md`.

**Publicação em 01/12/2026:** conjunto do motor até o SHA funcional
`4ee59088927a7e53f9459ada692fdf56045a2d61` ativado com autorização, incluindo
magias, recursos e Hotbar descritos abaixo. Frontend/backend publicados em
composição operacional preservada, sem migration ou geração Prisma. Reinício
somente de `grimorio.service`, health e integridade aprovados; 620 verificações
isoladas e Chromium. Aceite manual pendente. Relatório, backup e rollback em
`docs/publicacao-motor-magias-20261201.md`. As notas de “sem publicação” abaixo
preservam o histórico das entregas antes desta ativação.

Por decisão do responsável, novas expansões do Fichário ficam adiadas; manutenção,
regressões e segurança continuam cabíveis. Priorizar magias e recursos de classe
e raça dentro e fora de combate, reaproveitando os motores autoritativos.
A primeira triagem está em `docs/retomada-motor-jogavel.md`: a base anterior tinha
quatro magias reais no registro central; recurso/contador não equivale a efeito
executado. Curar Ferimentos e alcance de Toque implementados sobre o resolvedor de cura
existente, com 24 verificações de contrato, 12 HTTP/PostgreSQL, 32 regressões de
Palavra Curativa e build backend isolado aprovado na composição operacional.
Commit funcional `fee1dd53b41bf3e475813086002c71b7bc3704c5`, enviado e confirmado
em main/origin/main. Ainda não publicados; ver `docs/curar-ferimentos-motor.md`.
Registro sincronizado com a aba Roadmap do Codex do Aventureiro em 27/11/2026.
Retomar o Fôlego implementado e enviado à main (`acb8dcc`): cura, uso e Ação Bônus atômicos, acesso
pela ficha, 20 verificações HTTP/PostgreSQL isoladas e Chromium desktop/celular.
Build frontend/backend isolado aprovado; push e sincronização remota confirmados.
Sem deploy/restart; aguarda publicação autorizada. Ver `docs/retomar-folego-motor.md`.
Arma de Sopro implementada e enviada à main (`5b7fee9`): área no grid, CD, salvaguardas, dano e uso
racial autoritativos; 85 casos puros, 24 verificações HTTP/PostgreSQL, 28 regressões
de áreas e Chromium com API simulada aprovados. Fora de combate permanece assistida.
Push e SHA remoto confirmados; aguarda publicação autorizada. Ver `docs/arma-sopro-motor.md`.
Surto de Ação implementado e validado: gasto e Ação extra atômicos, uma vez por
turno, saldo derivado do nível de Guerreiro e botão na ficha. Passaram 24 provas
HTTP/PostgreSQL, incluindo duas magias de Ação, e Chromium desktop/celular.
Sem deploy; ver `docs/surto-acao-motor.md`. Inspiração segue como candidata,
com escopo independente.
Recursos na Hotbar: Retomar o Fôlego, Surto e Sopro entram automaticamente sem
layout salvo; com personalização ficam em “Ver todas”/editor, preservando posições
e vazios. Reutilizam executores existentes e a área do grid. 21 contratos, 18
verificações HTTP/PostgreSQL e Chromium com API simulada aprovados. Build isolado;
sem publicação. A suíte ampla mantém duas falhas anteriores reproduzidas na base
(CB138/SC14); ver `docs/recursos-hotbar.md`.
Mãos Consagradas: primeira entrega de cura variável, com reserva, toque e Ação
atômicos, diálogo na ficha e Hotbar. 36 verificações HTTP/PostgreSQL, 24 regressões
de Surto, 22 contratos da Hotbar e Chromium aprovados; build isolado. Fora de combate,
autoalvo; terceiros sem geometria confiável permanecem assistidos. Neutralização de registros integrada na entrega abaixo; condições legadas seguem
assistidas. Cura versionada em `02e9ba4`, com push confirmado; sem publicação.
Ver `docs/maos-consagradas-cura.md`.
Fundação de afecções por origem implementada localmente: registros de doença/veneno,
sintomas vinculados e administração do Mestre, sem reclassificar condições legadas.
19 contratos, 18 verificações HTTP/PostgreSQL, Chromium e build isolado; regressão
de 36 casos da cura de PV aprovada. A base sustenta a neutralização descrita abaixo.
Rollback futuro precisa preservar o normalizador do novo campo. Commit/push autorizados e versionados nesta sequência; sem publicação.
Ver `docs/afeccoes-por-origem.md`.
Neutralização de Mãos Consagradas integrada localmente: seleção por origem, cinco
pontos cada, uma Ação e commit atômico. Mestre publica diagnósticos para terceiros;
privados seguem protegidos. 34 verificações HTTP/PostgreSQL, regressões de cura (36)
e administração (18), 23 contratos e Chromium aprovados. Build isolado; permanecem
os limites de toque e conteúdo legado. Extensão versionada em `2a8eb37`, com push e remoto confirmados; publicação pendente. Ver
`docs/maos-consagradas-neutralizacao.md`.
Inspiração de Bardo: concessão (`07672d9`), testes solicitados (`4f539f0`),
salvaguardas de efeito (`82a132f`) e dano/áreas (`5a0dc5d`) na main, sem publicação.
Ataques de arma do turno normal integrados: d20 persistido, decisão exclusiva do
dono e combate pausado, conforme opção escolhida. Retomada preserva custos,
munição, Ataque Extra e resolvedores; Mestre pode cancelar sem reembolso.
54 verificações novas, regressões 37/35/32/55/24, Chromium e builds isolados
aprovados. Suíte ampla: 604 aprovadas, duas falhas anteriores CB138/SC14.
Lote de truques de dano implementado: Raio de Fogo, Rajada de Veneno e Respingo
Ácido. Escalonamento por nível total; ácido permite dois alvos a até 5 pés,
com dano compartilhado e salvaguardas individuais. Inspiração integrada aos
ataques mágicos de ocorrência única no turno normal, com decisão, pausa e retomada
sem repetir custos. Ataques à distância compartilham a desvantagem por inimigo
adjacente quando a geometria/visão são conhecidas. CA/PV de criaturas preservados.
67 verificações novas, 237 regressões selecionadas, Chromium e builds isolados
aprovados. Sem schema/migration/deploy; ver `docs/truques-dano-primeiro-lote.md`.
Ataques de oportunidade e de arma preparados integrados na sequência: Reação
única, d20 persistido, decisão do dono e retomada canônica de movimento somente
após concluir; queda e fila de reatores preservadas. 34 verificações novas e 304
regressões selecionadas aprovadas; builds isolados, mesmas CB138/SC14 anteriores.
Sem schema/migration/deploy; ver `docs/inspiracao-bardo-reacoes-arma.md`.
Segundo lote de dano em área: Mãos Flamejantes, Raio e Cone de Frio, com
escalonamento pelo espaço, salvaguardas individuais e dano compartilhado.
Cones/linhas pessoais usam a geometria canônica; direção na interface e
adjudicação explícita dos casos desconhecidos pelo Mestre. Instâncias e
privacidade preservadas, retries sem repetir custos. Gesto específico de
Mãos Flamejantes fica sob decisão do Mestre, mantendo a validação somática geral.
92 provas novas, 390 regressões selecionadas e Chromium aprovados; suíte ampla
com as duas falhas anteriores CB138/SC14. Sem publicação ou migration;
ver `docs/magias-area-segundo-lote.md` para limites e evidências.
Consumo em ataques mágicos múltiplos, magias de Reação, NPCs, concentração,
morte e testes livres continua pendente. Rollback
precisa reconhecer as
continuações abertas. Histórico e limites nos relatórios de Inspiração em `docs/`,
com a entrega atual em `docs/inspiracao-bardo-ataques-arma.md`.
Grimório do jogador (preparo, conjuração e páginas animadas) permanece planejado;
detalhar a UI com o responsável quando chegar essa etapa. O grimório visual
não foi iniciado; a nova mecânica ainda aguarda revisão e publicação autorizada.

### Frente anterior — Ataques de oportunidade


| Entrega | Estado | Resumo |
|---|---|---|
| **Gatilho, hotbar e área de ameaça** | ✅ implementada e testada | Relações na preparação e no token, alcances, aura e confirmação de movimento. Pergunta de reação direcionada ao dono; neutros e hostis se ameaçam nos dois sentidos. Aros por relação e ajustes do token disponíveis. |
| **Pendências do personagem assumido** | ✅ implementada e testada | Mestre responde testes de morte, concentração e salvaguardas no contexto do turno. Rolagens públicas, sem cards duplicados nem resolução simultânea repetida. |
| **Hostilidade após ataques** | ✅ implementada e testada | Ataques de arma e ataques mágicos envolvendo NPC neutro abrem decisão privada do Mestre, com seleção dos envolvidos e relação mútua por participante. Fila persistente, inclusive fora da aba de combate. |
| **Duelo entre jogadores** | ✅ implementada e testada | Convite privado com aceite do destinatário, hostilidade somente entre os dois e encerramento por envolvidos ou Mestre. Ataques manuais continuam disponíveis; oportunidades pendentes são encerradas sem gastar Reação. Atalho retrátil compartilhado por Mestre e jogadores. |
| **Conjurador de Guerra** | ✅ implementado e testado | Magia elegível na janela de oportunidade, usando Reação; salvaguardas pausam o movimento. Talento da ficha ou passiva explícita no bestiário, vantagem na concentração e gestos com arma/escudo. Limitado às magias executáveis. |

### Prioridade 1 — Consolidar linha de visão e cobertura espacial

| Frente | Estado | Próxima entrega desejada |
|---|---|---|
| **6.6L — Linha de visão / caminho livre** | ✅ casos claros; 🟡 expansão | Flags independentes, footprints completos e visão no ponto de saída do alcance. Paredes distantes não pedem confirmação; barreiras opacas completas impedem a oportunidade e magias que exigem visão. Cantos, frestas, iluminação e sentidos especiais seguem assistidos ou planejados. |
| **6.6J.5 / 6.6L — Cobertura geométrica** | ✅ casos claros; 🟡 expansão | Mestre define nenhuma, meia, três quartos ou total no obstáculo. Servidor aplica o maior grau interposto, sem somar; movimento e visão independentes. Cantos, frestas e altura seguem assistidos. |
| **6.6J.3 — Áreas no grid** | ✅ cadastro e execução publicados | Cinco formas, seleção no grid, salvaguardas no Registro e dano compartilhado. Usa elevação do token/terreno; outro nível só por exceção do Mestre. Bloqueio de ataques nas paredes respeitado. Recarga em 1d6 publicada. Prévia por tipo de dano e compartilhamento aos jogadores testados e publicados. Ataques Múltiplos implementados, testados e publicados. Próximo: validar as habilidades na mesa. |
| **Elevações e desníveis** | ✅ fundação assistida | Prévias do fundo e do mapa salvo nas configurações; medidas alinhadas em metros. Zoom nítido e novos mapas na resolução original. Editor em tela dedicada, sem rolagem da página, com câmera WASD/zoom, Espaço para salvar e radial animado de ferramentas e ajustes das paredes. Campo fixo de altura por escrita manual em metros, recolhido durante a pintura. Pinceladas acumuladas, Novo traço para paredes, borracha universal e pintura âmbar de terreno difícil com custo no servidor. Pincel por quadrados, altura em metros, plataformas/fossos e altura corporal por token. Travessias dependem do Mestre, com custo adicional e reações preservadas. Áreas usam a elevação do executor, com exceções pontuais do Mestre; altura corporal não é exigida nesse fluxo. |
| **Unidades FEET/METERS — normalização interna** | ⬜ dívida arquitetural | Auditoria e migração/versionamento explícitos para campos legados em metros, especialmente `TurnEconomy`/JSONB de combates ativos; não fazer conversão oportunista. |

### Prioridade 2 — Ampliar conteúdo PHB executável

| Etapa | Estado | Próxima entrega desejada |
|---|---|---|
| **6.7 — Duração e passagem do tempo** | 🟡 núcleo de combate | Ampliar expiração, pausas e passagem de tempo fora de combate. |
| **6.8 — Componentes de magia** | 🟡 quase concluída | Completar casos de voz, gestos, focos, mãos e componentes materiais. |
| **6.9 — Magias especiais** | ⬜ | Handlers específicos quando nenhum padrão do Spell/Effect Engine cobre o PHB. |
| **6.10 — Classes, raças, subclasses e talentos** | 🟡 | Executar características faltantes reaproveitando recursos, efeitos e economia. |
| **6.11 — Catálogo PHB executável** | 🟡 cobertura inicial | Ampliar magias e habilidades realmente executáveis; separar entrada catalogada de handler funcional. |
| **6.12 — Hotbar ampliada / Tomo** | 🟡 fundação de ataques | Ligar magias, características e itens somente quando seus fluxos autoritativos estiverem implementados; Tomo consome Spell Engine. |
| **6.6K — Resultados adicionais** | ⬜ | Novos padrões de resolução combinada (condições, PV temporários e efeitos especiais) sem duplicar motores. |


- **Bardo — continuidade de 05/12/2026:** oportunidade privada de Palavras implementada conforme decisão do Mestre (sem total/CD ao Bardo); Inspiração por instância NPC integrada em ataques com arma, dano/CA da Bravura e testes/salvaguardas solicitados. 31 verificações novas e 213 regressões isoladas aprovadas. Continuidade: salvaguardas de efeitos para NPCs, preservando audiência e resolução canônica; 13 verificações novas (suíte NPC total 44), 157 regressões e Chromium com API simulada aprovados. Defesa de NPC contra ataque mágico único também integrada: mais 6 verificações (suíte NPC total 50) e 32 regressões da Bravura. Typechecks e builds isolados aprovados. Sem publicação/restart; classe ainda em implementação, sobretudo múltiplos ataques mágicos e consumidores restantes de NPC. Detalhes e histórico em `docs/bardo-phb2014.md`.

### Prioridade 3 — Reações e integrações complexas

- **Fase 7 (🟡 fundação):** Opportunity Attacks já existem. Ampliar reações PHB 2014 como *Shield*, *Counterspell*, estilo *Protection* e usos de *Ready*, integrando Reaction Foundation, Concentração e Resolution Cards.
- Testar autorização, janela de decisão, recurso de Reação, simultaneidade, cancelamentos e resultados em servidor/Socket.io.

### Prioridade 4 — Mestre, robustez e UX

- **Fase 8 (🟡):** enriquecer compêndio, buscas, cadastros, reutilização de conteúdo, encontros e controles administrativos.
- **Fase 8.5.1:** fundação validada pelo responsável (13/13 critérios informados) e direção visual aprovada/publicada. **8.5.2.1:** fundação de expansão/recolhimento implementada, publicada com migration aditiva e backend reiniciado; aceite manual informado de 13/13. **8.5.2.2:** distribuição radial temporária, âncoras, afastamento local e geometria compartilhada implementados/testados; publicados e aprovados manualmente (15/15), com fallback limitado em regiões extremamente densas. **8.5.2.2.1–2:** consulta narrativa e preferências relativas implementadas/testadas; publicadas com migration aditiva, Prisma compatível e restart controlado; validação manual informada pelo responsável. **8.5.2.2.3:** fundo espacial contínuo integrado à câmera, implementado/testado e publicado somente no frontend; aceite inicialmente parcial de 12/13, agora aceito por ora pelo responsável. Troca posterior da textura por linho implementada/testada e publicada no frontend. Editor lateral de cards com prévia local implementado/testado e publicado no frontend, aguardando aceite. Moldura externa retirada a pedido do responsável, preservando o restante. **8.5.2.3:** animação publicada e inicialmente aceita (20/20); reaberta para hardening pontual após uso adicional. **8.5.2.3.1:** reserva externa adaptativa e correção de descontinuidades publicadas exclusivamente no frontend após autorização controlada; aceite integral 14/14 informado pelo responsável; histórico de hardening preservado. Ajuste posterior de área envolvente, inicialmente 560 e ampliado a pedido para 1120, publicado e aceito no 20/20 de 25/11/2026. Ver `docs/fichario-reserva-estabilidade.md`. **8.5.2.4:** publicada e aceita integralmente em 25/11/2026 (20/20), incluindo margem 1120, editor, consulta, multinível e fluidez geral. Ver `docs/fichario-multinivel-hardening.md`. A Fase 8.5.2 está concluída no escopo funcional; dívidas de desempenho, escala e cobertura concorrente permanecem abertas. Proteção operacional dos builds implementada/em validação, sem deploy ou restart; ver `docs/build-seguro.md`. A 8.5.3 foi publicada controladamente em 25/11/2026 com agrupamentos/filtros, migration narrativa e composição operacional seletiva; backup restaurável, testes isolados e verificações operacionais aprovados. Aceite manual integral informado em 25/11/2026 (28/28 critérios), concluindo funcionalmente a fase; divergência global Prisma e dívidas anteriores preservadas (ver `docs/fichario-preparacao-publicacao-853.md`). Refinamento posterior da barra em uma linha e ajuda “?” publicado em 25/11/2026 (`76f77b6`), com backend e 47 WIPs preservados; aguarda aceite visual específico, sem reabrir a 8.5.3. **Fase 8.5.4** subdividida em: **8.5.4.1** identidade visual das relações — implementada em `bb1c9b7` e validada em `d4d35e7` (2.357 invariantes espaciais, 802 de filtros, 7 de identidade, 134 verificações instrumentadas em Chromium e comparação de desempenho contra `d7d6fe6`); frontend publicado seletivamente em 26/11/2026 (`index-BEp4RUM0.js`/`index-C0vlXmbn.css`, backup em `backups/fichario-relacoes-8541-20261126T000512Z`), sem restart e com os 48 WIPs preservados; aceite do responsável em 26/11/2026 de **19/20**, não 20/20, com seleção visual confirmada e Consulta Relacional transferida à 8.5.4.3. **8.5.4.2** roteamento inteligente das conexões — implementada e validada (28 verificações puras de roteamento, suíte Chromium de relações, invariantes espaciais e build isolado aprovado), com composição candidata pronta; **8.5.4.2.1** hardening do mesmo roteador — diagnóstico explícito de rota, verificação final do caminho suavizado, orçamento de trabalho, saída antecipada, estratégia simplificada para vínculos extensos e reutilização localizada (28+17 verificações puras, 2.357 invariantes espaciais, 802 de filtros, 143 verificações Chromium, 221 sondas de estabilidade e build isolado), **não publicada**; **8.5.4.2.2** isola o planejamento em Web Worker com descarte de resultados obsoletos, validação dos comandos SVG reais e reutilização certificada (25+28+17 verificações puras, 53 em Chromium com worker real, 2.357 invariantes espaciais, 802 de filtros, 143 de relações e 221 sondas de estabilidade), **não publicada**; ver `docs/fichario-roteamento-relacional.md`. **8.5.4.2.3** conclui o hardening da integração assíncrona (vigia da fila cobrindo pedido que chega após estouro, identidade de worker na aplicação, DTO mínimo, larguras de rótulo medidas no pedido, folga única de validação com `hit`/`touch`/inconclusivo e 47 verificações assíncronas + 53 em Chromium); **8.5.4.3** destaque e interação relacional; **8.5.4.4** navegação pela câmera e histórico. A 8.5.4.3 não foi iniciada. A 8.5.4.2 foi publicada seletivamente no frontend em 26/11/2026 (`f1d5a46`: `index-Atxhy3xH.js`, `archiveRoute.worker-BVZhXqok.js`, `index.html` novo e CSS inalterado), com backup restaurável, sem restart e com os 48 WIPs preservados; o aceite visual e funcional do responsável permanece pendente e a fase não foi declarada concluída. Detalhes em `docs/fichario-agrupamentos-filtros.md`, `docs/fichario-roteamento-relacional.md` e `docs/arquivo-mestre.md`.
- **Fase 8.5 (⬜ conceito complementar):** Soundboard e áudio sincronizado por Scene/sessão, biblioteca ou upload; armadilhas com execução assistida e confirmação do Mestre, sem dano automático não autorizado.
- **Fase 9 (⬜):** importação/exportação, compatibilidade de dados, migrações e conteúdo complementar.
- **Fase 10 (🟡):** segurança, backups, recuperação, observabilidade, deploy e verificações operacionais.
- **Fase 11 (🟡):** acessibilidade, responsividade, performance, feedback e consistência visual. Bandeja comum personalizada com fundo, superfície e moldura próprios para autor e espectador; moldura dourada envelhecida fornecida pelo usuário, abertura sem desfoque e superfície circular alinhada com o disco místico fornecido pelo usuário. Seletores com ícones dos dados e botões de Vantagem/Desvantagem em relevo, com Rolar centralizado e os três botões com o mesmo tamanho e acabamento. Dados comuns em obsidiana com textura fornecida pelo usuário, reflexos para contraste com a bandeja e números em latão, numerados na espera, com movimento ampliado e pouso contínuo para autor e espectador. Inscrições alinhadas às faces, d10 com geometria de mesa e d100 representado por dezenas e unidades. Colisão visual entre peças e com a borda, com trajetória e giro reagindo ao impacto; resultado preservado no servidor. Rolamento com eixo, sentido e ângulo derivados do percurso e do raio visual; pose de largada calculada a partir da face final, com colisões e desaceleração conjunta. Arremesso com subida, queda, escala em perspectiva e sombra antes do contato; d4 com números ampliados e leitura pela ponta, repetida nas três faces adjacentes. Prévia de espectador no botão Dados aberta desde a preparação dos dados, alternância por retratos, resultado por cinco segundos e atalhos para expandir ou rolar: implementada, testada e publicada. Prévia de morte com aro e dado proporcionais à bandeja grande. Remoção de dados por clique individual, duplo clique por tipo ou duplo clique no fundo para limpar a seleção, sem botão de limpar o pool; dados obrigatórios preservados. Ajustes de remoção e salvaguardas na bandeja publicados. Ajuda compacta junto ao fechar, acessível por hover, foco e clique. Som dos dados baseado no vídeo fornecido, com variações e mudo para autor e espectadores, publicado. Refinamento dos impactos pelos contatos da animação e pelo mesmo relógio visual: implementado, testado e publicado. Histórico recolhido em coluna lateral acionada no cabeçalho, com conjunto centralizado: implementado, testado e publicado. Cards de modificadores abaixo da bandeja, com textura e latão, origens dos bônus e vantagem/desvantagem: implementados, testados e publicados. Salvaguardas pendentes de magias e habilidades abertas na bandeja de cada alvo, com bônus e resolução do servidor; Mestre também usa a bandeja para seus testes. Bloco Rolagens recolhido quando vazio e expandido conforme as pendências, preservando o Registro: implementado, testado e publicado. Registro sem limite fixo de altura na coluna de combate, preenchendo o espaço disponível: corrigido, testado e publicado. Cena e posicionamento na barra inferior do Mestre e ajuda dos controles reunida no ícone do grid: implementados, testados e publicados. Ações gerais nos slots da hotbar do jogador, com Levantar-se e Estabilizar contextuais e sem menu da espada: implementadas, testadas e publicadas. Seleção de raça e sub-raça com os 18 ícones fornecidos pelo usuário: integrada, conferida e publicada. Cards de raça e sub-raça ampliados, circulares e em ordem alfabética em português: implementados, conferidos e publicados. Etapa de raça com molduras em bronze, seleção luminosa e painel de detalhes ornamentado conforme a referência visual: implementada, conferida e publicada. Imagem de acampamento como ambientação de todo o assistente, escurecida e com blur leve apenas no fundo: aplicada, conferida e publicada. Música local suave no assistente, em loop com transição cruzada e respeito ao botão de som: implementada, conferida e publicada. Volume local da página no ícone de som, com seletor expansível, mudo e preferência salva: implementado, conferido e publicado. Tema escuro fixo, sem seletor no cabeçalho e sem herdar preferências claras antigas: implementado, conferido e publicado. Cabeçalho com a marca Obsyrium fornecida pelo usuário e acabamento em bronze, adaptado ao celular: implementado, conferido e publicado. Estabilidade mecânica vem primeiro.

## 7. Critérios comuns de conclusão

Uma etapa só recebe ✅ quando o escopo foi implementado **e** há evidências proporcionais ao risco. Separar claramente:

1. **Análise:** HEAD/origin, WIPs, contratos existentes, regra PHB e causa raiz.
2. **Implementação mínima:** reaproveitar engines, servidor autoritativo, sem ampliar escopo.
3. **Testes:** unitários/invariantes, integração/autorização, idempotência, concorrência e realtime conforme risco.
4. **Segurança dos dados:** NUNCA usar usuários, fichas, NPCs ou combates reais como fixtures mutáveis. Criar IDs exclusivos, limpar apenas os próprios, exigir schema/banco descartável e verificar **ANTES = DEPOIS** nos dados reais. Não selecionar fixture com `findFirst()` em dados da campanha.
5. **Validação:** distinguir typecheck, build, smoke, render jsdom, navegador real e validação manual do usuário. **Não afirmar navegador se não houve navegador.** Falha nova não é flake por presunção.
6. **Entrega:** revisar `git diff`, `git status` e staging, preservar WIPs alheios, criar **um commit isolado**, push sem force conforme autorização da tarefa e confirmar `origin/main`. Se houver divergência/rejeição, **parar**, sem rebase/merge/overwrite automático.
7. **Relatório:** HEAD inicial/final, causa, arquivos, testes, dados, browser ou ausência, commit SHA, push, pendências e próxima etapa. Sincronizar apenas o trecho afetado deste arquivo e da aba Roadmap.

Comandos de referência (não executá-los contra banco real sem revisar o que fazem):

```bash
npm run typecheck
npm run typecheck:client
npm run build
npm run build:client
npm run test:combat-ui
npm run test:operation-id
# Smokes dedicados: somente com schema/servidor de teste explicitamente isolados.
# Evite npm run smoke legado contra dados reais; revise seu isolamento primeiro.
```

## 8. Como um agente deve usar este arquivo

1. Ler `AGENTS.md`, este roadmap e a seção do Roadmap compartilhado correspondente à tarefa.
2. Conferir código **atual** antes de confiar em estados/SHAs históricos.
3. Identificar exatamente **uma** fase/microfase a executar e suas dependências.
4. Formular escopo, PHB 2014, arquitetura reutilizada, casos de borda, testes, **não implementar** e critérios de aceite.
5. Implementar/testar sem tocar na campanha; preservar WIPs e produzir commit isolado e relatório.
6. Só alterar o status para ✅ após evidência técnica e, quando for crítica, validação do usuário. Uma regressão descoberta depois **rebaixa** a etapa para 🟡.
7. Não reescrever o Roadmap inteiro: atualizar apenas status, dívida, resumo da entrega e próxima ação.

> **Lembrete:** GitHub diz **o que existe**; o Roadmap compartilhado diz **onde estamos e para onde vamos**; PHB 2014 determina **as regras**; o Mestre mantém **a palavra final**.


### Bardo — exploração (05/12/2026, não publicado)

Inspiração em testes livres de criaturas e salvaguardas tipadas; Palavras de
Interrupção na exploração com abertura e renovação da Reação pelo Mestre.
Preserva privacidade, d20, versões e idempotência. 30 verificações novas e 24
regressões isoladas aprovadas; detalhes em `docs/bardo-phb2014.md`. Ainda faltam
os consumidores específicos de Concentração/morte e auditoria final; não
declarar a classe concluída. Drive pendente de conexão. Sem deploy/restart.


### Bardo — salvaguardas específicas (05/12/2026, não publicado)

Inspiração ligada aos finalizadores de Concentração e morte, com o mesmo d20,
transação única, decisão do dono/Mestre da instância e preservação de 1/20
naturais. 30 verificações novas e 82 regressões isoladas, tipos, builds e
Chromium com API simulada aprovados. Detalhes em `docs/bardo-phb2014.md`.
Próximo passo: auditoria final de cobertura 1–20/Colégios e limites assistidos;
aceite manual pendente. Sem publicação/restart; Drive sem sessão conectada.
