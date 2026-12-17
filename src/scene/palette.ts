/**
 * Shared colors for the toy-office look: warm creams and woods, a sage/teal accent, coral and sunny highlights.
 * Hex strings are sRGB; three.js converts them to linear when they become Colors or vertex colors.
 */
export const PALETTE = {
  // Room shell
  wallUpper: '#f4e9d8',
  wallLower: '#a9cdbf',
  chairRail: '#fbf6ee',
  baseboard: '#9a7458',
  ceiling: '#f7f3ec',
  ceilingTrim: '#e4dccf',
  pillar: '#efe3d0',
  windowFrame: '#66737f',
  windowSill: '#f8f3ea',
  blind: '#efe6d6',

  // Floors (texture base tones)
  carpetA: '#8fae9f',
  carpetB: '#9bb8a9',
  woodA: '#dcae7e',
  woodB: '#cf9e6e',

  // Furniture
  deskTop: '#ebc796',
  deskEdge: '#f8f4ee',
  deskFrame: '#e6e2dc',
  deskPanel: '#efe7dc',
  partition: '#9dbd98',
  partitionTrim: '#ece6db',
  bossWood: '#8b5a3c',
  bossWoodTop: '#a8704a',
  chairCoral: '#e57f62',
  chairTeal: '#4f9c95',
  chairDark: '#475162',
  bossLeather: '#70412b',
  metal: '#b9c2cb',
  metalDark: '#3c4552',
  monitor: '#2f3542',
  keyboard: '#f5f4f1',
  keycap: '#dfe3e8',
  shelf: '#c48d62',
  cabinet: '#e9e4dc',
  cabinetHandle: '#9aa5b1',

  // Bins, fan, plants
  bin: '#45a3c4',
  binRim: '#f5f7f8',
  binInner: '#2b6d84',
  fanBody: '#f4f0e7',
  fanAccent: '#79cdbd',
  fanCage: '#d9dee2',
  leaf: '#58a65a',
  leafLight: '#88c96a',
  leafDark: '#3f8a4d',
  trunk: '#8d6748',
  potTerracotta: '#d6845e',
  potWhite: '#f3efe9',
  soil: '#5a4234',

  // Glass office
  glass: '#d4f0f7',
  frosted: '#f4fbfd',
  glassFrame: '#6c7a87',

  // Characters
  skin: '#f9c9a2',
  skinShade: '#efab84',
  blush: '#f59c9c',
  hairDark: '#2b2a33',
  hairGrey: '#4a4540',
  bossSuit: '#34456a',
  bossSuitDark: '#28354f',
  tie: '#e04646',
  shirt: '#fbfbf8',
  pants: '#3a3f4b',
  shoe: '#2a2a30',
  hoodie: '#6e8fc6',
  hoodieDark: '#5a79ad',
  headband: '#fbfbf8',
  headbandRed: '#e2423f',
  glassesFrame: '#24232b',
  lanyard: '#e2423f',
  badge: '#ffffff',

  // Player
  sleeve: '#a9cbec',
  sleeveDark: '#93b6da',
  cuff: '#ffffff',
  watch: '#3b4252',

  // Small props
  paper: '#f8f5ec',
  paperShade: '#e8e2d2',
  chipsBag: '#ef4b3c',
  chipsBagDark: '#c93a2e',
  chip: '#f6c453',
  mugWhite: '#fbfaf7',
  mugRed: '#e86060',
  mugYellow: '#f6c94f',
  coffee: '#5b3a26',
  clockFace: '#fffdf6',
  clockRim: '#3d4450',
  clockHand: '#2a2f38',
  clockSecond: '#e2423f',
  gold: '#e9b949',
  waterBlue: '#9fd6f2',
  printer: '#e7e9ec',
  printerDark: '#5c6672',
  stickyYellow: '#ffe178',
  stickyPink: '#ff9fb2',
  stickyBlue: '#9fd3ff',
  canBlue: '#3c6fd1',
  canSilver: '#d4d9df',
  lampPanel: '#fff6e2',
} as const;

export type PaletteKey = keyof typeof PALETTE;
