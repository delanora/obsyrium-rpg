# Bruxo PHB 2014 — implementação

| Frente | Cobertura |
|---|---|
| Classe base | Magia de Pacto e Mestre Místico. Recuperação de espaços e recibo de Mestre Místico gravados na mesma transação |
| Rajada Mística | Ataques independentes por raio, com 1–4 raios pelo nível total. O plano de alvos admite repetição e fica gravado com a ordem da conjuração |
| Invocações com executor | Influência Sedutora, Rajada Agonizante, Lança Mística, Rajada Repulsiva, Lâmina Sedenta e Sorvedouro de Vida. As invocações de Rajada exigem o truque no aprendizado |
| Catálogo e substituição de invocações | Opções do PHB 2014 e troca opcional ao subir um nível de Bruxo. O servidor valida os pré-requisitos do novo nível e grava a troca para reversão. Opções sem executor estão identificadas para adjudicação pelo Mestre |
| Patronos | As listas expandidas de Arquifada, Corruptor e Grande Antigo oferecem aprendizado, dentro do limite normal do Bruxo. Uma escolha antiga fora da lista continua visível, mas requer correção no repertório para ser conjurável |
| Dádivas | O Pacto do Grimório concede três truques pelo Livro das Sombras. O Pacto da Corrente registra um familiar por ritual assistido, com entrada no grid, turno próprio e ataque concedido. O Pacto da Lâmina manifesta uma arma corpo a corpo, com ataques derivados e dispensa |
| Arcanum Místico | Escolha nos níveis 11/13/15/17, com seleção única para fichas legadas. O Mestre confirma a conjuração assistida. O servidor valida componentes, registra Concentração e consome o uso separado de cada círculo, sem gastar espaços |
| Características dos patronos | Presença Feérica, Bênção do Um Sombrio em combate, imunidade a Enfeitiçado das Defesas Sedutoras e resistência e reflexo psíquico de Escudo Mental. A reação de Defesas Sedutoras está pendente |

## Patronos em combate

A **Bênção do Um Sombrio** concede PV temporários quando um dano atribuído ao
Bruxo do Corruptor reduz um alvo comprovadamente hostil de mais de 0 PV a 0.
O cálculo usa o nível de Bruxo e o modificador de Carisma, com mínimo de 1.
O servidor conserva a reserva maior. Na exploração, a hostilidade continua
sob adjudicação do Mestre.

No nível 10, a **Arquifada** bloqueia novas aplicações de Enfeitiçado, por
efeito, salvaguarda de área ou ação manual do Mestre. A reação que devolve
o encanto aguarda integração.

No nível 10, o **Grande Antigo** resiste a dano psíquico e reflete contra
a criatura de origem o valor psíquico que recebeu após as próprias defesas.
As defesas da origem também se aplicam. O mesmo dano pode refletir uma vez.
Ajustes manuais sem criatura de origem ficam sob adjudicação do Mestre.
O smoke confirmou os PV dos dois Bruxos com Escudo Mental, incluindo PV
temporários, dano misto e dano sem origem.

**Presença Feérica** fica na ficha e na Hotbar da Arquifada. Escolha
Enfeitiçado ou Amedrontado e a direção do cubo de 3 m. O servidor calcula
a área no grid, incluindo aliados que estejam nela e aplicando a cobertura
da cena. A escolha de incluir a origem determina se o Bruxo também faz a
salvaguarda. Em combate, o recurso gasta uma Ação e oferece salvaguardas de
Sabedoria contra a CD de Bruxo. A condição e as salvaguardas ainda pendentes
expiram no fim do próximo turno do Bruxo. O uso volta em descanso curto ou
longo. Fora do grid, o Mestre confirma o cubo e, na exploração, encerra a
condição no tempo narrativo.

## Pacto da Corrente

O jogador anuncia Encontrar Familiar na aba Magias e escolhe forma, natureza
e modo de conjuração. O ritual leva 70 minutos e dispensa espaço de magia.
A conjuração comum leva 60 minutos e consome, na conclusão, o espaço de Pacto
ou de conjuração multiclasse selecionado. O Mestre confirma o tempo e um espaço
desocupado a até 3 m. O servidor verifica Concentração, componentes de 10 PO
e, em combate, uma Ação por turno. Os componentes são consumidos na conclusão.
Interromper antes da conclusão preserva os componentes e o espaço escolhido.
Conjurar novamente conserva a identidade do familiar vinculado.

Em combate, o Mestre coloca o familiar em **Reforços → Familiares**, após
incluir o Bruxo. As 19 formas disponíveis têm CA, PV, Destreza, tamanho e
ataques básicos derivados do catálogo de 2014. O jogador rola a iniciativa
do familiar, move o token e comanda suas ações do turno. O Mestre pode intervir.

