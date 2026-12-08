import * as THREE from 'three';
import { Sky } from '../render/Sky.js';
import { ColliderSet, CircleBoundary } from './Colliders.js';
import { ParticleSystem } from '../render/Particles.js';
import { createFogGate, createPillar } from './Props.js';
import { mulberry32 } from '../core/math.js';

// Boss 场景「断崖擂台」：一座圆形石台，八根石柱环绕，远处是山体剪影。
// 玩家从南侧雾门进入，Boss 站在台中央。

export function createBossArena({ renderer, textures, materials, shared, quality }) {
  const low = quality === 'low';
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1e0a0c, 0.016);

  const sky = new Sky({
    top: 0x1a0a0c, horizon: 0x5a1a14, ground: 0x0a0405,
    moonDir: new THREE.Vector3(-0.4, 0.3, -0.8), moonColor: 0xffa070, moonSize: 0.0012,
    stars: 0.3, clouds: 0.9, cloudColor: 0x3a1010,
  });
  scene.add(sky.mesh);
  scene.environment = sky.buildEnvironment(renderer);
  scene.environmentIntensity = 0.5;

  const moon = new THREE.DirectionalLight(0xff9a70, 1.6);
  moon.position.set(-20, 26, -30);
  moon.castShadow = true;
  moon.shadow.mapSize.setScalar(low ? 1024 : 2048);
  moon.shadow.camera.left = -22;
  moon.shadow.camera.right = 22;
  moon.shadow.camera.top = 22;
  moon.shadow.camera.bottom = -22;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 90;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.02;
  scene.add(moon, moon.target);
  scene.add(new THREE.HemisphereLight(0x5a2a20, 0x100808, 0.6));

  const heightAt = () => 0;
  const colliders = new ColliderSet();
  colliders.addBoundary(new CircleBoundary({ x: 0, z: 0 }, 14.3));

  // 擂台地面用一份调暗的石材质，避免大面积浅色石面在红雾里泛白
  const platformMaterial = materials.stone.clone();
  platformMaterial.color.set(0x7a6a64);
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(15, 15.5, 2, 64), platformMaterial);
  platform.position.y = -1;
  platform.receiveShadow = true;
  scene.add(platform);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(14.7, 0.18, 8, 96), materials.darkMetal);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.04;
  rim.receiveShadow = true;
  scene.add(rim);
  // 台面中心的阴阳鱼纹样：两块半圆 + 两个小圆
  const pattern = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1416, roughness: 0.9 });
  const light = new THREE.MeshStandardMaterial({ color: 0x6a5a52, roughness: 0.9 });
  for (let i = 0; i < 2; i++) {
    const half = new THREE.Mesh(new THREE.CircleGeometry(3, 32, i * Math.PI, Math.PI), i === 0 ? dark : light);
    half.rotation.x = -Math.PI / 2;
    half.position.y = 0.02;
    pattern.add(half);
  }
  for (const [y, mat] of [[1.5, light], [-1.5, dark]]) {
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.75, 24), mat);
    dot.rotation.x = -Math.PI / 2;
    dot.position.set(0, 0.03, y);
    pattern.add(dot);
  }
  pattern.rotation.y = 0.6;
  scene.add(pattern);

  const pillarUpdaters = [];
  for (let i = 0; i < 8; i++) {
    // 整体转 22.5°，让南北中轴线上没有柱子，相机不会被挡
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * 13;
    const z = Math.sin(a) * 13;
    const pillar = createPillar(materials, textures, { position: new THREE.Vector3(x, 0, z), height: 6.5, radius: 0.55, fire: i % 2 === 0 });
    scene.add(pillar.group);
    colliders.addCylinder({ x, y: 0, z }, 0.8, 6.5);
    if (pillar.update) pillarUpdaters.push(pillar.update);
  }

  // 远处山体剪影：一圈暗色圆锥，只受雾影响
  const mountainMat = new THREE.MeshBasicMaterial({ color: 0x0a0506, fog: true });
  const rng = mulberry32(9);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rng() * 0.3;
    const r = 55 + rng() * 30;
    const h = 25 + rng() * 25;
    const mountain = new THREE.Mesh(new THREE.ConeGeometry(18 + rng() * 14, h, 5), mountainMat);
    mountain.position.set(Math.cos(a) * r, h / 2 - 6, Math.sin(a) * r);
    mountain.rotation.y = rng() * 3;
    scene.add(mountain);
  }

  const fogGatePos = new THREE.Vector3(0, 0, -13.8);
  scene.add(createFogGate(materials, shared, { position: fogGatePos, radius: 2.2, height: 3.6, color: 0xffc0a0 }));
  // 只给两侧门柱加碰撞，中间留空让玩家和相机都能穿过
  for (const side of [-1, 1]) colliders.addBox({ x: side * 2.5, y: 1.8, z: -13.8 }, { x: 0.3, y: 1.8, z: 0.3 });

  const embers = new ParticleSystem(scene, { max: 240, texture: textures.sprite, additive: true, gravity: -0.4, renderOrder: 9 });
  const origin = new THREE.Vector3();
  let emberTimer = 0;

  return {
    name: '断崖擂台',
    scene,
    sky,
    colliders,
    heightAt,
    spawn: new THREE.Vector3(0, 0, -10.5),
    spawnYaw: 0,
    bonfire: null,
    fogGate: { position: fogGatePos, radius: 2.6 },
    enemies: [],
    boss: { position: new THREE.Vector3(0, 0, 5), yaw: Math.PI },
    update(dt, time, ctx) {
      sky.update(time);
      for (const update of pillarUpdaters) update(dt, time);
      moon.position.set(ctx.playerPosition.x - 20, 26, ctx.playerPosition.z - 30);
      moon.target.position.copy(ctx.playerPosition);
      moon.target.updateMatrixWorld();
      emberTimer -= dt;
      if (emberTimer <= 0) {
        emberTimer = 0.08;
        const a = Math.random() * Math.PI * 2;
        const r = 4 + Math.random() * 10;
        origin.set(Math.cos(a) * r, 0.2, Math.sin(a) * r);
        embers.emit({ position: origin, count: 1, color: 0xff8040, color2: 0xffd080, speed: 0.8, spread: 0.6, direction: new THREE.Vector3(0, 1, 0), life: 3, size: 0.06, jitter: 0 });
      }
      embers.update(time);
    },
  };
}
