# Guerreiro PHB 2014 — níveis 1–20

## Estado da entrega

A classe base, Campeão, Mestre da Batalha e Cavaleiro Arcano estão
implementados e publicados desde 07/12/2026. A publicação do SHA funcional
`8a94d4a671d143c367f7fa8862ba5ecf6717484b` passou na validação operacional
e aguarda o aceite manual.

| Bloco | Automatizado | Assistido pelo Mestre |
| --- | --- | --- |
| Classe base | Retomar o Fôlego, Surto de Ação, Ataque Extra, Indomável, os seis Estilos de Luta | Falha em salvaguarda livre, convite de Indomável reservado, visão ou alcance indeterminado para Proteção |
| Campeão | Crítico Aprimorado e Superior, meia proficiência de Atleta Extraordinário, estilo adicional e Sobrevivente | Salto em distância com corrida |
| Mestre da Batalha | Superioridade e descanso, nove escolhas de manobra, trocas, Estudante da Guerra, Implacável, as 16 manobras com dados e decisões do servidor | Conheça seu Inimigo, sentidos incertos, cena sem geometria suficiente, equipamento de NPC sem representação individual, PV temporários de NPC, e origens que precisam permanecer ocultas |
| Cavaleiro Arcano | Repertório, fontes e espaços, Magia de Guerra e Aprimorada, Golpe Místico, Vínculo e invocação do item conhecido, Carga Arcana | Ritual e plano de existência, equipagem sem localização persistida, visibilidade indeterminada e magias sem executor |

## Classe base e Campeão

- **Classe base.** Retomar o Fôlego usa Ação Bônus e recupera o uso em descanso curto ou longo. Surto de Ação concede outra Ação, com dois usos a partir do nível 17 e limite de um por turno. Ataque Extra usa o maior limite entre classes, com 2, 3 e 4 ataques por Ação nos níveis 5, 11 e 20 de Guerreiro.
- **Campeão.** Crítico Aprimorado e Superior preservam os limiares 19 e 18. O executor de ataques mágicos mantém seu próprio limiar. Atleta Extraordinário usa meia proficiência arredondada para cima em testes físicos elegíveis e iniciativa. Com Pau para Toda Obra, vale o maior bônus elegível. O salto em distância com corrida recebe o modificador de Força em pés e continua assistido pelo Mestre.
- **Estilo adicional.** A escolha do nível 10 exclui estilos já aprendidos, inclusive os de outra classe. As escolhas iniciais de Guerreiro, Paladino e Patrulheiro também excluem estilos já aprendidos.
- **Sobrevivente.** A partir do nível 18 de Campeão, o servidor recupera 5 + modificador de Constituição no início efetivo do turno quando a ficha possui mais de 0 PV e até metade do máximo efetivo. O motor de cura limita o total ao máximo e o registro informa os PV restaurados. A transação de ativação cobre a primeira iniciativa, o avanço de turno e a troca de participante atual por remoção.
- **Combate com Armas Grandes.** O resolvedor habilita a rerrolagem nos dados principais de uma arma corpo a corpo efetivamente empunhada a duas mãos. Inclui dados da arma dobrados pelo crítico. Dados de características adicionais são processados separadamente. Nesta implementação, a rerrolagem de cada 1 ou 2 elegível é automática e o registro conserva os valores originais e substituídos.

## Validação

A suíte `smoke-fighter-champion-isolated.ts` verifica economia, progressão,
crítico, meia proficiência, escolhas de estilos, pegada, substituição de dados
e Sobrevivente no PostgreSQL descartável. O primeiro turno foi solicitado
concorrentemente e o avanço foi refeito com o mesmo identificador de operação.
As suítes HTTP de Surto de Ação e Retomar o Fôlego passaram com 24 e 20
verificações, respectivamente. Typechecks e builds integrais foram executados
em espelho isolado.

### Salvaguardas e decisões