Para atacar, no turno do Bruxo, abra **Ataque do familiar**, escolha o ataque
e o alvo. O servidor troca um ataque da Ação de Ataque do Bruxo pelo uso da
Reação do familiar. A rolagem usa o resolvedor de ataques do combate. Os efeitos
adicionais dos ataques, como veneno ou agarrão, entram no registro privado
para resolução do Mestre. O familiar desaparece automaticamente a 0 PV e
volta a ficar disponível após novo ritual. Os PV sobrevivem à troca de encontro.

**Recolher familiar** e **Trazer familiar** gastam uma Ação do Bruxo em
combate. O familiar recolhido sai do grid e fica fora da ordem de turnos.
Para trazê-lo de volta, selecione um espaço desocupado a até 9 m do Bruxo.
O retorno no mesmo encontro preserva o token, os PV, a iniciativa e a
economia do familiar. Na exploração e em encontros sem grid, o Mestre
confirma o local do retorno.

**Dispensar familiar** exige confirmação e encerra o vínculo, inclusive
quando o familiar está na dimensão de bolso. Em combate, gasta uma Ação
no turno do Bruxo e retira o token do grid e da ordem de turnos. Para
obter outro familiar, conjure Encontrar Familiar novamente. O próximo
vínculo recebe uma identidade própria.

Em combate, abra **Conjurar** no repertório de **Curar Ferimentos**, marque
**Entregar o toque por** e escolha o alvo. O familiar precisa estar presente,
apto a reagir e a até 30 m do Bruxo. O alvo precisa estar ao alcance do toque
do familiar. O Bruxo usa a própria Ação, componentes, espaço e atributo da
fonte escolhida, inclusive em multiclasse. O familiar usa a própria Reação.
Em modo assistido, o Mestre confirma as distâncias e o caminho livre antes
do gasto. A aprovação perde validade quando o turno muda.

Voo, natação, escalada, sentidos e demais traços das formas ficam assistidos.
O toque fora de combate e outras magias de toque aguardam integração.

## Pacto da Lâmina

Na ficha, em **Pacto da Lâmina**, escolha a forma corpo a corpo do catálogo e
uma mão livre. **Manifestar arma** gasta uma Ação em combate e substitui uma
manifestação anterior. O ataque usa a proficiência do Bruxo e as propriedades
da forma escolhida. A arma ocupa a mão e aparece nos ataques enquanto está
manifestada. **Dispensar arma** libera a mão sem gastar Ação. A arma desaparece
na morte.

**Lâmina Sedenta** permite dois ataques na mesma Ação, ambos com a arma do
pacto. Se outra classe já concede Ataque Extra, vale o limite existente. Em
cada acerto com a arma pactuada, **Sorvedouro de Vida** soma uma parcela fixa
de dano necrótico igual ao modificador de Carisma, com mínimo de 1.

A arma é projetada a partir do estado mecânico da ficha. O inventário
armazena os itens físicos. Vínculo ritual de uma arma existente, separação
física da arma e defesas condicionadas a ataques não mágicos ainda aguardam
integração. Os ataques pactuados já carregam a identificação da origem.

## Decisões de implementação registradas

- O catálogo de armas e cajados permite marcar arma mágica e arma senciente.
  A elegibilidade do vínculo da Lâmina deve consultar essas marcações e
  excluir artefatos e armas sencientes. O vínculo ritual ainda está pendente.
- Telepatia e sentidos emprestados serão narrados na mesa. O servidor deve
  validar os requisitos verificáveis, com adjudicação do Mestre para fatos
  que a cena não representa.
- No Delírio Sombrio, o servidor deve aplicar Enfeitiçado ou Amedrontado,
  controlar a Concentração e encerrar o efeito quando o alvo sofrer dano.
  O Mestre descreve o que o alvo percebe.
- Em Arremessar pelo Inferno, a criatura fica fora do tabuleiro e sem agir
  enquanto estiver ausente. A iniciativa é preservada. No fim do turno seguinte
  do Bruxo, o alvo retorna automaticamente ao espaço original ou ao livre
  mais próximo.

## Limites do Arcanum Místico

O Mestre adjudica os efeitos específicos da magia. Ações e Ações Bônus
são validadas no turno atual. A conclusão de conjurações longas fica
disponível fora de combate, mediante confirmação do tempo pelo Mestre.

## Magias de Invocações Místicas

A aba **Magias** lista 19 conjurações concedidas por invocações conhecidas.
O Mestre confirma tempo, alvos e requisitos narrativos, e resolve os efeitos.
O servidor registra a conjuração, valida componentes e Concentração e gasta
a Ação em combate quando aplicável. As exceções de componentes das
invocações são respeitadas. Sussurros Enfeitiçantes, Palavra Terrível,
Lacaios do Caos, Atoleiro da Mente, Escultor de Carne, Sinal de Mau Agouro
e Ladrão dos Cinco Destinos gastam um espaço de Pacto e o uso próprio
da invocação, recuperado no descanso longo.

**Correntes de Cárcere** registra Imobilizar Monstro sem espaço nem materiais.
O Mestre escolhe um celestial, elemental ou ínfero. Em combate, o servidor
revalida visão, caminho e alcance de 27 m quando mensuráveis. O mesmo alvo
só volta a ficar disponível após descanso longo. A salvaguarda e o efeito
de Imobilizar Monstro são resolvidos pelo Mestre.

