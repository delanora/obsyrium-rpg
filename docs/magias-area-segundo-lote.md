# Segundo lote de dano: cones e linha — PHB 2014

Implementação de 30/11/2026, revisão final em 01/12/2026. Entrega de código;
não inclui publicação, restart, migration ou geração de Prisma Client.

| Magia no catálogo | Área | Salvaguarda | Dano base | Espaço superior |
|---|---|---|---|---|
| Mãos Flamejantes (`burning-hands`) | cone de 15 pés | Destreza | 3d6 fogo, nível 1 | +1d6 por nível |
| Raio (`lightning-bolt`) | linha de 100 × 5 pés | Destreza | 8d6 elétrico, nível 3 | +1d6 por nível |
| Cone de Frio (`cone-of-cold`) | cone de 60 pés | Constituição | 8d8 frio, nível 5 | +1d8 por nível |

Sucesso reduz o dano à metade, arredondando para baixo. O servidor rola uma
única vez para a área, aguarda as salvaguardas e reutiliza resistência,
imunidade, concentração, morte e resolução já existentes. Aliados também podem
ser atingidos. Espaço e Ação são consumidos no commit, inclusive em área vazia;
repetir a operação não repete custo nem dano. NPCs com perfil explícito não
precisam declarar nível de truque para estas magias de nível.

## Integração espacial e interface

Cones e linhas de origem pessoal passam pelo mesmo avaliador geométrico das
áreas de criaturas. A convenção espacial do aplicativo usa o centro do footprint
do conjurador como origem e uma entidade de referência para indicar a direção.
Dimensões vêm da definição, nunca do cliente. A interface apresenta metros;
a geometria permanece em pés. O ponto de origem pode ser incluído explicitamente.

O seletor de conjuração oferece direção, espaço e inclusão da origem. Não é um
editor gráfico de ângulo livre. A lista usa instâncias do combate, distinguindo
cópias do mesmo template. Tokens ocultos não aparecem ao jogador; recibos e
intenções também filtram identidades e resultados privados.

Informação espacial desconhecida permanece sob decisão explícita do Mestre,
com nomes dos candidatos e escolha de inclusão/exclusão. Falha geométrica
autoritativa não pode ser sobrescrita. A geometria completa de outras formas,
origens pontuais e propagação tridimensional não é declarada resolvida.

Ao reconstruir uma intenção de área, os atingidos derivados não são reenviados
como seleção do cliente. Retries concorrentes convergem para o mesmo cast,
sem uma espera pelo Mestre quando não existe decisão pendente.

## Adjudicação aceita

O responsável escolheu manter a validação somática geral em Mãos Flamejantes:
uma mão livre e a exceção existente de Conjurador de Guerra. O gesto específico
com duas mãos fica sob decisão do Mestre. Incendiar objetos e o cadáver
congelado de Cone de Frio permanecem narrativos; não foi criado motor de objetos.

## Evidências e limites

- 92 verificações novas em HTTP/PostgreSQL descartáveis: custos, snapshots,
  instâncias, privacidade, salvaguardas, resistência, área vazia, concorrência,
  rollback transacional de dano e retomada após falha injetada.
- 390 regressões selecionadas: truques (67), oportunidades (34), ataques de
  arma (54), Inspiração em dano (37), salvaguardas de efeito (35), decisão
  pós-d20 (32), concessão (55), Surto (24), Sopro (24) e áreas de criaturas (28).
- Chromium com API simulada: direção e payload, espaço, celular e adjudicação
  do Mestre. Não equivale a aceite em produção.
- Suíte ampla: 604 verificações aprovadas e duas falhas anteriores, CB138 e
  SC14. A verificação estrutural CB193 acompanha o novo adaptador espacial.
- Typechecks e builds executados somente no espelho isolado. O build não
  publica artefatos nem reinicia o serviço.
- 29 caminhos WIP preservados: hashes originais e normalização das mudanças
  próprias já integradas nos arquivos compartilhados. Os 977 artefatos ativos
  conferem com o manifesto protegido. O índice contém somente este lote.

Sem fixtures mutáveis da campanha. O escopo não inclui Grimório animado,
magias de Reação ou novas regras de Inspiração. A publicação e o aceite manual
continuam pendentes.
