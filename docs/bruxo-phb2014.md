# Bruxo PHB 2014 — implementação

| Frente | Cobertura |
|---|---|
| Classe base | Magia de Pacto e Mestre Místico. Recuperação de espaços e recibo de Mestre Místico gravados na mesma transação |
| Rajada Mística | Ataques independentes por raio, com 1–4 raios pelo nível total. O plano de alvos admite repetição e fica gravado com a ordem da conjuração |
| Invocações com executor | Influência Sedutora, Rajada Agonizante, Lança Mística e Rajada Repulsiva. As três invocações de Rajada exigem o truque no aprendizado |
| Catálogo e substituição de invocações | Opções do PHB 2014 e troca opcional ao subir um nível de Bruxo. O servidor valida os pré-requisitos do novo nível e grava a troca para reversão. Opções sem executor estão identificadas para adjudicação pelo Mestre |
| Patronos | As listas expandidas de Arquifada, Corruptor e Grande Antigo oferecem aprendizado, dentro do limite normal do Bruxo. Uma escolha antiga fora da lista continua visível, mas requer correção no repertório para ser conjurável |
| Dádivas | O Pacto do Grimório concede três truques pelo Livro das Sombras. O Pacto da Corrente registra um familiar por ritual assistido na aba Magias. Controle em combate e Pacto da Lâmina pendentes |
| Arcanum Místico | Escolha nos níveis 11/13/15/17, com seleção única para fichas legadas. O Mestre confirma a conjuração assistida. O servidor valida componentes, registra Concentração e consome o uso separado de cada círculo, sem gastar espaços |
| Características dos patronos | Escudo Mental já oferece resistência psíquica. Os gatilhos e demais execuções continuam pendentes |

## Pacto da Corrente

O jogador anuncia Encontrar Familiar na aba Magias e escolhe forma e natureza.
O Mestre confirma 70 minutos e um espaço desocupado a até 3 m. O servidor
verifica Concentração, tempo, componentes de 10 PO e, em combate, o gasto de
uma Ação por turno durante o ritual. A conclusão consome os componentes sem
gastar espaço de magia. Conjurar novamente conserva a identidade do familiar.

O jogador comandará o familiar do Pacto da Corrente, com direito de intervenção
do Mestre. O familiar terá iniciativa própria. A exceção de ataque dependerá
da renúncia a um ataque da Ação de Ataque do Bruxo e do gasto da Reação do
familiar. Estão pendentes a entrada do familiar no grid, a conjuração sem
ritual, o ciclo de presença e as demais interações do familiar.

## Limites do Arcanum Místico

O Mestre adjudica os efeitos específicos da magia. Ações e Ações Bônus
são validadas no turno atual. A conclusão de conjurações longas fica
disponível fora de combate, mediante confirmação do tempo pelo Mestre.

## Livro das Sombras

O jogador escolhe três truques distintos na aba Magias. Eles usam Carisma e
ficam disponíveis enquanto o livro correspondente estiver no inventário, sem
ocupar vagas de truques conhecidos. Se o livro for perdido, o Mestre pode
confirmar uma hora de cerimônia e emitir uma nova cópia com as mesmas escolhas.
O vínculo anterior perde a validade. Quando o Mestre confirma a morte, o
livro se desfaz em cinzas na mesma escrita do ciclo de morte. Voltar à vida
preserva as escolhas, mas exige outra cerimônia para recuperar o livro.
A invocação Livro dos Segredos Antigos continua pendente.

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

Publicação e aceite manual pendentes.
