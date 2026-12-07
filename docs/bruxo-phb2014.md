# Bruxo PHB 2014 — implementação

| Frente | Cobertura |
|---|---|
| Classe base | Magia de Pacto e Mestre Místico. Recuperação de espaços e recibo de Mestre Místico gravados na mesma transação |
| Rajada Mística | Ataques independentes por raio, com 1–4 raios pelo nível total. O plano de alvos admite repetição e fica gravado com a ordem da conjuração |
| Invocações com executor | Influência Sedutora, Rajada Agonizante e Lança Mística. As duas invocações de Rajada exigem o truque no aprendizado |
| Patronos | As listas expandidas de Arquifada, Corruptor e Grande Antigo oferecem aprendizado, dentro do limite normal do Bruxo. Uma escolha antiga fora da lista continua visível, mas requer correção no repertório para ser conjurável |
| Dádivas | Escolha inicial catalogada. Pactos da Corrente, da Lâmina e do Grimório aguardam as mecânicas específicas |
| Arcanum Místico | Escolha nos níveis 11/13/15/17, com seleção única para fichas legadas. O Mestre confirma a conjuração assistida. O servidor valida componentes, registra Concentração e consome o uso separado de cada círculo, sem gastar espaços |
| Características dos patronos | Escudo Mental já oferece resistência psíquica. Os gatilhos e demais execuções continuam pendentes |

## Decisão sobre o familiar

O jogador comandará o familiar do Pacto da Corrente, com direito de intervenção
do Mestre. O familiar terá iniciativa própria. A exceção de ataque dependerá
da renúncia a um ataque da Ação de Ataque do Bruxo e do gasto da Reação do
familiar. Esta decisão ainda aguarda integração ao combate.

## Limites do Arcanum Místico

O Mestre adjudica os efeitos específicos da magia. Ações e Ações Bônus
são validadas no turno atual. A conclusão de conjurações longas fica
disponível fora de combate, mediante confirmação do tempo pelo Mestre.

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

Publicação e aceite manual pendentes.
