import * as THREE from 'three';
import { mulberry32 } from '../game/rng';
import { Disposer, MeshBuilder, xf } from './builder';
import { buildingTextures } from './textures';

/**
 * Low-poly skyline and clouds outside the window wall (-X side). From the fixed portrait camera the outside is
 * only seen through the left windows, i.e. along azimuths ~5-18 degrees left of straight ahead, so buildings are
 * scattered along those sight lines at 40-320 m. One mesh for buildings (window grid + lit windows at dusk),
 * one for clouds.
 */
export interface City {
  update(cityLights: number, horizon: THREE.Color, dayProgress: number): void;
  dispose(): void;
}

const BUILDING_TINTS = ['#f6dfc0', '#cfe0f0', '#f5c9b2', '#c9e6d6', '#e2d4f0', '#f8eedc', '#bcd3ea', '#f3bfa0', '#a9d6cf'];

export function createCity(scene: THREE.Scene, eye: THREE.Vector3): City {
  const disposer = new Disposer();
  const rng = mulberry32(97);
  const { map, emissive } = buildingTextures();
  disposer.track(map);
  disposer.track(emissive);

  const material = disposer.track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map,
      emissiveMap: emissive,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      roughness: 0.95,
    }),
  );
  const builder = new MeshBuilder({ uv: true });

  const addBuilding = (az: number, dist: number, w: number, d: number, top: number, tint: string) => {
    const x = eye.x - Math.sin(az) * dist;
    const z = eye.z - Math.cos(az) * dist;
    const base = -80;
    const h = top - base;
    const g = new THREE.BoxGeometry(w, h, d);
    windowUvs(g, w, h, d, 4.5);
    const yaw = (rng() - 0.5) * 0.6;
    builder.add(g, tint, xf(x, base + h / 2, z, 0, yaw, 0));
    // Rooftop clutter: a stepped crown, water tank or antenna.
    const roll = rng();
    if (roll < 0.4) {
      const g2 = new THREE.BoxGeometry(w * 0.6, 4 + rng() * 6, d * 0.6);
      windowUvs(g2, w * 0.6, 6, d * 0.6, 4.5);
      builder.add(g2, tint, xf(x, top + 3, z, 0, yaw, 0));
    } else if (roll < 0.7) {
      const tank = new THREE.CylinderGeometry(1.6, 1.6, 3, 10);
      flatUv(tank);
      builder.add(tank, '#b8a48c', xf(x + w * 0.2, top + 1.5, z, 0, yaw, 0));
    } else {
      const mast = new THREE.CylinderGeometry(0.25, 0.4, 10 + rng() * 10, 6);
      flatUv(mast);
      builder.add(mast, '#9aa3ad', xf(x, top + 7, z, 0, yaw, 0));
    }
    g.dispose();
  };

  for (let i = 0; i < 52; i++) {
    const t = i / 52;
    const dist = 85 + Math.pow(t, 1.2) * 300 + rng() * 25;
    const az = THREE.MathUtils.degToRad(2 + rng() * 19);
    // Roof lines stay low in the window band (about -7..+7 degrees from the eye) so sky shows above;
    // nearer buildings are kept lower so they do not wall off the view.
    const elev = THREE.MathUtils.degToRad(-7 + rng() * (7 + 7 * Math.min(1, t * 1.6)));
    const top = eye.y + Math.tan(elev) * dist;
    const w = 12 + rng() * 26;
    const d = 12 + rng() * 26;
    addBuilding(az, dist, w, d, top, BUILDING_TINTS[Math.floor(rng() * BUILDING_TINTS.length)]);
  }
  const buildings = builder.build(material);
  buildings.frustumCulled = false;
  disposer.mesh(buildings);
  disposer.attach(scene, buildings);

  // Puffy clouds.
  const cloudBuilder = new MeshBuilder();
  for (let i = 0; i < 9; i++) {
    const az = THREE.MathUtils.degToRad(2 + rng() * 22);
    const dist = 230 + rng() * 120;
    const elev = THREE.MathUtils.degToRad(4 + rng() * 13);
    const cx = eye.x - Math.sin(az) * dist;
    const cz = eye.z - Math.cos(az) * dist;
    const cy = eye.y + Math.tan(elev) * dist;
    const size = 10 + rng() * 12;
    const puffs = 4 + Math.floor(rng() * 4);
    for (let k = 0; k < puffs; k++) {
      const r = size * (0.45 + rng() * 0.4);
      const ox = (k - puffs / 2) * size * 0.55;
      const oy = rng() * size * 0.25;
      const top = oy > size * 0.12;
      cloudBuilder.add(new THREE.IcosahedronGeometry(r, 1), top ? '#ffffff' : '#e9eef6', xf(cx + ox * 0.3, cy + oy, cz + ox, 0, 0, 0, 1, 0.62, 1));
    }
  }
  const cloudMat = disposer.track(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  const clouds = cloudBuilder.build(cloudMat);
  clouds.frustumCulled = false;
  disposer.mesh(clouds);
  disposer.attach(scene, clouds);

  const dayTint = new THREE.Color();
  const duskTint = new THREE.Color('#ffb59a');
  return {
    update(cityLights, horizon, dayProgress) {
      material.emissiveIntensity = cityLights * 1.6;
      const dusk = THREE.MathUtils.smoothstep(dayProgress, 0.65, 1);
      dayTint.set('#ffffff').lerp(duskTint, dusk).lerp(horizon, 0.15);
      cloudMat.color.copy(dayTint);
    },
    dispose() {
      disposer.dispose();
    },
  };
}

/** Box UVs scaled so windows keep a constant size; roof/floor faces sample the plain corner texel. */
function windowUvs(g: THREE.BoxGeometry, w: number, h: number, d: number, module: number): void {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry faces in order: +x, -x, +y, -y, +z, -z with 4 vertices each (1 segment).
  for (let face = 0; face < 6; face++) {
    for (let k = 0; k < 4; k++) {
      const i = face * 4 + k;
      if (face === 2 || face === 3) {
        uv.setXY(i, 0.005, 0.995);
        continue;
      }
      const across = face < 2 ? d : w;
      uv.setXY(i, uv.getX(i) * (across / module), uv.getY(i) * (h / module));
    }
  }
}

function flatUv(g: THREE.BufferGeometry): void {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.005, 0.995);
}
