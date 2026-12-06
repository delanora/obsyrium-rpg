# Guerreiro PHB 2014 — classe base e Campeão

## Cobertura entregue nos fontes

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

## Pendências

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
  recebe apenas a rolagem definitiva. Falta o fluxo de decisão reservado.
- **Proteção.** Falta pausar o ataque antes do d20, adjudicar alcance e visão
  quando necessário, resolver a reação e aplicar a desvantagem.
- Os controles de Indomável em Concentração, morte e cards de salvaguarda
  passaram no Chromium com API simulada. As demais janelas aguardam integração.

## Ponto de continuidade da implementação integral

O Bloco A está em andamento. O último commit funcional confirmado na
`main` remota é `ecd704d4f08349db49dcc6a36b7fa6bbfc478361`.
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

Retomar em `src/modules/effects/save-inspiration.ts`, na exclusão inicial de
salvaguardas privadas de personagens em `rollInspiredEffectSave`. O checkpoint
reservado deve oferecer ao proprietário apenas o convite autorizado, sem
projetar a rolagem provisória, e preservar a audiência do resultado final.
Depois integrar o mesmo contrato às salvaguardas solicitadas e concluir
Proteção antes do d20 nos ataques de arma e magia. Blocos B, C e D aguardam
o fechamento do Bloco A.
