/**
 * Catalog of the CC0 low-poly models shipped in `public/models/` (generated from the files themselves).
 *
 * Conventions for every entry:
 * - `url` is relative to the site root with no leading slash (vite `base` is `./`), e.g. pass it straight to GLTFLoader.
 * - glTF is Y-up. Fronts face +Z (toward a default three.js camera placed at +Z looking at -Z).
 * - Static props have a bottom-center pivot: origin at the floor contact point, centered in X/Z.
 *   Characters have their origin between the feet.
 * - `size` is the scene bounding box in native file units (characters: bind pose, arms spread to the sides).
 * - Set `object.scale.setScalar(entry.scaleToMeters)` to get real-world meters. Furniture uses 2.0, characters 2.5;
 *   with those the desk top is at 0.77 m, a door is 2.02 m and a character is about 1.7 m (chibi: the head is ~half the height).
 * - Materials are plain MeshStandardMaterial after GLTFLoader (metalness 0, roughness 1). Kenney furniture and the
 *   Quaternius bin use flat colors only (POSITION + NORMAL, no UVs). Food, city and character models use one embedded
 *   128x128 palette texture in a material named "colormap"; the atlas is identical for every file of the same `source`,
 *   so the scene can share one material per source to save GPU memory.
 * - No file uses Draco/meshopt/quantization, so geometries can be merged with BufferGeometryUtils after applying
 *   matrixWorld. Merge within one source: furniture/bin geometry has no UVs while food/city/characters have TEXCOORD_0.
 */

export type SourceId = 'kenney-furniture' | 'quaternius-home' | 'kenney-food' | 'kenney-city' | 'kenney-mini-characters';

export interface AssetSource {
  name: string;
  author: string;
  url: string;
  license: 'CC0-1.0';
  /** License text shipped next to the models. */
  licenseFile: string;
  notes?: string;
}

export const SOURCES: Readonly<Record<SourceId, AssetSource>> = {
  'kenney-furniture': {
    name: 'Furniture Kit 2.0',
    author: 'Kenney (www.kenney.nl)',
    url: 'https://kenney.nl/assets/furniture-kit',
    license: 'CC0-1.0',
    licenseFile: 'models/kenney-furniture/License.txt',
    notes: 'Pivots recentered to bottom-center; otherwise unmodified.',
  },
  'kenney-food': {
    name: 'Food Kit',
    author: 'Kenney (www.kenney.nl)',
    url: 'https://kenney.nl/assets/food-kit',
    license: 'CC0-1.0',
    licenseFile: 'models/kenney-food/License.txt',
    notes: 'Pivots recentered; 512px palette atlas downscaled to 128px and embedded.',
  },
  'kenney-city': {
    name: 'City Kit (Commercial)',
    author: 'Kenney (www.kenney.nl)',
    url: 'https://kenney.nl/assets/city-kit-commercial',
    license: 'CC0-1.0',
    licenseFile: 'models/kenney-city/License.txt',
    notes: 'Low-detail buildings only; pivots recentered; atlas downscaled to 128px and embedded.',
  },
  'kenney-mini-characters': {
    name: 'Mini Characters 2.0',
    author: 'Kenney (www.kenney.nl)',
    url: 'https://kenney.nl/assets/mini-characters',
    license: 'CC0-1.0',
    licenseFile: 'models/kenney-mini-characters/License.txt',
    notes: 'boss.glb is a kitbash (male-d body + male-b head + belly). Unused clips and tangents removed; atlas downscaled to 128px and embedded.',
  },
  'quaternius-home': {
    name: 'Ultimate House Interior Pack',
    author: 'Quaternius (quaternius.com)',
    url: 'https://quaternius.com/packs/ultimatehomeinterior.html',
    license: 'CC0-1.0',
    licenseFile: 'models/quaternius-home/License.txt',
    notes: 'Trashcan_Small2 converted from OBJ, pivot recentered, material recolored to slate grey.',
  },
};

export type FrontAxis = '+x' | '-x' | '+z' | '-z';

export interface ModelEntry {
  /** Relative to the site root, no leading slash (vite base is './'). */
  url: string;
  /** Native bounding box of the whole scene in file units. */
  size: { x: number; y: number; z: number };
  /** Uniform scale that converts native units to meters. */
  scaleToMeters: number;
  upAxis: 'y' | 'z';
  /** Direction the front of the model faces in its own space; omitted for rotationally symmetric props. */
  frontAxis?: FrontAxis;
  pivot: 'bottom-center' | 'feet';
  source: SourceId;
  /** File size in bytes. */
  bytes: number;
  /** glTF material names (three.js keeps them on `material.name`). */
  materials: readonly string[];
  /** Named child nodes that can be animated independently (semantic name -> node name). */
  parts?: Readonly<Record<string, string>>;
  notes?: string;
}

export interface ClipRef {
  /** Exact AnimationClip name inside the GLB. */
  name: string;
  /** Seconds. */
  duration: number;
  /** Suggested loop mode: true = LoopRepeat, false = LoopOnce with clampWhenFinished. */
  loop: boolean;
  description: string;
}

export type CharacterClipKey =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'sitAlt'
  | 'sitLookLeft'
  | 'sitLookRight'
  | 'nod'
  | 'shakeHead'
  | 'point'
  | 'pointJab'
  | 'work'
  | 'talk'
  | 'surprised'
  | 'flail'
  | 'slam'
  | 'faint'
  | 'pickUp'
  | 'crouch'
  | 'carry'
  | 'tpose';

