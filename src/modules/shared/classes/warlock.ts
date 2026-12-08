import type {
  ClassDefinition,
  ClassFeatureDefinition,
  FeatureChoiceOption,
  SubclassDefinition,
} from './types.js';
import { allSpells } from '../spells/index.js';
import { MAGIAS_DE_INVOCACAO } from '../warlock-invocation-spells.js';

/**
 * Bruxo (Warlock) — PHB 2014.
 *
 * O bruxo escolhe o Patrono JÁ no nível 1 — junto do Feiticeiro e do Clérigo, é
 * uma das classes em que a subclasse faz parte do pacote inicial. Por isso o
 * assistente de criação pede o patrono no passo da classe.
 *
 * DÁDIVA DO PACTO (3): escolha entre Lâmina, Corrente e Grimório (padrão de
 * `choice`, como a Metamagia do feiticeiro). A escolha fica em
 * `classState.choices['pact-boon']` e é ela que libera as invocações com
 * `requiresPact` (Lâmina Sedenta, Sorvedouro de Vida, Livro dos Segredos...).
 *
 * INVOCAÇÕES MÍSTICAS: crescem nos níveis 2 (2 opções), 5, 7, 9, 12, 15 e 18
 * (1 cada), como a Metamagia. As opções com `requiresLevel`/`requiresPact` só
 * aparecem quando o pré-requisito é atendido (o servidor também recusa).
 *
 * ARCANUM MÍSTICO: uma magia de cada círculo de 6 a 9 nos níveis 11, 13, 15 e 17.
 */

// ---------------------------------------------------------------------------
// Dádiva do Pacto (nível 3)
// ---------------------------------------------------------------------------

const PACT_BOON_OPTIONS: FeatureChoiceOption[] = [
  {
    key: 'blade',
    name: 'Pacto da Lâmina',
    description:
      'Com uma ação, você manifesta uma arma de pacto corpo a corpo numa mão vazia. Você é proficiente com ela enquanto a empunha, e ela conta como mágica para superar defesas contra ataques e dano não mágicos. Dispensá-la não exige ação. Um ritual de uma hora pode transformar uma arma mágica em sua arma de pacto.',
  },
  {
    key: 'chain',
    name: 'Pacto da Corrente',
    description:
      'Você aprende Encontrar Familiar sem ocupar vaga de magia conhecida e pode conjurá-la como ritual. Também pode escolher uma forma especial: diabrete, pseudodragão, quasit ou sprite. Ao usar a Ação de Ataque, pode renunciar a um ataque para o familiar atacar com sua Reação.',
  },
  {
    key: 'tome',
    name: 'Pacto do Grimório',
    description:
      'Escolha três truques de quaisquer listas de classe para seu Livro das Sombras. Você pode conjurá-los como truques de Bruxo enquanto estiver com o livro, sem ocupar seu limite normal.',
  },
];

// ---------------------------------------------------------------------------
// Invocações Místicas (PHB 2014)
// ---------------------------------------------------------------------------

function conjuracaoPorInvocacao(key: string, name: string, description: string, requiresLevel?: number): FeatureChoiceOption {
  return { key, name, description, requiresLevel,
    ...(MAGIAS_DE_INVOCACAO[key]?.espacoDePacto ? {
      effect: { type: 'resource', id: key, name, resource: { name, max: 1, recharge: 'long' } },
    } : {}),
  };
}

