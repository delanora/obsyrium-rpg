interface MagiaDeInvocacao {
  magiaId: string;
  espacoDePacto?: true;
  semMateriais?: true;
  somenteBruxo?: true;
}

/** Conjurações da lista de 2014 que não exigem um controle individual de alvos. */
export const MAGIAS_DE_INVOCACAO: Readonly<Record<string, MagiaDeInvocacao>> = {
  'armor-of-shadows': { magiaId: 'mage-armor', semMateriais: true, somenteBruxo: true },
  'ascendant-step': { magiaId: 'levitate', semMateriais: true, somenteBruxo: true },
  'beast-speech': { magiaId: 'speak-with-animals' },
  'bewitching-whispers': { magiaId: 'compulsion', espacoDePacto: true },
  'chains-of-carceri': { magiaId: 'hold-monster', semMateriais: true },
  'dreadful-word': { magiaId: 'confusion', espacoDePacto: true },
  'eldritch-sight': { magiaId: 'detect-magic' },
  'fiendish-vigor': { magiaId: 'false-life', semMateriais: true, somenteBruxo: true },
  'mask-of-many-faces': { magiaId: 'disguise-self' },
  'master-of-myriad-forms': { magiaId: 'alter-self' },
  'minions-of-chaos': { magiaId: 'conjure-elemental', espacoDePacto: true },
  'mire-the-mind': { magiaId: 'slow', espacoDePacto: true },
  'misty-visions': { magiaId: 'silent-image', semMateriais: true },
  'otherworldly-leap': { magiaId: 'jump', semMateriais: true, somenteBruxo: true },
  'sculptor-of-flesh': { magiaId: 'polymorph', espacoDePacto: true },
  'sign-of-ill-omen': { magiaId: 'bestow-curse', espacoDePacto: true },
  'thief-of-five-fates': { magiaId: 'bane', espacoDePacto: true },
  'visions-of-distant-realms': { magiaId: 'arcane-eye' },
  'whispers-of-the-grave': { magiaId: 'speak-with-dead' },
};
