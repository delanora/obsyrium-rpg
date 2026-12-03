# Bardo PHB 2014 — execução por classe

Início em 02/12/2026, após a publicação autorizada do Bárbaro. Escopo da classe:
níveis 1–20, Colégios do Conhecimento e da Bravura, combate e exploração.
Este documento distingue o primeiro bloco validado dos recursos ainda pendentes;
não declara a classe inteira concluída ou publicada.

Referência principal: [Classes das Regras Básicas 2014, seção Bardo](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/classes#Bard).
Não usar a classe de 2024 nem o SRD 5.2.

## Decisão do responsável

Segredos Mágicos permitirá escolher de todo o catálogo PHB 2014. Magias ainda
sem execução automática deverão ser claramente marcadas para resolução assistida
pelo Mestre, sem ocultar opções legítimas. A automação será ampliada por lotes.
Essa escolha não autoriza apresentar magia assistida como execução automática.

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
| Canção de Descanso | Pendente: integrar ao gasto real de Dados de Vida, uma cura adicional elegível por descanso, sem cura gratuita ou duplicada. |
| Contra-encanto | Pendente: apresentação com Ação, audição/alcance e encerramento. Não é magia de concentração; o comentário legado não constitui regra. |
| Segredos Mágicos | Pendente: escolhas no nível correto, lista de qualquer classe e fonte de Bardo. As escolhas normais contam no limite de conhecidas; as adicionais do Conhecimento não contam. |
| Palavras de Interrupção | Pendente: Reação e uso de Inspiração após a rolagem e antes do veredito/dano, com alcance, audição, visão e imunidade a encanto. |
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
