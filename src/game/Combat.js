import * as THREE from 'three';
import { clamp } from '../core/math.js';

// 攻击表：每次攻击分为 前摇(windup) → 判定(active) → 后摇(recovery) 三段。
// damage 伤害，stamina 体力消耗，poise 削韧，lunge 判定帧内的前冲速度(m/s)，
// hit 判定形状：sphere 以刀身标记点为球心，ring 以攻击者为心的环形（横扫一周）。
export const ATTACKS = {
  attack1: { windup: 0.22, active: 0.12, recovery: 0.30, damage: 18, stamina: 14, poise: 20, lunge: 2.2, anim: 'attack1', next: 'attack2', hit: { type: 'sphere', radius: 0.95, marker: 'weaponMid' } },
  attack2: { windup: 0.20, active: 0.12, recovery: 0.32, damage: 20, stamina: 14, poise: 20, lunge: 2.4, anim: 'attack2', next: 'attack3', hit: { type: 'sphere', radius: 0.95, marker: 'weaponMid' } },
  attack3: { windup: 0.30, active: 0.14, recovery: 0.45, damage: 30, stamina: 18, poise: 40, lunge: 3.0, anim: 'attack3', hit: { type: 'sphere', radius: 1.0, marker: 'weaponTip' } },
  attackHeavy: { windup: 0.55, active: 0.16, recovery: 0.60, damage: 48, stamina: 32, poise: 60, lunge: 3.5, anim: 'attackHeavy', hit: { type: 'sphere', radius: 1.1, marker: 'weaponTip' } },
  critical: { windup: 0.25, active: 0.10, recovery: 0.85, damage: 90, stamina: 0, poise: 0, lunge: 3.0, anim: 'critical', onlyStaggered: true, hit: { type: 'sphere', radius: 1.0, marker: 'weaponTip' } },
  enemyAttack: { windup: 0.45, active: 0.12, recovery: 0.60, damage: 22, stamina: 0, poise: 30, lunge: 2.5, anim: 'attack1', hit: { type: 'sphere', radius: 1.15, marker: 'weaponMid' } },
  bossSlash: { windup: 0.60, active: 0.15, recovery: 0.70, damage: 35, stamina: 0, poise: 60, lunge: 4, anim: 'bossSlash', hit: { type: 'sphere', radius: 1.6, marker: 'weaponMid' } },
  bossSlash2: { windup: 0.25, active: 0.15, recovery: 0.70, damage: 35, stamina: 0, poise: 60, lunge: 4, anim: 'bossSlash2', hit: { type: 'sphere', radius: 1.6, marker: 'weaponMid' } },
  bossSpin: { windup: 0.50, active: 0.50, recovery: 0.70, damage: 30, stamina: 0, poise: 50, lunge: 0, anim: 'bossSpin', spin: true, hit: { type: 'ring', radius: 4.2, inner: 2.0 } },
  bossSlam: { windup: 0.70, active: 0.15, recovery: 0.80, damage: 40, stamina: 0, poise: 80, lunge: 2, anim: 'bossSlam', onActive: 'shockwave', hit: { type: 'sphere', radius: 2.2, marker: 'weaponTip' } },
  bossLunge: { windup: 0.40, active: 0.50, recovery: 0.60, damage: 28, stamina: 0, poise: 60, lunge: 12, anim: 'bossLunge', hit: { type: 'sphere', radius: 1.4, marker: 'weaponTip' } },
  bossWave: { windup: 0.50, active: 0.15, recovery: 0.60, damage: 26, stamina: 0, poise: 40, lunge: 0, anim: 'bossWave', onActive: 'wave', hit: { type: 'none' } },
};

// 受击盒：竖直胶囊，由角色脚底位置向上延伸
export function hurtboxOf(f) {
  const h = f.stats.hurt;
  return { x: f.position.x, y0: f.position.y + h.y0, y1: f.position.y + h.y1, z: f.position.z, radius: h.radius };
}

// 攻击盒：球或环
export function hitboxOf(f, def) {
  if (def.hit.type === 'ring') {
    return { type: 'ring', center: f.position, y0: f.position.y + 0.2, y1: f.position.y + 1.8, radius: def.hit.radius, inner: def.hit.inner };
  }
  return { type: 'sphere', center: f.rig.markerWorld(def.hit.marker, new THREE.Vector3()), radius: def.hit.radius };
}

// 球 vs 胶囊：先在胶囊轴线上找离球心最近的点，再比距离
function sphereHitsCapsule(center, radius, c) {
  const cy = clamp(center.y, c.y0, c.y1);
  const dx = center.x - c.x;
  const dy = center.y - cy;
  const dz = center.z - c.z;
  const r = radius + c.radius;
  return dx * dx + dy * dy + dz * dz <= r * r;
}

// 环 vs 胶囊：高度区间有重叠，且胶囊轴线到环心的水平距离落在环带内
function ringHitsCapsule(ring, c) {
  if (c.y0 > ring.y1 || c.y1 < ring.y0) return false;
  const d = Math.hypot(c.x - ring.center.x, c.z - ring.center.z);
  return d >= ring.inner - c.radius && d <= ring.radius + c.radius;
}

export function overlaps(hitbox, capsule) {
  if (hitbox.type === 'sphere') return sphereHitsCapsule(hitbox.center, hitbox.radius, capsule);
  if (hitbox.type === 'ring') return ringHitsCapsule(hitbox, capsule);
  return false;
}
