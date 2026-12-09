# Roadmap — Obsyrium RPG

**Objetivo:** concluir uma plataforma jogável de D&D 5e (PHB 2014), com criação e evolução de personagens, combate, exploração e ferramentas do Mestre.

**Frente atual:** Fase 6.10 — implementação do Bruxo e aceite manual do Guerreiro publicado.

**Status:** ✅ concluído no escopo indicado · 🟡 parcial/em andamento · ⬜ pendente · 🟣 publicado, aguardando aceite · ⏸️ adiado

### Verificação do estado no Git — 07/12/2026

- A referência Git da ativação das extensões do Bardo foi `5d62d38cfb2631218a21fd78e9524402c06f3b85`, confirmada na `main` remota antes da publicação.
- A base do Bárbaro está publicada; o aceite manual continua pendente.
- A base e as extensões do Bardo estão publicadas. O aceite manual e as adjudicações assistidas pelo Mestre seguem conforme `docs/bardo-phb2014.md`.
- Guerreiro, Campeão, Mestre da Batalha e Cavaleiro Arcano foram publicados e validados operacionalmente. O aceite manual está pendente, conforme `docs/guerreiro-publicacao.md`.

## 1. Caminho até a conclusão

| Ordem | Marco | Fases | Estado |
|---|---|---|---|
| 1 | Fundação técnica e regras básicas | 0–2 | ✅ |
| 2 | Inventário, catálogos e descansos | 3–5 | 🟡 |
| 3 | Fundação do motor jogável | 6.1–6.6 | 🟡 avançada |
| 4 | Classes, subclasses e integrações necessárias | 6.10 | 🟡 **Atual** |
| 5 | Consolidação das magias, talentos, raças e reações | 6.5–6.12, 7 | 🟡 |
| 6 | Validação de sessões completas de RPG | 6–7 | 🟡 |
| 7 | Conclusão das ferramentas do Mestre | 8–8.5 | 🟡 / ⏸️ |
| 8 | Compatibilidade e administração | 9 | ⬜ |
| 9 | Consolidação técnica e preparação para produção | 10 | 🟡 |
| 10 | UX, acessibilidade e acabamento final | 11 | 🟡 |

## 2. Checklist linear até a conclusão

### 2.1. Marco 1 — Fundação e motor jogável (Fases 0–6.6)

- [x] Fundação técnica, autenticação, banco de dados e tempo real (0).
- [x] Regras básicas do PHB 2014 (1).
- [x] Estrutura de ficha, criação, progressão, multiclasse e antecedentes (2).
- [x] Fundação de inventário, equipamentos, moedas e catálogos (3–4).
- [x] Descansos e suprimentos de acampamento no escopo atual (5).
- [x] Economia de ações, condições, morte e concentração (6.1–6.4).
- [x] Fundação de efeitos, conjuração, resolução e regras espaciais (6.5–6.6).
- [x] Grid, cenas, movimento, Hotbar e fluxo integrado de combate (6.6M).
- [x] Fundação do bestiário e dos encontros.
- [x] Validação do Golden Path de uma sessão jogável no escopo atual.

### 2.2. Marco 2 — Classes e subclasses (Fase 6.10) — atual

- [x] Bárbaro: implementação dos níveis 1–20 e das subclasses previstas.
- [x] Bárbaro: publicação.
- [ ] Bárbaro: aceite manual.
- [x] Bardo: implementação e publicação da base.
- [x] Bardo: extensões de ataques múltiplos, conjuradores NPCs, exploração, Concentração, morte e Contra-encanto publicadas.
- [x] Bardo: auditoria técnica dos níveis 1–20 e dos Colégios do Conhecimento e da Bravura no escopo documentado.
- [x] Bardo: fechamento das lacunas confirmadas no escopo da entrega.
- [ ] **Bardo: aceite manual.**
- [x] Guerreiro: classe base, Campeão, Mestre da Batalha e Cavaleiro Arcano nos fontes, níveis 1–20.
- [x] Guerreiro: validação integrada e candidato isolado com [manifesto e procedimento](docs/guerreiro-publicacao.md).
- [x] Guerreiro: publicação integral da classe base e dos três arquétipos.
- [ ] **Guerreiro: aceite manual.**
- [ ] Definição da sequência das classes restantes.
- [ ] Fechamento das nove classes restantes (matriz na seção de classes; ordem ainda não definida).
  - [ ] Bruxo.
  - [ ] Clérigo.
  - [ ] Druida.
  - [ ] Feiticeiro.
  - [ ] Ladino.
  - [ ] Mago.
  - [ ] Monge.
  - [ ] Paladino.
  - [ ] Patrulheiro.
