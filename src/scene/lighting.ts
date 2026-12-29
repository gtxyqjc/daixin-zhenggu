import * as THREE from 'three';
import type { LevelDef } from '../game/types';
import { Disposer } from './builder';

/**
 * Day cycle: one shadow-casting sun through the window wall, a hemisphere fill, a soft "ceiling lights" key and
 * a gradient sky dome. Everything is keyed on `dayProgress` (0 = 9:00 warm morning, 0.5 = bright noon,
 * 1 = 18:00 orange-pink dusk).
 */

type ColorKeys = [number, string][];
type ScalarKeys = [number, number][];
type DirKeys = [number, THREE.Vector3][];

function sampleColor(keys: ColorKeys, t: number, out: THREE.Color): THREE.Color {
  if (t <= keys[0][0]) return out.set(keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, c0] = keys[i - 1];
      const [t1, c1] = keys[i];
      return out.set(c0).lerp(tmpColor.set(c1), (t - t0) / (t1 - t0));
    }
  }
  return out.set(keys[keys.length - 1][1]);
}

function sampleScalar(keys: ScalarKeys, t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1];
      const [t1, b] = keys[i];
      const k = (t - t0) / (t1 - t0);
      return a + (b - a) * (k * k * (3 - 2 * k));
    }
  }
  return keys[keys.length - 1][1];
}

function sampleDir(keys: DirKeys, t: number, out: THREE.Vector3): THREE.Vector3 {
  if (t <= keys[0][0]) return out.copy(keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1];
      const [t1, b] = keys[i];
      return out.copy(a).lerp(b, (t - t0) / (t1 - t0)).normalize();
    }
  }
  return out.copy(keys[keys.length - 1][1]);
}

const tmpColor = new THREE.Color();

const SUN_COLOR: ColorKeys = [
  [0, '#ffc27a'],
  [0.22, '#ffdcaa'],
  [0.5, '#fff0d8'],
  [0.74, '#ffd08f'],
  [0.9, '#ff9558'],
  [1, '#ff7a5c'],
];
const SUN_INTENSITY: ScalarKeys = [
  [0, 5.2],
  [0.3, 5.5],
  [0.5, 5.6],
  [0.8, 5.8],
  [1, 6.4],
];
const SKY_TOP: ColorKeys = [
  [0, '#93c9ef'],
  [0.45, '#5fb0f0'],
  [0.75, '#7a95d6'],
  [1, '#4d4f97'],
];
const SKY_HORIZON: ColorKeys = [
  [0, '#ffd8aa'],
  [0.4, '#a8dbf6'],
  [0.7, '#ffd9b4'],
  [0.88, '#ffae7a'],
  [1, '#ff8a70'],
];
const SKY_GLOW: ColorKeys = [
  [0, '#ffd9a0'],
  [0.5, '#fff7e8'],
  [0.85, '#ffb070'],
  [1, '#ff7a4a'],
];
const HEMI_SKY: ColorKeys = [
  [0, '#fbeedd'],
  [0.5, '#f1f2fa'],
  [0.8, '#fadccb'],
  [1, '#f4c2b4'],
];
const HEMI_GROUND: ColorKeys = [
  [0, '#c4a27e'],
  [0.5, '#b4a690'],
  [1, '#b97b6c'],
];
const HEMI_INTENSITY: ScalarKeys = [
  [0, 0.72],
  [0.5, 0.75],
  [0.8, 0.68],
  [1, 0.6],
];
const KEY_COLOR: ColorKeys = [
  [0, '#fff1dc'],
  [0.5, '#fff8ee'],
  [0.8, '#ffdcb4'],
  [1, '#ffc48e'],
];
const KEY_INTENSITY: ScalarKeys = [
  [0, 0.6],
  [0.5, 0.5],
  [1, 0.8],
];
/** Ceiling panel glow multiplier. */
const LAMP: ScalarKeys = [
  [0, 1.0],
  [0.5, 0.8],
  [0.8, 1.2],
  [1, 1.7],
];
/** Lit city windows. */
const CITY_LIGHTS: ScalarKeys = [
  [0, 0],
  [0.6, 0.04],
  [0.85, 0.55],
  [1, 1.1],
];

export interface DayLighting {
  readonly sun: THREE.DirectionalLight;
  /** Ceiling lamp glow multiplier for the current time of day. */
  lamp: number;
  /** 0..1 strength of lit city windows. */
  cityLights: number;
  readonly horizon: THREE.Color;
  update(dayProgress: number): void;
  dispose(): void;
}