const ELDRITCH_INVOCATION_OPTIONS: FeatureChoiceOption[] = [
  {
    key: 'agonizing-blast',
    name: 'Rajada Agonizante',
    description: 'Some seu modificador de Carisma ao dano de cada acerto de Rajada Mística.',
    requiresSpell: 'eldritch-blast',
  },
  {
    key: 'eldritch-spear',
    name: 'Lança Mística',
    description: 'O alcance de Rajada Mística passa a 90 m (300 pés).',
    requiresSpell: 'eldritch-blast',
  },
  {
    key: 'beguiling-influence',
    name: 'Influência Sedutora',
    description: 'Você ganha proficiência nas perícias Enganação e Persuasão.',
    effect: { type: 'skillProficiency', targets: ['deception', 'persuasion'] },
  },
  {
    key: 'devils-sight',
    name: 'Visão do Abismo',
    description: 'Você enxerga normalmente na escuridão — mágica ou não — a até 36 m (120 pés).',
  },
  {
    key: 'eyes-of-the-rune-keeper',
    name: 'Olhos do Guardião de Runas',
    description: 'Você consegue ler toda escrita.',
  },
  {
    key: 'gaze-of-two-minds',
    name: 'Olhar de Duas Mentes',
    description:
      'Com uma ação, você toca num humanoide voluntário e percebe pelos sentidos dele até o fim do seu próximo turno; mantém a ligação com ações nos turnos seguintes enquanto ele estiver no mesmo plano. Enquanto percebe pelos sentidos dele, você fica cego e surdo aos seus próprios arredores.',
  },
  {
    key: 'one-with-shadows',
    name: 'Um com as Sombras',
    description:
      'Em penumbra ou escuridão, você usa a ação para ficar invisível até se mover ou fazer uma ação ou reação.',
    requiresLevel: 5,
  },
  {
    key: 'thirsting-blade',
    name: 'Lâmina Sedenta',
    description:
      'Ao usar a ação de Ataque, você ataca duas vezes com a sua arma de pacto em vez de uma.',
    requiresLevel: 5,
    requiresPact: 'blade',
  },
  {
    key: 'lifedrinker',
    name: 'Sorvedouro de Vida',
    description:
      'Quando acertar uma criatura com a sua arma de pacto, ela sofre dano necrótico extra igual ao seu modificador de Carisma (mínimo 1).',
    requiresLevel: 12,
    requiresPact: 'blade',
  },
  {
    key: 'voice-of-the-chain-master',
    name: 'Voz do Mestre das Correntes',
    description:
      'Enquanto perceber pelos sentidos do seu familiar, você pode falar com a sua voz pela boca dele. Você também pode falar telepaticamente com o familiar desde que estejam no mesmo plano de existência.',
    requiresPact: 'chain',
  },
  {
    key: 'witch-sight',
    name: 'Visão de Bruxa',
    description:
      'Você enxerga a forma verdadeira de qualquer criatura a até 9 m (30 pés) que esteja disfarçada por magia ou transformação.',
    requiresLevel: 15,
  },
  {
    key: 'repelling-blast', name: 'Rajada Repulsiva', requiresSpell: 'eldritch-blast',
    description: 'A cada acerto da Rajada Mística, escolha se empurra o alvo até 3 m (10 pés) em linha reta para longe de você.',
  },
  {
    key: 'book-of-ancient-secrets', name: 'Livro dos Segredos Antigos', requiresPact: 'tome',
    description: 'Comece com dois rituais de 1º círculo de quaisquer classes no Livro das Sombras. Com o livro, pode conjurá-los como rituais, assim como magias rituais de Bruxo que já conhece. Pode copiar rituais até metade do seu nível de Bruxo, arredondada para cima. Cada círculo custa 2 horas e 50 PO.',
  },
  {
    key: 'chains-of-carceri', name: 'Correntes de Cárcere', requiresLevel: 15, requiresPact: 'chain',
    description: 'Conjure Imobilizar Monstro em um celestial, elemental ou ínfero sem gastar espaço nem materiais. Cada criatura só pode ser alvo desta invocação uma vez por descanso longo.',
  },
  conjuracaoPorInvocacao('armor-of-shadows', 'Armadura de Sombras', 'Conjure Armadura Arcana em si mesmo à vontade, sem espaço de magia ou componentes materiais.'),
  conjuracaoPorInvocacao('ascendant-step', 'Passo Ascendente', 'Conjure Levitação em si mesmo à vontade, sem espaço de magia ou componentes materiais.', 9),
  conjuracaoPorInvocacao('beast-speech', 'Fala Bestial', 'Conjure Falar com Animais à vontade, sem gastar espaço de magia.'),
  conjuracaoPorInvocacao('bewitching-whispers', 'Sussurros Enfeitiçantes', 'Conjure Compulsão com um espaço de Bruxo, uma vez por descanso longo.', 7),
  conjuracaoPorInvocacao('dreadful-word', 'Palavra Terrível', 'Conjure Confusão com um espaço de Bruxo, uma vez por descanso longo.', 7),
  conjuracaoPorInvocacao('eldritch-sight', 'Visão Mística', 'Conjure Detectar Magia à vontade, sem gastar espaço de magia.'),
  conjuracaoPorInvocacao('fiendish-vigor', 'Vigor Infernal', 'Conjure Vitalidade Falsa em si mesmo no 1º círculo, à vontade, sem espaço de magia ou componentes materiais.'),
  conjuracaoPorInvocacao('mask-of-many-faces', 'Máscara de Muitos Rostos', 'Conjure Disfarçar-se à vontade, sem gastar espaço de magia.'),
  conjuracaoPorInvocacao('master-of-myriad-forms', 'Mestre de Miríades de Formas', 'Conjure Alterar-se à vontade, sem gastar espaço de magia.', 15),
  conjuracaoPorInvocacao('minions-of-chaos', 'Lacaios do Caos', 'Conjure Conjurar Elemental com um espaço de Bruxo, uma vez por descanso longo.', 9),
  conjuracaoPorInvocacao('mire-the-mind', 'Atoleiro da Mente', 'Conjure Lentidão com um espaço de Bruxo, uma vez por descanso longo.', 5),
  conjuracaoPorInvocacao('misty-visions', 'Visões Nebulosas', 'Conjure Imagem Silenciosa à vontade, sem espaço de magia ou componentes materiais.'),
  conjuracaoPorInvocacao('otherworldly-leap', 'Salto Sobrenatural', 'Conjure Salto em si mesmo à vontade, sem espaço de magia ou componentes materiais.', 9),
  conjuracaoPorInvocacao('sculptor-of-flesh', 'Escultor de Carne', 'Conjure Metamorfose com um espaço de Bruxo, uma vez por descanso longo.', 7),
  conjuracaoPorInvocacao('sign-of-ill-omen', 'Sinal de Mau Agouro', 'Conjure Rogar Maldição com um espaço de Bruxo, uma vez por descanso longo.', 5),
  conjuracaoPorInvocacao('thief-of-five-fates', 'Ladrão dos Cinco Destinos', 'Conjure Perdição com um espaço de Bruxo, uma vez por descanso longo.'),
  conjuracaoPorInvocacao('visions-of-distant-realms', 'Visões de Reinos Distantes', 'Conjure Olho Arcano à vontade, sem gastar espaço de magia.', 15),
  conjuracaoPorInvocacao('whispers-of-the-grave', 'Sussurros da Sepultura', 'Conjure Falar com os Mortos à vontade, sem gastar espaço de magia.', 9),
];