- **Indomável.** A tabela de usos e a recuperação em descanso longo estão
  validadas. Concentração e Testes contra a Morte de personagens têm decisão
  persistida pós-falha, depois da Inspiração quando aplicável. O novo resultado
  é obrigatório e é recalculado no resolvedor canônico sem reenviar os
  modificadores opcionais originais. A janela de Indomável omite a CD.
  Salvaguardas privadas mantêm o fluxo reservado existente.
  Salvaguardas públicas de dano, efeitos e condições em combate e
  salvaguardas públicas solicitadas pelo Mestre também oferecem a decisão,
  inclusive sem Inspiração. Nas salvaguardas livres, o Mestre confirma sucesso
  ou falha na ficha do personagem. A adjudicação fica vinculada ao recibo
  original e somente o dono pode gastar Indomável após a falha. O histórico
  recebe apenas a rolagem definitiva. Nas salvaguardas reservadas de dano,
  efeito ou solicitadas, o Mestre pode abrir um convite sem mostrar d20, CD,
  atributo, total ou origem. O resultado segue restrito ao Mestre, inclusive
  no replay. As salvaguardas especiais de personagens continuam com a
  audiência canônica pública de Concentração e morte.
## Evidências do Bloco A

Os convites reservados foram integrados no commit `9ada9215462afd1ed8ef328889570024b350c4b9`.
O checkpoint de salvaguardas contra dano e
efeitos usa a versão 2 para a decisão de Indomável, depois da versão 1 de
Inspiração quando aplicável. O mesmo card também atende às salvaguardas
solicitadas, cujo veredito aguarda as decisões anteriores. O executor comum
remove os modificadores opcionais da nova rolagem e usa o resolvedor
da salvaguarda para recalcular os modificadores aplicáveis.

As suítes isoladas passaram com 43 verificações em efeitos, 39 em dano,
36 em testes solicitados, 50 em Inspiração de NPC e 39 em Concentração e
morte. Chromium verificou o card de Indomável, o payload, clique duplo,
recusa, observador e viewport móvel. Typecheck e builds integrais foram
executados no espelho isolado.

A validação da salvaguarda livre incluiu a adjudicação pelo Mestre e a
decisão pelo proprietário via HTTP, replay concorrente e uma única entrada
no histórico. Foram 43 verificações no espelho da main e 45 no espelho com
o adaptador de histórico publicado. Neste último, a linha provisória ficou
ausente do PostgreSQL e somente o total definitivo foi persistido. A função
`publishFinalRequestedRoll` deve preservar a chamada operacional a
`remember` ao compor uma futura publicação. Chromium com API simulada
verificou também o controle do Mestre.

O convite reservado para efeitos e solicitações passou nas regressões HTTP
de efeito (48), teste solicitado (39), dano (39) e Inspiração de NPC (50).
Chromium conferiu o card redigido, a recusa e o layout móvel.

Proteção em ataques com arma, ataques preparados, ataques de oportunidade,
Retaliação, ataques lendários e ataques mágicos abre um card
persistido antes do d20. O servidor verifica o estilo adquirido, escudo,
Reação, visão e os 5 pés até a criatura protegida. O Mestre adjudica os
fatos incertos. A aceitação gasta uma Reação e a recusa preserva o saldo.
Foram verificadas composição de vantagem/desvantagem, privacidade da origem
oculta de NPC, replay, Paladino e Chromium. Em magia com vários raios, a
decisão pertence a uma ocorrência. A recusa permite reagir a um raio
seguinte e uma ocorrência concluída conserva seus dados após a retomada.
As regressões de múltiplos ataques e de conjuradores NPC do Bardo somaram
55 verificações. O smoke de ataques especiais também conferiu a retomada
do movimento e a cobrança de Ação Lendária somente após a decisão.

### Fundamentos do Mestre da Batalha

