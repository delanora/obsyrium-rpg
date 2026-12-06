# Bardo PHB 2014 — execução por classe

Início em 02/12/2026, após a publicação autorizada do Bárbaro. Escopo da classe:
níveis 1–20, Colégios do Conhecimento e da Bravura, combate e exploração.
Este documento distingue os blocos validados dos recursos ainda pendentes;
não declara a classe inteira concluída ou publicada.

Referência principal: [Classes das Regras Básicas 2014, seção Bardo](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/classes#Bard).
Não usar a classe de 2024 nem o SRD 5.2.

## Decisão do responsável

Segredos Mágicos permitirá escolher de todo o catálogo PHB 2014. Magias ainda
sem execução automática deverão ser claramente marcadas para resolução assistida
pelo Mestre, sem ocultar opções legítimas. A automação será ampliada por lotes.
Essa escolha não autoriza apresentar magia assistida como execução automática.

Canção de Descanso: o Bardo indica a apresentação e o Mestre confirma os ouvintes,
inclusive em descansos individuais. Não presumir que todo participante ouviu.

## Primeiro bloco — base e iniciativa

- Especialização do Bardo passa a oferecer somente perícias em que já existe
  proficiência, inclusive quando a lista dinâmica também contém ferramentas.
  A melhoria não repete a concessão anterior e não exclui perícias concedidas
  pelo Colégio do Conhecimento. Histórico persistido não é apagado/migrado.
- A iniciativa do personagem passa pelo cálculo canônico da ficha, incluindo
  Pau para Toda Obra, atributos efetivos e bônus explícito. O dado continua
  rolado no servidor e os dados legados de criatura permanecem preservados.
- Inspiração Superior: Bardo 20 sem usos restantes recupera exatamente um ao
  rolar iniciativa. Não preenche a reserva; nível total 20 não basta. O recurso
  é atualizado na mesma transação da iniciativa, com CAS de versão da ficha.
  Repetição ou duas requisições concorrentes não concedem uma segunda recuperação.
  O máximo continua derivado; só os usos gastos são persistidos.

A rolagem de iniciativa conserva seu contrato HTTP anterior, sem inventar um
novo endpoint de recuperação. O bloqueio transacional do combate e a guarda de
iniciativa já rolada dão um único vencedor; retry posterior recebe conflito.
A ficha é republicada após a atualização e os controles existentes recebem o saldo.

## Auditoria de continuidade

| Área | Estado antes desta frente / restante |
|---|---|
| Inspiração de Bardo básica | Concessão e consumo já publicados no escopo dos relatórios anteriores. Ampliar exploração, NPCs e audição assistida, sem duplicar o executor. |
| Fonte de Inspiração | Recurso e recarga por descanso derivados do catálogo; manter regressões. |
| Pau para Toda Obra | Ficha/testes possuíam a base; a iniciativa real do combate ignorava esse cálculo e foi conectada neste bloco. |
| Especialização | Escolha dinâmica podia reintroduzir ferramentas; corrigida para novas escolhas do Bardo. Questões do Ladino ficam na frente própria. |
| Canção de Descanso | Segundo bloco: apresentação indicada, ouvintes confirmados pelo Mestre e cura única ao concluir descanso individual/coletivo com gasto real de Dado de Vida. |
| Contra-encanto | Segundo bloco: Ação, duração por turno, encerramento e vantagem em salvaguardas canônicas de efeitos de encanto/medo. Contextos sem definição tipada seguem assistidos. |
| Segredos Mágicos | Terceiro bloco: escolhas por concessão (Conhecimento 6; todos 10/14/18), catálogo completo até o nível permitido, fonte Bardo e limites separados. |
| Palavras de Interrupção | Quarto bloco: ataques comuns com arma/golpe desarmado, incluindo criaturas públicas, após a Inspiração e antes do veredito. Quinto bloco acrescenta testes públicos solicitados em combate; sexto bloco acrescenta ataques mágicos únicos de personagens no resolvedor automático. Sétimo bloco acrescenta a redução de dano de ataques comuns; oitavo bloco acrescenta o dano de ataques mágicos únicos; áreas e demais contextos continuam pendentes. |
| Perícia Inigualável | Pendente: dado próprio em teste de habilidade após o d20, usando os mesmos checkpoints. |
| Inspiração de Combate | Pendente: alternativas de dano e CA do beneficiário, com a Reação correta para CA. Não cobrar Ação Bônus novamente. |
| Ataque Extra da Bravura | Catálogo já declara nível 6; verificar cobertura no executor e regressões, sem somar ataques de classes distintas. |
| Magia de Batalha | Pendente: após magia conjurada com Ação, ataque com arma como Ação Bônus. Conferir texto PHB para não restringir indevidamente ao corpo a corpo por comentário do catálogo. |
| Grimório animado | UI futura já combinada; não foi antecipada por esta fundação. |

## Validação do primeiro bloco

33 verificações de regras e HTTP em PostgreSQL próprio descartável, com sentinela
explícita de porta, schema e diretório. Fixtures próprias e limpeza seletiva,
sem usuários/combates antes/depois. Cobertura de opções dinâmicas, escolhas
inválidas/repetidas, preservação de campos, nível da classe, piso do recurso,
rolagem real de iniciativa, concorrência, retry, papel e multiclasse.

Regressão do Bárbaro (146), typechecks e build integral exclusivamente no espelho
`/tmp/bardo-implementacao`. Não houve novo teste de navegador para este bloco:
as mudanças usam os controles existentes e as opções derivadas do servidor.

Fonte e testes integrados em commit próprio. A publicação desta base do
Bardo depende de autorização específica e fica separada do Bárbaro já ativo.
Sem migrations, geração Prisma, alteração de dados reais ou novo restart.


## Segundo bloco — apresentações e exploração

Implementado nos fontes, ainda sem publicação. Nenhuma migration ou geração
Prisma: o estado usa MechanicalState validado por Zod e o lifecycle de Effects.

### Como usar

Na ficha do Bardo, em recursos, abra **Arte do Bardo**. No combate, o
Contra-encanto também abre esses mesmos controles pela Hotbar; não existe uma
segunda regra no cliente.

1. **Canção de Descanso:** inicie o Descanso Curto e indique a apresentação.
   O Mestre abre a ficha do Bardo em edição e confirma cada ouvinte ou indica
   que não recebe a Canção nesta pausa. Uma apresentação confirmada é suficiente;
   várias não acumulam. O personagem precisa gastar ao menos um Dado de Vida.
   A cura adicional é rolada no servidor ao concluir a pausa, uma única vez,
   limitada aos PV máximos sem reduzir PV que já estejam acima desse máximo.
2. Se existe apresentação indicada e falta decisão do Mestre, a conclusão de
   quem gastou Dado de Vida aguarda essa decisão. Após confirmar, tente concluir
   novamente (ou marcar pronto no coletivo). Retry não repete cura. O Bardo pode
   concluir a própria pausa antes de outro ouvinte; cancelar ou declarar nova
   apresentação invalida a confirmação anterior.
3. **Contra-encanto:** a partir do nível 6, iniciar consome Ação em combate.
   Dura até o fim do próximo turno do Bardo. Pode encerrar sem Ação; incapacidade,
   silêncio confirmado ou descanso encerram o efeito. Não ocupa Concentração.
   Na exploração, o Mestre acompanha o tempo e encerra quando terminar.
4. O Mestre confirma aliado, alcance de 9 m e audição. Distância comprovada fora
   do alcance ou surdez não podem ser sobrescritas. Mudança de posição/estado ou
   turno exige nova confirmação. O próprio Bardo recebe o benefício se puder ouvir.
   A vantagem entra no resolvedor existente de salvaguardas de efeitos que aplicam
   encanto ou medo, com explicação no registro; não vale automaticamente para todo
   teste de Sabedoria. Decisão incerta bloqueia essa resolução até o Mestre confirmar.
5. **Inspiração na exploração:** o Mestre administra a ficha do Bardo e confirma
   alvo a até 18 m e audição. O executor existente gasta um uso, cria o mesmo dado
   no alvo e impede acúmulo/repetição. Em combate mantém o custo de Ação Bônus.
   Não concede gratuitamente de fora do combate para um alvo que já participa dele.

Os controles de confirmação são exclusivos do Mestre em edição. DTOs públicos
omitem decisões de audiência e IDs privados. `operationId` e versões protegem
custos, cliques repetidos e concorrência; dados continuam no servidor.

### Validação e limites deste bloco

- 55 verificações novas em cluster PostgreSQL próprio descartável: Canção
  individual/coletiva, audiência, surdez, retry, custos, duração, silêncio,
  incapacidade, privacidade e vantagem em salvaguarda real de medo.
- 33 verificações da fundação, 55 da Inspiração anterior e 146 do Bárbaro aprovadas.
- Chromium com API simulada: apresentação, audiência, versões, clique duplo,
  Contra-encanto, somente leitura e largura de celular; capturas conferidas.
- Typechecks, build integral isolado e 51 guardas de build aprovados.
  `test:operation-id` aprovado. A suíte ampla de UI conserva as duas falhas já
  documentadas, CB138 (assertiva de targeting) e SC14 (geografia); não é uma
  suíte inteiramente aprovada e este bloco não altera essas frentes.

Limites explícitos: Inspiração ainda concede somente a personagens; NPCs e
consumo em testes livres sem checkpoint pós-d20 permanecem assistidos. A duração
na exploração depende do Mestre. Contra-encanto não cobre saves manuais sem
contexto tipado de encanto/medo. Naquele bloco ainda não estavam concluídos Segredos Mágicos, Palavras
de Interrupção, Perícia Inigualável, Inspiração de Combate ou Magia de Batalha.
A classe inteira continua em implementação; nenhum novo restart foi autorizado
ou executado neste bloco.


## Terceiro bloco — Segredos Mágicos

Implementado nos fontes, ainda sem publicação. As regras seguem a
[classe Bardo das Regras Básicas 2014](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/classes#Bard),
com o catálogo PHB 2014 já existente, sem conteúdo de 2024.

### Escolhas e uso

- No Level Up de **Conhecimento 6**, escolha dois truques/magias de qualquer
  classe até o 3º nível. Eles não ocupam o limite normal de magias conhecidas.
- Nos níveis de **Bardo 10, 14 e 18**, escolha mais dois, respectivamente até
  5º, 7º e 9º nível (ou truques). Essas concessões ocupam o limite de conhecidas,
  inclusive se a escolha for um truque. Os truques comuns mantêm seu próprio teto.
- O novo seletor oferece busca, duas escolhas sem repetição e descrição de cada
  magia. Informa se há execução registrada no motor ou se a resolução depende
  do Mestre. O selo não promete automação de todas as exceções da magia: os
  requisitos continuam conferidos pelo executor ao conjurar.
- Ao concluir o nível, a ficha mostra o selo **Segredo Mágico**. A magia aparece
  no repertório da fonte **Bardo**, usa Carisma, CD/ataque derivados e os mesmos
  espaços, componentes, economia e targeting existentes. Uma magia assistida
  continua disponível no catálogo, sem criar um executor fictício para ela.

As escolhas ficam em `classState.choices` pelos IDs das quatro concessões; o
histórico do Level Up guarda o que foi adquirido. As linhas de Segredos são
DERIVADAS no DTO/repertório, sem copiar a mesma verdade para `spells.list`.
Salvar o livro comum preserva os Segredos e os espaços já gastos. O teto comum
é derivado no servidor descontando apenas os Segredos normais; os adicionais
não o reduzem. O salvamento legado do livro agora também incrementa a versão
com CAS para não sobrescrever uma ficha alterada durante a transação.

Reduzir nível ou perder o Colégio do Conhecimento remove o acesso à concessão
inativa, mesmo que uma cópia antiga do DTO tenha sido gravada na lista. O limite
é o da classe **na concessão**, não o maior espaço multiclasse nem o nível atual
mais alto. A escolha do nível 6 não vira uma escolha de 9º nível retroativamente.
A progressão normal não libera a troca das escolhas anteriores. Correções de
fichas legadas sem essas escolhas cabem ao Mestre; não houve migração nem
preenchimento automático de personagens existentes.

### Validação

38 verificações novas em cluster PostgreSQL próprio descartável: listas completas,
níveis de cada concessão, truques, duplicatas, erros sem alteração, Level Up real,
limites, fonte/Carisma, salvamento do livro, slots preservados e redução de nível,
inclusive clones do DTO. Mais 289 regressões de Bardo/Bárbaro aprovadas.
Chromium com API simulada validou o seletor real em desktop/celular, busca sem
perder seleção, opções repetidas desabilitadas e as indicações de suporte.
Typechecks e build integral isolado aprovados, incluindo as 51 guardas de build.
Nenhum teste usou dados reais da campanha.

Este bloco não inclui Palavras de Interrupção, Perícia Inigualável, Inspiração
de Combate ou Magia de Batalha. Esses recursos continuam pendentes, assim como
a conclusão da classe e sua publicação. O Grimório com páginas animadas segue
na frente de UI já combinada.


## Quarto bloco — Palavras de Interrupção em ataques comuns (04/12/2026)

Implementado nos fontes, sem publicação. A abrangência deste bloco é o ataque
comum pelo resolvedor de armas/golpe desarmado, inclusive ataques públicos de
criaturas. Não é a implementação completa de todos os gatilhos da habilidade.
Referência: [Bardo 2014, Colégio do Conhecimento, Cutting Words](https://www.dndbeyond.com/classes/1-bard).

### Fluxo no registro

1. Um ataque elegível rola o d20 no servidor e compromete seus custos normais.
   O ataque ainda não publica acerto, CA ou dano.
2. Se o atacante possui Inspiração utilizável, ele decide primeiro. Essa ordem
   fixa foi escolhida pelo responsável. Depois abre Palavras de Interrupção;
   o resultado não é anunciado entre as decisões.
3. O Mestre confirma visão, alcance de 18 m, audição e ausência de imunidade
   a encanto. Fatos comprovados que impedem a habilidade (surdez, cegueira,
   alcance fora do limite, silêncio do Bardo ou incapacidade) não são
   sobrescritos por essa confirmação. A imunidade a encanto não é inferida
   pelo tipo de criatura.
4. O dono do Bardo escolhe **Usar Palavras de Interrupção** ou **Não reagir**.
   Usar gasta uma Reação e um uso de Inspiração, rola o dado do nível da classe
   e subtrai esse valor do ataque. O Mestre pode recusar administrativamente,
   mas não gastar a Reação do jogador. Se houver mais de um Bardo, as janelas
   são oferecidas na ordem da iniciativa, uma por vez.
5. A mesma resolução continua com o mesmo d20 e os mesmos custos de ataque.
   Só então revela o resultado e aplica o dano. Recusar não cobra recurso nem
   Reação. Ataques com desfecho automático (1/20 natural ou crítico) não oferecem
   uma redução de ataque que não poderia mudar seu resultado.

O card fica no registro de combate e é reconstruído das janelas persistidas
`ReactionOpportunity` e do snapshot em `CombatOperation`; não é uma nova engine
na Hotbar. O bloqueio de escritas existente também protege esta espera.
O dado, a Reação, o recurso e a continuação entram na mesma transação. Se o dano
falhar, os gastos da decisão atual são revertidos e o checkpoint permanece
disponível; decisões anteriores continuam comprometidas.
Retries não gastam nem aplicam dano novamente; os recibos do ataque original
recebem o resultado final, inclusive após a decisão anterior de Inspiração.

O Mestre pode cancelar o ataque, inclusive quando uma alteração em voo tornou
seu contexto inválido. Custos já comprometidos permanecem gastos. Encerrar o
combate também limpa as pendências. Visibilidade privada não é revelada pelo
card: ataques envolvendo presença `master-only` continuam assistidos.

### Validação e pendências

43 verificações novas em PostgreSQL próprio descartável: ordem das decisões,
pausa sem dano/veredito, dono/Mestre, uso e recusa, dado do nível, custos,
concorrência, retry, rollback forçado do dano, cancelamento, surdez, cegueira,
alcance, dois Bardos, criatura atacante e sanitização da resposta ao jogador.
293 regressões aprovadas (54 Inspiração em armas, 38 Segredos, 55 apresentações
e 146 Bárbaro). Typechecks, build integral isolado e 51 guardas de build
aprovados. Chromium com API simulada validou o card real, permissões, payload
sem resultado enviado pelo cliente, clique duplo e celular; capturas conferidas.

Ainda pendentes: testes de habilidade, ataques mágicos, redução de dano,
ataques de oportunidade, preparados, multiataques e lendários neste recurso,
além de uso na exploração. Os casos não cobertos continuam assistidos; não
foram rotulados como automáticos. Perícia Inigualável, Inspiração de Combate,
Magia de Batalha e a conclusão/publicação do Bardo também permanecem pendentes.
Uma futura publicação precisa preservar um backend capaz de encerrar estes
checkpoints enquanto houver decisões abertas; rollback não deve convertê-los
em oportunidades de ataque comuns nem apagar o estado da campanha.


## Quinto bloco — Palavras de Interrupção em testes públicos (04/12/2026)

Quando o Mestre solicita um teste de atributo ou perícia em combate, o participante
rola seu d20 normalmente. Se houver Inspiração disponível, sua decisão vem primeiro.
Depois, um Bardo do Conhecimento elegível recebe Palavras de Interrupção no mesmo
registro de resoluções usado pelos ataques. O sucesso ou fracasso só é anunciado
quando todas as decisões terminam. Salvaguardas e rolagens privadas mantêm seu fluxo.

O Mestre confirma fatos desconhecidos de visão/audição; o dono do Bardo usa ou recusa
a reação. Usar gasta uma Inspiração e a Reação, rola o dado no servidor e subtrai do
total original, sem repetir o d20. Pisos mecânicos do teste são reaplicados depois
da subtração. Recusar não gasta recursos. O Mestre pode cancelar a solicitação;
encerrar o combate também encerra a espera sem publicar um veredito.

A solicitação original persiste o resultado provisório e reutiliza a fila canônica
de Reações. O servidor impede outras ações mecânicas durante a decisão; retries
preservam o resultado e não repetem custos. A publicação por Socket.io ocorre uma
única vez, com o total final. Testes de criaturas públicas também são atendidos,
sem revelar seus PV privados. Nenhuma alteração de schema ou migration.

Validação: 42 verificações novas em PostgreSQL descartável próprio, incluindo
HTTP/Socket.io, permissões, Inspiração anterior, cancelamento/retry, concorrência,
rollback forçado, pisos, 20 natural, criaturas públicas e término do combate.
391 regressões de Bardo/Bárbaro aprovadas. Chromium com API simulada confirmou
card real, permissões, payload sem dado do cliente, clique duplo e celular.
Typechecks e build integral executados exclusivamente no espelho isolado.

Continuam pendentes os ataques mágicos, redução de dano, contextos especiais de
ataque e exploração para esta reação, além de Perícia Inigualável, Inspiração de
Combate e Magia de Batalha. O Bardo segue em implementação e sem publicação.
Rollback futuro deve preservar um resolvedor compatível com testes provisórios e
suas filas abertas; não transformar essas decisões em ataques nem apagar pendências.


## Sexto bloco — Palavras de Interrupção em ataques mágicos únicos (04/12/2026)

O conjurador realiza sua jogada normalmente. Se tiver Inspiração disponível,
primeiro decide se usa esse dado. Depois, o Bardo do Conhecimento elegível recebe
**Palavras de Interrupção** no mesmo registro de resoluções dos ataques comuns.
O card informa d20 e total provisório; CA, acerto e dano ficam ocultos até a fila
terminar. O Mestre confirma visão, alcance, audição e ausência de imunidade a
encanto quando esses fatos dependem de adjudicação. Apenas o dono do Bardo gasta
sua Reação; o Mestre pode confirmar, recusar administrativamente ou cancelar.

Usar subtrai o dado de Inspiração do total do ataque. O servidor retoma a mesma
conjuração e o mesmo d20; não cobra novamente Ação ou espaço. Recusar mantém o
total anterior e não gasta recursos. Dois Bardos recebem decisões em sequência,
na ordem da iniciativa. O dano só ocorre quando todos terminam. Um 1/20 natural
não oferece redução do ataque incapaz de mudar seu resultado; a redução de dano
em si continua pendente. A ordem antes do veredito segue o PHB 2014 e a explicação
oficial do [Sage Advice](https://media.wizards.com/2019/dnd/downloads/SA-Compendium.pdf).

O checkpoint persistido da conjuração agora distingue Inspiração de Palavras de
Interrupção. A fila reutiliza `ReactionOpportunity`, a elegibilidade e o consumo
canônico de Reação/Inspiração. Confirmações não repetem o d20. Mudanças no
conjurador, alvo, posição ou definição impedem a continuação e permitem ao Mestre
cancelar. Falha ao aplicar dano reverte a decisão atual inteira. Retries não
repetem gasto ou dano; os recibos das decisões anteriores recebem a resolução
final ou o cancelamento. Encerrar o combate cancela a magia e a fila.

Escopo automático deste bloco: conjurador personagem em combate, uma ocorrência
de ataque pelo resolvedor existente, sem tempo de conjuração de Reação e sem
participantes `master-only` envolvidos. A prova concreta usa **Raio de Fogo**, a
magia com ataque disponível no registro automático atual, também contra criatura
pública, preservando seus PV/CA privados. Não transforma o restante do catálogo
em magias automaticamente executáveis. Raios múltiplos, conjuradores criaturas,
magias de Reação, exploração e redução de dano permanecem assistidos/pendentes.

Validação: 52 verificações novas em PostgreSQL próprio descartável e HTTP real,
incluindo permissões, ordem das decisões, d20/custos únicos, recusa, cancelamento,
retries concorrentes, rollback forçado do dano, dois Bardos, alteração de posição,
privacidade de criatura e fim do combate. 500 regressões de magias/Bardo/Bárbaro
aprovadas. Chromium com API simulada conferiu o card real, permissões, clique duplo,
payload sem resultado do cliente e celular. Typechecks, build integral e guardas
executados somente em espelho isolado. Nenhuma alteração de schema/migration.

Bardo continua em implementação, sem publicação. A futura publicação/rollback deve
preservar suporte às duas fases deste checkpoint enquanto houver decisões abertas;
não restaurar um backend que interprete Palavras como uma escolha de Inspiração.
Continuam pendentes redução de dano, contextos especiais, Perícia Inigualável,
Inspiração de Combate e Magia de Batalha.


## Sétimo bloco — Palavras de Interrupção no dano de ataques comuns (04/12/2026)

O Bardo do Conhecimento pode guardar sua Reação para o dano. Se recusar reduzir
um ataque que acerta, recebe outra janela depois da rolagem do dano e antes da
sua aplicação. Se já gastou a Reação para reduzir o ataque, não recebe a janela
de dano. Críticos também permitem reduzir o dano, preservando o acerto automático.

O card mostra o dano bruto e suas parcelas. O Mestre confirma os fatos incertos
de elegibilidade, como nas janelas anteriores. O dono do Bardo escolhe a parcela
e usa **Palavras de Interrupção**, ou recusa sem custo. O servidor rola o dado do
nível do Bardo, gasta uma Inspiração e a Reação e retoma a resolução. O mesmo dano
já rolado é preservado, incluindo crítico, bônus e Ataque Furtivo. Não há outro
d20, consumo de Ação ou de munição.

### Adjudicação explícita do Obsyrium para dano misto

Por decisão do responsável (04/12/2026), **o Bardo escolhe a parcela antes das
resistências**. Exemplo: com cortante e fogo, escolher fogo mantém o cortante
intacto; primeiro se subtrai o dado do fogo, depois se aplica resistência ao fogo.
A parcela cai até zero. A sobra do dado não migra automaticamente para outro tipo.
Essa distribuição é uma adjudicação do aplicativo para a lacuna do PHB 2014,
não uma regra de escolha de parcela explicitamente escrita no livro.

O servidor rejeita parcela inexistente/zerada ou ausência de escolha quando há
várias parcelas. O jogador não envia o valor do dado nem o dano resultante.
A fila mantém a ordem da iniciativa e revalida o contexto. Até concluir, PV,
concentração e morte permanecem intactos. Depois, o dano reduzido passa pelo
mesmo motor de resistências, PV, concentração e morte utilizado antes.

Falha ao gravar o dano reverte os custos da decisão atual e mantém todas as
rolagens originais. Retries e concorrência não duplicam custos/dano. Recibos
intermediários recebem o desfecho final. A resposta pública de retry não inclui
o checkpoint interno. O Mestre pode cancelar, inclusive se o contexto mudou;
custos do ataque já comprometidos permanecem gastos. Encerrar o combate cancela
a fila sem aplicar o dano pendente.

### Escopo e validação

Ataques comuns com arma/golpe desarmado pelo resolvedor atual, incluindo criaturas
públicas. Dano inteiramente fixo, sem rolagem, não abre esta janela. Sem nova
automação para dano mágico, áreas, múltiplos alvos/raios, oportunidades, ataques
preparados, multiataques, lendários, participantes ocultos ou exploração.

43 verificações novas em PostgreSQL próprio descartável e HTTP real: crítico,
dados preservados, escolha da parcela, resistência posterior, limite em zero,
permissões, recusa, ambas as janelas, rollback forçado, retry, concorrência,
privacidade do checkpoint, dois Bardos, criatura pública e fim do combate.
552 regressões de magias/Bardo/Bárbaro aprovadas. Os testes anteriores de reação
de ataque agora recusam explicitamente a nova janela de dano quando precisam
conferir o desfecho final. Chromium com API simulada validou o card real, escolha
de fogo, bloqueio de uso sem seleção, payload apenas com índice, clique duplo e
celular. Typechecks, build integral e guardas executados em espelho isolado.

Nenhuma alteração de schema/migration; sem publicação ou restart. Um rollback
futuro precisa preservar um resolvedor capaz de encerrar os checkpoints de dano,
sem rerrolar seus dados nem apagar decisões abertas. Bardo continua em implementação;
dano mágico e os demais recursos/contextos registrados acima permanecem pendentes.


## Oitavo bloco — Palavras de Interrupção no dano de ataque mágico único (05/12/2026)

O mesmo card de escolha de parcela agora atende o dano de uma conjuração com
uma única jogada de ataque. A prova concreta usa **Raio de Fogo**, disponível no
registro automático atual. O conjurador rola o d20 e decide sobre Inspiração;
o Bardo pode reduzir o ataque ou guardar a Reação. Se recusar e o ataque acertar,
a nova janela mostra o dano já rolado, antes de sua aplicação. Críticos preservam
o acerto e os dados dobrados, permitindo reduzir apenas o dano nesta etapa.

O Bardo escolhe a parcela e usa sua Reação e uma Inspiração. O servidor rola o
dado do seu nível e reduz a parcela até zero, sem transferir sobra. Resistências
são aplicadas depois. Mantém a adjudicação aprovada para dano misto: a escolha
pertence ao Bardo. Se gastou a Reação no ataque, não recebe outra janela de dano.
Recusar não cobra recurso. O Mestre confirma elegibilidade e pode cancelar,
sem gastar pelo jogador nem devolver os custos comprometidos da conjuração.

A conjuração persiste o dano no próprio checkpoint, incluindo dados originais,
bônus, crítico e reduções aplicadas. A continuação não rola novamente o d20 ou o
dano e não repete custo de Ação/espaço. Só depois da fila entram resistências,
PV, concentração e morte no resolvedor existente. Hostilidade de NPCs é enfileirada
na conclusão, sem abrir uma pendência concorrente antes da reação ao dano.

Dois Bardos recebem a fila na ordem da iniciativa e veem o total atualizado.
Recibos anteriores de Inspiração/Palavras recebem o resultado final ou o
cancelamento. Mudanças de contexto impedem a continuação e permitem cancelar.
Falha ao aplicar dano reverte a decisão atual e preserva os dados; retry e
concorrência não duplicam recurso/dano. O fim do combate cancela a pendência.
O DTO preserva CA/PV privados de criaturas/NPCs e não expõe o checkpoint.

Validação: 45 verificações novas em PostgreSQL próprio descartável e HTTP real,
incluindo crítico, dados congelados, resistência posterior, limite em zero,
permissões, duas janelas após Inspiração, cancelamento, mudança em voo, rollback,
retry, concorrência, dois Bardos e NPC neutro público. 595 regressões de magias,
Bardo e Bárbaro aprovadas; testes anteriores de ataque mágico recusam explicitamente
a nova janela quando precisam conferir seu desfecho. Chromium com API simulada
conferiu card real, confirmação do Mestre, escolha do dono, índice sem dado do
cliente, clique duplo e celular. Typechecks, build integral e guardas em espelho
isolado. Sem migration, geração Prisma, publicação ou restart.

Escopo: conjuradores personagens em combate, ataque mágico único do resolvedor
atual, sem conjuração de Reação e sem participantes ocultos. Não inclui dano por
salvaguarda, áreas, dano compartilhado, múltiplos raios/alvos, criaturas conjuradoras
ou exploração. Não adiciona outras magias ao registro automático. Esses contextos,
Perícia Inigualável, Inspiração de Combate e Magia de Batalha seguem pendentes.
Rollback futuro deve compreender a fase de dano e os dados congelados; não usar
um backend que trate essa espera como decisão de ataque ou Inspiração, nem
apagar preferências/pendências. Bardo continua em implementação e sem publicação.

## Nono bloco — decisões de Conhecimento e Bravura

Fontes implementados e validados em 05/12/2026, sem publicação. Este bloco não
encerra a classe inteira: rituais, concessão a NPCs e demais contextos especiais
continuam na frente de conclusão. Nenhuma migration ou geração Prisma.

### Perícia Inigualável

No Colégio do Conhecimento, a partir de Bardo 14, um teste de habilidade usa a
ordem aprovada: Inspiração recebida de outro Bardo, Perícia Inigualável própria
e Palavras de Interrupção. A escolha vem depois do d20 e antes do veredito.
Cada recurso soma seu próprio dado sem repetir o d20; Perícia Inigualável não
consome Ação nem Reação. Ela não pode ser usada numa salvaguarda ou ataque.

Testes solicitados pelo Mestre mostram a decisão no Registro. Testes livres
públicos da própria ficha mostram um diálogo com o total provisório, **Usar dado**
e **Continuar sem usar**. O servidor calcula atributo/perícia e proficiência;
números enviados pelo cliente não determinam esse cálculo. Na iniciativa, a
ordem permanece provisória até concluir a decisão, inclusive depois da
recuperação de Inspiração Superior. Não existe cronômetro real para responder.

A decisão pertence ao jogador. O Mestre pode continuar sem gastar pelo jogador,
mas não forçar o gasto. Mudanças mecânicas no contexto impedem gastar um dado
sobre o contexto antigo; continuar sem usar ou cancelar preserva a segurança.
Reload e retry usam a rolagem persistida. Testes privados e adjudicações externas
não recebem uma falsa resolução automática. Na exploração, sem um teste
solicitado com CD, o veredito continua pertencendo ao Mestre.

### Inspiração de Combate

A concessão feita por um Bardo da Bravura registra essa capacidade no mesmo dado
recebido. Não cria uma segunda reserva. Dados legados concedidos antes deste
contrato continuam sendo Inspiração básica, sem conversão retroativa.

- **Defesa:** após Inspiração do atacante e Palavras de Interrupção, o defensor
  decide se usa o dado recebido e a própria Reação para aumentar a CA somente
  contra aquele ataque. Não recebe informação de acerto/erro entre decisões.
  Funciona nos ataques comuns e ataques mágicos únicos de personagem cobertos
  pelo executor. 1/20 naturais não oferecem aumento de CA que não mudaria o caso.
- **Dano de arma:** o beneficiário escolhe a parcela que recebe o dado antes das
  resistências e antes de Palavras de Interrupção no dano. Não gasta novamente
  Ação Bônus nem Reação. No crítico, esse dado de dano também dobra, gastando
  apenas uma Inspiração. Recusar na jogada de ataque permite reservá-la para
  o dano; gastar no ataque impede gastar o mesmo dado no dano.
- Somente o beneficiário pode gastar. O Mestre pode recusar ou cancelar uma
  resolução travada, preservando custos já comprometidos. Usar, recusar,
  repetir ou cancelar não rola a arma ou o d20 novamente.

### Verificação dirigida da Fase 6.10

#### Cobertura da classe nos níveis 1–20

| Progressão | Cobertura integrada |
|---|---|
| Níveis 1–4 | Conjuração por Carisma, repertório, espaços, Inspiração, Pau para Toda Obra, Canção de Descanso, Especialização, escolha de Colégio e progressão de atributos. |
| Níveis 5–9 | Fonte de Inspiração no descanso curto, aumento do dado, Contra-encanto, recursos de 6º nível dos Colégios e progressão de magias. |
| Níveis 10–13 | Novo par de Especializações, Segredos Mágicos, dado d10 e progressão de magias e atributos. |
| Níveis 14–19 | Segredos Mágicos, recursos de 14º nível dos Colégios, dado d12 e progressão de magias e atributos. |
| Nível 20 | Inspiração Superior na iniciativa quando não restam usos, além da progressão final de conjuração. |
| Conhecimento | Proficiências adicionais e Palavras de Interrupção no 3º nível, Segredos Mágicos Adicionais no 6º e Perícia Inigualável no 14º. |
| Bravura | Proficiências adicionais e Inspiração de Combate no 3º nível, Ataque Extra no 6º e Magia de Batalha no 14º. |

O servidor resolve progressão, custos, modificadores, janelas de decisão e
resultados nos fluxos cobertos. As decisões assistidas incluem fatos espaciais
ou sensoriais desconhecidos, ouvintes da Canção de Descanso, duração narrativa,
conclusão de rituais e execução de magias ainda fora do catálogo automático.
Na exploração, o Mestre controla a oportunidade privada e a renovação da Reação
de Palavras de Interrupção. A iniciativa ordinária de NPCs permanece fora da
automação de Inspiração. O checklist da composição preparada está em
`bardo-publicacao.md`. As extensões foram publicadas em 06/12/2026 e o aceite
manual segue pendente.

- **Inspiração.** A suíte confirmou expiração na 100ª rodada após a concessão, recusa do consumo depois da expiração, nova concessão e recusa de um segundo consumo. O lifecycle conta rodadas no combate de origem. A inspeção do código mostrou que iniciar ou encerrar combate preserva o snapshot. Na exploração, o Mestre declara a passagem do tempo e encerra o efeito. Um efeito ainda ativo ao fim do combate conserva a âncora antiga e precisa dessa adjudicação. A transferência automática do saldo de rodadas entre contextos permanece fora da cobertura.
- **Contra-encanto.** Salvaguardas de áreas de criatura agora consultam as condições explícitas na definição persistida da execução. Encanto e medo usam o mesmo resolvedor de alcance, audição, duração e interrupção. A suíte validou ambos, inclusive com execução privada, e descartou a menção textual a medo em uma área que só aplica envenenamento.
- **Magia de Batalha.** A suíte verificou a elegibilidade pelo histórico com truque nativo e com um registro de magia de Segredos Mágicos na fonte Bardo. Também verificou recusa de fonte de outra classe, Ação Bônus, Reação, conjuração cancelada ou em resolução e registro do turno anterior. O ataque à distância gastou a Ação Bônus com replay idempotente e o golpe desarmado apareceu entre as opções. A suíte de Segredos Mágicos verificou o repertório separadamente.

As cinco suítes do fechamento e a regressão de salvaguardas especiais somaram 249 verificações aprovadas no PostgreSQL descartável. A checagem integral do backend com o Prisma da branch encontrou quatro smokes legados que criam cenas sem a localidade obrigatória. A validação restrita ao restante do backend foi executada no espelho isolado.

Na revisão seguinte, os quatro smokes passaram a criar região e localidade próprias e removê-las ao final. As suítes de áreas, Sopro, Mãos Consagradas e neutralização somaram 214 verificações aprovadas. O typecheck e o build integrais do backend passaram no espelho isolado com o schema versionado.

### Magia de Batalha

Bardo da Bravura 14 encontra **Magia de Batalha** na Hotbar e em **Arte do Bardo**.
Depois de concluir uma magia da fonte Bardo com Ação naquele turno, escolha um
ataque e um alvo e use **Atacar com Ação Bônus**. Vale ataque à distância e golpe
desarmado, que é ataque com arma nas regras 2014. Uma magia de outra classe não
libera a característica. O servidor consulta o histórico daquele turno, cobra
uma Ação Bônus e reutiliza o executor de ataque, munição, alcance e Reações.
Não concede a Ação Atacar nem uma sequência de Ataque Extra. Ataque Extra da
Bravura 6 mantém dois ataques; multiclasses usam o maior limite, sem somá-los.

### Palavras no dano compartilhado

Depois de todos os saves iniciais, uma área pública aguarda a janela de Palavras
antes de aplicar dano. A origem pode ser uma magia ou habilidade de área de
criatura pública. O servidor conserva a única rolagem compartilhada; o Bardo
escolhe a parcela e a redução fica limitada a zero, sem transferir sobra.
Somente depois entram a fração do save e as resistências de cada alvo. Nenhum PV
é escrito enquanto a janela está pendente. A confirmação de visão, audição e
imunidade continua explícita pelo Mestre. Cancelar não devolve custos anteriores.
Origens e alvos privados não são expostos por esse fluxo público.

### Validação e limites

56 verificações novas (24 de Magia de Batalha/Perícia Inigualável e 32 de Bravura
e dano compartilhado) e 744 regressões aprovadas em cluster e servidor próprios,
com fixtures descartáveis e limpeza seletiva. Incluem Bardo, Bárbaro e lote de
áreas. A falha SQL controlada no teste de áreas é a prova de rollback, não erro
ignorado. Typechecks e builds backend/frontend executados somente no espelho.
Chromium com API simulada: decisões, escolha de parcela, crítico, consentimento,
versões, clique duplo, Magia de Batalha, foco por teclado e celular; capturas
conferidas. Teste de operationId aprovado. As duas falhas anteriores da suíte
ampla de UI continuam registradas; não foi declarada aprovação dessa suíte.

Ainda precisam de fechamento: Conjuração Ritual (controle pelo Mestre aprovado),
NPCs como beneficiários e decisões nos ataques especiais/raios múltiplos e
contextos privados/externos. A seleção do catálogo completo não equivale à
execução automática de todas as magias. Nenhum deploy ou restart deste bloco.

## Décimo bloco — Conjuração Ritual

Controle aprovado pelo responsável: o jogador anuncia e o Mestre confirma o
tempo para concluir ou interrompe. Em **Arte do Bardo**, **Conjuração Ritual**
oferece somente rituais conhecidos na fonte Bardo, inclusive Segredos Mágicos
válidos. Uma magia ritual apenas presente no catálogo, conhecida em outra
classe ou acima do limite da fonte não é liberada.

1. Escolha o ritual e clique **Anunciar ritual**. O servidor valida repertório,
   estado, mãos/componentes e inicia a mesma Concentração que já recebe testes
   por dano. A Concentração anterior termina; nenhum espaço é gasto.
2. Na exploração, o Mestre confirma o tempo normal da magia acrescido de dez
   minutos e usa **Concluir ritual**. O jogador não pode concluir em seu lugar.
3. Em combate, iniciar dedica a Ação do turno. Use **Continuar ritual com Ação**
   a cada turno seguinte. Não é possível contar duas Ações no mesmo turno.
   Terminar o próprio turno sem dedicar Ação interrompe a conjuração. A conclusão
   pelo Mestre exige o número de turnos derivado do catálogo, além da confirmação
   de tempo; não há cronômetro de tempo real. Ao entrar num combate a contagem
   mecânica começa de forma conservadora, sem inventar quanto tempo de exploração
   havia passado.
4. Perder Concentração impede concluir. Use **Interromper ritual** para limpar o
   registro e recomeçar. Salvaguardas de Concentração pendentes precisam ser
   resolvidas antes de concluir. Encerrar o registro não encerra outra
   Concentração que tenha substituído a do ritual.
5. Ao concluir, os componentes são revalidados. Material consumível específico
   é debitado uma única vez nessa transação. A interrupção anterior à conclusão
   não o debita. Se a magia final exige Concentração, ela permanece; caso
   contrário, a Concentração da conjuração termina.

**Resolução assistida explícita:** este controle não executa automaticamente os
efeitos de todos os rituais, nem escolhe alvos ou revela informação ao jogador.
O Mestre resolve alcance, alvos, efeitos, duração e peculiaridades da magia.
Os controles exibem essa condição; concluir o anúncio não simula uma execução
automática de uma magia ainda não integrada ao motor. Magia de Batalha não é
liberada por esse processo longo de conjuração.

A conferência encontrou custos que existiam apenas no texto do catálogo.
Identificar, Escrita Ilusória, Encontrar Familiar, Augúrio, Boca Mágica,
Adivinhação, Convocação Instantânea de Drawmij e Proibição receberam metadados
explícitos de componente, valor e consumo, reutilizando o resolvedor existente.
Não há parser de texto para regras. O item deve declarar a chave mecânica do
conjunto específico e o valor mínimo; não basta se chamar “pérola” ou “tinta”.
Identificar não consome o conjunto; Escrita Ilusória consome sua tinta.
Proibição exige dez minutos normais e não consome material em cada conjuração:
o consumo da última após trinta dias no mesmo lugar continua sob controle do
Mestre, sem calendário automático. Para Familiar, o uso do braseiro e demais
peculiaridades continuam na resolução assistida.

Referência: [magias das Regras Básicas 2014](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/spells).
Os metadados são compartilhados com a conjuração comum; nenhuma migração ou
conversão de inventários existentes foi feita.

Validação: 24 verificações novas em PostgreSQL/HTTP próprios, incluindo posse,
componentes, consumo de tinta com retry, ausência de gasto de espaço,
Concentração, autorização do Mestre e Ação por turno. Chromium com API simulada
conferiu anúncio, conclusão após confirmação, versão atualizada, clique duplo e
celular. Builds e typechecks permanecem exclusivamente no espelho isolado.
A classe inteira continua em implementação; NPCs e demais contextos especiais
não foram declarados resolvidos por este bloco. Sem publicação/restart.

## Décimo primeiro bloco — ataques especiais e movimento pausado

As mesmas janelas de Palavras de Interrupção e Inspiração de Combate passam a
acompanhar ataques preparados, golpes de Ataques Múltiplos e ataques lendários,
além das oportunidades e da Retaliação que usam o executor compartilhado.
A ordem de decisões permanece a aprovada; não surge um menu com regras paralelas.

Custos são comprometidos antes da pausa: ataque preparado já usa sua Reação,
o golpe múltiplo já foi debitado da sequência e o ataque lendário já foi cobrado
do pool. Retomar não repete esse gasto, a munição ou o d20. Uma janela lendária
aberta permite resolver as decisões daquele ataque, mas não avançar a resolução
por outro caminho enquanto ela estiver pendente.

Na oportunidade ou Retaliação, o checkpoint preserva a identidade da Reação
original. O ataque só a conclui depois das decisões de ataque, CA e dano. O
movimento permanece no checkpoint até esse momento; a retomada usa o serviço
existente, revalida o estado e publica sua animação após o commit. Cancelar pelo
Mestre preserva os custos anteriores e resolve a janela original, inclusive a
retomada do movimento quando possível. O DTO já reflete a posição consolidada.

Validação: 19 verificações novas em PostgreSQL/HTTP próprios: preparado,
Ataques Múltiplos, cobrança lendária real, Retaliação, oportunidade com movimento
pausado, cancelamento e defesa com Inspiração de Combate após Palavras. Mais 376
regressões de ataques, dano, Bravura, Perícia Inigualável, Inspiração em armas e
oportunidades e Bárbaro aprovadas. Typecheck e build backend isolado aprovados.
Os controles visuais foram reutilizados; este bloco não declara novo teste de
navegador. Sem publicação, restart, migrations ou geração Prisma.

Permanecem em conclusão os beneficiários NPCs, múltiplas ocorrências de ataque
mágico e a adjudicação de contextos privados/externos. Isso não transforma todas
as magias do catálogo em execuções automáticas.

## Décimo segundo bloco — oportunidade em teste reservado do Mestre

Adjudicação aprovada: uma rolagem privada não anuncia automaticamente sua
existência. Ao solicitar um teste de habilidade de uma origem visível, o Mestre
pode marcar **Se eu rolar em privado, abrir uma oportunidade de Palavras sem
revelar números**. A opção não existe para salvaguardas, que Palavras não altera.
Ela também não oferece convite para uma origem escondida dos jogadores.

Se o Mestre rolar em privado sem essa autorização, o fluxo reservado anterior
permanece. Com a autorização, o servidor guarda o d20 e aguarda a decisão antes
de registrar o veredito. O Bardo elegível recebe um convite reservado, sem valor
do d20, total, CD ou nome específico do teste. Continuam necessárias a visão,
audição, distância e ausência de imunidade a encanto; o Mestre confirma o que
não é comprovável. Somente o Bardo decide gastar seu recurso e a Reação.

Usar Palavras aplica o dado no servidor à rolagem persistida. O Mestre recebe o
resultado reservado, enquanto a resposta HTTP ao Bardo e seu replay não contêm
a rolagem. Ela não é publicada no canal de dados dos jogadores; o resultado no
Registro permanece privado. O gasto da característica continua registrado.
Recusar, cancelar e repetir não geram outro d20.

Validação: 11 verificações novas e 227 regressões aprovadas no cluster/servidor
próprios, incluindo o teste de WebSocket, autorização, ausência de convite sem
consentimento, ocultação do total e replay, origem escondida e custos. A suíte
ampliada de testes solicitados totaliza 53 verificações. Chromium com API
simulada conferiu a escolha do Mestre, o payload, o convite sem números e o uso
em celular; captura conferida. Typechecks e builds backend/frontend isolados
aprovados. Nenhuma publicação ou reinicialização.

Este bloco cobre testes de habilidade solicitados em combate. Não transforma
ataques, dano ou rolagens externas privadas em resoluções automáticas. A
conclusão do Bardo ainda inclui beneficiários NPCs e múltiplos ataques mágicos.


## Décimo terceiro bloco — Inspiração em instâncias de NPC

A concessão passa a listar também as criaturas/NPCs visíveis no mesmo combate.
O dado pertence à instância do token, nunca a todas as cópias do cadastro.
Usa a mesma reserva, Ação Bônus, duração, efeito e operação idempotente da
concessão a personagens. Alvos além de 18 m continuam bloqueados; fatos de
audição e alcance não comprovados exigem confirmação do Mestre. Instâncias
ocultas ficam disponíveis exclusivamente ao Mestre, com efeito privado.

Após o d20 de um ataque com arma, o Mestre decide pelo NPC se usa a Inspiração.
Pode conservá-la e, quando concedida por um Bardo da Bravura, escolher somá-la
a uma parcela do dano de arma. Na defesa, o Mestre pode gastar o mesmo dado e
a Reação do NPC para aumentar a CA somente contra o ataque em resolução.
O consentimento dos personagens continua exclusivo de seus donos.

Testes de atributo/perícia e salvaguardas solicitados para o NPC oferecem a
mesma decisão após a rolagem. O servidor fixa o d20, deriva os bônus e confere
as versões do teste, do combate e da instância. Retry reapresenta o resultado,
sem outro dado ou gasto. A Inspiração vem antes de eventual Palavras; testes
privados preservam a autorização explícita do Mestre descrita no bloco anterior.

Validação: 31 verificações novas e 213 regressões selecionadas aprovadas em
PostgreSQL e HTTP próprios, com limpeza apenas das fixtures e banco descartável
vazio antes/depois. Chromium com API simulada conferiu também a defesa de NPC
em celular, sem erros de página; captura inspecionada. Cobrem isolamento de cópias, alvo oculto, alcance, custos,
consentimento, acerto, dano, CA/Reação, salvaguarda e replay. Typechecks e builds
backend/frontend executados exclusivamente no espelho isolado. Sem publicação,
reinicialização, alterações de schema, migration ou geração Prisma.

Limites desta entrega: defesas contra ataques mágicos, múltiplas ocorrências de
ataque mágico, salvaguardas geradas diretamente por efeitos e consumo em
rolagens livres de NPC fora de combate ainda precisam de integração específica.
A concessão fora de combate não implica automação desses consumidores. O Bardo
inteiro continua em implementação; o catálogo PHB não foi declarado totalmente
automatizado.


## Décimo quarto bloco — salvaguardas geradas por efeitos para NPCs

Uma salvaguarda de magia/efeito dirigida à instância NPC também pode aguardar
a decisão de Inspiração. O Mestre rola pela bandeja e depois usa ou conserva o
dado recebido, antes da consequência. O card é reconstruído da pendência real
após reconexão; não há outra rolagem nem cálculo no cliente. Personagens
continuam decididos exclusivamente por seu dono.

Audiência pública/privada é preservada. A decisão reservada aparece somente ao
Mestre. O servidor confere versões da instância, do combate e da decisão e
consome pelo executor comum. Efeito e dano continuam nos finalizadores
canônicos. O recibo do combate permite replay mesmo quando a resolução substitui
o checkpoint. Também foi permitida a consulta ao recibo de Inspiração NPC
solicitada enquanto Palavras ainda aguarda decisão, sem reabrir o teste.

Validação: 13 verificações novas, ampliando a suíte NPC para 44, e 157 regressões
selecionadas de efeitos, dano, decisões pós-d20 e Palavras aprovadas. Cobrem
rolagem privada, autorização, versão desatualizada sem gasto, d20 preservado,
recusa, aplicação canônica, consumo e replay. PostgreSQL/HTTP descartáveis,
fixtures próprias e limpeza seletiva. Typechecks e builds backend/frontend
isolados aprovados. Chromium com API simulada verificou o card real de NPC,
payload com versão do combate, clique duplo, recusa, observador e celular;
captura conferida. Sem dados reais usados como fixtures, publicação, restart,
migration ou geração Prisma.

Continuam pendentes múltiplas ocorrências de ataque mágico, defesas mágicas de
NPCs e rolagens livres/consumo fora de combate. As limitações dos blocos
anteriores ficam preservadas como histórico, não como conclusão da classe.


## Décimo quinto bloco — defesa de NPC contra ataque mágico único

Inspiração de Combate da Bravura também oferece a decisão de CA ao Mestre
quando um NPC beneficiário é alvo de uma ocorrência de ataque mágico. O
SpellCast mantém o mesmo d20, fonte e custos; a continuação resolve o ataque
original. O Mestre gasta o dado e a Reação do NPC, sem ganhar consentimento
sobre personagens. A decisão não é entregue aos jogadores pelo read-model.

Seis verificações novas ampliam a suíte NPC para 50: pausa antes da consequência,
autorização, ausência de convite ao jogador, mudança de acerto em erro, mesmo
d20, preservação dos PV, consumo de dado/Reação e replay. A suíte anterior da
Bravura (32 verificações) permanece como regressão selecionada. Builds e
typechecks exclusivamente isolados; sem novo navegador neste bloco, que
reutiliza o card NPC conferido anteriormente. Nada publicado ou reiniciado.
Múltiplas ocorrências e fontes mágicas NPC continuam como próximos fechamentos.


## Décimo sexto bloco — continuação por ocorrência em ataques mágicos

O checkpoint passa a preservar a sequência completa de alvos, inclusive alvos
repetidos, o prefixo de ocorrências concluídas e as escolhas opcionais de cada
ataque. A retomada começa no raio pendente: não repete d20, dano, tentativas de
ataque nem os efeitos dos raios anteriores. O dado de Inspiração não vaza para
as jogadas seguintes; a defesa da Bravura e Palavras usam o índice correto.
Recibos das decisões anteriores são atualizados quando a conjuração termina.

Os cards identificam o raio em decisão, por exemplo “raio 2/3”, sem mostrar
resultados reservados. Checkpoints legados de ataque único continuam legíveis.
Uma pausa confirma o prefixo já resolvido; erro na continuação desfaz a transação
corrente. Cancelar encerra o restante e mantém os efeitos dos raios já aplicados,
os custos comprometidos e o dado que ainda não foi gasto.

Validação em cluster descartável próprio: 27 verificações novas com definições
sintéticas registradas somente na memória do teste. Cobrem duas/três ocorrências,
pausas sucessivas, alvos repetidos, crítico anterior preservado, decisões de
Inspiração/CA/Palavras, dano único, tentativas, replay e cancelamento. Mais 203
regressões de ataques/dano mágico, Bravura, NPCs, Magia de Batalha e Perícia
Inigualável aprovadas. Typecheck e build backend em espelho isolado; Chromium
com API simulada conferiu o card real, índice do raio, confirmação do Mestre,
decisão, clique duplo e celular. Captura inspecionada. A asserção do navegador
foi generalizada para aguardar o rótulo da fixture, antes fixo em Raio de Fogo.

O teste inicialmente foi interrompido por falta de disco. Foram removidas
somente dependências duplicadas e saídas reproduzíveis do espelho de referência
criado nesta publicação. Backups e instalação ativa preservados. A repetição
passou; o filesystem posteriormente passou a informar 99 GB e 65 GB livres.
Nenhuma alteração de partição foi executada por esta entrega.

Este bloco é infraestrutura do executor: não registra uma nova magia real,
não altera regras de quantidade de raios do catálogo e não torna automáticas
as magias assistidas de Segredos Mágicos. Fontes mágicas NPC e consumo em
exploração permanecem pendentes. Nada publicado/reiniciado por este bloco;
banco da campanha não utilizado como fixture. Drive indisponível nesta sessão;
a sincronização desse registro permanece pendente.


## Décimo sétimo bloco — fontes mágicas de NPCs e criaturas

Os checkpoints identificam explicitamente a fonte canônica da magia. Para um
NPC em combate, a fonte é a instância, com mechanicalVersion e hash do estado
incluindo seu statblock; checkpoints antigos continuam identificando personagens.
Alterar a instância ou seu cadastro durante a decisão impede a retomada e deixa
o cancelamento disponível ao Mestre. O bônus de ataque continua vindo do
snapshot da conjuração; não é recalculado como atributo de personagem.

O Mestre pode usar ou conservar a Inspiração recebida pelo NPC após o d20 do
ataque mágico. O mesmo efeito e executor de consumo são usados; cópias do
cadastro não compartilham o gasto. Retomar não conjura novamente nem cobra outra
Ação. Fonte NPC visível também participa de Palavras no ataque e no dano; o
Bardo mantém a própria decisão de Reação e uso. Bravura protege personagem ou
NPC contra essa fonte pelo mesmo fluxo defensivo. Personagens continuam com
consentimento exclusivo de seus donos, mesmo quando o Mestre conduz o combate.

NPC oculto não oferece convite de Palavras nem defesa reveladora aos jogadores.
Somente o Mestre recebe sua decisão de Inspiração; resultado e replay continuam
privados para ele, e o registro de resultado da magia oculta é marcado privado.
O read-model não entrega a pendência com total/d20 do NPC aos jogadores.
A continuação também funciona quando a magia do NPC tem múltiplas ocorrências,
sem repetir os raios anteriores. Isto não adiciona novas magias ao catálogo.

Validação: 28 verificações novas no cluster descartável, com instâncias próprias,
Master/players próprios e limpeza seletiva, verificando banco de teste vazio
antes/depois. Cobrem autorizações, versões, gasto por cópia, mesmo d20, custos,
Palavras no ataque/dano, Bravura contra ambas as espécies de beneficiários,
origem oculta/Registro privado, mudança do statblock, cancelamento e múltiplos
raios. A fixture defensiva foi ajustada para a CA do cadastro canônico, garantindo
que qualquer valor positivo do dado seja suficiente, sem depender da sorte.
Mais 206 regressões (múltiplos ataques, Palavras, Bravura e NPCs) aprovadas.
Typecheck e build backend somente no espelho isolado. Chromium com API simulada
conferiu o card canônico do Mestre: payload, gasto, recusa, clique duplo,
observador e celular; captura inspecionada. A fixture de observador remove
explicitamente a permissão de cancelar, que o Mestre possui.

Sem publicação/restart, migrations ou geração Prisma. WIPs preservados. Seguem
pendentes os consumidores de Inspiração em rolagens livres e exploração, além
das magias assistidas sem handler. Atualização do Roadmap no Drive continua
pendente por indisponibilidade da conexão; registro correspondente mantido no Git.


## Continuidade — decisões na exploração e rolagens livres (05/12/2026)

**Implementação ainda não publicada.** Em rolagens tipadas de perícia, atributo
e salvaguarda, o servidor determina o d20 e o bônus; valores fornecidos pelo
cliente não substituem a ficha. Criaturas beneficiadas por Inspiração têm uma
decisão do Mestre após o d20, persistida e retomável ao recarregar. Personagens
decidem pelo próprio fluxo da Arte do Bardo. Perícia Inigualável não se aplica
a salvaguardas. Decisões pendentes em combate impedem outras resoluções; encerrar
o combate cancela a pendência sem gastar o dado.

### Palavras de Interrupção fora de combate

1. O Mestre abre a bandeja de dados e escolhe **Palavras na exploração**.
2. Seleciona o Bardo e um teste de habilidade já rolado pelo sistema, antes de
   determinar sucesso ou falha. Não se aplica a salvaguardas.
3. Confirma visão, alcance de 18 m, audição, ausência de imunidade a encanto e
   Reação disponível. Fatos narrativos continuam sob sua adjudicação.
4. O jogador recebe a oportunidade e escolhe usar ou recusar. O Mestre pode
   cancelar; não pode gastar o recurso de outro jogador.
5. Usar desconta o dado do mesmo teste, sem rerrolar o d20, e gasta uma
   Inspiração e a Reação. Repetir a requisição não repete o gasto.
6. Fora de combate, a Reação permanece gasta até o Mestre selecionar o Bardo
   e confirmar sua renovação. Isso não restaura usos de Inspiração e não cria
   cronômetro nem calendário automáticos.

Testes privados geram um convite reservado sem nome da origem, total, d20 ou
CD. A resposta e o replay ao Bardo não revelam a rolagem. O resultado reservado
continua no canal do Mestre. As janelas próprias de Inspiração/Perícia
Inigualável precisam ser concluídas antes desta oportunidade. Mudanças no
contexto invalidam o uso; recusar ou cancelar continuam disponíveis.

Validação deste bloco: 30 verificações novas em API/cluster próprios e 24
regressões de Perícia Inigualável/Magia de Batalha, com fixtures e limpeza
seletivas. Typechecks backend/frontend e builds executados somente no espelho.
O banco da campanha não foi usado como fixture. Sem migration, geração Prisma
ou reinicialização. Chromium com API simulada aprovou abertura confirmada, convite reservado,
decisões e viewport móvel; sem erros JavaScript.

**Pendências para concluir a classe:** integrar Inspiração às salvaguardas
específicas de Concentração e contra a morte, respeitando resultados naturais;
consolidar a auditoria final e o aceite manual. Magias sem handler continuam
assistidas conforme decisão já aprovada. A sincronização do Roadmap do Drive
permanece pendente pela indisponibilidade da conexão.


## Continuidade — Inspiração em Concentração e testes contra a morte (05/12/2026)

**Fontes validados; não publicados.** As bandejas existentes agora abrem a
decisão de Inspiração para essas duas salvaguardas. O jogador decide pelo
controle já existente de Inspiração; o Mestre decide pela instância de NPC.
Não há mudança na arte das bandejas nem outro motor de salvaguardas.

### Como usar

- **Concentração:** após receber dano, role a pendência normal. Havendo um dado
  de Inspiração recebido, o total é provisório. Use o dado ou continue sem ele.
  Só então o servidor mantém/encerra a Concentração pelo total contra a CD e
  remove a pendência. Modificadores e vantagem continuam derivados do servidor.
- **Contra a morte:** no início do próprio turno, role normalmente. Em um
  resultado comum, o dado recebido pode ser somado antes de contar sucesso ou
  falha. Não exige Ação nem Reação; estar inconsciente a 0 PV não impede essa
  decisão. O teste continua restrito ao próprio turno e às regras de morte.
- **1 e 20 naturais na morte:** o dado de Inspiração não muda seus efeitos.
  O servidor resolve diretamente duas falhas ou retorno a 1 PV, conservando
  o dado recebido. Um total modificado de 20 não equivale a 20 natural.
- **NPCs:** o estado e o gasto pertencem à instância do combate. A decisão e
  os resultados privados continuam restritos ao Mestre, sem mudar o cadastro.
- **Alteração durante a decisão:** uma versão/contexto diferente impede usar
  o dado. Continuar sem usar permite concluir ou descartar a pendência que
  deixou de existir, sem encerrar uma nova Concentração.

O mesmo d20 e os modificadores já rolados são persistidos. Retry da bandeja ou
da decisão não rerrola nem repete o consumo ou os contadores de morte. O gasto
do dado e o resultado mecânico usam a mesma transação. Publicações de estado e
resultado ocorrem depois do commit. As rotas preservam dono, papel, versão e
idempotência; um jogador não escolhe pelo NPC nem pela ficha de outra pessoa.
Perícia Inigualável e Palavras de Interrupção não entram nessas salvaguardas.

### Evidências

30 verificações novas no cluster descartável com fixtures próprias, incluindo
a API real da bandeja, concorrência do início, replay consolidado, propriedade,
recusa, mudança de contexto, privacidade de NPC, morte na instância,
inconsciência real a 0 PV e resultados naturais. Mais 82 regressões: exploração
(30), Perícia Inigualável/Magia de Batalha (24) e conjuradores NPC (28). Banco
de teste sem usuários/combates antes e depois; campanha não usada como fixture.

Typechecks backend/frontend e builds isolados aprovados. Chromium com API
simulada conferiu Concentração, morte, NPC, clique duplo e celular, sem erros
JavaScript. Os avisos existentes de tamanho de bundle/importações dinâmicas
permanecem; não são declarados resolvidos. Sem migration, geração Prisma,
deploy ou restart.

A próxima tarefa é consolidar a auditoria final dos níveis 1–20 e dos dois
Colégios, separando cobertura automática de adjudicação assistida e validação
manual. Este bloco não declara todas as magias do catálogo automáticas nem
a classe inteira aceita. O Roadmap do Drive segue pendente: nenhuma sessão
de documento conectada foi encontrada nesta execução.