export function createLighting(scene: THREE.Scene, level: LevelDef, shadowSize: number): DayLighting {
  const disposer = new Disposer();
  const noon = new THREE.Vector3(level.sunDirection.x, level.sunDirection.y, level.sunDirection.z).normalize();
  // Morning light streams in from behind-left (sunny desk, shadows cast forward); dusk is low from the front-left.
  const sunDirs: DirKeys = [
    [0, new THREE.Vector3(-0.62, 0.45, 0.64).normalize()],
    [0.5, noon],
    [1, new THREE.Vector3(-0.86, 0.3, -0.42).normalize()],
  ];
  // Where the sun disc is drawn in the sky. Independent of the light so the sunset shows through the left windows.
  const skySunDirs: DirKeys = [
    [0, new THREE.Vector3(-0.55, 0.3, 0.78).normalize()],
    [0.5, new THREE.Vector3(-0.5, 0.85, -0.2).normalize()],
    [0.8, new THREE.Vector3(-0.35, 0.16, -0.92).normalize()],
    [1, new THREE.Vector3(-0.24, 0.045, -0.97).normalize()],
  ];

  const sun = new THREE.DirectionalLight('#ffffff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  disposer.attach(scene, sun);
  disposer.attach(scene, sun.target);

  const hemi = new THREE.HemisphereLight('#ffffff', '#a08870', 1.6);
  const key = new THREE.DirectionalLight('#ffffff', 0.7);
  key.position.set(0.35, 1, 0.7);
  disposer.attach(scene, hemi);
  disposer.attach(scene, key);

  const { min, max } = level.room;
  const center = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const corners: THREE.Vector3[] = [];
  for (const x of [min.x - 0.25, max.x + 0.2]) {
    for (const y of [min.y - 0.05, max.y + 0.2]) {
      for (const z of [min.z - 0.2, max.z + 0.2]) corners.push(new THREE.Vector3(x, y, z));
    }
  }

  // Sky dome (only seen through the windows).
  const skyUniforms = {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunSize: { value: 1 },
  };
  const skyMat = disposer.track(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        uniform vec3 uGlow;
        uniform vec3 uSunDir;
        uniform float uSunSize;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(uHorizon, uTop, smoothstep(-0.02, 0.5, h));
          col = mix(col, uHorizon * 0.9, smoothstep(0.0, -0.25, h));
          float s = max(dot(d, uSunDir), 0.0);
          col += uGlow * (pow(s, 900.0 / uSunSize) * 6.0 + pow(s, 40.0) * 0.45 + pow(s, 5.0) * 0.22);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  const skyGeo = disposer.track(new THREE.SphereGeometry(400, 32, 16));
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  disposer.attach(scene, sky);

  const lightView = new THREE.Matrix4();
  const tmpV = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const skySun = new THREE.Vector3();
  const horizon = new THREE.Color();

  const lighting: DayLighting = {
    sun,
    lamp: 1,
    cityLights: 0,
    horizon,
    update(t) {
      const p = THREE.MathUtils.clamp(t, 0, 1);
      sampleDir(sunDirs, p, dir);
      sampleColor(SUN_COLOR, p, sun.color);
      sun.intensity = sampleScalar(SUN_INTENSITY, p);
      fitShadow(dir);

      sampleColor(HEMI_SKY, p, hemi.color);
      sampleColor(HEMI_GROUND, p, hemi.groundColor);
      hemi.intensity = sampleScalar(HEMI_INTENSITY, p);
      sampleColor(KEY_COLOR, p, key.color);
      key.intensity = sampleScalar(KEY_INTENSITY, p);

      sampleColor(SKY_TOP, p, skyUniforms.uTop.value);
      sampleColor(SKY_HORIZON, p, skyUniforms.uHorizon.value);
      sampleColor(SKY_GLOW, p, skyUniforms.uGlow.value);
      sampleDir(skySunDirs, p, skySun);
      skyUniforms.uSunDir.value.copy(skySun);
      skyUniforms.uSunSize.value = 1 + p * p * 2.5;
      horizon.copy(skyUniforms.uHorizon.value);

      lighting.lamp = sampleScalar(LAMP, p);
      lighting.cityLights = sampleScalar(CITY_LIGHTS, p);
    },
    dispose() {
      disposer.dispose();
      sun.shadow.map?.dispose();
    },
  };

  /** Fits the orthographic shadow camera tightly around the room for the current sun direction. */
  function fitShadow(d: THREE.Vector3): void {
    sun.position.copy(center).addScaledVector(d, 30);
    sun.target.position.copy(center);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    lightView.lookAt(sun.position, center, THREE.Object3D.DEFAULT_UP);
    lightView.setPosition(sun.position);
    lightView.invert();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const c of corners) {
      tmpV.copy(c).applyMatrix4(lightView);
      minX = Math.min(minX, tmpV.x);
      maxX = Math.max(maxX, tmpV.x);
      minY = Math.min(minY, tmpV.y);
      maxY = Math.max(maxY, tmpV.y);
      minZ = Math.min(minZ, tmpV.z);
      maxZ = Math.max(maxZ, tmpV.z);
    }
    const cam = sun.shadow.camera;
    cam.left = minX;
    cam.right = maxX;
    cam.bottom = minY;
    cam.top = maxY;
    cam.near = Math.max(0.1, -maxZ - 1);
    cam.far = -minZ + 1;
    cam.updateProjectionMatrix();
  }

  lighting.update(0);
  return lighting;
}