- O catálogo impede repetir manobras entre as concessões. Nos níveis 7, 10
  e 15, o Level Up aceita trocar uma manobra anterior por outra que o
  Guerreiro ainda não conhece. Reduzir o nível desfaz a troca. A suíte
  isolada conferiu o rollback e o Chromium exercitou o formulário.
- Estudante da Guerra deriva a proficiência no catálogo de ferramentas,
  preserva as chaves legadas e aplica a proficiência no teste autoritativo.
- O perfil calcula as faces, a CD com Força ou Destreza e o padrão sugerido
  pelo maior modificador. A interface oferece a escolha de atributo nas
  manobras com salvaguarda. O servidor confirma manobra conhecida, saldo e
  elegibilidade e grava o consumo no mesmo checkpoint da decisão.
- Implacável recupera um dado ao rolar iniciativa sem saldo, no mesmo commit
  da iniciativa. A regressão usa dois pedidos concorrentes para confirmar
  uma única recuperação.
- Conheça seu Inimigo tem comparação assistida na ficha do Mestre. O
  servidor exige Guerreiro 7 do Mestre da Batalha, duas características
  distintas e confirmação de um minuto fora de combate. A resposta contém
  só a comparação. Para uma criatura sem níveis cadastrados, esse dado fica
  indisponível. O jogador escolhe os critérios na mesa e o Mestre comunica
  o resultado. O smoke conferiu autorização HTTP e o Chromium viu as duas
  funções em tela móvel.
- Reunir está disponível na Hotbar do jogador e no painel do Mestre.
  Exige manobra conhecida, aliado, Ação Bônus e um dado de superioridade.
  Para personagens, a reserva de PV temporários só é substituída se o
  novo valor for maior. Para NPCs, o Mestre confirma os sentidos e aplica
  os pontos informados pelo servidor. A suíte isolada verificou gasto único,
  replay, privacidade e a reserva, e o Chromium conferiu os dois controles.
- Ataque Estendido amplia em 5 pés o alcance de um único ataque de arma
  corpo a corpo e acrescenta o dado ao dano no acerto, inclusive no crítico.
- Ataque Preciso pode ser escolhido antes do d20 ou na janela posterior de
  decisão, depois da Inspiração de Bardo e antes de Palavras de Interrupção.
  O dado soma ao ataque sem mudar o resultado natural nem o dano. A decisão
  é persistida e respeita o limite de uma manobra por ataque. A suíte isolada
  verificou alcance, crítico, falha natural, ordem das decisões e replay.
  O Chromium conferiu o seletor contextual e o card de resolução.
- Ataque Distrativo oferece o gasto após o acerto e antes do dano. O
  dado integra o dano da arma e dobra no crítico. Até o início do próximo
  turno do Guerreiro, a primeira jogada de ataque de outra criatura contra
  o alvo recebe vantagem. A mesma marca funciona para armas e magias.
  A suíte verificou privacidade da decisão, dano suspenso, duplo envio,
  composição com desvantagem, consumo em uma única ocorrência e expiração.
  O Chromium conferiu a ação do card.
- Ameaçador, Provocador e Derrubar reutilizam a janela de acerto. O
  Guerreiro escolhe uma manobra e pode definir Força ou Destreza para a CD.
  Depois do dano, o servidor abre a salvaguarda canônica. Ameaçador aplica
  medo respeitando imunidades. Provocador impõe desvantagem a ataques contra
  outras criaturas, inclusive mágicos. Derrubar só pede salvaguarda para
  tamanho Grande ou menor e integra o comando de se levantar.
- O smoke verificou gasto único, recusa de manobra indisponível, a CD
  escolhida, resultado da salvaguarda, imunidade, tamanho, alvos do
  Provocador, expiração e a remoção da condição ao se levantar. Typechecks
  e builds isolados passaram. O Chromium conferiu a escolha e a CD. A
  regressão de apresentações do Bardo aprovou 58 verificações.
