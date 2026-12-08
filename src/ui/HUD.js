import * as THREE from 'three';
import { clamp } from '../core/math.js';

// HUD：只负责把游戏状态写到 DOM 上（血条、体力、药数、侠义、Boss 血条、锁定准星、提示、横幅）。
// 它不持有任何游戏逻辑，Game 每帧调用 update 传入当前状态。

export class HUD {
  constructor() {
    const root = document.getElementById('hud');
    this.root = root;
    this.hpFill = root.querySelector('.bar.hp .fill');
    this.staminaFill = root.querySelector('.bar.stamina .fill');
    this.gourdCount = root.querySelector('.items .count');
    this.weaponLabel = root.querySelector('.items .weapon');
    this.soulsValue = root.querySelector('.hud-souls .value');
    this.bossBar = root.querySelector('.boss-bar');
    this.bossName = this.bossBar.querySelector('.name');
    this.bossFill = this.bossBar.querySelector('.fill');
    this.reticle = root.querySelector('.reticle');
    this.prompt = root.querySelector('.prompt');
    this.banner = root.querySelector('.banner');
    this.bannerTitle = this.banner.querySelector('.title');
    this.bannerSub = this.banner.querySelector('.sub');
    this.controls = root.querySelector('.controls');
    this.vignette = root.querySelector('.vignette');
    this.bannerTimer = 0;
    this.souls = 0;
    this._v = new THREE.Vector3();
  }

  show(on) {
    this.root.classList.toggle('hidden', !on);
  }

  toggleControls() {
    this.controls.classList.toggle('hidden');
  }

  setSouls(value) {
    this.souls = value;
  }

  showBanner(title, sub = '', seconds = 2.5) {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.banner.classList.remove('hidden');
    this.banner.classList.add('show');
    this.bannerTimer = seconds;
  }

  showPrompt(html) {
    if (html) {
      this.prompt.innerHTML = html;
      this.prompt.classList.remove('hidden');
    } else {
      this.prompt.classList.add('hidden');
    }
  }

  update(dt, player, { boss, lockTarget, camera, width, height }) {
    this.hpFill.style.transform = `scaleX(${player.hp / player.maxHp})`;
    this.staminaFill.style.transform = `scaleX(${player.stamina / player.maxStamina})`;
    this.gourdCount.textContent = player.gourds;
    this.weaponLabel.textContent = player.weapon.name;
    this.soulsValue.textContent = this.souls;

    if (boss && !boss.dead) {
      this.bossBar.classList.remove('hidden');
      this.bossName.textContent = boss.name;
      this.bossFill.style.transform = `scaleX(${boss.hp / boss.maxHp})`;
    } else {
      this.bossBar.classList.add('hidden');
    }

    // 锁定准星：把目标胸口位置投影到屏幕坐标
    if (lockTarget && !lockTarget.dead) {
      this._v.set(lockTarget.position.x, lockTarget.position.y + 1.1, lockTarget.position.z).project(camera);
      if (this._v.z < 1) {
        this.reticle.classList.remove('hidden');
        this.reticle.style.left = `${((this._v.x + 1) / 2) * width}px`;
        this.reticle.style.top = `${((1 - this._v.y) / 2) * height}px`;
      } else {
        this.reticle.classList.add('hidden');
      }
    } else {
      this.reticle.classList.add('hidden');
    }

    // 血量低于 30% 时屏幕边缘出现红晕，越低越明显
    const ratio = player.hp / player.maxHp;
    this.vignette.style.opacity = player.dead ? 1 : clamp((0.3 - ratio) / 0.3, 0, 1);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('show');
    }
  }
}
