import * as THREE from 'three';
import type { GameEvent, LevelDef, SessionState } from '../game/types';
import { Disposer } from './builder';

/**
 * First-person camera feel on top of the fixed level camera: breathing sway, a subtle glance toward the flying
 * projectile, zoom punch on scores/hits, trauma-based shake, plus a full-screen overlay for the vignette,
 * suspicion veil (desaturating gray + red pulse at the edges) and hit/caught flashes.
 */
export interface CameraRig {
  /** Call after resize with the aspect-corrected vertical FOV. */
  setBaseFov(fov: number): void;
  /** Rebinds the fixed first-person pose when the level changes. */
  setLevel(level: LevelDef): void;
  update(state: Readonly<SessionState>, dt: number, time: number, focus: THREE.Vector3 | null, dayProgress: number): void;
  onEvent(e: GameEvent): void;
  reset(): void;
  dispose(): void;
}

export function createCameraRig(scene: THREE.Scene, camera: THREE.PerspectiveCamera, level: LevelDef): CameraRig {
  const disposer = new Disposer();
  let eye = level.player.eye;
  let pitch = level.player.pitch;
  let yaw = level.player.yaw;
  const base = new THREE.Vector3(eye.x, eye.y, eye.z);
  let baseFov = camera.fov;
  let lookYaw = 0;
  let lookPitch = 0;
  let punch = 0;
  let punchVel = 0;
  let trauma = 0;
  let flash = 0;
  let suspicion = 0;
  const flashColor = new THREE.Color('#ff3b3b');

  const uniforms = {
    uVignette: { value: 0.3 },
    uVeil: { value: 0 },
    uDanger: { value: 0 },
    uFlash: { value: 0 },
    uFlashColor: { value: flashColor },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uGrade: { value: new THREE.Color('#ffd9a0') },
    uGradeAmt: { value: 0 },
  };
  const overlayMat = disposer.track(
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uVignette;
        uniform float uVeil;
        uniform float uDanger;
        uniform float uFlash;
        uniform vec3 uFlashColor;
        uniform float uTime;
        uniform float uAspect;
        uniform vec3 uGrade;
        uniform float uGradeAmt;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0) * 1.6;
          float r = length(p);
          // Time-of-day wash, stronger toward the top of the frame (the light from the windows).
          float g = uGradeAmt * (0.55 + 0.45 * vUv.y);
          vec3 col = uGrade * g;
          float a = g;
          float vig = smoothstep(0.35, 1.25, r) * uVignette;
          col = col * (1.0 - vig) + vec3(0.16, 0.08, 0.1) * vig;
          a = a + vig * (1.0 - a);
          float pulse = 0.65 + 0.35 * sin(uTime * 6.5);
          float danger = smoothstep(0.45, 1.3, r) * uDanger * pulse;
          col = col * (1.0 - danger) + vec3(0.85, 0.08, 0.12) * danger;
          a = a + danger * (1.0 - a);
          col = col * (1.0 - uVeil) + vec3(0.5, 0.5, 0.55) * uVeil;
          a = a + uVeil * (1.0 - a);
          float f = uFlash * (0.5 + 0.5 * smoothstep(0.1, 1.0, r));
          col = col * (1.0 - f) + uFlashColor * f;
          a = a + f * (1.0 - a);
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
    }),
  );
  const overlay = new THREE.Mesh(disposer.track(new THREE.PlaneGeometry(2, 2)), overlayMat);
  overlay.frustumCulled = false;
  overlay.renderOrder = 1000;
  scene.add(overlay);

  const tmp = new THREE.Vector3();
  const gradeDusk = new THREE.Color('#ff8a6a');
  const noise = (t: number, seed: number) => Math.sin(t * 13.1 + seed) * 0.6 + Math.sin(t * 27.7 + seed * 2.3) * 0.4;

  return {
    setBaseFov(fov) {
      baseFov = fov;
    },
    setLevel(next) {
      eye = next.player.eye;
      pitch = next.player.pitch;
      yaw = next.player.yaw;
      base.set(eye.x, eye.y, eye.z);
      lookYaw = lookPitch = punch = punchVel = trauma = flash = 0;
    },
    onEvent(e) {
      switch (e.type) {
        case 'binScore':
          punchVel += e.rimTouches === 0 ? 1.1 : 0.8;
          break;
        case 'targetHit':
          punchVel += 0.8;
          trauma = Math.min(1, trauma + 0.18);
          break;
        case 'binRim':
          trauma = Math.min(1, trauma + 0.06);
          break;
        case 'spotted':
          trauma = Math.min(1, trauma + 0.3);
          flash = Math.max(flash, 0.18);
          flashColor.set('#ff5a5a');
          break;
        case 'caught':
          trauma = 1;
          flash = 0.6;
          flashColor.set('#ff2f3f');
          break;
        case 'levelComplete':
          punchVel += 0.6;
          flash = 0.25;
          flashColor.set('#fff4c2');
          break;
        default:
          break;
      }
    },
    update(state, dt, time, focus, dayProgress) {
      // Glance toward the newest flying ball (a few degrees at most).
      let wantYaw = 0;
      let wantPitch = 0;
      if (focus) {
        tmp.copy(focus).sub(base);
        const fYaw = Math.atan2(-tmp.x, -tmp.z);
        const fPitch = Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z));
        wantYaw = THREE.MathUtils.clamp(wrap(fYaw - yaw) * 0.14, -0.035, 0.035);
        wantPitch = THREE.MathUtils.clamp((fPitch - pitch) * 0.12, -0.02, 0.03);
      }
      const k = 1 - Math.exp(-dt * (focus ? 3 : 1.8));
      lookYaw += (wantYaw - lookYaw) * k;
      lookPitch += (wantPitch - lookPitch) * k;

      // Zoom punch spring.
      punchVel += (-90 * punch - 11 * punchVel) * dt;
      punch += punchVel * dt;

      trauma = Math.max(0, trauma - dt * 1.4);
      const shake = trauma * trauma;
      flash = Math.max(0, flash - dt * 1.6);

      const swayP = Math.sin(time * 1.25) * 0.0035 + Math.sin(time * 0.53) * 0.002;
      const swayY = Math.sin(time * 0.8) * 0.003;
      camera.position.copy(base);
      camera.position.y += Math.sin(time * 1.25) * 0.0025;
      camera.position.x += noise(time, 1) * 0.03 * shake;
      camera.position.y += noise(time, 7) * 0.025 * shake;
      camera.rotation.set(pitch + swayP + lookPitch + noise(time, 3) * 0.025 * shake, yaw + swayY + lookYaw + noise(time, 5) * 0.03 * shake, noise(time, 9) * 0.02 * shake, 'YXZ');
      const fov = baseFov * (1 - THREE.MathUtils.clamp(punch, -0.2, 0.2) * 0.12);
      if (Math.abs(camera.fov - fov) > 1e-4) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();

      suspicion += (state.suspicion - suspicion) * Math.min(1, dt * 4);
      const caught = state.phase === 'caught';
      uniforms.uVignette.value = 0.32 + suspicion * 0.45 + (caught ? 0.2 : 0);
      uniforms.uVeil.value = suspicion * 0.16 + (caught ? 0.12 : 0);
      uniforms.uDanger.value = THREE.MathUtils.smoothstep(suspicion, 0.4, 1) * 0.55 + (caught ? 0.25 : 0);
      uniforms.uFlash.value = flash;
      uniforms.uTime.value = time;
      uniforms.uAspect.value = camera.aspect;
      // Warm morning haze, clear noon, orange-pink dusk.
      const d = THREE.MathUtils.clamp(dayProgress, 0, 1);
      const morning = 1 - THREE.MathUtils.smoothstep(d, 0, 0.3);
      const dusk = THREE.MathUtils.smoothstep(d, 0.65, 1);
      uniforms.uGrade.value.set('#ffd38f').lerp(gradeDusk, dusk / Math.max(1e-3, morning + dusk));
      uniforms.uGradeAmt.value = morning * 0.05 + dusk * 0.12;
    },
    reset() {
      lookYaw = lookPitch = punch = punchVel = trauma = flash = 0;
    },
    dispose() {
      disposer.dispose();
    },
  };
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
