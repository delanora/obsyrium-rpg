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
  Faltam salvaguardas de dano, efeitos e condições, solicitadas pelo Mestre
  e livres cuja falha é confirmada pelo Mestre.
- **Proteção.** Falta pausar o ataque antes do d20, adjudicar alcance e visão
  quando necessário, resolver a reação e aplicar a desvantagem.
- O card de Indomável em Concentração e morte passou no Chromium com API
  simulada. Faltam os controles e a validação das demais janelas.

## Ponto de continuidade da implementação integral

O Bloco A está em andamento. O último commit funcional confirmado na
`main` remota é `35abbf1b678a5edc9c20b41f8d0a9e9e3db0ff24`, com Indomável
em Concentração e morte. A suíte isolada de salvaguardas especiais passou
com 39 verificações de Inspiração e Indomável, incluindo concorrência,
replay, saldo, ordem das decisões e efeitos naturais do novo d20.

O ponto exato de retomada é `src/modules/effects/save-inspiration.ts`.
Estender o checkpoint da salvaguarda pendente para uma decisão de Indomável
versionada após a Inspiração e antes de chamar os finalizadores de efeito
e dano. Depois integrar os testes solicitados e livres, e completar Proteção
nos ataques de arma e magia antes do d20. Blocos B, C e D aguardam o fechamento
do Bloco A. Nenhum candidato de publicação foi preparado nesta rodada.