const invocacoesImplementadas = new Set([
  'agonizing-blast', 'beguiling-influence', 'eldritch-spear', 'repelling-blast', 'thirsting-blade', 'lifedrinker',
]);

/** Recurso de 1 uso por descanso (as características de patrono, em geral). */
function restResource(id: string, name: string, recharge: 'short' | 'long' = 'short') {
  return {
    type: 'resource' as const,
    id,
    name,
    resource: { name, recharge, max: 1 },
  };
}

/** Uma característica de Invocação Mística no nível dado. */
function invocationFeature(id: string, level: number, count: number): ClassFeatureDefinition {
  return {
    id,
    name: count > 1 ? 'Invocações Místicas' : 'Invocação Mística Adicional',
    level,
    description:
      count > 1
        ? 'Você aprende duas Invocações Místicas à sua escolha. Algumas exigem um nível mínimo ou uma Dádiva do Pacto específica e só aparecem quando o pré-requisito é atendido; passe o mouse para ver o que cada uma faz.'
        : 'Você aprende uma Invocação Mística adicional à sua escolha. Passe o mouse sobre cada opção para ver o que ela faz.',
    choice: {
      count,
      options: ELDRITCH_INVOCATION_OPTIONS.map(opcao => invocacoesImplementadas.has(opcao.key) ? opcao : ({
        ...opcao, description: `${opcao.description} Use com adjudicação do Mestre.`,
      })),
      excludeChosen: true,
    },
  };
}

function arcanumFeature(circulo: number, level: number): ClassFeatureDefinition {
  const id = `mystic-arcanum-${circulo}`;
  const name = `Arcanum Místico (${circulo}º)`;
  return {
    id,
    name,
    level,
    description: `Escolha uma magia de ${circulo}º círculo da lista do Bruxo. Você pode conjurá-la sem gastar espaço uma vez por descanso longo.`,
    choice: { count: 1, options: allSpells()
      .filter(spell => spell.level === circulo && spell.classes.includes('warlock'))
      .map(spell => ({ key: spell.id, name: spell.namePt, description: spell.description })) },
    effect: restResource(id, name, 'long'),
  };
}

