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
  validadas. Faltam a decisão pós-falha, a rerrolagem autoritativa e sua
  integração com as salvaguardas, inclusive após Inspiração de Bardo.
- **Proteção.** Falta pausar o ataque antes do d20, adjudicar alcance e visão
  quando necessário, resolver a reação e aplicar a desvantagem.
- Os controles, a validação em Chromium e a cobertura de privacidade dessas
  duas decisões dependem da integração dos resolvedores. O fechamento da
  classe base e do Campeão permanece em andamento.
