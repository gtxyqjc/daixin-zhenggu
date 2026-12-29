import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { level01 } from '../src/game/levels/level01';
import { level02 } from '../src/game/levels/level02';
import type { LevelDef, Vec3 } from '../src/game/types';

function projector(level: LevelDef, aspect: number) {
  const { eye, pitch, yaw, fovY } = level.player;
  const camera = new PerspectiveCamera(fovY, aspect, 0.05, 120);
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  return (p: Vec3) => new Vector3(p.x, p.y, p.z).project(camera);
}

describe('level01 portrait composition', () => {
  const byId = <T extends { id: string }>(list: T[], id: string): T => {
    const found = list.find((x) => x.id === id);
    if (!found) throw new Error(`missing ${id}`);
    return found;
  };
  const rimTop = (id: string): Vec3 => {
    const b = byId(level01.bins, id);
    return { x: b.base.x, y: b.base.y + b.height, z: b.base.z };
  };
  const keyPoints: Record<string, Vec3> = {
    binNear: rimTop('binNear'),
    binBoss: rimTop('binBoss'),
    juanwangHead: byId(level01.targets, 'juanwangHead').center,
    juanwangCup: byId(level01.targets, 'juanwangCup').center,
    bossHead: byId(level01.targets, 'bossHead').center,
    fanHead: byId(level01.fans, 'fanLeft').head,
    chips: byId(level01.holdSpots, 'chips').position,
    throwOrigin: level01.player.throwOrigin,
  };

  for (const [label, aspect] of [
    ['9:16', 9 / 16],
    ['9:19.5', 9 / 19.5],
  ] as const) {
    it(`keeps every gameplay object on screen at ${label}`, () => {
      const project = projector(level01, aspect);
      for (const [name, p] of Object.entries(keyPoints)) {
        const ndc = project(p);
        expect(Math.abs(ndc.x), `${name} x`).toBeLessThan(0.95);
        expect(Math.abs(ndc.y), `${name} y`).toBeLessThan(0.95);
        expect(ndc.z, `${name} in front`).toBeLessThan(1);
      }
    });
  }
});

describe('level02 portrait composition', () => {
  const byId = <T extends { id: string }>(list: T[], id: string): T => {
    const found = list.find((x) => x.id === id);
    if (!found) throw new Error(`missing ${id}`);
    return found;
  };
  const rimTop = (id: string): Vec3 => {
    const b = byId(level02.bins, id);
    return { x: b.base.x, y: b.base.y + b.height, z: b.base.z };
  };
  const keyPoints: Record<string, Vec3> = {
    binPantry: rimTop('binPantry'),
    bossCup: rimTop('bossCup'),
    jwCup: rimTop('jwCup'),
    juanwangHead: byId(level02.targets, 'juanwangHead').center,
    bossHead: byId(level02.targets, 'bossHead').center,
    fanHead: byId(level02.fans, 'fanPantry').head,
    pudding: byId(level02.holdSpots, 'pudding').position,
    throwOrigin: level02.player.throwOrigin,
  };

  for (const [label, aspect] of [
    ['9:16', 9 / 16],
    ['9:19.5', 9 / 19.5],
  ] as const) {
    it(`keeps every gameplay object on screen at ${label}`, () => {
      const project = projector(level02, aspect);
      for (const [name, p] of Object.entries(keyPoints)) {
        const ndc = project(p);
        expect(Math.abs(ndc.x), `${name} x`).toBeLessThan(0.95);
        expect(Math.abs(ndc.y), `${name} y`).toBeLessThan(0.95);
        expect(ndc.z, `${name} in front`).toBeLessThan(1);
      }
    });
  }
});