const WARLOCK_FEATURES: ClassFeatureDefinition[] = [
  invocationFeature('eldritch-invocations', 2, 2),
  {
    id: 'pact-boon',
    name: 'Dádiva do Pacto',
    level: 3,
    description:
      'O seu patrono concede um dom pela sua lealdade: você escolhe entre o Pacto da Lâmina, o Pacto da Corrente e o Pacto do Grimório. Passe o mouse sobre cada opção para ver o que ela faz.',
    choice: { count: 1, options: PACT_BOON_OPTIONS },
  },
  invocationFeature('eldritch-invocations-5', 5, 1),
  invocationFeature('eldritch-invocations-7', 7, 1),
  invocationFeature('eldritch-invocations-9', 9, 1),
  arcanumFeature(6, 11),
  invocationFeature('eldritch-invocations-12', 12, 1),
  arcanumFeature(7, 13),
  invocationFeature('eldritch-invocations-15', 15, 1),
  arcanumFeature(8, 15),
  arcanumFeature(9, 17),
  invocationFeature('eldritch-invocations-18', 18, 1),
  {
    id: 'eldritch-master',
    name: 'Mestre Místico',
    level: 20,
    description:
      'Você pode gastar 1 minuto implorando ao seu patrono para recuperar TODOS os espaços de Magia de Pacto gastos. Uma vez usado, só recupera essa capacidade num descanso longo.',
    effect: restResource('eldritch-master', 'Mestre Místico', 'long'),
  },
];

// ---------------------------------------------------------------------------
// Patronos Extraplanares (subclasse escolhida no 1º nível)
// ---------------------------------------------------------------------------

/** A lista expandida oferece opções de aprendizado ao Bruxo do patrono. */
function expandedSpellsFeature(id: string, spells: string): ClassFeatureDefinition {
  return {
    id,
    name: 'Magias Expandidas',
    level: 1,
    description: spells,
  };
}