/** Pose measurements in native units (multiply by scaleToMeters). */
export interface CharacterPose {
  /** Height of the head bone pivot (base of the head) when standing. */
  headBoneY: number;
  /** Height of the head bone pivot in the `sit` / `sitAlt` poses. */
  sitHeadBoneY: number;
  /** Lowest point of the seat of the pants in `sit`: put the origin at seatTopY - sitHipY. */
  sitHipY: number;
  /** Lowest point of the feet in `sit` (negative: feet hang below the origin). */
  sitFeetY: number;
  /** Top of the head in `sit`. */
  sitTopY: number;
}

export interface CharacterEntry extends ModelEntry {
  /** Bone to rotate so the character looks at something. Rest orientation is identity (faces +Z, yaw about local +Y). */
  headBone: string | null;
  /** This rig has no neck bone; the head is a direct child of the torso. */
  neckBone: string | null;
  /** Upper-body bone (parent of head and arms); rotate about local X for a hunch. */
  spineBone: string;
  bones: readonly string[];
  clips: Readonly<Record<CharacterClipKey, ClipRef>>;
  /** Every clip name in the file. */
  allClips: readonly string[];
  pose: CharacterPose;
}

/** Kenney Furniture Kit native-to-meter scale (1 unit ~= 0.5 m). */
export const FURNITURE_SCALE = 2;
/** Kenney Mini Characters native-to-meter scale (~1.7 m tall). Use ~2.0-2.2 for a cuter, smaller look. */
export const CHARACTER_SCALE = 2.5;