## Livro das Sombras

O jogador escolhe três truques distintos na aba Magias. Eles usam Carisma e
ficam disponíveis enquanto o livro correspondente estiver no inventário, sem
ocupar vagas de truques conhecidos. Se o livro for perdido, o Mestre pode
confirmar uma hora de cerimônia e emitir uma nova cópia com as mesmas escolhas.
O vínculo anterior perde a validade. Quando o Mestre confirma a morte, o
livro se desfaz em cinzas na mesma escrita do ciclo de morte. Voltar à vida
preserva as escolhas, mas exige outra cerimônia para recuperar o livro.
**Livro dos Segredos Antigos** acrescenta dois rituais de primeiro círculo
de quaisquer classes. O Mestre pode registrar uma cópia após confirmar a
fonte escrita e duas horas por círculo. O servidor cobra 50 PO por círculo,
em peças de ouro, e limita a cópia à metade do nível de Bruxo arredondada
para cima. A nova cópia do livro recupera os dois rituais iniciais e todos
os rituais copiados. Com o livro em mãos, os rituais inscritos usam o fluxo
de Concentração e componentes compartilhado, sem gastar espaço de magia.
A conclusão e os efeitos próprios da magia ficam sob decisão do Mestre.

O smoke descartável cobriu escolha inválida, permissões, círculo máximo,
consumo único em cópia concorrente, conjuração sem espaço e restauração de
todos os rituais após reposição. Chromium com API simulada conferiu a escolha
dos rituais e a confirmação de tempo e custo pelo Mestre.

## Rajada Repulsiva

O jogador escolhe antecipadamente a distância de cada raio, entre zero e 3 m
(10 pés). Em um acerto no grid, o motor tenta deslocar a criatura em linha reta
para longe do Bruxo. O trajeto para no último espaço disponível, sem consumir
deslocamento nem provocar ataque de oportunidade. Cada raio registra apenas o
próprio resultado. Fora do grid ou sem posição definida, o Mestre confirma
o deslocamento.

## Validação

O smoke isolado de Rajada Mística cobre as faixas 1/5/11/17 em multiclasse,
planos com alvo repetido, replay e rejeição de alvos em quantidade incorreta.
Também verifica o bônus de Carisma uma vez por raio crítico, o alcance de
300 pés e os pré-requisitos das invocações. As dez opções de aprendizado de
cada patrono foram conferidas contra o catálogo PHB 2014. Chromium com API
simulada verificou a escolha de alvos repetidos no seletor. O smoke também
verifica que duas chamadas concorrentes de Mestre Místico recuperam os espaços
uma vez, com replay do mesmo recibo.

O smoke de Arcanum Místico verifica os quatro círculos, escolha legada,
rejeição de uso pelo jogador, Ação e Concentração em combate, concorrência
e recuperação no descanso longo. Chromium com API simulada conferiu o
aprendizado pela ficha e a confirmação pelo Mestre.

O smoke do Livro das Sombras conferiu escolha de listas diferentes, autorização,
consumo único, posse, perda e reposição com a mesma seleção. Também conferiu
a destruição no ciclo de morte, a retomada por recibo e a ausência de truques
após voltar à vida sem o livro. A regressão de Concentração e morte do Bardo
passou com 39 verificações. Chromium com API
simulada conferiu os três seletores e a confirmação da reposição pelo Mestre.

O smoke de Rajada Mística também cobre a troca de invocações, rejeição de
duplicatas e pré-requisitos inválidos, concessão de pacto no mesmo nível e
reversão pelo histórico. Chromium com API simulada conferiu a atualização das
opções de troca conforme a escolha do pacto no Level Up.

O smoke de Rajada Repulsiva conferiu autorização, plano por raio preservado
na intenção, alvo repetido, limite da cena e replay. O Chromium com API
simulada verificou o envio de três escolhas independentes, incluindo um raio
sem empurrão.

Foram aprovadas 28 verificações da API real de rituais do Bardo e do Bruxo em
servidor descartável, cobrindo permissões, pausa e Concentração, 70 minutos,
confirmação espacial, consumo, repetição e identidade. Chromium com API
simulada conferiu a escolha da forma e da natureza e a conclusão pelo Mestre.

O smoke do familiar em combate verificou as 19 formas, inclusão pelo Mestre,
posição ocupada, iniciativa por unidade, autorização do dono, movimento,
custo do ataque concedido, replay, persistência de PV e desaparecimento. A rota
de iniciativa do familiar recusou ficha comum e unidade de outro jogador.
Chromium com API simulada conferiu o menu de reforços e o seletor de ataque.
O smoke também verificou recolhimento e retorno em turnos distintos, proteção
de espaços ocupados e fora do alcance, ausência de gasto em pedidos recusados,
replay e autorização na exploração. Chromium com API simulada verificou os
controles de recolhimento e confirmação do Mestre na exploração.

Publicação e aceite manual pendentes.
