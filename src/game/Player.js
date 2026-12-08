import * as THREE from 'three';
import { Fighter } from './Fighter.js';
import { CharacterRig } from '../render/CharacterRig.js';
import { SwordTrail } from '../render/SwordTrail.js';
import { CLIPS } from './animations.js';
import { yawOf } from '../core/math.js';
import { WEAPONS, WEAPON_ORDER } from './weapons.js';

// 玩家：把输入翻译成"想做什么"，再交给基类状态机执行。
// 移动方向相对相机：W 沿相机前方，D 沿相机右方。

export class Player extends Fighter {
  constructor({ scene, colliders, heightAt, textures, model }) {
    const rig = new CharacterRig(textures, {
      model, clothColor: 0x2b3a4a, clothRim: 0x9fd0ff, cape: true, headband: true, headbandColor: 0xb03030,
    });
    const trail = new SwordTrail(scene, { color: 0xcfe8ff });
    super({
      scene, colliders, heightAt, rig, trail,
      stats: { hp: 100, stamina: 100, poise: 40, radius: 0.35, height: 1.7, speed: 3.2, runSpeed: 5.6, hurt: { radius: 0.35, y0: 0.3, y1: 1.4 } },
    });
    this.gourds = 3;
    this.weapon = WEAPONS.blade;
  }

  // 由 WASD 和相机朝向算出地面上的移动方向
  _moveDir(input, camYaw) {
    const mx = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    const mz = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const len = Math.hypot(mx, mz);
    if (len === 0) return { dx: 0, dz: 0, len: 0 };
    const fx = Math.sin(camYaw);
    const fz = Math.cos(camYaw);
    // 右方向 = 前方向 × 上方向 = (-cos, 0, sin)
    return { dx: (fx * mz - fz * mx) / len, dz: (fz * mz + fx * mx) / len, len: 1 };
  }

  update(dt, time, ctx) {
    const { input, camYaw, lockTarget } = ctx;
    if (!this.dead) {
      if (input.wasPressed('Tab')) this.swapWeapon();
      const free = this.state === 'idle' || this.state === 'move';
      if (free) {
        if (input.mousePressed(0)) {
          // 面前有踉跄的敌人时，轻击变成处决
          const staggered = this._staggeredTarget(ctx);
          this.startAttack(staggered ? this.weapon.critical : this.weapon.combo[0]);
        } else if (input.mousePressed(2)) this.startAttack(this.weapon.heavy);
        else if (input.wasPressed('Space')) this._tryRoll(input, camYaw);
        else if (input.wasPressed('KeyR')) this.heal();
        else if (input.isDown('KeyF')) this.setBlock(true);
      }
      if (this.state === 'attack') {
        const a = this.attack;
        if (input.mousePressed(0) && a.phase !== 'windup' && a.def.next) a.queued = a.def.next;
        if (input.wasPressed('Space') && a.phase !== 'windup') this._tryRoll(input, camYaw);
      }
      if (this.state === 'block' && !input.isDown('KeyF')) this.blockHeld = false;

      // 移动分支只在前面的输入处理之后仍处于待机 / 移动状态时执行，
      // 否则刚启动的攻击、翻滚、格挡会被这里的 state = 'idle' 覆盖掉
      if (this.state === 'idle' || this.state === 'move') {
        const { dx, dz, len } = this._moveDir(input, camYaw);
        if (len > 0) {
          const running = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
          const speed = running ? this.stats.runSpeed : this.stats.speed;
          this.move(dx * speed * dt, dz * speed * dt);
          if (lockTarget && !lockTarget.dead) this.faceToward(lockTarget.position.x, lockTarget.position.z, dt, 14);
          else this.face(yawOf(dx, dz), dt, 14);
          this.state = 'move';
          this.anim.play(running ? 'run' : 'walk', CLIPS[running ? 'run' : 'walk']);
        } else {
          this.state = 'idle';
          this.anim.play('idle', CLIPS.idle);
          if (lockTarget && !lockTarget.dead) this.faceToward(lockTarget.position.x, lockTarget.position.z, dt, 6);
        }
      }
    }
    super.update(dt, time, ctx);
  }

  _tryRoll(input, camYaw) {
    const { dx, dz, len } = this._moveDir(input, camYaw);
    if (len > 0) this.roll(dx, dz);
    else this.roll(Math.sin(this.yaw), Math.cos(this.yaw));
  }

  // 换武器：只换网格、判定标记点和刀光颜色，当前攻击按它开始时的数据继续打完
  setWeapon(key) {
    this.weapon = WEAPONS[key];
    this.rig.setWeapon(key);
    this.trail.setColor(this.weapon.trailColor);
    this.trail.clear();
  }

  swapWeapon() {
    const index = WEAPON_ORDER.indexOf(this.weapon.key);
    this.setWeapon(WEAPON_ORDER[(index + 1) % WEAPON_ORDER.length]);
    this.events.push({ type: 'swap', weapon: this.weapon.key });
  }

  // 2.2 米内处于踉跄状态的目标
  _staggeredTarget(ctx) {
    for (const t of ctx.targets) {
      if (t.state !== 'stagger') continue;
      if (Math.hypot(t.position.x - this.position.x, t.position.z - this.position.z) < 2.2) return t;
    }
    return null;
  }
}
