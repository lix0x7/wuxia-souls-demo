import * as THREE from 'three';
import { dampAngle, yawOf } from '../core/math.js';
import { ATTACKS, hurtboxOf, hitboxOf, overlaps } from './Combat.js';
import { AnimationPlayer } from './Animation.js';
import { CLIPS } from './animations.js';

// 角色基类：实现所有角色共有的状态机、攻击流程、受击判定、体力/韧性、位移与碰撞。
// 子类（Player / Enemy / Boss）只负责"决定做什么"，然后调用 super.update 推进状态机。
//
// 状态：idle / move / attack / roll / block / heal / hurt / stagger / critical / roar / dead

const _root = new THREE.Vector3();
const _tip = new THREE.Vector3();

export class Fighter {
  constructor({ scene, colliders, heightAt, rig, trail, stats }) {
    this.scene = scene;
    this.colliders = colliders;
    this.heightAt = heightAt;
    this.rig = rig;
    this.trail = trail;
    this.anim = new AnimationPlayer(rig);
    this.stats = stats;
    this.maxHp = stats.hp;
    this.hp = stats.hp;
    this.maxStamina = stats.stamina;
    this.stamina = stats.stamina;
    this.maxPoise = stats.poise;
    this.poise = stats.poise;
    this.position = new THREE.Vector3();
    this.yaw = 0;
    this.velocity = new THREE.Vector3();
    this.radius = stats.radius;
    this.height = stats.height;
    this.state = 'idle';
    this.stateTime = 0;
    this.stateDuration = 0;
    this.attack = null;
    this.iframes = 0;
    this.blockTime = 0;
    this.blockHeld = false;
    this.staminaDelay = 0;
    this.flash = 0;
    this.dead = false;
    this.events = [];
    this.lastAnimTime = 0;
    this.clock = 0;
    this.anim.play('idle', CLIPS.idle, { blend: 0 });
    rig.addTo(scene);
  }

  // ---------- 每帧 ----------
  update(dt, time, ctx) {
    this.clock = time;
    this.stateTime += dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.staminaDelay = Math.max(0, this.staminaDelay - dt);
    this.flash = Math.max(0, this.flash - dt * 6);
    this.rig.setFlash(this.flash);

    switch (this.state) {
      case 'attack': this._updateAttack(dt, ctx); break;
      case 'roll': this._updateRoll(dt); break;
      case 'block': if (!this.blockHeld) this._toIdle(); break;
      case 'heal': this._updateHeal(); break;
      case 'hurt':
      case 'stagger':
      case 'critical':
      case 'roar':
        if (this.stateTime >= this.stateDuration) this._toIdle();
        break;
      case 'dead': break;
      default: this._regenerate(dt);
    }
    if (this.state === 'block') this.blockTime += dt;

    // 击退速度按指数衰减，叠加到位移上
    this.velocity.multiplyScalar(Math.exp(-8 * dt));
    this.position.addScaledVector(this.velocity, dt);
    this.colliders.resolve(this.position, this.radius, this.height);
    this.position.y = this.heightAt(this.position.x, this.position.z);

    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;
    this.anim.update(dt);
    this._emitSteps();
    this.rig.update(dt, time);
    this.trail.update(time);
  }

  // 行走/奔跑剪辑每经过一个触地帧播放一次脚步声
  _emitSteps() {
    const clip = this.anim.current?.clip;
    if (!clip || !clip.loop || (this.anim.name !== 'walk' && this.anim.name !== 'run')) return;
    const half = clip.duration / 2;
    const prev = this.lastAnimTime;
    const cur = this.anim.time;
    if ((prev < half && cur >= half) || prev > cur) this.events.push({ type: 'step' });
    this.lastAnimTime = cur;
  }

  _regenerate(dt) {
    if (this.staminaDelay <= 0) this.stamina = Math.min(this.maxStamina, this.stamina + 28 * dt);
    this.poise = Math.min(this.maxPoise, this.poise + 20 * dt);
  }

  // ---------- 移动与朝向 ----------
  move(dx, dz) {
    this.position.x += dx;
    this.position.z += dz;
  }

  face(targetYaw, dt, lambda = 12) {
    this.yaw = dampAngle(this.yaw, targetYaw, lambda, dt);
  }

  faceToward(x, z, dt, lambda = 12) {
    this.face(yawOf(x - this.position.x, z - this.position.z), dt, lambda);
  }

  // ---------- 攻击 ----------
  startAttack(name) {
    const def = ATTACKS[name];
    if (this.stamina < def.stamina) {
      this.events.push({ type: 'exhausted' });
      return false;
    }
    this.stamina -= def.stamina;
    this.staminaDelay = 0.7;
    this.state = 'attack';
    this.stateTime = 0;
    this.attack = { def, name, phase: 'windup', t: 0, hitSet: new Set(), queued: null };
    this.anim.play(def.anim, CLIPS[def.anim]);
    this.trail.clear();
    return true;
  }

