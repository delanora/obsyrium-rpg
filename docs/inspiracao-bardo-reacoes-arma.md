# Inspiração de Bardo — oportunidades e ataques preparados

Entrega de 30/11/2026, sobre o lote `b068053`. Amplia a continuação de armas de `a9ba693` sem criar outro resolvedor de ataque, outra economia de Reação ou outra fila de movimento.

## Comportamento

Ataques de oportunidade de personagens agora podem aguardar Inspiração após o d20. O ataque já gastou uma Reação; Ação e Ataque Extra não entram nesse gasto. A oportunidade original permanece pendente e o movimento continua no ponto da interrupção. O read model deixa de oferecer outro clique de ataque, inclusive após reconectar, e o registro oferece a decisão ao dono. O Mestre continua podendo cancelar sem devolver a Reação.

Usar ou recusar chama o mesmo pipeline de ataque/dano, com o d20 e os modificadores já persistidos. A finalização de oportunidade foi extraída para um helper único, usado tanto no ataque imediato quanto na retomada. Só depois do dano esse helper revalida e continua o movimento. Se o alvo cair, interrompe; se houver outra oportunidade, mantém a pausa e a ordem da fila. A visualização de movimento só é publicada após o commit, sem repetir em replay.

Ataques de arma preparados também usam a janela pós-d20: a Ação anterior de Preparar permanece gasta, a execução gasta a Reação uma vez e limpa a preparação. Retomar a decisão não cobra novamente nem inventa um movimento. O gatilho da preparação continua assistido, como no executor anterior.

O checkpoint existente de arma recebe somente o vínculo opcional com a oportunidade. Um marcador no JSON de resolução da própria ReactionOpportunity identifica o ataque comprometido; não há tabela, fila ou migration nova. Fonte, alvo, turno, versões, vínculo e recibos continuam conferidos no servidor. A guarda mecânica também cobre a transação própria de recusa/adjudicação de oportunidade. Somente o dono usa/recusa a Inspiração; o Mestre pode cancelar o ataque e destravar o movimento pela mesma retomada canônica.

Consumo de Inspiração, dano, consequências, fechamento da oportunidade, retomada e recibo são atômicos. Falha ao mover reverte o consumo e o dano, preservando o d20 e a Reação já comprometidos na transação inicial. O encerramento do combate cancela a janela e o movimento. Críticos/erros automáticos continuam sem janela inútil. CA/PV privados e políticas existentes de alvo oculto permanecem no pipeline compartilhado.

## Validação

- 34 verificações novas em serviço/HTTP/PostgreSQL, com fixture própria de movimento: custo único, fora do turno, d20 persistido, pausa, reconexão, read model, autorização, recusa, cancelamento, replay do ataque e da decisão, concorrência, crítico, alteração em voo, queda do alvo, fila com dois reatores, ataque preparado e término.
- Trigger de falha restrito ao ID de um combatente da fixture no schema descartável comprova rollback conjunto de consumo, dano e fechamento da oportunidade quando a retomada falha. Removido em finally; o erro esperado está no log do servidor próprio.
- 304 regressões selecionadas: armas/Inspiração (54), lote de truques/ataque mágico (67), dano/áreas (37), saves de efeito (35), testes solicitados (32), concessão (55) e Surto (24).
- Typechecks e builds frontend/backend somente no espelho `/root/validacao-sopro`; 1.275 hashes no manifest. Suíte ampla: 604 aprovadas, duas falhas anteriores CB138/SC14, sem falha nova. Avisos anteriores do build permanecem.
- O card é o mesmo da entrega anterior; esta extensão não altera sua UI. A validação Chromium da entrega anterior é distinta destas provas de serviço/HTTP e não substitui aceite manual de uma sessão de jogo. O coletor de eventos do smoke é um broadcaster de fixture, não um teste WebSocket.

Cluster exclusivo na porta 55439, schema `smoke_cure_wounds`, aplicação própria na 3309, IDs próprios e cleanup seletivo; contagens vazias antes/depois. Sem fixtures reais, schema/migrations, geração Prisma, deploy ou restart de produção. WIPs e artefatos ativos preservados.

## Limites e continuidade

Não amplia a Inspiração a magias de Reação, ataques mágicos múltiplos, NPCs, concentração, morte ou testes livres. Ataques lendários e outros hooks especiais continuam fora da janela de Inspiração. O novo Grimório visual e novos lotes de magias não fazem parte desta entrega. Não representa conclusão de todos os recursos de combate.

Rollback futuro precisa reconhecer os checkpoints e marcadores de oportunidades comprometidas, ou concluir/cancelar as pendências antes de trocar o backend. Não limpar JSON/recibos nem devolver Reações indiscriminadamente. Consulta de pendências em histórico extenso e desempenho não foram perfilados. Publicação e aceite em produção permanecem separados de commit/push.
