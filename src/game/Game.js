import * as THREE from 'three';
import { Engine } from '../core/Engine.js';
import { Input } from '../core/Input.js';
import { AudioSystem } from '../core/Audio.js';
import { Pipeline } from '../render/Pipeline.js';
import { createTextures } from '../render/ProceduralTextures.js';
import { createSharedUniforms, createMaterials, makeWaterMaterial } from '../render/Materials.js';
import { loadCharacterModels } from '../render/CharacterModels.js';
import { ParticleSystem } from '../render/Particles.js';
import { HUD } from '../ui/HUD.js';
import { createBambooForest } from '../world/BambooForest.js';
import { createBossArena } from '../world/BossArena.js';
import { Player } from './Player.js';
import { Enemy } from './Enemy.js';
import { Boss } from './Boss.js';
import { CameraController } from './CameraController.js';
import { HazardManager } from './Hazards.js';
import { DebugDraw } from './DebugDraw.js';
import { CLIPS } from './animations.js';
import { WEAPONS } from './weapons.js';
import { clamp } from '../core/math.js';

// 游戏总控：持有引擎、输入、渲染管线、场景、角色、相机、HUD、音频，
// 负责状态机（标题 / 游戏中 / 暂停 / 死亡 / 胜利）、场景切换、事件分发。
//
// URL 参数（调试与截图用）：
//   ?scene=boss        直接进入 Boss 场景
//   &autostart=1       跳过标题
//   &freeze=1          冻结更新，只渲染
//   &pose=attack1&t=0.3  把角色摆到某个剪辑的某一时刻
//   &quality=low       降低像素比、阴影分辨率与植被数量
//   &weapon=hammer     出生时手持铁锤
//   &dist=2.5&camyaw=1.57&campitch=0.1   调整相机距离与角度（截图用）

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    const params = new URLSearchParams(location.search);
    this.params = {
      scene: params.get('scene') === 'boss' ? 'boss' : 'forest',
      autostart: params.get('autostart') === '1',
      freeze: params.get('freeze') === '1',
      pose: params.get('pose'),
      who: params.get('who') || 'player',
      t: parseFloat(params.get('t') || '0'),
      quality: params.get('quality') || 'high',
      weapon: params.get('weapon') === 'hammer' ? 'hammer' : 'blade',
      dist: parseFloat(params.get('dist') || '5.2'),
      camyaw: parseFloat(params.get('camyaw') || '0'),
      campitch: parseFloat(params.get('campitch') || '0.32'),
    };
    this.engine = new Engine(canvas);
    this.input = new Input(canvas);
    this.pipeline = new Pipeline(this.engine.renderer);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 900);
    this.hud = new HUD();
    this.audio = new AudioSystem();
    this.state = 'title';
    this.souls = 0;
    this.droppedSouls = null;
    this.fade = 1;
    this.fadeTarget = 0;
    this.pendingScene = null;
    this.lockTarget = null;
    this.slowMotionTimer = 0;
    this.deathTimer = 0;
    this.victoryTimer = 0;
    this.width = 1;
    this.height = 1;
    this.time = 0;
    this.world = null;
    this.player = null;
    this.enemies = [];
    this.boss = null;
  }

  async init() {
    this.textures = createTextures();
    this.shared = createSharedUniforms();
    this.materials = createMaterials(this.textures, this.shared);
    this.waterMaterial = makeWaterMaterial(this.textures, this.shared);
    this.sharedMaterials = new Set([...Object.values(this.materials), this.waterMaterial]);
    this.models = await loadCharacterModels();

    this.engine.onUpdate = (dt, rawDt) => this.update(dt, rawDt);
    this.engine.onRender = () => this.render();
    this.engine.onResize = (w, h) => this.resize(w, h);
    window.addEventListener('resize', () => this.engine.resize(window.innerWidth, window.innerHeight));
    this.engine.resize(window.innerWidth, window.innerHeight);

    document.getElementById('start').addEventListener('click', () => this.start());
    document.getElementById('resume').addEventListener('click', () => this.resume());
    this.input.onLockChange = (locked) => {
      if (!locked && this.state === 'playing') this.pause();
    };
    this.canvas.addEventListener('click', () => {
      if (this.state === 'playing' && !this.input.locked) this.input.requestLock();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') this.onEnter();
      if (e.code === 'KeyH') this.hud.toggleControls();
      if (e.code === 'F3') {
        e.preventDefault();
        this.debug?.toggle();
      }
    });

    this.loadScene(this.params.scene);
    if (this.params.pose) this.applyDebugPose();
    this.engine.start();
    if (this.params.autostart) this.start(this.params.scene);
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const size = this.engine.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.pipeline.setSize(size.x, size.y);
    for (const ps of Object.values(this.fx ?? {})) ps.setViewport(size.y, this.camera.fov);
  }

  // ---------- 场景 ----------
  loadScene(name) {
    this.disposeCurrent();
    this.sceneName = name;
    const opts = {
      renderer: this.engine.renderer, textures: this.textures, materials: this.materials,
      shared: this.shared, waterMaterial: this.waterMaterial, quality: this.params.quality,
    };
    this.world = name === 'boss' ? createBossArena(opts) : createBambooForest(opts);
    this.scene = this.world.scene;
    this.colliders = this.world.colliders;
    this.heightAt = this.world.heightAt;
    this.bonfire = this.world.bonfire;
    this.fogGate = this.world.fogGate;
    this.hazards = new HazardManager(this.scene);
    this.debug = new DebugDraw(this.scene);
    this.fx = {
      spark: new ParticleSystem(this.scene, { max: 512, texture: this.textures.sprite, additive: true, gravity: 6, renderOrder: 12 }),
      blood: new ParticleSystem(this.scene, { max: 512, texture: this.textures.sprite, gravity: 9.8, renderOrder: 11 }),
      dust: new ParticleSystem(this.scene, { max: 256, texture: this.textures.sprite, gravity: -0.3, renderOrder: 9 }),
    };

    const playerHp = this.player?.hp;
    const gourds = this.player?.gourds;
    this.player = new Player({ scene: this.scene, colliders: this.colliders, heightAt: this.heightAt, textures: this.textures, model: this.models.player });
    this.player.position.copy(this.world.spawn);
    this.player.yaw = this.world.spawnYaw;
    if (playerHp !== undefined) this.player.hp = playerHp;
    if (gourds !== undefined) this.player.gourds = gourds;
    this.player.setWeapon(this.params.weapon);
    this.spawnEnemies();
    this.boss = this.world.boss ? new Boss({
      scene: this.scene, colliders: this.colliders, heightAt: this.heightAt, textures: this.textures,
      model: this.models.boss, position: this.world.boss.position, yaw: this.world.boss.yaw,
    }) : null;
    this.cameraController = new CameraController(this.camera, this.colliders, this.heightAt);
    this.cameraController.yaw = this.world.spawnYaw;
    this.cameraController.yaw += this.params.camyaw;
    this.cameraController.pitch = this.params.campitch;
    this.cameraController.dist = this.params.dist;
    this.cameraController.snap();
    this.cameraController.update(0, this.input, this.player, { locked: false, lockTarget: null, look: false });
    this.audio.setBossMode(!!this.boss);
    this.lockTarget = null;
    this.deathTimer = 0;
    this.victoryTimer = 0;
    if (this.droppedSouls) this._placeDroppedSouls();
    this.resize(this.width, this.height);
  }

  spawnEnemies() {
    this.enemies = this.world.enemies.map((e) => new Enemy({
      scene: this.scene, colliders: this.colliders, heightAt: this.heightAt, textures: this.textures,
      model: this.models.bandit, position: e.position, yaw: e.yaw,
    }));
  }

  // 释放上一个场景的几何体与非共享材质，避免来回切换场景时显存持续增长
  disposeCurrent() {
    if (!this.scene) return;
    this.world.sky?.envTarget?.dispose();
    this.scene.traverse((o) => {
      if (!o.isMesh && !o.isPoints && !o.isLineSegments) return;
      if (!o.geometry?.userData?.sharedGeometry) o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m && !this.sharedMaterials.has(m)) m.dispose();
    });
    this.scene.clear();
  }

  // ---------- 状态切换 ----------
  start(sceneName = 'forest') {
    this.audio.start();
    this.input.requestLock();
    if (sceneName !== this.sceneName) this.loadScene(sceneName);
    this._hideOverlays();
    this.setState('playing');
    this.hud.show(true);
    this.fade = 1;
    this.fadeTarget = 0;
    this.hud.showBanner(this.world.name, sceneName === 'boss' ? '强敌当前' : '');
  }

  setState(state) {
    this.state = state;
  }

  _hideOverlays() {
    for (const id of ['title', 'death', 'victory', 'pause']) document.getElementById(id).classList.add('hidden');
  }

  pause() {
    if (this.state !== 'playing') return;
    this.setState('paused');
    document.getElementById('pause').classList.remove('hidden');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.input.requestLock();
    this._hideOverlays();
    this.setState('playing');
  }

  onEnter() {
    if (this.state === 'dead') this._respawn();
    else if (this.state === 'victory') this._toTitle();
  }

  _toTitle() {
    this._hideOverlays();
    document.getElementById('title').classList.remove('hidden');
    this.hud.show(false);
    this.setState('title');
    this.souls = 0;
    this.droppedSouls = null;
    this.player = null;
    this.loadScene('forest');
  }

  _respawn() {
    this.input.requestLock();
    this._hideOverlays();
    this.player = null;
    this.loadScene(this.sceneName);
    this.player.hp = this.player.maxHp;
    this.player.gourds = 3;
    this.setState('playing');
    this.hud.show(true);
    this.fade = 1;
    this.fadeTarget = 0;
  }

  // 死亡时把侠义掉落在原地，复活后走回去捡；再次死亡则丢失
  _dropSouls() {
    if (this.souls <= 0) return;
    this.droppedSouls = { position: this.player.position.clone(), amount: this.souls, scene: this.sceneName };
    this.souls = 0;
  }

  _placeDroppedSouls() {
    const d = this.droppedSouls;
    if (d.scene !== this.sceneName) return;
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffd080 }));
    mesh.position.copy(d.position).setY(d.position.y + 0.5);
    this.scene.add(mesh);
    d.mesh = mesh;
  }

  // ---------- 每帧 ----------
  update(dt, rawDt) {
    this.time = this.engine.elapsed;
    this.shared.uTime.value = this.time;
    if (this.state === 'title') {
      this._updateTitle(dt);
      this.input.endFrame();
      return;
    }
    if (this.state === 'paused' || this.params.freeze) {
      // 冻结模式：以 dt=0 跑一遍完整更新，让骨架、布料、相机都同步到当前状态，然后停住
      if (this.params.freeze) this._step(0, 0);
      this.input.endFrame();
      return;
    }
    this._step(dt, rawDt);
  }

  _step(dt, rawDt) {
    this.pipeline.compositeMat.uniforms.uFade.value = this.params.freeze ? 0 : this.fade;
    // 黑场淡入淡出
    const speed = this.fadeTarget > this.fade ? 3 : 1.2;
    this.fade = clamp(this.fade + Math.sign(this.fadeTarget - this.fade) * speed * rawDt, 0, 1);
    if (this.pendingScene && this.fade >= 1) {
      const next = this.pendingScene;
      this.pendingScene = null;
      this.loadScene(next);
      this.fadeTarget = 0;
    }
    if (this.slowMotionTimer > 0) {
      this.slowMotionTimer -= rawDt;
      this.engine.slowMotion = 0.3;
    } else {
      this.engine.slowMotion = 1;
    }

    this._updateLock();
    const targets = this.enemies.filter((e) => !e.dead);
    if (this.boss && !this.boss.dead) targets.push(this.boss);
    this.player.update(dt, this.time, {
      input: this.input, camYaw: this.cameraController.yaw, lockTarget: this.lockTarget, targets,
    });
    this._handleEvents(this.player);
    const enemyCtx = { player: this.player, enemies: this.enemies, targets: [this.player] };
    for (const e of this.enemies) {
      e.update(dt, this.time, enemyCtx);
      this._handleEvents(e);
    }
    if (this.boss) {
      this.boss.update(dt, this.time, enemyCtx);
      this._handleEvents(this.boss);
    }
    this.hazards.update(dt, { player: this.player });
    this.world.update(dt, this.time, { playerPosition: this.player.position });
    for (const ps of Object.values(this.fx)) ps.update(this.time);
    this.cameraController.update(dt, this.input, this.player, { locked: !!this.lockTarget, lockTarget: this.lockTarget });
    this._updateInteractions();

    const u = this.pipeline.compositeMat.uniforms;
    u.uTime.value = this.time;
    u.uDamage.value = Math.max(0, u.uDamage.value - rawDt * 2);
    u.uLowHealth.value = this.player.dead ? 0 : clamp((0.3 - this.player.hp / this.player.maxHp) / 0.3, 0, 1);
    this.hud.update(rawDt, this.player, {
      boss: this.boss, lockTarget: this.lockTarget, camera: this.camera, width: this.width, height: this.height,
    });
    this.audio.update();
    this.debug.update({
      colliders: this.colliders,
      fighters: [this.player, ...this.enemies, this.boss].filter(Boolean),
      hazards: this.hazards.items,
    });

    if (this.state === 'playing') {
      if (this.player.dead) {
        this.deathTimer += rawDt;
        if (this.deathTimer > 2.2) {
          this.setState('dead');
          document.getElementById('death').classList.remove('hidden');
          this.hud.show(false);
        }
      } else if (this.boss && this.boss.dead) {
        this.victoryTimer += rawDt;
        if (this.victoryTimer > 2.5) {
          this.setState('victory');
          document.getElementById('victory').classList.remove('hidden');
          this.hud.show(false);
        }
      }
    }
    this.input.endFrame();
  }

  // 标题画面：相机绕篝火缓慢环绕
  _updateTitle(dt) {
    this.world.update(dt, this.time, { playerPosition: this.world.spawn });
    for (const ps of Object.values(this.fx)) ps.update(this.time);
    const a = this.time * 0.08;
    const center = this.world.bonfire ? this.world.bonfire.position : this.world.spawn;
    this.camera.position.set(center.x + Math.sin(a) * 7, 2.6, center.z + Math.cos(a) * 7);
    this.camera.lookAt(center.x, 1.2, center.z);
    this.pipeline.compositeMat.uniforms.uFade.value = 0;
    this.pipeline.compositeMat.uniforms.uTime.value = this.time;
  }

  _updateLock() {
    if (this.input.wasPressed('KeyQ')) {
      this.lockTarget = this.lockTarget ? null : this._nearestTarget();
    }
    if (this.lockTarget && (this.lockTarget.dead || this._dist(this.lockTarget) > 18)) this.lockTarget = null;
  }

  _dist(t) {
    return Math.hypot(t.position.x - this.player.position.x, t.position.z - this.player.position.z);
  }

  // 优先选择相机前方、距离近的目标
  _nearestTarget() {
    let best = null;
    let bestScore = Infinity;
    const fx = Math.sin(this.cameraController.yaw);
    const fz = Math.cos(this.cameraController.yaw);
    for (const t of [...this.enemies, this.boss]) {
      if (!t || t.dead) continue;
      const d = this._dist(t);
      if (d > 18) continue;
      const dot = ((t.position.x - this.player.position.x) * fx + (t.position.z - this.player.position.z) * fz) / (d || 1);
      const score = d * (1.5 - dot);
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  // 把角色产生的事件转成音效、粒子、顿帧、震屏
  _handleEvents(f) {
    const u = this.pipeline.compositeMat.uniforms;
    for (const e of f.events) {
      switch (e.type) {
        case 'swing':
          this.audio.swing();
          break;
        case 'hit': {
          this.audio.hit();
          this.engine.hitStop(f === this.player ? 0.08 : 0.06);
          this.cameraController.addTrauma(f === this.player ? 0.5 : 0.35);
          const p = e.position.clone().setY(e.position.y + 1.0);
          this.fx.spark.emit({ position: p, count: 14, color: 0xffe0a0, color2: 0xff6020, speed: 4, spread: 1, life: 0.4, size: 0.08 });
          this.fx.blood.emit({ position: p, count: 10, color: 0x8a1010, color2: 0x4a0808, speed: 3, spread: 1, life: 0.7, size: 0.1 });
          if (f === this.player) u.uDamage.value = 1;
          break;
        }
        case 'block':
          this.audio.block();
          this.engine.hitStop(0.03);
          this.cameraController.addTrauma(0.2);
          this.fx.spark.emit({ position: e.position.clone().setY(e.position.y + 1.1), count: 10, color: 0xffffff, color2: 0xffc060, speed: 3, spread: 1, life: 0.3, size: 0.06 });
          break;
        case 'parry':
          this.audio.parry();
          this.engine.hitStop(0.12);
          this.cameraController.addTrauma(0.3);
          this.slowMotionTimer = 0.5;
          this.fx.spark.emit({ position: e.position.clone().setY(e.position.y + 1.1), count: 30, color: 0xffffff, color2: 0xffd080, speed: 5, spread: 1, life: 0.6, size: 0.1 });
          break;
        case 'roll':
          this.audio.roll();
          this.fx.dust.emit({ position: e.position ?? f.position, count: 8, color: 0x9a9080, speed: 1, spread: 1, life: 0.6, size: 0.2 });
          break;
        case 'step':
          if (f === this.player) this.audio.step();
          break;
        case 'death':
          this.audio.death();
          this.fx.blood.emit({ position: e.position.clone().setY(e.position.y + 0.8), count: 24, color: 0x8a1010, color2: 0x4a0808, speed: 3, spread: 1, life: 1.0, size: 0.12 });
          if (f === this.player) this._dropSouls();
          else this.souls += f === this.boss ? 3000 : 120;
          break;
        case 'shockwave':
          this.hazards.addShockwave(e.position, f);
          this.audio.shockwave();
          this.cameraController.addTrauma(0.6);
          this.fx.dust.emit({ position: e.position.clone().setY(e.position.y + 0.2), count: 40, color: 0x6a5a4a, speed: 5, spread: 1, life: 0.9, size: 0.3 });
          break;
        case 'wave':
          this.hazards.addWave(e.position, e.yaw, f);
          this.audio.wave();
          break;
        case 'roar':
          this.audio.roar();
          this.cameraController.addTrauma(0.8);
          this.slowMotionTimer = 0.8;
          this.hud.showBanner('断崖血刀', '怒意迸发');
          break;
        case 'healed':
          this.audio.heal();
          this.fx.spark.emit({ position: e.position.clone().setY(e.position.y + 1.0), count: 20, color: 0x80ffb0, color2: 0x40c080, speed: 1.5, spread: 1, life: 0.8, size: 0.08 });
          break;
        case 'guardBreak':
          this.audio.guardBreak();
          break;
        case 'exhausted':
          if (f === this.player) this.audio.exhausted();
          break;
        case 'swap':
          this.audio.swap();
          this.fx.spark.emit({ position: f.position.clone().setY(f.position.y + 1.1), count: 12, color: 0xffffff, color2: WEAPONS[e.weapon].trailColor, speed: 2, spread: 1, life: 0.35, size: 0.06 });
          break;
      }
    }
    // 事件消费完再清空；角色在下一帧之前收到的事件留到下一帧处理
    f.events.length = 0;
  }

  _updateInteractions() {
    let prompt = null;
    const p = this.player.position;
    const near = (pos, r) => Math.hypot(p.x - pos.x, p.z - pos.z) < r;
    if (this.player.dead) {
      this.hud.showPrompt(null);
      return;
    }
    if (this.bonfire && near(this.bonfire.position, 2.4)) {
      prompt = '按 <b>E</b> 在篝火旁休息';
      if (this.input.wasPressed('KeyE')) this._rest();
    } else if (this.fogGate && near(this.fogGate.position, this.fogGate.radius + 0.8)) {
      prompt = this.sceneName === 'boss' ? '按 <b>E</b> 返回竹林古道' : '按 <b>E</b> 穿过雾门';
      if (this.input.wasPressed('KeyE')) this._enterFogGate();
    } else if (this.droppedSouls?.mesh && near(this.droppedSouls.position, 1.3)) {
      this.souls += this.droppedSouls.amount;
      this.scene.remove(this.droppedSouls.mesh);
      this.droppedSouls = null;
      this.hud.showBanner('侠义已寻回', `+${this.souls}`);
    }
    this.hud.showPrompt(prompt);
  }

  _rest() {
    this.player.hp = this.player.maxHp;
    this.player.gourds = 3;
    this.spawnEnemies();
    this.hud.showBanner('篝火', '体力与金疮药已恢复');
    this.audio.heal();
  }

  _enterFogGate() {
    this.pendingScene = this.sceneName === 'boss' ? 'forest' : 'boss';
    this.fadeTarget = 1;
  }

  render() {
    this.pipeline.render(this.scene, this.camera);
  }

  // 截图调试：把某个角色摆到指定剪辑的指定时刻
  applyDebugPose() {
    const target = this.params.who === 'boss' ? this.boss : this.player;
    const clip = CLIPS[this.params.pose];
    if (!target || !clip) return;
    target.anim.seek(this.params.pose, clip, this.params.t);
    target.rig.root.position.copy(target.position);
    target.rig.root.rotation.y = target.yaw;
    for (let i = 0; i < 40; i++) target.rig.update(1 / 60, this.params.t + i / 60);
  }
}
