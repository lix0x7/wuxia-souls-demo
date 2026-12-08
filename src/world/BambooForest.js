import * as THREE from 'three';
import { Sky } from '../render/Sky.js';
import { ColliderSet, RectBoundary } from './Colliders.js';
import { ParticleSystem } from '../render/Particles.js';
import {
  createGround, createBonfire, createStoneLantern, createPaifang, createRock, createFogGate,
  createBanner, createPond, createBambooField, createGrass,
} from './Props.js';
import { mulberry32, smoothstep } from '../core/math.js';

// 小怪场景「竹林古道」：一条南北向的山道，出生点在南端的篝火旁，雾门在北端。
// 路面 |x| < 3 保持平坦，两侧地形缓慢起伏。

export function createBambooForest({ renderer, textures, materials, shared, waterMaterial, quality }) {
  const low = quality === 'low';
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x16262c, 0.03);

  const sky = new Sky({
    top: 0x0a1626, horizon: 0x24404e, ground: 0x05080c,
    moonDir: new THREE.Vector3(0.35, 0.5, 0.8), stars: 1, clouds: 0.6, cloudColor: 0x1a2a38,
  });
  scene.add(sky.mesh);
  scene.environment = sky.buildEnvironment(renderer);
  scene.environmentIntensity = 0.4;

  const moon = new THREE.DirectionalLight(0x9fc0e8, 2.6);
  moon.position.set(14, 22, 30);
  moon.castShadow = true;
  moon.shadow.mapSize.setScalar(low ? 1024 : 2048);
  moon.shadow.camera.left = -25;
  moon.shadow.camera.right = 25;
  moon.shadow.camera.top = 25;
  moon.shadow.camera.bottom = -25;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 90;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.02;
  scene.add(moon, moon.target);
  scene.add(new THREE.HemisphereLight(0x3a5a7a, 0x1a1a14, 0.8));

  const heightAt = (x, z) => {
    const side = smoothstep(2.5, 6, Math.abs(x));
    return side * (Math.sin(x * 0.31 + z * 0.17) * 0.22 + Math.sin(z * 0.43 - x * 0.23) * 0.18 + Math.sin((x + z) * 0.9) * 0.1);
  };
  scene.add(createGround(materials.ground, 70, 120, heightAt));

  const colliders = new ColliderSet();
  colliders.addBoundary(new RectBoundary(-20, 20, -34, 32));
  const rng = mulberry32(42);

  const bonfire = createBonfire(materials, textures, { position: new THREE.Vector3(-4, heightAt(-4, -26), -26) });
  scene.add(bonfire.group);
  colliders.addCylinder({ x: -4, y: 0, z: -26 }, 1.0, 1.2);

  scene.add(createPaifang(materials, colliders, { position: new THREE.Vector3(0, 0, -20) }));

  for (const [x, z] of [[3.2, -14], [-3.2, 2], [3.2, 18]]) {
    scene.add(createStoneLantern(materials, { position: new THREE.Vector3(x, heightAt(x, z), z) }));
    colliders.addCylinder({ x, y: 0, z }, 0.45, 2);
  }

  for (let i = 0; i < 14; i++) {
    const x = (rng() - 0.5) * 36;
    const z = (rng() - 0.5) * 60;
    if (Math.abs(x) < 3.5) continue;
    const size = 0.5 + rng() * 0.9;
    scene.add(createRock(materials, rng, { position: new THREE.Vector3(x, heightAt(x, z), z), size }));
    colliders.addCylinder({ x, y: 0, z }, size * 1.1, size);
  }

  scene.add(createPond(materials, waterMaterial, { position: new THREE.Vector3(8, 0, -8), radius: 3 }));
  colliders.addCylinder({ x: 8, y: 0, z: -8 }, 3.3, 1);

  const banner = createBanner(materials, { position: new THREE.Vector3(-3.6, heightAt(-3.6, 8), 8), yaw: 0.4 });
  scene.add(banner.group);
  scene.add(banner.cloth.mesh);
  colliders.addCylinder({ x: -3.6, y: 0, z: 8 }, 0.15, 4);

  const nearProps = (x, z) => Math.hypot(x + 4, z + 26) < 2.5 || Math.hypot(x - 8, z + 8) < 3.8
    || Math.hypot(x + 3.6, z - 8) < 1.5 || [[3.2, -14], [-3.2, 2], [3.2, 18]].some(([px, pz]) => Math.hypot(x - px, z - pz) < 1.5);
  const avoid = (x, z) => Math.abs(x) < 3.4 || nearProps(x, z);
  const area = { minX: -20, maxX: 20, minZ: -34, maxZ: 32 };
  scene.add(createBambooField(materials, { count: low ? 220 : 420, area, rng, heightAt, avoid }));
  scene.add(createGrass(materials, { count: low ? 600 : 1400, area, rng, heightAt, avoid: (x, z) => Math.abs(x) < 1.2 || nearProps(x, z) }));

  const fogGatePos = new THREE.Vector3(0, 0, 30);
  scene.add(createFogGate(materials, shared, { position: fogGatePos, radius: 2.2, height: 3.6 }));
  for (const side of [-1, 1]) colliders.addBox({ x: side * 2.5, y: 1.8, z: 30 }, { x: 0.3, y: 1.8, z: 0.3 });

  // 飘落的竹叶与漂浮的尘埃
  const leaves = new ParticleSystem(scene, { max: 200, texture: textures.leaf, gravity: 0.5, renderOrder: 9 });
  const dust = new ParticleSystem(scene, { max: 160, texture: textures.sprite, additive: true, gravity: -0.05, renderOrder: 9 });
  const center = new THREE.Vector3();
  let leafTimer = 0;
  let dustTimer = 0;

  const enemies = [
    { position: new THREE.Vector3(-2, 0, -12), yaw: 0.4 },
    { position: new THREE.Vector3(2, 0, -4), yaw: -0.6 },
    { position: new THREE.Vector3(-1.5, 0, 4), yaw: 0.2 },
    { position: new THREE.Vector3(2.5, 0, 12), yaw: 2.6 },
    { position: new THREE.Vector3(0, 0, 20), yaw: 3.1 },
  ];
  for (const e of enemies) e.position.y = heightAt(e.position.x, e.position.z);

  return {
    name: '竹林古道',
    scene,
    sky,
    colliders,
    heightAt,
    spawn: new THREE.Vector3(0, 0, -30),
    spawnYaw: 0,
    bonfire,
    fogGate: { position: fogGatePos, radius: 2.6 },
    enemies,
    boss: null,
    update(dt, time, ctx) {
      sky.update(time);
      bonfire.update(dt, time);
      banner.update(dt, time);
      // 阴影相机跟随玩家，保证玩家周围 25 米内都有清晰阴影
      moon.position.set(ctx.playerPosition.x + 14, 22, ctx.playerPosition.z + 30);
      moon.target.position.copy(ctx.playerPosition);
      moon.target.updateMatrixWorld();

      center.copy(ctx.playerPosition);
      leafTimer -= dt;
      if (leafTimer <= 0) {
        leafTimer = 0.12;
        center.x += (Math.random() - 0.5) * 24;
        center.z += (Math.random() - 0.5) * 24;
        center.y += 7 + Math.random() * 3;
        leaves.emit({ position: center, count: 1, color: 0x9ac070, color2: 0x6a9048, speed: 0.6, spread: 1, life: 5, size: 0.16, jitter: 0 });
      }
      dustTimer -= dt;
      if (dustTimer <= 0) {
        dustTimer = 0.1;
        center.x += (Math.random() - 0.5) * 16;
        center.z += (Math.random() - 0.5) * 16;
        center.y += 0.5 + Math.random() * 2.5;
        dust.emit({ position: center, count: 1, color: 0xaad4ff, speed: 0.15, spread: 1, life: 4, size: 0.05, jitter: 0 });
      }
      leaves.update(time);
      dust.update(time);
    },
  };
}