- [ ] Validação integrada das 12 classes, subclasses e multiclasse.

### 2.3. Marco 3 — Consolidação do conteúdo e do motor (Fases 3–7)

- [ ] Integrações restantes de inventário, equipamentos, armas e economia (3).
- [ ] Ampliação dos catálogos e compêndio operacional (4).
- [ ] Culinária e preparo de suprimentos (5).
- [ ] Ampliação da cobertura de efeitos e modificadores (6.5).
- [ ] Resultados combinados e efeitos especiais (6.6K).
- [ ] Expansão de visão, iluminação, sentidos especiais, cobertura e altura (6.6L).
- [ ] Passagem de tempo e duração de efeitos fora de combate (6.7).
- [ ] Cobertura restante dos componentes de magia (6.8).
- [ ] Magias especiais (6.9).
- [ ] Características raciais e talentos restantes (6.10).
- [ ] Catálogo PHB executável e resoluções assistidas (6.11).
- [ ] Hotbar ampliada e Grimório do jogador (6.12).
- [ ] Reações especiais e integrações avançadas restantes (7).
- [ ] Validação de habilidades de área, ataques múltiplos e demais habilidades especiais de criaturas.
- [ ] Validação das interações entre classes, raças, talentos, magias e NPCs.
- [ ] Validação de combate, exploração, progressão e descansos em sessões completas.

### 2.4. Marco 4 — Ferramentas do Mestre (Fases 8–8.5)

- [ ] Ampliação dos cadastros, buscas e reutilização de conteúdo (8).
- [ ] Consolidação dos controles administrativos e ferramentas de sessão (8).
- [ ] Confirmação do aceite dos agrupamentos e filtros (8.5.3).
- [ ] Fechamento do aceite da identidade visual das relações (8.5.4.1).
- [ ] Aceite do roteamento inteligente das relações (8.5.4.2).
- [ ] Confirmação da publicação integral e validação do roteamento assíncrono (8.5.4.2.1–3).
- [ ] Destaque e interação relacional (8.5.4.3).
- [ ] Navegação pela câmera e histórico (8.5.4.4).
- [ ] Soundboard e áudio por cena/sessão.
- [ ] Armadilhas com resolução assistida.
- [ ] Consolidação do desempenho, escala, permissões e concorrência do Arquivo.

### 2.5. Marco 5 — Compatibilidade (Fase 9)

- [ ] Importação e exportação de dados.
- [ ] Compatibilidade e migração de conteúdo.
- [ ] Ferramentas administrativas complementares.

### 2.6. Marco 6 — Segurança e consolidação técnica (Fase 10)

- [ ] Consolidação do isolamento dos testes legados.
- [ ] Resolução das regressões conhecidas CB138 e SC14.
- [ ] Alinhamento do repositório com a versão publicada.
- [ ] Consolidação de schema, migrations e Prisma Client.
- [ ] Normalização dos contratos de unidades (pés/metros).
- [ ] Refatoração pontual dos módulos mais complexos.
- [ ] Segurança de acesso, sessões, HTTPS, CORS e uploads.
- [ ] CI, proteção da branch e padronização do código.
- [ ] Observabilidade, backups e validação de recuperação.
- [ ] Escalabilidade para múltiplas mesas (somente se incluída no escopo futuro).

### 2.7. Marco 7 — Experiência e acabamento (Fase 11)

- [ ] Consolidação da navegação e feedback.
- [ ] Responsividade desktop e mobile.
- [ ] Acessibilidade e interação por teclado.
- [ ] Otimização da renderização, carregamento e recursos gráficos.
- [ ] Polimento visual e consistência das interfaces.

### 2.8. Marco 8 — Finalização

- [ ] Aceite integrado das funcionalidades previstas.
- [ ] Validação final de sessões completas e estabilidade.
- [ ] Consolidação da versão estável para a mesa.

## 3. Fundação e sistemas básicos

