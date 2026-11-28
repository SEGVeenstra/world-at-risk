// Spelregels en eenheden. Alles wat je wilt balanceren staat hier.

export const RULES = {
  attackDice: 3,          // max. aantal dobbelstenen (eenheden) van de aanvaller per ronde
  defendDice: 2,          // max. aantal dobbelstenen van de verdediger per ronde (Risk-stijl: aanvaller licht voordeel)
  tiesGoTo: 'defender',   // bij gelijke worp wint de verdediger
  baseIncome: 0,          // geen vast inkomen: geld komt uit gebouwen en de rustbonus
  incomePerTerritory: 0,
  startGold: 12,
  startUnitsPerTerritory: 2,
  fortDefenseBonus: 1,
};

// Rustbonus: wie een beurt niet aanvalt, krijgt aan het eind van de beurt één willekeurige versterking.
export const REINFORCEMENTS = [
  { key: 'buster', name: 'Bunker buster', icon: '💣', weight: 1, desc: 'Stuur mee bij een aanval: sloopt vooraf één bunker of antitankgeschut. Was dat de enige verdediger, dan win je direct.' },
  { key: 'geld', name: 'Oorlogskas', icon: '💰', weight: 1, amount: 6, desc: '+6 geld.' },
  { key: 'units', name: 'Versterking', icon: '🪂', weight: 1, desc: 'Gratis eenheden om te droppen.',
    options: [['soldaat', 'soldaat', 'soldaat'], ['raket', 'raket'], ['tank']] },
];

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

export const BONUSES = {
  olie: { key: 'olie', name: 'Olieveld', icon: '🛢️', income: 3, desc: '+3 geld per beurt' },
  stad: { key: 'stad', name: 'Stad', icon: '🏙️', income: 2, desc: '+2 geld per beurt' },
  fort: { key: 'fort', name: 'Fort', icon: '🏰', income: 0, defense: 1, desc: '+1 op alle verdedigingsworpen' },
  kazerne: { key: 'kazerne', name: 'Kazerne', icon: '⛺', income: 0, produces: ['soldaat', 'soldaat'], desc: 'Elke beurt 2 soldaten om vrij te droppen' },
  fabriek: { key: 'fabriek', name: 'Fabriek', icon: '🏭', income: 0, produces: ['tank'], desc: 'Elke beurt 1 tank om vrij te droppen' },
};

// Aantal gebouwen per kaart
export const BONUS_COUNTS = [['olie', 4], ['stad', 4], ['kazerne', 3], ['fabriek', 2], ['fort', 3]];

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
