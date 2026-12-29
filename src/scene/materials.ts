import * as THREE from 'three';
import { Disposer } from './builder';
import { PALETTE as P } from './palette';
import {
  carpetTexture,
  ceilingTexture,
  codeTexture,
  decalAtlas,
  glowTexture,
  paperTexture,
  spreadsheetTexture,
  woodTexture,
  type DecalAtlas,
} from './textures';

/** Shared materials and textures. Most static geometry uses `solid` (vertex colors) and is merged per material. */
export interface Materials {
  /** Vertex-colored matte plastic/wood. */
  solid: THREE.MeshStandardMaterial;
  /** Slightly glossy vertex-colored parts (mugs, metal, glossy plastic). */
  glossy: THREE.MeshStandardMaterial;
  /** Wood-grain desk tops, tinted by vertex color. */
  deskTop: THREE.MeshStandardMaterial;
  carpet: THREE.MeshStandardMaterial;
  woodFloor: THREE.MeshStandardMaterial;
  ceiling: THREE.MeshStandardMaterial;
  /** Posters, labels, signs: one atlas. */
  decal: THREE.MeshStandardMaterial;
  decals: DecalAtlas;
  /** Glass panes and frosted bands (vertex alpha). */
  glass: THREE.MeshStandardMaterial;
  windowGlass: THREE.MeshBasicMaterial;
  /** Ceiling light panels; color scaled by the day cycle. */
  lamp: THREE.MeshBasicMaterial;
  /** Soft additive halo around each panel on the ceiling. */
  lampGlow: THREE.MeshBasicMaterial;
  spreadsheet: THREE.MeshBasicMaterial;
  code: THREE.MeshBasicMaterial;
  paper: THREE.MeshStandardMaterial;
  sugar: THREE.MeshStandardMaterial;
  disposer: Disposer;
}

export function createMaterials(): Materials {
  const d = new Disposer();
  const tex = <T extends THREE.Texture>(t: T) => d.track(t);

  const decals = decalAtlas();
  tex(decals.texture);

  const carpetMap = tex(carpetTexture());
  const woodMap = tex(woodTexture());
  const ceilingMap = tex(ceilingTexture());
  const codeMap = tex(codeTexture());

  const m = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 }),
    glossy: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 }),
    deskTop: new THREE.MeshStandardMaterial({ vertexColors: true, map: woodMap, roughness: 0.55 }),
    carpet: new THREE.MeshStandardMaterial({ map: carpetMap, roughness: 0.97 }),
    woodFloor: new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.45 }),
    ceiling: new THREE.MeshStandardMaterial({
      map: ceilingMap,
      color: '#f6f3ee',
      roughness: 0.95,
      emissive: new THREE.Color('#fff8ee'),
      emissiveIntensity: 0.05,
      emissiveMap: ceilingMap,
    }),
    decal: new THREE.MeshStandardMaterial({ vertexColors: true, map: decals.texture, roughness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      roughness: 0.06,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    // Window panes are seen at grazing angles where an env-mapped pane turns white; keep them unlit and faint.
    windowGlass: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(P.lampPanel) }),
    lampGlow: new THREE.MeshBasicMaterial({
      map: tex(glowTexture()),
      color: '#fff1d6',
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    spreadsheet: new THREE.MeshBasicMaterial({ map: tex(spreadsheetTexture()) }),
    code: new THREE.MeshBasicMaterial({ map: codeMap }),
    paper: new THREE.MeshStandardMaterial({ map: tex(paperTexture()), roughness: 0.9, flatShading: true }),
    sugar: new THREE.MeshStandardMaterial({ color: '#fff8ee', roughness: 0.42, metalness: 0.04 }),
  };
  for (const mat of Object.values(m)) d.track(mat);
  return { ...m, decals, disposer: d };
}