| Fase | Entrega | Estado |
|---|---|---|
| 0 | Aplicação, autenticação, banco, API e tempo real | ✅ Fundação |
| 1 | Regras e cálculos essenciais do PHB 2014 | ✅ Fundação |
| 2 | Ficha, criação, progressão, multiclasse e antecedentes | ✅ Estrutura |
| 3 | Inventário, equipamentos, armas, moedas e economia | 🟡 Integrações restantes |
| 4 | Catálogos e compêndio operacional | 🟡 Busca, conteúdo e integração mecânica |
| 5 | Descansos curtos/longos, recursos e suprimentos de acampamento | ✅ Escopo atual |
| 5 | Culinária: receitas, ingredientes, preparo e suprimentos | ⬜ |

## 4. Fase 6 — Motor de combate e regras

### 4.1. Fundação mecânica

| Etapa | Entrega | Estado |
|---|---|---|
| 6.1 | Economia de ações, bônus, reações e movimento | ✅ |
| 6.2 | Condições e exaustão | ✅ |
| 6.3 | Zero PV, inconsciência, morte, estabilização e cura | ✅ |
| 6.3.5 | Fundação de reações | ✅ |
| 6.3.6 | Barra de ações | ✅ Fundação |
| 6.4 | Concentração | ✅ |
| 6.5 | Motor de efeitos e modificadores | 🟡 Ampliar cobertura |

### 4.2. Motor de magias e resolução

| Etapa | Entrega | Estado |
|---|---|---|
| 6.6 | Motor de conjuração | 🟡 Avançado |
| 6.6A–H | Repertório, espaços, custos, alvos, componentes e duração | ✅ Fundação |
| 6.6I | Cards de resolução de rolagens | ✅ |
| 6.6J.0 | Testes isolados do motor | ✅ Fundação |
| 6.6J.1 | Dano, cura e salvaguardas | ✅ Escopo atual |
| 6.6J.2 | Resolução com múltiplos alvos | ✅ |
| 6.6J.3 | Áreas de efeito no grid | ✅ Fundação |
| 6.6J.4 | Múltiplos ataques e raios | ✅ Fundação |
| 6.6J.5 | Cobertura | ✅ Casos claros |
| 6.6K | Resultados combinados e efeitos especiais | ⬜ Expansão |
| 6.7 | Duração e passagem de tempo fora de combate | 🟡 |
| 6.8 | Cobertura completa dos componentes de magia | 🟡 |
| 6.9 | Magias com mecânicas especiais | ⬜ Expansão |
| 6.10 | Classes, subclasses, raças e talentos | 🟡 **Atual** |
| 6.11 | Catálogo PHB executável e magias assistidas | 🟡 |
| 6.12 | Hotbar ampliada e Tomo/Grimório do jogador | 🟡 Hotbar; ⬜ Grimório visual |

### 4.3. Espaço, cenas e interface de combate

| Etapa | Entrega | Estado |
|---|---|---|
| 6.6L | Regras espaciais, distância, alcance e ocupação | 🟡 Avançada |
| 6.6L.4.1–4.1.1 | Paredes, obstáculos e cenas por localidade | ✅ Fundação |
| 6.6M.3 | Movimento integrado, registro e tamanhos | ✅ |
| 6.6M.4 | Editor de cenas, grid e paredes | ✅ |
| 6.6M | Ping, elevação, desníveis e terreno difícil | ✅ Fundação |
| 6.6M.5 | Workspace de combate, iniciativa, registro e rolagens | ✅ |
| 6.6M.6 | Dock, Hotbar de 48 slots e seleção de alvos | ✅ |
| 6.6M.7 | Pré-iniciativa e transições de turno | ✅ |
| 6.6M.8 | Interface de morte e sincronização | ✅ |
| 6.6M.9–9.2 | Golden Path, contratos de unidades e saldo de movimento | ✅ Escopo atual |
| 6.6L / 6.6J.3 / 6.6J.5 | Visão, iluminação, sentidos especiais, cantos, frestas, cobertura e altura complexas | 🟡 Expansão |

### 4.4. Bestiário e encontros