const WARLOCK_SUBCLASSES: SubclassDefinition[] = [
  {
    id: 'archfey',
    name: 'Arquifada',
    description:
      'Seu patrono é um senhor da Corte Feérica: encantamento, ilusão e a magia esquiva das fadas.',
    features: [
      {
        id: 'fey-presence',
        name: 'Presença Feérica',
        level: 1,
        description:
          'Como ação, cada criatura num cubo de 3 m (10 pés) a partir de você faz uma salvaguarda de Sabedoria contra a CD da sua magia de bruxo. Quem falhar fica enfeitiçado OU amedrontado por você (à sua escolha) até o fim do seu próximo turno. Recupera-se num descanso curto ou longo.',
        effect: restResource('fey-presence', 'Presença Feérica'),
      },
      expandedSpellsFeature(
        'archfey-expanded-spells',
        'Magias expandidas (sempre na lista do bruxo): 1º — Fogo das Fadas, Sono; 2º — Acalmar Emoções, Força Fantasmagórica; 3º — Piscar, Crescer Plantas; 4º — Dominar Fera, Invisibilidade Maior; 5º — Dominar Pessoa, Parecer.',
      ),
      {
        id: 'misty-escape',
        name: 'Escape Enevoado',
        level: 6,
        description:
          'Quando você sofre dano, usa a reação para ficar invisível e se teleportar até 18 m (60 pés) para um espaço desocupado que possa ver. Você fica invisível até o início do seu próximo turno ou até atacar ou lançar uma magia. Recupera-se num descanso curto ou longo.',
        effect: restResource('misty-escape', 'Escape Enevoado'),
      },
      {
        id: 'beguiling-defenses',
        name: 'Defesas Sedutoras',
        level: 10,
        description:
          'Você é imune a ser enfeitiçado. Quando outra criatura tenta enfeitiçá-lo, você usa a reação para virar o encantamento contra ela: a criatura faz uma salvaguarda de Sabedoria contra a CD da sua magia ou fica enfeitiçada por você por 1 minuto, ou até sofrer dano.',
      },
      {
        id: 'dark-delirium',
        name: 'Delírio Sombrio',
        level: 14,
        description:
          'Como ação, escolha uma criatura que você possa ver a até 18 m (60 pés): ela faz uma salvaguarda de Sabedoria contra a CD da sua magia. Se falhar, fica enfeitiçada OU amedrontada (à sua escolha) por 1 minuto ou até você perder a concentração (como numa magia). Recupera-se num descanso curto ou longo.',
        effect: restResource('dark-delirium', 'Delírio Sombrio'),
      },
    ],
  },
  {
    id: 'fiend',
    name: 'O Corruptor',
    description:
      'Um senhor infernal alimenta seu poder com fogo e sofrimento, recompensando a ousadia com vigor roubado.',
    features: [
      {
        id: 'dark-ones-blessing',
        name: 'Bênção do Um Sombrio',
        level: 1,
        description:
          'Quando você reduz uma criatura hostil a 0 pontos de vida, ganha pontos de vida temporários iguais ao seu modificador de Carisma + o seu nível de bruxo (mínimo 1).',
      },
      expandedSpellsFeature(
        'fiend-expanded-spells',
        'Magias expandidas (sempre na lista do bruxo): 1º — Mãos Flamejantes, Comando; 2º — Cegueira/Surdez, Raio Escaldante; 3º — Bola de Fogo, Nuvem Fétida; 4º — Escudo de Fogo, Muralha de Fogo; 5º — Coluna de Chamas, Santificar.',
      ),
      {
        id: 'dark-ones-own-luck',
        name: 'Sorte do Um Sombrio',
        level: 6,
        description:
          'Quando fizer um teste de atributo ou uma salvaguarda, você usa esta característica para somar 1d10 à rolagem — depois de ver o dado, mas antes de saber o resultado. Recupera-se num descanso curto ou longo.',
        effect: restResource('dark-ones-own-luck', 'Sorte do Um Sombrio'),
      },
      {
        id: 'fiendish-resilience',
        name: 'Resiliência Infernal',
        level: 10,
        description:
          'Ao terminar um descanso curto ou longo, escolha um tipo de dano: você ganha resistência a ele até escolher outro com esta característica. Dano de armas mágicas ou prateadas ignora essa resistência.',
      },
      {
        id: 'hurl-through-hell',
        name: 'Arremessar pelo Inferno',
        level: 14,
        description:
          'Quando acertar uma criatura com um ataque, você pode transportá-la instantaneamente pelos planos inferiores. Ela desaparece e volta no fim do seu próximo turno no espaço que ocupava (ou no mais próximo). Se não for um ínfero, sofre 10d10 de dano psíquico. Recupera-se num descanso longo.',
        effect: restResource('hurl-through-hell', 'Arremessar pelo Inferno', 'long'),
      },
    ],
  },
  {
    id: 'great-old-one',
    name: 'O Grande Antigo',
    description:
      'Uma entidade além da compreensão sussurra segredos: telepatia, loucura e magia que não deveria ser conhecida.',
    features: [
      {
        id: 'awakened-mind',
        name: 'Mente Desperta',
        level: 1,
        description:
          'Você fala telepaticamente com qualquer criatura que possa ver a até 9 m (30 pés). Não precisa compartilhar um idioma com ela, mas a criatura precisa entender ao menos um idioma.',
      },
      expandedSpellsFeature(
        'goo-expanded-spells',
        'Magias expandidas (sempre na lista do bruxo): 1º — Sussurros Dissonantes, Risada Nefasta de Tasha; 2º — Detectar Pensamentos, Força Fantasmagórica; 3º — Clarividência, Enviar Mensagem; 4º — Dominar Fera, Tentáculos Negros de Evard; 5º — Dominar Pessoa, Telecinese.',
      ),
      {
        id: 'entropic-ward',
        name: 'Guarda Entrópica',
        level: 6,
        description:
          'Quando uma criatura faz uma rolagem de ataque contra você, você usa a reação para impor desvantagem a ela. Se o ataque errar, o seu próximo ataque contra essa criatura tem vantagem, desde que seja antes do fim do seu próximo turno. Recupera-se num descanso curto ou longo.',
        effect: restResource('entropic-ward', 'Guarda Entrópica'),
      },
      {
        id: 'thought-shield',
        name: 'Escudo Mental',
        level: 10,
        description:
          'Os seus pensamentos não podem ser lidos por telepatia nem por outros meios, a menos que você permita. Você também ganha resistência a dano psíquico e, sempre que uma criatura causar dano psíquico a você, ela sofre a mesma quantidade de dano.',
        effect: { type: 'resistance', damageTypes: ['Psíquico'] },
      },
      {
        id: 'create-thrall',
        name: 'Criar Escravo',
        level: 14,
        description:
          'Com uma ação, você toca num humanoide incapacitado e o enfeitiça até que uma magia Remover Maldição seja lançada nele, a condição enfeitiçado seja removida, ou você use esta característica de novo. Você pode falar telepaticamente com a criatura enfeitiçada enquanto estiverem no mesmo plano de existência.',
      },
    ],
  },
];

export const warlock: ClassDefinition = {
  key: 'warlock',
  name: 'Bruxo',
  description:
    'Fez um pacto com um patrono extraplanar e recebe dons estranhos em troca de serviço.',
  hitDie: 8,
  savingThrows: ['wisdom', 'charisma'],
  subclassLevel: 1, // Patrono Extraplanar
  spellcasting: {
    type: 'pact',
    ability: 'charisma',
    learning: 'known',
    focusKinds: ['arcane'],
  },
  features: WARLOCK_FEATURES,
  subclasses: WARLOCK_SUBCLASSES,
};