  _updateAttack(dt, ctx) {
    const a = this.attack;
    const d = a.def;
    a.t += dt;
    if (a.phase === 'windup' && a.t >= d.windup) {
      a.phase = 'active';
      a.t -= d.windup;
      this.events.push({ type: 'swing' });
      if (d.onActive) this.events.push({ type: d.onActive, position: this.position.clone(), yaw: this.yaw });
    } else if (a.phase === 'active') {
      if (d.spin) this.yaw += ((Math.PI * 2) / d.active) * dt;
      if (d.lunge) this.move(Math.sin(this.yaw) * d.lunge * dt, Math.cos(this.yaw) * d.lunge * dt);
      if (d.hit.type !== 'none') {
        const box = hitboxOf(this, d);
        for (const target of ctx.targets) {
          if (target.dead || a.hitSet.has(target)) continue;
          if (d.onlyStaggered && target.state !== 'stagger') continue;
          if (overlaps(box, hurtboxOf(target))) {
            a.hitSet.add(target);
            target.receiveHit(this, d);
          }
        }
      }
      if (a.t >= d.active) {
        a.phase = 'recovery';
        a.t -= d.active;
      }
    } else if (a.phase === 'recovery') {
      // 连段：后摇一开始就消费排队的下一刀
      if (a.queued) {
        const next = a.queued;
        a.queued = null;
        this.startAttack(next);
        return;
      }
      if (a.t >= d.recovery) this._toIdle();
    }
    // 刀光采样：记录刀根与刀尖此刻的世界坐标
    this.trail.push(this.rig.markerWorld('weaponBase', _root), this.rig.markerWorld('weaponTip', _tip), this.clock);
  }

  // ---------- 受击 ----------
  receiveHit(attacker, d) {
    if (this.dead) return;
    if (this.iframes > 0) {
      this.events.push({ type: 'dodge' });
      return;
    }
    const dx = attacker.position.x - this.position.x;
    const dz = attacker.position.z - this.position.z;
    const facing = (Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / (Math.hypot(dx, dz) || 1);
    // 格挡覆盖正面 180°：面向攻击者（点积大于 0）时才有效
    if (this.state === 'block' && facing > 0) {
      // 格挡开始后的 0.2 秒内是弹反窗口
      if (this.blockTime <= 0.2) {
        this.events.push({ type: 'parry', position: this.position.clone() });
        attacker.stagger(1.6);
        this.stamina = Math.max(0, this.stamina - 5);
        return;
      }
      this.stamina -= d.damage * 0.5;
      this.staminaDelay = 0.8;
      this.velocity.set(-dx, 0, -dz).normalize().multiplyScalar(2.5);
      this.flash = 0.3;
      this.events.push({ type: 'block', position: this.position.clone() });
      if (this.stamina <= 0) {
        this.stamina = 0;
        this.stagger(1.2);
        this.events.push({ type: 'guardBreak' });
      }
      return;
    }
    this.hp = Math.max(0, this.hp - d.damage);
    this.poise -= d.poise;
    this.flash = 1;
    this.velocity.set(-dx, 0, -dz).normalize().multiplyScalar(d.poise >= 50 ? 6 : 3.5);
    this.events.push({ type: 'hit', damage: d.damage, position: this.position.clone() });
    if (this.hp <= 0) {
      this.die();
    } else if (this.poise <= 0) {
      this.poise = this.maxPoise;
      this.stagger(1.0);
    } else {
      this.hurt();
    }
  }

  stagger(seconds) {
    this.state = 'stagger';
    this.stateTime = 0;
    this.stateDuration = seconds;
    this.attack = null;
    this.anim.play('stagger', CLIPS.stagger);
  }

  hurt() {
    this.state = 'hurt';
    this.stateTime = 0;
    this.stateDuration = 0.35;
    this.attack = null;
    this.anim.play('hurt', CLIPS.hurt);
  }

  die() {
    this.dead = true;
    this.state = 'dead';
    this.stateTime = 0;
    this.attack = null;
    this.anim.play('death', CLIPS.death);
    this.trail.clear();
    this.events.push({ type: 'death', position: this.position.clone() });
  }

  _toIdle() {
    this.state = 'idle';
    this.stateTime = 0;
    this.attack = null;
    this.anim.play('idle', CLIPS.idle);
  }

  // ---------- 翻滚 / 格挡 / 喝药 ----------
  roll(dirX, dirZ) {
    if (this.stamina < 20) {
      this.events.push({ type: 'exhausted' });
      return false;
    }
    this.stamina -= 20;
    this.staminaDelay = 0.5;
    this.state = 'roll';
    this.stateTime = 0;
    this.attack = null;
    this.rollDir = new THREE.Vector3(dirX, 0, dirZ).normalize();
    this.yaw = yawOf(this.rollDir.x, this.rollDir.z);
    this.iframes = 0.38;
    this.anim.play('roll', CLIPS.roll, { blend: 0.05 });
    this.events.push({ type: 'roll' });
    return true;
  }

  _updateRoll(dt) {
    if (this.stateTime > 0.05 && this.stateTime < 0.45) this.move(this.rollDir.x * 6.5 * dt, this.rollDir.z * 6.5 * dt);
    if (this.stateTime >= 0.6) this._toIdle();
  }

  setBlock(on) {
    if (on) {
      if (this.state !== 'idle' && this.state !== 'move') return;
      this.state = 'block';
      this.stateTime = 0;
      this.blockTime = 0;
      this.blockHeld = true;
      this.anim.play('block', CLIPS.block);
    } else {
      this.blockHeld = false;
    }
  }

  heal() {
    if (this.gourds <= 0 || (this.state !== 'idle' && this.state !== 'move')) return false;
    this.gourds--;
    this.state = 'heal';
    this.stateTime = 0;
    this.stateDuration = 1.4;
    this.healed = false;
    this.anim.play('heal', CLIPS.heal);
    return true;
  }

  _updateHeal() {
    if (!this.healed && this.stateTime >= 1.0) {
      this.healed = true;
      this.hp = Math.min(this.maxHp, this.hp + 45);
      this.events.push({ type: 'healed', position: this.position.clone() });
    }
    if (this.stateTime >= this.stateDuration) this._toIdle();
  }
}