- [x] Cadastro de criaturas, NPCs, tokens e visibilidade.
- [x] Habilidades por instância, áreas, salvaguardas, dano e recarga.
- [x] Ataques Múltiplos e Ações Lendárias no escopo atual.
- [x] Preparação, armazenamento e execução de encontros.
- [x] Inclusão e remoção de participantes durante o combate.
- [ ] Validação prática de habilidades de área e composições de ataques na mesa.
- [ ] Expansão de habilidades especiais e integrações restantes.

## 5. Fase 6.10 — Classes do PHB 2014

| Classe | Estado | Próxima entrega |
|---|---|---|
| Bárbaro | 🟣 Níveis 1–20 e subclasses publicados | Aceite manual |
| **Bardo** | 🟣 Base e extensões publicadas no escopo funcional validado | **Aceite manual** |
| Bruxo | 🟡 Magia de Pacto, Arcanum e 19 magias de invocação assistidas, incluindo Correntes de Cárcere com limite por alvo. Invocações de Rajada e da Lâmina, catálogo e troca no Level Up, Livro das Sombras com rituais de Segredos Antigos preservados na reposição, Pacto da Corrente com familiar no grid e toque com Curar Ferimentos, manifestação e dispensa do Pacto da Lâmina. Patronos com listas expandidas, Presença Feérica, Bênção do Corruptor, imunidade a encanto da Arquifada e resistência e reflexo psíquico único do Grande Antigo. Catálogo com marcação de armas mágicas e sencientes | Vínculo e separação da Lâmina, defesa contra dano não mágico, ampliação do toque, demais invocações e características dos patronos |
| Clérigo | 🟡 Cobertura a auditar | Fechamento mecânico |
| Druida | 🟡 Cobertura a auditar | Fechamento mecânico |
| Feiticeiro | 🟡 Cobertura a auditar | Fechamento mecânico |
| Guerreiro | 🟣 Classe base, Campeão, Mestre da Batalha e Cavaleiro Arcano implementados e publicados no escopo de `docs/guerreiro-phb2014.md` | Aceite manual |
| Ladino | 🟡 Cobertura a auditar | Fechamento mecânico |
| Mago | 🟡 Cobertura a auditar | Fechamento mecânico |
| Monge | 🟡 Cobertura a auditar | Fechamento mecânico |
| Paladino | 🟡 Mãos Consagradas publicada | Fechamento mecânico |
| Patrulheiro | 🟡 Cobertura a auditar | Fechamento mecânico |

### 5.1. Marcos de conclusão por classe

- [ ] Características dos níveis 1–20 e subclasses do PHB 2014.
- [ ] Recursos, recuperação, passivas e modificadores.
- [ ] Mecânicas de combate, exploração e multiclasse.
- [ ] Integração com magias, efeitos, reações, ficha e Hotbar.
- [ ] Mecânicas assistidas pelo Mestre nos casos aplicáveis.
- [ ] Validação mecânica, publicação e aceite manual.

### 5.2. Próximos marcos do Bardo

- [x] Regularização das quatro fixtures legadas e typecheck/build integrais do backend.
- [x] Composição isolada das extensões preparada. Typechecks e builds integrais, 173 verificações, histórico persistente e Chromium aprovados.
- [x] Verificação dirigida da expiração de Inspiração, da elegibilidade de Magia de Batalha e da cobertura de Contra-encanto. Áreas com medo ou encanto explícito integram o resolvedor.
- [x] Auditoria técnica dos níveis 1–20 e dos Colégios do Conhecimento e da Bravura, com limites assistidos documentados.
- [x] Fechamento das lacunas confirmadas no escopo da entrega.
- [x] Publicação das extensões e validação operacional em 06/12/2026.
- [ ] Aceite manual da classe.

### 5.3. Consolidação do conteúdo jogável

- [ ] Fechamento das demais classes e subclasses (sequência a definir).
- [ ] Fechamento das características raciais e dos talentos.
- [ ] Ampliação das magias executáveis e das resoluções assistidas.
- [ ] Grimório visual: preparo, conjuração e navegação entre magias.
- [ ] Validação das interações entre classes, raças, talentos, magias e NPCs.

## 6. Fase 7 — Reações e combate avançado