- Ataque de Finta está na Hotbar e nos controles do Mestre. O servidor
  valida o alvo a até 5 pés, consome a Ação Bônus e um dado e reserva a
  vantagem para o próximo ataque do Guerreiro contra aquele alvo no turno.
  O dado entra no dano em caso de acerto, inclusive nos ataques mágicos,
  e dobra no crítico. A finta expira no fim do turno e ocupa a única
  manobra daquele ataque. Smoke, Chromium e 55 verificações de ataques
  mágicos do Bardo passaram.
- Trabalho de Pés Evasivo pode ser armado na Hotbar para um trajeto
  voluntário. O dado só é gasto depois da validação do movimento. Durante a
  pausa por Reação, a CA do Guerreiro inclui o dado registrado no recibo do
  trajeto. Ataques de arma e mágicos consultam esse recibo. O bônus termina
  quando o trajeto é concluído, interrompido ou cancelado.
- O smoke verificou autorização, gasto único, a CA no ataque de oportunidade
  e o encerramento da proteção. O Chromium conferiu que o próximo trajeto
  enviado inclui a opção e que um movimento posterior não a reutiliza.
- Aparar usa a janela de dano de ataques corpo a corpo com armas ou
  magias. Reduz o dano pelo dado de superioridade mais Destreza antes
  das defesas e dos PV, com piso zero. Com várias parcelas, o jogador
  define qual recebe primeiro a redução. O excedente segue na ordem da
  rolagem. O card oferece a decisão só ao proprietário e preserva a
  identidade de uma fonte oculta. Smoke, Chromium e 55 verificações de
  ataques mágicos do Bardo passaram.
- Contra-ataque usa a fila de Reações após um erro corpo a corpo com
  arma ou magia. O dono pode recusar ou escolher um ataque corpo a corpo
  dentro do alcance. Aceitar gasta uma Reação e um dado, que soma ao dano
  no acerto. O ataque concedido não abre outra janela de Contra-ataque.
  O Mestre confirma alcance indeterminado. Se a origem continuar oculta,
  somente o Mestre vê a janela e pode encerrá-la para adjudicar na mesa.
- O smoke conferiu erro de arma e magia, recusa, gasto, replay e economia.
  O Chromium conferiu a escolha e a confirmação de alcance. Passaram
  53 verificações de regressão de ataques especiais e oportunidade do Bardo.
- Ataque Amplo usa o card de acerto para escolher uma segunda criatura
  a até 5 pés do alvo original e dentro do alcance da arma. Compara o
  total original com a CA do segundo alvo e, se acertar, aplica só o
  dado de superioridade com o tipo de dano da arma. O seletor filtra
  criaturas ocultas. Cenas sem distâncias confirmadas pelo grid exigem
  resolução do Mestre na mesa. O smoke e o Chromium verificaram a escolha,
  o dano isolado, a comparação da CA e o replay.
- Ataque de Empurrão soma o dado ao acerto e abre salvaguarda de
  Força para alvos Grandes ou menores. O Guerreiro escolhe o deslocamento
  em metros, até 4,5 m. Na falha o servidor usa o mesmo motor de geometria
  para deslocar o alvo, preservando seu saldo de Movimento e sem provocar
  ataques de oportunidade. O Mestre adjudica cena sem grid ou quando a
  posição mudou durante a salvaguarda. Desníveis interrompem o trajeto
  automático no último ponto seguro. Smoke e Chromium passaram.
- Ataque de Comando renuncia a um ataque da Ação de Ataque em curso
  ou abre essa Ação se houver saldo. Consome Ação Bônus e superioridade.
  O aliado apto escolhe alvo e arma no card de Reação e executa um só ataque
  com o dado no dano do acerto. Visão e audição incertas ficam sob
  confirmação do Mestre. O smoke e o Chromium conferiram a seleção,
  o ataque à distância, a economia dos dois combatentes e o replay.