const models = {
  desk: {
    url: 'models/kenney-furniture/desk.glb',
    size: { x: 0.735, y: 0.384, z: 0.392 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 10900,
    materials: ['wood', 'metal'],
    notes: 'Office desk with a drawer. Drawer side (+Z) is where the user sits. Top surface at y=0.384 (0.77 m).',
  },
  deskCorner: {
    url: 'models/kenney-furniture/deskCorner.glb',
    size: { x: 0.975, y: 0.384, z: 0.975 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 12868,
    materials: ['wood', 'metal'],
    notes: 'L-shaped corner desk (good for the boss office). Top surface at y=0.384.',
  },
  chair: {
    url: 'models/kenney-furniture/chairDesk.glb',
    size: { x: 0.335, y: 0.608, z: 0.314 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 27696,
    materials: ['metalMedium', 'carpet'],
    notes: 'Swivel office chair. Seat faces +Z, backrest at -Z. Seat cushion top at y=0.247 (0.49 m).',
  },
  monitor: {
    url: 'models/kenney-furniture/computerScreen.glb',
    size: { x: 0.393, y: 0.294, z: 0.104 },
    scaleToMeters: 1.6,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4916,
    materials: ['metalDark', 'metal'],
    notes: 'Flat monitor on a stand; screen faces +Z. Material "metal" is the light screen panel (swap for an emissive material to fake a lit screen).',
  },
  keyboard: {
    url: 'models/kenney-furniture/computerKeyboard.glb',
    size: { x: 0.282, y: 0.028, z: 0.118 },
    scaleToMeters: 1.6,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 3036,
    materials: ['metalDark', 'metalMedium'],
  },
  mouse: {
    url: 'models/kenney-furniture/computerMouse.glb',
    size: { x: 0.05, y: 0.024, z: 0.085 },
    scaleToMeters: 1.6,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4160,
    materials: ['metalDark'],
  },
  laptop: {
    url: 'models/kenney-furniture/laptop.glb',
    size: { x: 0.264, y: 0.162, z: 0.24 },
    scaleToMeters: 1.6,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4940,
    materials: ['metalDark', 'metal', 'metalMedium'],
    notes: 'Open laptop; screen faces +Z.',
  },
  plantLarge: {
    url: 'models/kenney-furniture/pottedPlant.glb',
    size: { x: 0.212, y: 0.654, z: 0.242 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 5636,
    materials: ['wood', 'woodDark', 'plant'],
    notes: 'Tall potted floor plant (1.3 m).',
  },
  plantSmallA: {
    url: 'models/kenney-furniture/plantSmall1.glb',
    size: { x: 0.095, y: 0.14, z: 0.095 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 6148,
    materials: ['wood', 'plant'],
    notes: 'Small desk plant.',
  },
  plantSmallB: {
    url: 'models/kenney-furniture/plantSmall2.glb',
    size: { x: 0.095, y: 0.14, z: 0.095 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 9560,
    materials: ['wood', 'plant'],
    notes: 'Small desk plant.',
  },
  plantSmallC: {
    url: 'models/kenney-furniture/plantSmall3.glb',
    size: { x: 0.098, y: 0.145, z: 0.085 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 6316,
    materials: ['wood', 'plant'],
    notes: 'Small desk plant.',
  },
  bookshelf: {
    url: 'models/kenney-furniture/bookcaseOpen.glb',
    size: { x: 0.4, y: 0.88, z: 0.25 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 12500,
    materials: ['wood'],
    notes: 'Open shelving unit (empty shelves; add `books`).',
  },
  cabinet: {
    url: 'models/kenney-furniture/bookcaseClosed.glb',
    size: { x: 0.4, y: 0.85, z: 0.25 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 16180,
    materials: ['wood'],
    notes: 'Closed tall cabinet; usable as a filing cabinet stand-in.',
  },
  cabinetDoors: {
    url: 'models/kenney-furniture/bookcaseClosedDoors.glb',
    size: { x: 0.4, y: 0.85, z: 0.25 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 16452,
    materials: ['wood', 'metal'],
    parts: { doorLeft: 'doorLeft', doorRight: 'doorRight' },
    notes: 'Tall cabinet with two doors that can swing open (child nodes, hinge at each node origin, rotate about Y).',
  },
  books: {
    url: 'models/kenney-furniture/books.glb',
    size: { x: 0.15, y: 0.104, z: 0.095 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 5796,
    materials: ['carpetDarker', 'carpetWhite', 'plant', 'metal'],
    notes: 'Row of books for shelves/desks.',
  },
  deskLamp: {
    url: 'models/kenney-furniture/lampRoundTable.glb',
    size: { x: 0.152, y: 0.314, z: 0.176 },
    scaleToMeters: 1.6,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4988,
    materials: ['metal', 'lamp'],
    notes: 'Desk lamp. Material "lamp" is the shade (can be made emissive).',
  },
  floorLamp: {
    url: 'models/kenney-furniture/lampRoundFloor.glb',
    size: { x: 0.152, y: 0.86, z: 0.176 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4988,
    materials: ['metal', 'lamp'],
    notes: 'Floor lamp (1.7 m).',
  },
  ceilingLamp: {
    url: 'models/kenney-furniture/lampSquareCeiling.glb',
    size: { x: 0.12, y: 0.23, z: 0.12 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4320,
    materials: ['lamp', 'metal'],
    notes: 'Hanging ceiling lamp. Pivot is at its bottom: place at ceilingY - size.y * scale.',
  },
  door: {
    url: 'models/kenney-furniture/doorway.glb',
    size: { x: 0.486, y: 1.01, z: 0.113 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 10508,
    materials: ['wood', 'metal'],
    parts: { door: 'door' },
    notes: 'Door frame with a closed door (2.02 m). The door leaf is child node "door"; rotate it about Y at its origin (hinge side, -X edge) to open it.',
  },
  doorFrame: {
    url: 'models/kenney-furniture/doorwayOpen.glb',
    size: { x: 0.486, y: 1.01, z: 0.089 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 2324,
    materials: ['wood'],
    notes: 'Empty door frame (no leaf).',
  },
  wall: {
    url: 'models/kenney-furniture/wall.glb',
    size: { x: 1, y: 1.29, z: 0.05 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 2852,
    materials: ['wood', '_defaultMat', 'metalDark'],
    notes: 'Wall panel 1 x 1.29 units (2 m x 2.58 m) with a baseboard. Tile along X.',
  },
  wallWindow: {
    url: 'models/kenney-furniture/wallWindow.glb',
    size: { x: 1, y: 1.29, z: 0.089 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 8224,
    materials: ['wood', 'metalDark', '_defaultMat', 'glass'],
    notes: 'Wall panel with a large window. Material "glass" is alphaMode BLEND (opacity 0.5). Same footprint as `wall`.',
  },
  wallDoorway: {
    url: 'models/kenney-furniture/wallDoorway.glb',
    size: { x: 1, y: 1.29, z: 0.089 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4984,
    materials: ['_defaultMat', 'wood', 'metalDark'],
    notes: 'Wall panel with a door-sized opening. Same footprint as `wall`.',
  },
  drawers: {
    url: 'models/kenney-furniture/sideTableDrawers.glb',
    size: { x: 0.535, y: 0.384, z: 0.222 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 11216,
    materials: ['wood', '_defaultMat', 'metal'],
    parts: { drawerLeft: 'drawerLeft', drawerRight: 'drawerRight' },
    notes: 'Low two-drawer cabinet (filing/pedestal stand-in). Drawers are child nodes and can slide along +Z.',
  },
  coffeeMachine: {
    url: 'models/kenney-furniture/kitchenCoffeeMachine.glb',
    size: { x: 0.19, y: 0.178, z: 0.24 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 9980,
    materials: ['metalMedium', 'metal', 'carpetWhite'],
    notes: 'Coffee machine for a pantry corner.',
  },
  boxClosed: {
    url: 'models/kenney-furniture/cardboardBoxClosed.glb',
    size: { x: 0.213, y: 0.281, z: 0.213 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4332,
    materials: ['wood', 'woodDark'],
    notes: 'Closed cardboard box.',
  },
  boxOpen: {
    url: 'models/kenney-furniture/cardboardBoxOpen.glb',
    size: { x: 0.372, y: 0.281, z: 0.213 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4348,
    materials: ['wood', 'woodDark'],
    notes: 'Open cardboard box (flaps open). Could be a secondary throw target.',
  },
  coatRack: {
    url: 'models/kenney-furniture/coatRackStanding.glb',
    size: { x: 0.273, y: 0.77, z: 0.273 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 9352,
    materials: ['wood'],
    notes: 'Standing coat rack.',
  },
  glassTable: {
    url: 'models/kenney-furniture/tableGlass.glb',
    size: { x: 0.842, y: 0.327, z: 0.447 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 7332,
    materials: ['metal', 'glass'],
    notes: 'Low glass coffee table (boss office). Material "glass" is alphaMode BLEND.',
  },
  sofa: {
    url: 'models/kenney-furniture/loungeSofa.glb',
    size: { x: 0.98, y: 0.46, z: 0.41 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 7488,
    materials: ['carpet', 'wood'],
    notes: 'Two-seat lounge sofa (boss office). Seat faces +Z.',
  },
  rug: {
    url: 'models/kenney-furniture/rugRectangle.glb',
    size: { x: 1.57, y: 0.01, z: 0.92 },
    scaleToMeters: 2,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 2784,
    materials: ['carpet', 'carpetDarker'],
    notes: 'Flat rectangular rug.',
  },
  tv: {
    url: 'models/kenney-furniture/televisionModern.glb',
    size: { x: 0.685, y: 0.455, z: 0.128 },
    scaleToMeters: 2,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 4808,
    materials: ['metalDark', 'metal'],
    notes: 'Flat TV on a small stand; screen faces +Z. Can serve as a wall KPI screen.',
  },
  binLidded: {
    url: 'models/kenney-furniture/trashcan.glb',
    size: { x: 0.208, y: 0.428, z: 0.234 },
    scaleToMeters: 1,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-furniture',
    bytes: 5228,
    materials: ['metal', 'metalDark'],
    notes: 'Tall closed (lidded) Kenney bin. NOT open-topped; decorative only. At scale 1.0 it is 0.43 m tall.',
  },
  bin: {
    url: 'models/quaternius-home/Trashcan_Small2.glb',
    size: { x: 0.465, y: 0.56, z: 0.429 },
    scaleToMeters: 0.68,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'quaternius-home',
    bytes: 13348,
    materials: ['binPlastic'],
    notes: 'Open-top tapered office wastebasket with a closed floor: the main throw target. Native rim: outer radius 0.238, inner radius ~0.205, rim top y=0.56; base radius 0.197; inner floor at y=0.06. At scale 0.68: 0.38 m tall, rim inner radius ~0.14 m. Material "binPlastic" (slate grey, recolor freely).',
  },
  mug: {
    url: 'models/kenney-food/cup.glb',
    size: { x: 0.23, y: 0.2, z: 0.292 },
    scaleToMeters: 0.5,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 9020,
    materials: ['colormap'],
    notes: 'Coffee mug (0.1 m tall at this scale). Handle lies along the Z axis (likely -Z).',
  },
  sodaCan: {
    url: 'models/kenney-food/soda-can.glb',
    size: { x: 0.225, y: 0.351, z: 0.225 },
    scaleToMeters: 0.34,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 13820,
    materials: ['colormap'],
    notes: 'Soda can (0.12 m). Throwable.',
  },
  candyBar: {
    url: 'models/kenney-food/candy-bar-wrapper.glb',
    size: { x: 0.292, y: 0.081, z: 0.117 },
    scaleToMeters: 0.5,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 7288,
    materials: ['colormap'],
    notes: 'Wrapped candy bar; snack-drawer / throwable prop.',
  },
  chocolateBar: {
    url: 'models/kenney-food/chocolate-wrapper.glb',
    size: { x: 0.292, y: 0.065, z: 0.202 },
    scaleToMeters: 0.5,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 11484,
    materials: ['colormap'],
    notes: 'Wrapped chocolate bar.',
  },
  donut: {
    url: 'models/kenney-food/donut-sprinkles.glb',
    size: { x: 0.245, y: 0.095, z: 0.283 },
    scaleToMeters: 0.4,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 16308,
    materials: ['colormap'],
    notes: 'Pink sprinkled donut.',
  },
  banana: {
    url: 'models/kenney-food/banana.glb',
    size: { x: 0.138, y: 0.196, z: 0.63 },
    scaleToMeters: 0.32,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 11692,
    materials: ['colormap'],
    notes: 'Banana, long axis along Z (0.2 m).',
  },
  apple: {
    url: 'models/kenney-food/apple.glb',
    size: { x: 0.196, y: 0.191, z: 0.196 },
    scaleToMeters: 0.4,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 13004,
    materials: ['colormap'],
    notes: 'Apple (0.08 m).',
  },
  milkCarton: {
    url: 'models/kenney-food/carton-small.glb',
    size: { x: 0.23, y: 0.391, z: 0.23 },
    scaleToMeters: 0.5,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 9032,
    materials: ['colormap'],
    notes: 'Small milk/juice carton.',
  },
  paperBag: {
    url: 'models/kenney-food/bag.glb',
    size: { x: 0.22, y: 0.6, z: 0.412 },
    scaleToMeters: 0.5,
    upAxis: 'y',
    pivot: 'bottom-center',
    source: 'kenney-food',
    bytes: 6872,
    materials: ['colormap'],
    notes: 'Brown paper lunch bag (0.3 m). Closest thing to a snack bag in the CC0 packs.',
  },
  buildingA: {
    url: 'models/kenney-city/low-detail-building-a.glb',
    size: { x: 0.5, y: 2, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 11808,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingB: {
    url: 'models/kenney-city/low-detail-building-b.glb',
    size: { x: 0.5, y: 2.225, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 12792,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingC: {
    url: 'models/kenney-city/low-detail-building-c.glb',
    size: { x: 0.5, y: 2.25, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 10240,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingD: {
    url: 'models/kenney-city/low-detail-building-d.glb',
    size: { x: 0.5, y: 1.75, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 7728,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingF: {
    url: 'models/kenney-city/low-detail-building-f.glb',
    size: { x: 0.5, y: 2, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 6468,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingH: {
    url: 'models/kenney-city/low-detail-building-h.glb',
    size: { x: 0.5, y: 2.1, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 20132,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingJ: {
    url: 'models/kenney-city/low-detail-building-j.glb',
    size: { x: 0.5, y: 1.75, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 12828,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingL: {
    url: 'models/kenney-city/low-detail-building-l.glb',
    size: { x: 0.5, y: 1.85, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 10180,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingM: {
    url: 'models/kenney-city/low-detail-building-m.glb',
    size: { x: 0.5, y: 1.975, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 11952,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingWideA: {
    url: 'models/kenney-city/low-detail-building-wide-a.glb',
    size: { x: 1, y: 1.1, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 10616,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
  buildingWideB: {
    url: 'models/kenney-city/low-detail-building-wide-b.glb',
    size: { x: 1, y: 1.15, z: 0.5 },
    scaleToMeters: 25,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'bottom-center',
    source: 'kenney-city',
    bytes: 14484,
    materials: ['colormap'],
    notes: 'Low-detail city building for the window skyline (one material, cheap). Place far outside the windows; merge them into one mesh.',
  },
} satisfies Record<string, ModelEntry>;

export type ModelKey = keyof typeof models;
export const MODELS: Readonly<Record<ModelKey, ModelEntry>> = models;

/** Buildings for the window skyline; mix, rotate and vary their scale freely. */
export const SKYLINE_KEYS: readonly ModelKey[] = ['buildingA', 'buildingB', 'buildingC', 'buildingD', 'buildingF', 'buildingH', 'buildingJ', 'buildingL', 'buildingM', 'buildingWideA', 'buildingWideB'];

const characters = {
  boss: {
    url: 'models/kenney-mini-characters/boss.glb',
    size: { x: 0.767, y: 0.661, z: 0.389 },
    scaleToMeters: 2.5,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'feet',
    source: 'kenney-mini-characters',
    bytes: 130212,
    materials: ['colormap'],
    notes: 'Boss: suit + red tie body (Kenney character-male-d) with the bald, bearded head of character-male-b; front of the torso widened for a small belly. The beard partly covers the tie.',
    headBone: 'head',
    neckBone: null,
    spineBone: 'torso',
    bones: ['root', 'leg-left', 'leg-right', 'torso', 'arm-left', 'arm-right', 'head'],
    clips: {
      idle: { name: 'idle', duration: 1.333, loop: true, description: 'Standing idle, arms down, slight sway.' },
      walk: { name: 'walk', duration: 0.667, loop: true, description: 'Walk cycle (in place; move the root yourself).' },
      run: { name: 'sprint', duration: 0.5, loop: true, description: 'Run cycle.' },
      sit: { name: 'sit', duration: 0.167, loop: true, description: 'Static seated pose: root drops 0.15, legs forward 75 deg. Feet hang below the origin.' },
      sitAlt: { name: 'wheelchair-sit', duration: 0.167, loop: true, description: 'Static seated pose with knees at 90 deg (legs pushed forward). Same hip height as sit.' },
      sitLookLeft: { name: 'wheelchair-look-left', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head turns 45 deg and torso 15 deg to the character\'s left (+Y yaw) and holds there.' },
      sitLookRight: { name: 'wheelchair-look-right', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head/torso turn to the character\'s right (-Y yaw) and hold there.' },
      nod: { name: 'emote-yes', duration: 0.667, loop: true, description: 'Head nod (15 deg pitch).' },
      shakeHead: { name: 'emote-no', duration: 0.667, loop: true, description: 'Head shake (30 deg yaw).' },
      point: { name: 'holding-right', duration: 0.167, loop: true, description: 'Static pose: right arm held straight forward (pointing at whatever is in front).' },
      pointJab: { name: 'holding-right-shoot', duration: 0.2, loop: false, description: 'Right arm forward with a short recoil jab; reads as an accusing point.' },
      work: { name: 'interact-right', duration: 0.667, loop: true, description: 'Leans forward 15 deg, head down, right arm reaching forward: typing / pressing / working at the desk.' },
      talk: { name: 'interact-left', duration: 0.667, loop: true, description: 'Same lean-and-reach with the left arm; use as a talking gesture (there is no dedicated talk clip).' },
      surprised: { name: 'jump', duration: 0.5, loop: false, description: 'Small hop with tucked legs and arms out: use as a startled reaction.' },
      flail: { name: 'fall', duration: 0.333, loop: true, description: 'Arms and legs flailing: panic / falling.' },
      slam: { name: 'attack-melee-right', duration: 0.417, loop: false, description: 'Right fist swings overhead and down with a step forward: angry desk slam.' },
      faint: { name: 'die', duration: 0.333, loop: false, description: 'Falls over backwards (ends lying on the floor).' },
      pickUp: { name: 'pick-up', duration: 0.333, loop: false, description: 'Bends forward 60 deg with both arms down: pick something up / peek under the desk.' },
      crouch: { name: 'crouch', duration: 0.167, loop: true, description: 'Static crouch pose.' },
      carry: { name: 'holding-both', duration: 0.167, loop: true, description: 'Static pose: both arms forward (carrying a box or papers).' },
      tpose: { name: 'static', duration: 0.1, loop: true, description: 'Bind pose with arms out; mainly for debugging.' },
    },
    allClips: ['static', 'idle', 'walk', 'sprint', 'jump', 'fall', 'crouch', 'sit', 'die', 'pick-up', 'emote-yes', 'emote-no', 'holding-right', 'holding-both', 'holding-right-shoot', 'attack-melee-right', 'attack-melee-left', 'interact-right', 'interact-left', 'wheelchair-sit', 'wheelchair-look-left', 'wheelchair-look-right'],
    pose: { headBoneY: 0.3432, sitHeadBoneY: 0.1932, sitHipY: 0.0263, sitFeetY: -0.099, sitTopY: 0.5113 },
  },
  coworker: {
    url: 'models/kenney-mini-characters/coworker.glb',
    size: { x: 0.767, y: 0.676, z: 0.342 },
    scaleToMeters: 2.5,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'feet',
    source: 'kenney-mini-characters',
    bytes: 121968,
    materials: ['colormap'],
    notes: 'Nerdy coworker: round glasses, white shirt with suspenders (Kenney character-male-e). Hunch him by adding a forward torso rotation after the mixer update.',
    headBone: 'head',
    neckBone: null,
    spineBone: 'torso',
    bones: ['root', 'leg-left', 'leg-right', 'torso', 'arm-left', 'arm-right', 'head'],
    clips: {
      idle: { name: 'idle', duration: 1.333, loop: true, description: 'Standing idle, arms down, slight sway.' },
      walk: { name: 'walk', duration: 0.667, loop: true, description: 'Walk cycle (in place; move the root yourself).' },
      run: { name: 'sprint', duration: 0.5, loop: true, description: 'Run cycle.' },
      sit: { name: 'sit', duration: 0.167, loop: true, description: 'Static seated pose: root drops 0.15, legs forward 75 deg. Feet hang below the origin.' },
      sitAlt: { name: 'wheelchair-sit', duration: 0.167, loop: true, description: 'Static seated pose with knees at 90 deg (legs pushed forward). Same hip height as sit.' },
      sitLookLeft: { name: 'wheelchair-look-left', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head turns 45 deg and torso 15 deg to the character\'s left (+Y yaw) and holds there.' },
      sitLookRight: { name: 'wheelchair-look-right', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head/torso turn to the character\'s right (-Y yaw) and hold there.' },
      nod: { name: 'emote-yes', duration: 0.667, loop: true, description: 'Head nod (15 deg pitch).' },
      shakeHead: { name: 'emote-no', duration: 0.667, loop: true, description: 'Head shake (30 deg yaw).' },
      point: { name: 'holding-right', duration: 0.167, loop: true, description: 'Static pose: right arm held straight forward (pointing at whatever is in front).' },
      pointJab: { name: 'holding-right-shoot', duration: 0.2, loop: false, description: 'Right arm forward with a short recoil jab; reads as an accusing point.' },
      work: { name: 'interact-right', duration: 0.667, loop: true, description: 'Leans forward 15 deg, head down, right arm reaching forward: typing / pressing / working at the desk.' },
      talk: { name: 'interact-left', duration: 0.667, loop: true, description: 'Same lean-and-reach with the left arm; use as a talking gesture (there is no dedicated talk clip).' },
      surprised: { name: 'jump', duration: 0.5, loop: false, description: 'Small hop with tucked legs and arms out: use as a startled reaction.' },
      flail: { name: 'fall', duration: 0.333, loop: true, description: 'Arms and legs flailing: panic / falling.' },
      slam: { name: 'attack-melee-right', duration: 0.417, loop: false, description: 'Right fist swings overhead and down with a step forward: angry desk slam.' },
      faint: { name: 'die', duration: 0.333, loop: false, description: 'Falls over backwards (ends lying on the floor).' },
      pickUp: { name: 'pick-up', duration: 0.333, loop: false, description: 'Bends forward 60 deg with both arms down: pick something up / peek under the desk.' },
      crouch: { name: 'crouch', duration: 0.167, loop: true, description: 'Static crouch pose.' },
      carry: { name: 'holding-both', duration: 0.167, loop: true, description: 'Static pose: both arms forward (carrying a box or papers).' },
      tpose: { name: 'static', duration: 0.1, loop: true, description: 'Bind pose with arms out; mainly for debugging.' },
    },
    allClips: ['static', 'idle', 'walk', 'sprint', 'jump', 'fall', 'crouch', 'sit', 'die', 'pick-up', 'emote-yes', 'emote-no', 'holding-right', 'holding-both', 'holding-right-shoot', 'attack-melee-right', 'attack-melee-left', 'interact-right', 'interact-left', 'wheelchair-sit', 'wheelchair-look-left', 'wheelchair-look-right'],
    pose: { headBoneY: 0.3432, sitHeadBoneY: 0.1932, sitHipY: 0.0263, sitFeetY: -0.0978, sitTopY: 0.526 },
  },
  coworkerAlt: {
    url: 'models/kenney-mini-characters/coworker-alt.glb',
    size: { x: 0.767, y: 0.671, z: 0.34 },
    scaleToMeters: 2.5,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'feet',
    source: 'kenney-mini-characters',
    bytes: 129388,
    materials: ['colormap'],
    notes: 'Alternative coworker: round glasses, green T-shirt (Kenney character-male-a).',
    headBone: 'head',
    neckBone: null,
    spineBone: 'torso',
    bones: ['root', 'leg-left', 'leg-right', 'torso', 'arm-left', 'arm-right', 'head'],
    clips: {
      idle: { name: 'idle', duration: 1.333, loop: true, description: 'Standing idle, arms down, slight sway.' },
      walk: { name: 'walk', duration: 0.667, loop: true, description: 'Walk cycle (in place; move the root yourself).' },
      run: { name: 'sprint', duration: 0.5, loop: true, description: 'Run cycle.' },
      sit: { name: 'sit', duration: 0.167, loop: true, description: 'Static seated pose: root drops 0.15, legs forward 75 deg. Feet hang below the origin.' },
      sitAlt: { name: 'wheelchair-sit', duration: 0.167, loop: true, description: 'Static seated pose with knees at 90 deg (legs pushed forward). Same hip height as sit.' },
      sitLookLeft: { name: 'wheelchair-look-left', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head turns 45 deg and torso 15 deg to the character\'s left (+Y yaw) and holds there.' },
      sitLookRight: { name: 'wheelchair-look-right', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head/torso turn to the character\'s right (-Y yaw) and hold there.' },
      nod: { name: 'emote-yes', duration: 0.667, loop: true, description: 'Head nod (15 deg pitch).' },
      shakeHead: { name: 'emote-no', duration: 0.667, loop: true, description: 'Head shake (30 deg yaw).' },
      point: { name: 'holding-right', duration: 0.167, loop: true, description: 'Static pose: right arm held straight forward (pointing at whatever is in front).' },
      pointJab: { name: 'holding-right-shoot', duration: 0.2, loop: false, description: 'Right arm forward with a short recoil jab; reads as an accusing point.' },
      work: { name: 'interact-right', duration: 0.667, loop: true, description: 'Leans forward 15 deg, head down, right arm reaching forward: typing / pressing / working at the desk.' },
      talk: { name: 'interact-left', duration: 0.667, loop: true, description: 'Same lean-and-reach with the left arm; use as a talking gesture (there is no dedicated talk clip).' },
      surprised: { name: 'jump', duration: 0.5, loop: false, description: 'Small hop with tucked legs and arms out: use as a startled reaction.' },
      flail: { name: 'fall', duration: 0.333, loop: true, description: 'Arms and legs flailing: panic / falling.' },
      slam: { name: 'attack-melee-right', duration: 0.417, loop: false, description: 'Right fist swings overhead and down with a step forward: angry desk slam.' },
      faint: { name: 'die', duration: 0.333, loop: false, description: 'Falls over backwards (ends lying on the floor).' },
      pickUp: { name: 'pick-up', duration: 0.333, loop: false, description: 'Bends forward 60 deg with both arms down: pick something up / peek under the desk.' },
      crouch: { name: 'crouch', duration: 0.167, loop: true, description: 'Static crouch pose.' },
      carry: { name: 'holding-both', duration: 0.167, loop: true, description: 'Static pose: both arms forward (carrying a box or papers).' },
      tpose: { name: 'static', duration: 0.1, loop: true, description: 'Bind pose with arms out; mainly for debugging.' },
    },
    allClips: ['static', 'idle', 'walk', 'sprint', 'jump', 'fall', 'crouch', 'sit', 'die', 'pick-up', 'emote-yes', 'emote-no', 'holding-right', 'holding-both', 'holding-right-shoot', 'attack-melee-right', 'attack-melee-left', 'interact-right', 'interact-left', 'wheelchair-sit', 'wheelchair-look-left', 'wheelchair-look-right'],
    pose: { headBoneY: 0.3432, sitHeadBoneY: 0.1932, sitHipY: 0.0263, sitFeetY: -0.0944, sitTopY: 0.5213 },
  },
  hr: {
    url: 'models/kenney-mini-characters/hr.glb',
    size: { x: 0.767, y: 0.776, z: 0.5 },
    scaleToMeters: 2.5,
    upAxis: 'y',
    frontAxis: '+z',
    pivot: 'feet',
    source: 'kenney-mini-characters',
    bytes: 137772,
    materials: ['colormap'],
    notes: 'Office woman in a grey blazer (Kenney character-female-d); suits a patrolling HR for later levels. Taller because of the hair bun. When seated, the blazer hem dips ~0.04 below the seat line.',
    headBone: 'head',
    neckBone: null,
    spineBone: 'torso',
    bones: ['root', 'leg-left', 'leg-right', 'torso', 'arm-left', 'arm-right', 'head'],
    clips: {
      idle: { name: 'idle', duration: 1.333, loop: true, description: 'Standing idle, arms down, slight sway.' },
      walk: { name: 'walk', duration: 0.667, loop: true, description: 'Walk cycle (in place; move the root yourself).' },
      run: { name: 'sprint', duration: 0.5, loop: true, description: 'Run cycle.' },
      sit: { name: 'sit', duration: 0.167, loop: true, description: 'Static seated pose: root drops 0.15, legs forward 75 deg. Feet hang below the origin.' },
      sitAlt: { name: 'wheelchair-sit', duration: 0.167, loop: true, description: 'Static seated pose with knees at 90 deg (legs pushed forward). Same hip height as sit.' },
      sitLookLeft: { name: 'wheelchair-look-left', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head turns 45 deg and torso 15 deg to the character\'s left (+Y yaw) and holds there.' },
      sitLookRight: { name: 'wheelchair-look-right', duration: 0.333, loop: false, description: 'Seated (sitAlt legs), head/torso turn to the character\'s right (-Y yaw) and hold there.' },
      nod: { name: 'emote-yes', duration: 0.667, loop: true, description: 'Head nod (15 deg pitch).' },
      shakeHead: { name: 'emote-no', duration: 0.667, loop: true, description: 'Head shake (30 deg yaw).' },
      point: { name: 'holding-right', duration: 0.167, loop: true, description: 'Static pose: right arm held straight forward (pointing at whatever is in front).' },
      pointJab: { name: 'holding-right-shoot', duration: 0.2, loop: false, description: 'Right arm forward with a short recoil jab; reads as an accusing point.' },
      work: { name: 'interact-right', duration: 0.667, loop: true, description: 'Leans forward 15 deg, head down, right arm reaching forward: typing / pressing / working at the desk.' },
      talk: { name: 'interact-left', duration: 0.667, loop: true, description: 'Same lean-and-reach with the left arm; use as a talking gesture (there is no dedicated talk clip).' },
      surprised: { name: 'jump', duration: 0.5, loop: false, description: 'Small hop with tucked legs and arms out: use as a startled reaction.' },
      flail: { name: 'fall', duration: 0.333, loop: true, description: 'Arms and legs flailing: panic / falling.' },
      slam: { name: 'attack-melee-right', duration: 0.417, loop: false, description: 'Right fist swings overhead and down with a step forward: angry desk slam.' },
      faint: { name: 'die', duration: 0.333, loop: false, description: 'Falls over backwards (ends lying on the floor).' },
      pickUp: { name: 'pick-up', duration: 0.333, loop: false, description: 'Bends forward 60 deg with both arms down: pick something up / peek under the desk.' },
      crouch: { name: 'crouch', duration: 0.167, loop: true, description: 'Static crouch pose.' },
      carry: { name: 'holding-both', duration: 0.167, loop: true, description: 'Static pose: both arms forward (carrying a box or papers).' },
      tpose: { name: 'static', duration: 0.1, loop: true, description: 'Bind pose with arms out; mainly for debugging.' },
    },
    allClips: ['static', 'idle', 'walk', 'sprint', 'jump', 'fall', 'crouch', 'sit', 'die', 'pick-up', 'emote-yes', 'emote-no', 'holding-right', 'holding-both', 'holding-right-shoot', 'attack-melee-right', 'attack-melee-left', 'interact-right', 'interact-left', 'wheelchair-sit', 'wheelchair-look-left', 'wheelchair-look-right'],
    pose: { headBoneY: 0.3432, sitHeadBoneY: 0.1932, sitHipY: 0.0263, sitFeetY: -0.099, sitTopY: 0.6255 },
  },
} satisfies Record<string, CharacterEntry>;

export type CharacterKey = keyof typeof characters;
export const CHARACTERS: Readonly<Record<CharacterKey, CharacterEntry>> = characters;

export interface MissingAsset {
  key: string;
  /** Suggested procedural build (sizes in meters). */
  recipe: string;
}

/** Things the CC0 packs did not provide in a matching style; build these procedurally. */
export const MISSING: readonly MissingAsset[] = [
  { key: 'standingFan', recipe: 'Oscillating standing fan, ~1.3 m: round base (cylinder r 0.18, h 0.04), pole (cylinder r 0.02, h 0.95), motor housing (capsule/cylinder r 0.07, l 0.14). Put the head in a "yaw" group for oscillation and the blades (3-4 flattened boxes or a CircleGeometry with thetaLength wedges) in a child "spin" group; cage = two TorusGeometry rings (r 0.22) plus a few thin spokes. Use the Kenney palette (metal 0.74/0.82/0.84, metalDark 0.31/0.39/0.39).' },
  { key: 'waterCooler', recipe: 'Water cooler: base box 0.32 x 0.95 x 0.32 (light grey) with two small tap boxes on the front, plus an upside-down bottle on top (cylinder r 0.13, h 0.38, light blue, transparent opacity ~0.6).' },
  { key: 'wallClock', recipe: 'Wall clock: white cylinder face (r 0.16, depth 0.03, rotated to face +Z) inside a dark TorusGeometry rim; hour/minute hands as thin boxes in separate pivot groups so they can show the in-game time.' },
  { key: 'printer', recipe: 'Office printer: rounded box 0.5 x 0.28 x 0.42 (light grey), a darker top lid box, a thin paper tray box sticking out the front and a white paper sheet plane in the output slot.' },
  { key: 'papers', recipe: 'Paper sheets and stacks: thin white boxes (0.21 x 0.002 x 0.297) stacked with small random yaw; documents for the desks.' },
  { key: 'paperBall', recipe: 'Crumpled paper ball (the main projectile): IcosahedronGeometry(r 0.04, detail 1) with random per-vertex jitter of ~15%, flat-shaded off-white.' },
  { key: 'glassOffice', recipe: 'Boss glass office: transparent wall panels (box 2 x 2.6 x 0.03, MeshStandardMaterial transparent, opacity ~0.25, light blue tint, depthWrite false) with thin dark frame boxes (0.05 thick) between panels; reuse `door`/`doorFrame` for the entrance and `wall`/`wallWindow` for solid walls.' },
  { key: 'floorCeiling', recipe: 'Floor/ceiling: large planes (warm wood or carpet color) plus optional carpet-tile grid; ceiling planes with `ceilingLamp` instances.' },
  { key: 'partition', recipe: 'Cubicle partitions / desk dividers: boxes 1.4 x 1.1 x 0.05 with a fabric color and a thin top trim.' },
  { key: 'whiteboard', recipe: 'Whiteboard: white box 1.6 x 1.0 x 0.03 in a thin aluminium frame with a marker tray.' },
  { key: 'skylineBackdrop', recipe: 'Optional: a gradient sky plane / big flat silhouettes behind the `SKYLINE_KEYS` buildings for depth.' },
  { key: 'facialExpressions', recipe: 'The Kenney faces are geometry (no morph targets, no face texture), so expressions cannot be swapped on the model. Attach small black boxes as eyebrows (rotate for angry/suspicious) and a dark disc "O" mouth for surprise to the head bone, and use the planned bubble sprites (?, !, anger) above the head.' },
  { key: 'coworkerHunch', recipe: 'No hunched idle clip: after mixer.update(), rotate the `torso` bone ~15-20 deg about local +X (forward) and the head back up by ~10 deg; or loop `work` while seated.' },
];

/** Every model URL in the catalog, e.g. for preloading. */
export const ALL_MODEL_URLS: readonly string[] = [
  ...Object.values(MODELS).map((m) => m.url),
  ...Object.values(CHARACTERS).map((c) => c.url),
];