- [x] Ataques de oportunidade, alcance e janelas de reação.
- [x] Hostilidade, duelos e testes de personagens assumidos pelo Mestre.
- [x] Conjurador de Guerra no escopo de magias executáveis.
- [ ] Ampliação das reações especiais: Shield, Counterspell, Protection e Ready.
- [ ] Consolidação das demais reações e interações exigidas pelo PHB 2014.
- [ ] Validação integrada de combate e exploração em sessões completas.

## 7. Fases 8 e 8.5 — Ferramentas do Mestre

### Fase 8 — Compêndio e gestão

- [x] Fundação de bestiário, itens, localidades e encontros.
- [ ] Ampliação de cadastros, buscas e reutilização de conteúdo.
- [ ] Consolidação dos controles administrativos e ferramentas de sessão.

### Fase 8.5 — Arquivo do Mestre (expansão adiada)

| Etapa | Entrega | Estado |
|---|---|---|
| 8.5.1 | Fundação do Arquivo | ✅ |
| 8.5.2.1–2 | Expansão, recolhimento, distribuição radial e âncoras | ✅ |
| 8.5.2.2.1–3 | Consulta narrativa, preferências, câmera e editor | ✅ Fundação |
| 8.5.2.3–4 | Animação, reserva adaptativa e expansão multinível | ✅ Escopo funcional |
| 8.5.3 | Agrupamentos e filtros | 🟣 Aceite a confirmar |
| 8.5.4.1 | Identidade visual das relações | 🟣 Aceite parcial |
| 8.5.4.2 | Roteamento inteligente de relações | 🟣 Aceite pendente |
| 8.5.4.2.1–3 | Estabilidade e roteamento assíncrono | 🟡 Publicação integral a confirmar |
| 8.5.4.3 | Destaque e interação relacional | ⏸️ |
| 8.5.4.4 | Navegação pela câmera e histórico | ⏸️ |
| 8.5 | Soundboard e áudio por cena/sessão | ⏸️ |
| 8.5 | Armadilhas com resolução assistida | ⏸️ |
| 8.5 | Desempenho, escala, permissões e concorrência | 🟡 |

## 8. Fase 9 — Compatibilidade e conteúdo complementar

- [ ] Importação e exportação de dados.
- [ ] Compatibilidade e migração de conteúdo.
- [ ] Ferramentas administrativas complementares.

## 9. Fase 10 — Segurança, produção e consolidação técnica

| Entrega | Estado |
|---|---|
| Backups, recuperação e publicação controlada | ✅ Fundação |
| Isolamento dos testes e proteção dos dados da campanha | 🟡 Consolidação do legado |
| Resolução das regressões conhecidas CB138 e SC14 | ⬜ |
| Alinhamento entre repositório e composição publicada | 🟡 |
| Consolidação de schema, migrations e Prisma Client | 🟡 |
| Normalização dos contratos de unidades (pés/metros) | ⬜ |
| Refatoração pontual dos módulos de maior complexidade | 🟡 |
| Segurança de acesso, sessões, HTTPS, CORS e uploads | 🟡 |
| CI, proteção da branch e padronização do código | ⬜ |
| Observabilidade e validação de recuperação | 🟡 |
| Escalabilidade para múltiplas mesas | ⬜ Expansão futura, se incluída no escopo |

## 10. Fase 11 — UX, acessibilidade e acabamento

- [x] Fundação da identidade visual e das interfaces de jogo.
- [x] Bandeja de dados, animações e recursos sonoros no escopo atual.
- [ ] Consolidação da experiência de navegação e feedback.
- [ ] Responsividade em desktop e dispositivos móveis.
- [ ] Acessibilidade e interação por teclado.
- [ ] Otimização de renderização, carregamento e recursos gráficos.
- [ ] Polimento visual e consistência das interfaces.

## 11. Marcos finais do projeto

| Marco | Estado |
|---|---|
| Núcleo de uma sessão jogável | ✅ Fundação validada |
| 12 classes PHB 2014 mecanicamente concluídas | 🟡 |
| Conteúdo PHB previsto integrado ao motor | 🟡 |
| Combate e exploração validados em sessões reais | 🟡 |
| Ferramentas do Mestre concluídas no escopo previsto | 🟡 |
| Compatibilidade e administração concluídas | ⬜ |
| Segurança, estabilidade e recuperação consolidadas | 🟡 |
| UX, acessibilidade e acabamento concluídos | 🟡 |
| Validação final e versão estável para a mesa | ⬜ |
