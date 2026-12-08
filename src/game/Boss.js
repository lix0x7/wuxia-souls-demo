import * as THREE from 'three';
import { Fighter } from './Fighter.js';
import { CharacterRig } from '../render/CharacterRig.js';
import { SwordTrail } from '../render/SwordTrail.js';
import { CLIPS } from './animations.js';

// Boss「血刀 · 断崖」：按与玩家的距离选招，血量过半进入二阶段（咆哮、出招更快、连段）。

export class Boss extends Fighter {
  constructor({ scene, colliders, heightAt, textures, model, position, yaw }) {
    const rig = new CharacterRig(textures, {
      model, clothColor: 0x3a0f14, clothRim: 0xff5a4a, rimStrength: 0.45, redEyes: true,
      bladeLength: 1.5, bladeColor: 0x6a2020, bladeRim: 0xff3a2a, bladeRimStrength: 1.2,
      cape: true, capeWidth: 0.56, capeY: 0.18, capeZ: -0.22, scale: 1.32,
    });
    const trail = new SwordTrail(scene, { color: 0xff6a4a, opacity: 0.9, samples: 26 });
    super({
      scene, colliders, heightAt, rig, trail,
      stats: { hp: 600, stamina: 100, poise: 200, radius: 0.6, height: 2.6, speed: 2.4, hurt: { radius: 0.6, y0: 0.4, y1: 2.2 } },
    });
    this.position.copy(position);
    this.yaw = yaw;
    this.phase = 1;
    this.cooldown = 1.5;
    this.name = '断崖血刀';
  }

  update(dt, time, ctx) {
    if (!this.dead) {
      const p = ctx.player;
      const d = Math.hypot(p.position.x - this.position.x, p.position.z - this.position.z);
      if (this.phase === 1 && this.hp <= this.maxHp * 0.5) {
        this.phase = 2;
        this.state = 'roar';
        this.stateTime = 0;
        this.stateDuration = 1.6;
        this.attack = null;
        this.anim.play('bossRoar', CLIPS.bossRoar);
        this.rig.setEyeIntensity(5);
        this.events.push({ type: 'roar', position: this.position.clone() });
      }
      if (this.state === 'idle' || this.state === 'move') {
        this.cooldown -= dt;
        this.faceToward(p.position.x, p.position.z, dt, 6);
        if (this.cooldown <= 0) {
          const name = d < 3.5 ? 'bossSlash' : d < 6 ? (Math.random() < 0.5 ? 'bossSpin' : 'bossSlam') : d < 10 ? 'bossLunge' : 'bossWave';
          if (this.startAttack(name)) {
            this.cooldown = this.phase === 2 ? 0.7 : 1.2;
            if (name === 'bossSlash' && (this.phase === 2 || Math.random() < 0.5)) this.attack.queued = 'bossSlash2';
          }
        } else if (d > 3.2) {
          this.move(Math.sin(this.yaw) * this.stats.speed * dt, Math.cos(this.yaw) * this.stats.speed * dt);
          this.state = 'move';
          this.anim.play('walk', CLIPS.walk);
        } else {
          this.state = 'idle';
          this.anim.play('idle', CLIPS.idle);
        }
      }
    }
    super.update(dt, time, ctx);
  }
}