- Ataque Manobrado soma o dado ao acerto e convida outro aliado apto.
  A Reação abre a escolha de trajeto no grid com orçamento separado de
  até metade do deslocamento efetivo. O alvo atingido não provoca
  reação contra esse trajeto. Os demais inimigos podem reagir e a
  retomada conserva o saldo concedido. Trajeto com desnível ou
  cena assistida requer adjudicação. Smoke e Chromium passaram.
- Ataque Desarmante soma o dado, oferece a salvaguarda de Força e, na
  falha, move o objeto escolhido das mãos do alvo até os pés dele. O
  servidor mantém a identidade da peça e registra a recuperação confirmada
  pelo Mestre. Objetos de NPC sem identificação inequívoca são resolvidos
  na mesa. O jogador não recebe a lista privada do NPC. Vínculo com Arma
  protege a peça, salvo se o portador estiver incapacitado.

### Cavaleiro Arcano

- Magia de Guerra (7) e Magia de Guerra Aprimorada (18) usam o histórico
  de conjurações concluídas com Ação no turno atual e o executor já usado
  pela Magia de Batalha. O ataque consome somente a Ação Bônus e aparece na
  ficha e na Hotbar durante o combate. Um personagem multiclasse usa um único
  atalho para o ataque após conjuração.
- O smoke de integração somou 35 verificações, incluindo os limites de
  nível, círculo, gasto da Ação Bônus e replay. O Chromium exercitou o
  controle com API simulada.
- O seletor de repertório aplica a lista do Mago, os limites por nível de
  Guerreiro, truques de qualquer escola e até 1/2/3/4 magias de outras
  escolas nos níveis 3/8/14/20. A validação usa as concessões acumuladas.
  O smoke do Guerreiro e o seletor móvel em Chromium passaram.
- O editor de magias do resumo do Level Up grava a concessão original.
  Uma magia de Abjuração ou Evocação pode ocupar uma concessão livre,
  preservando essa liberdade numa troca futura. A escolha nova usa o
  círculo da concessão e uma substituição, a cada nível após o 3º, usa o
  círculo atual da classe. O smoke conferiu a troca única e o limite por
  classe em multiclasse. As fichas legadas preservam as magias válidas e
  recebem as concessões inferidas ao salvar.
- Carga Arcana aproveita o Surto no mesmo turno e permite um teleporte de
  até 9 m, antes ou depois da Ação adicional. Está na Hotbar e no painel do
  Mestre. O destino é informado em metros e revalidado no grid pelo
  servidor, com confirmação do Mestre quando a visão é indeterminada.
  O smoke verificou gastos, alcance, ocupação, permissões e replay. O
  Chromium conferiu o formulário de destino e a confirmação.
- Vínculo com Arma permite anunciar o ritual, confirmá-lo como Mestre,
  manter duas armas identificadas pelo ID do inventário e substituir um
  vínculo. A invocação coloca a arma original do inventário numa mão livre,
  gastando Ação Bônus em combate. O smoke verificou arma mágica, limite,
  permissões, custo e replay. O Chromium conferiu anúncio, confirmação
  e invocação.
- Uma arma derrubada pelo Ataque Desarmante pode ser invocada diretamente
  do chão pelo mesmo ID, inclusive após sair da cena se o Mestre confirmar
  que está no mesmo plano. Quando o item existe em uma posse ou local que o
  servidor não representa, o Mestre adjudica a transferência da arma
  original. O servidor não cria cópias para suprir ausência de registro.
- Golpe Místico marca o alvo de um acerto de arma e impõe desvantagem à
  primeira salvaguarda contra magia do próprio Cavaleiro. A marca é
  individual, expira no fim do turno seguinte e também é encerrada ao fim
  do combate. O smoke conferiu outros conjuradores, consumo único,
  expiração e o novo d20 de Indomável com a mesma desvantagem.

## Aceite manual

A lista de aceite, as evidências do candidato e o procedimento operacional
constam em [Publicação do Guerreiro](guerreiro-publicacao.md).
