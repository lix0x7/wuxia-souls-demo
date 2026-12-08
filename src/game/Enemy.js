import * as THREE from 'three';
import { Fighter } from './Fighter.js';
import { CharacterRig } from '../render/CharacterRig.js';
import { SwordTrail } from '../render/SwordTrail.js';
import { CLIPS } from './animations.js';
import { yawOf } from '../core/math.js';

// 山贼 AI：每 0.15 秒决策一次，在 巡逻 / 追击 / 绕圈 / 攻击 四种模式间切换。
// 决策只改"模式"，具体移动在 _act 里每帧执行。

export class Enemy extends Fighter {
  constructor({ scene, colliders, heightAt, textures, position, yaw }) {
    const rig = new CharacterRig(textures, {
      clothColor: 0x4a2a24, clothRim: 0xffb090, hat: true, hair: 0x1a1410,
      bladeColor: 0x9a8f80, bladeRim: 0xffd0a0, bladeRimStrength: 0.5,
    });
    const trail = new SwordTrail(scene, { color: 0xffc8a0, opacity: 0.6 });
    super({
      scene, colliders, heightAt, rig, trail,
      stats: { hp: 60, stamina: 60, poise: 30, radius: 0.35, height: 1.7, speed: 3.0, hurt: { radius: 0.35, y0: 0.3, y1: 1.4 } },
    });
    this.position.copy(position);
    this.yaw = yaw;
    this.home = position.clone();
    this.wanderTarget = position.clone();
    this.mode = 'patrol';
    this.thinkTimer = Math.random() * 0.5;
    this.strafeTimer = 0;
    this.strafeDir = 1;
  }

  update(dt, time, ctx) {
    if (!this.dead) {
      this.thinkTimer -= dt;
      if (this.thinkTimer <= 0) {
        this.thinkTimer = 0.15;
        this._think(ctx);
      }
      this._act(dt, ctx);
    }
    super.update(dt, time, ctx);
  }

  _think(ctx) {
    const p = ctx.player;
    const d = this._distTo(p);
    switch (this.mode) {
      case 'patrol':
        if (d < 9 && !p.dead) this.mode = 'chase';
        break;
      case 'chase':
        if (d < 2.0) this.mode = 'attack';
        else if (d > 14) this.mode = 'patrol';
        else if (Math.random() < 0.25) this._startStrafe(0.8 + Math.random());
        break;
      case 'strafe':
        this.strafeTimer -= 0.15;
        if (this.strafeTimer <= 0) this.mode = 'chase';
        break;
      case 'attack':
        if (this.state !== 'attack') this._startStrafe(0.6);
        break;
    }
  }

  _startStrafe(seconds) {
    this.mode = 'strafe';
    this.strafeTimer = seconds;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
  }

  _distTo(p) {
    return Math.hypot(p.position.x - this.position.x, p.position.z - this.position.z);
  }

  _act(dt, ctx) {
    if (this.state !== 'idle' && this.state !== 'move') return;
    const p = ctx.player;
    const dx = p.position.x - this.position.x;
    const dz = p.position.z - this.position.z;
    const d = Math.hypot(dx, dz) || 1;
    let vx = 0;
    let vz = 0;
    switch (this.mode) {
      case 'patrol': {
        const wx = this.wanderTarget.x - this.position.x;
        const wz = this.wanderTarget.z - this.position.z;
        const wd = Math.hypot(wx, wz);
        if (wd < 0.5) {
          this.wanderTarget.set(this.home.x + (Math.random() - 0.5) * 6, 0, this.home.z + (Math.random() - 0.5) * 6);
        } else {
          vx = (wx / wd) * 1.2;
          vz = (wz / wd) * 1.2;
          this.face(yawOf(wx, wz), dt, 6);
        }
        break;
      }
      case 'chase':
        vx = (dx / d) * 3.0;
        vz = (dz / d) * 3.0;
        this.faceToward(p.position.x, p.position.z, dt, 10);
        break;
      case 'strafe': {
        vx = (-dz / d) * 1.5 * this.strafeDir + (dx / d) * 0.8;
        vz = (dx / d) * 1.5 * this.strafeDir + (dz / d) * 0.8;
        this.faceToward(p.position.x, p.position.z, dt, 10);
        break;
      }
      case 'attack':
        this.faceToward(p.position.x, p.position.z, dt, 12);
        if (d < 2.3) {
          this.startAttack('enemyAttack');
          // 出招后立刻返回，避免被函数末尾的待机分支覆盖状态
          return;
        }
        this.mode = 'chase';
        break;
    }
    // 与其他敌人保持距离，避免叠在一起
    for (const e of ctx.enemies) {
      if (e === this || e.dead) continue;
      const sx = this.position.x - e.position.x;
      const sz = this.position.z - e.position.z;
      const sd = Math.hypot(sx, sz);
      if (sd < 1.2 && sd > 1e-4) {
        vx += (sx / sd) * 2;
        vz += (sz / sd) * 2;
      }
    }
    const speed = Math.hypot(vx, vz);
    if (speed > 0.05) {
      this.move(vx * dt, vz * dt);
      this.state = 'move';
      this.anim.play(speed > 2 ? 'run' : 'walk', CLIPS[speed > 2 ? 'run' : 'walk']);
    } else {
      this.state = 'idle';
      this.anim.play('idle', CLIPS.idle);
    }
  }
}
