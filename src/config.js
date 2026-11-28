// Spelregels en eenheden. Alles wat je wilt balanceren staat hier.

export const RULES = {
  attackDice: 3,          // max. aantal dobbelstenen (eenheden) van de aanvaller per ronde
  defendDice: 2,          // max. aantal dobbelstenen van de verdediger per ronde (Risk-stijl: aanvaller licht voordeel)
  tiesGoTo: 'defender',   // bij gelijke worp wint de verdediger
  startGold: 0,
  startUnitsPerTerritory: 1,
  // Opstelfase: om de beurt soldaten bijzetten, voor iedereen evenveel
  draftPerTurn: 2,
  draftPerTerritory: 1.5,   // totaal per speler ≈ 1,5 × (gebieden / spelers), afgerond op een veelvoud van draftPerTurn
  draftMaxPerTerritory: 5,  // max. soldaten per gebied tijdens de opstelling
  // Rustgeld: wie een beurt niet aanvalt, krijgt aan het eind geld per gebied dat hij bezit
  restGoldPerTerritory: 1,
  // Continentbonus (elke ronde, als je alle gebieden bezit): hoe meer gebieden en toegangen, hoe meer geld
  continentBonus: { perTerritory: 0.5, perEntry: 1, offset: -1, min: 1 },
};

/** Continentbonus op basis van moeilijkheid: aantal gebieden en aantal toegangen (grensgebieden). */
export function continentBonus(territories, entries) {
  const c = RULES.continentBonus;
  return Math.max(c.min, Math.round(territories * c.perTerritory + entries * c.perEntry + c.offset));
}

// Ondersteuning: koop je in de koopfase, en stuur je mee met een aanval. Slaat toe vóór het gevecht.
export const SUPPORTS = {
  buster: { key: 'buster', name: 'Bunker buster', icon: '💣', cost: 4, desc: 'Sloopt één bunker of antitankgeschut.' },
  atraket: { key: 'atraket', name: 'Antitankraket', icon: '🚀', cost: 4, desc: 'Schakelt één tank volledig uit.' },
  luchtaanval: { key: 'luchtaanval', name: 'Luchtaanval', icon: '✈️', cost: 5, desc: 'Schakelt tot 2 infanteristen uit (soldaten of raketsoldaten).' },
  tapijt: { key: 'tapijt', name: 'Tapijtbombardement', icon: '💥', cost: 8, desc: 'Elke verdediger heeft 50% kans om 1 leven te verliezen.' },
};
export const SUPPORT_ORDER = ['buster', 'atraket', 'luchtaanval', 'tapijt'];

// cls: infanterie (inf), pantser (armor) of verdedigingswerk (struct)
// strong: extra punten op de worp tegen een tegenstander van die klasse
export const UNITS = {
  soldaat: {
    key: 'soldaat', name: 'Soldaat', short: 'S', cost: 2, size: 1, hp: 1,
    mobile: true, canAttack: true, cls: 'inf', atk: 0, def: 0, strong: { inf: 1 },
    weapon: 'Geweer',
    desc: 'Goedkope allrounder. +1 tegen infanterie.',
  },
  raket: {
    key: 'raket', name: 'Raketsoldaat', short: 'R', cost: 4, size: 1, hp: 1,
    mobile: true, canAttack: true, cls: 'inf', atk: 0, def: 0, strong: { armor: 3, struct: 1 },
    weapon: 'Raketwerper',
    desc: 'Antitank-infanterie. +3 tegen tanks, +1 tegen verdedigingswerken.',
  },
  tank: {
    key: 'tank', name: 'Tank', short: 'T', cost: 7, size: 3, hp: 2,
    mobile: true, canAttack: true, cls: 'armor', atk: 1, def: 1, strong: { inf: 1, struct: 2 },
    weapon: 'Kanon',
    desc: '2 levens, +1 basis. +1 tegen infanterie, +2 tegen verdedigingswerken.',
  },
  bunker: {
    key: 'bunker', name: 'Bunker', short: 'B', cost: 3, size: 2, hp: 2,
    mobile: false, canAttack: false, cls: 'struct', atk: 0, def: 1, strong: { inf: 2 },
    weapon: 'Mitrailleur',
    desc: 'Vast, alleen verdediging. 2 levens, +1 basis, +2 tegen infanterie.',
  },
  pak: {
    key: 'pak', name: 'Antitankgeschut', short: 'A', cost: 3, size: 2, hp: 1,
    mobile: false, canAttack: false, cls: 'struct', atk: 0, def: 0, strong: { armor: 3 },
    weapon: 'AT-kanon',
    desc: 'Vast, alleen verdediging. +3 tegen tanks.',
  },
};

export const UNIT_ORDER = ['soldaat', 'raket', 'tank', 'bunker', 'pak'];

export const CLASS_NAMES = { inf: 'infanterie', armor: 'pantser', struct: 'verdedigingswerk' };

export const PLAYER_PRESETS = [
  { name: 'Jij', color: '#3b82f6' },
  { name: 'Rood Legioen', color: '#e5484d' },
  { name: 'Groene Garde', color: '#30a46c' },
  { name: 'Gele Brigade', color: '#e2a336' },
];

export const TERRITORY_NAMES = [
  'Noordmark', 'Zilverkust', 'Ravenheuvel', 'Oostveld', 'Kaap Storm', 'Dennenwoud',
  'Zoutvlakte', 'IJzerberg', 'Wolfsdal', 'Goudkust', 'Nevelland', 'Rotsbaai',
  'Steenmark', 'Valkenrots', 'Duinrand', 'Moerasland', 'Kopervallei', 'Hoogvlakte',
  'Westerpoort', 'Asheide', 'Brandkust', 'Zwartwater', 'Lindegaard', 'Stormhoek',
  'Grauwklif', 'Rozendal', 'Ijsfjord', 'Zonnevlak', 'Dorre Kloof', 'Eikenhof',
  'Kraaiennest', 'Mistbaai',
];
