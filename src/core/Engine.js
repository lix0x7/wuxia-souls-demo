import * as THREE from 'three';

// 引擎外壳：持有 WebGLRenderer，驱动主循环，并统一管理时间缩放（顿帧、慢动作）。
export class Engine {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // 抗锯齿交给 HDR 渲染目标的 MSAA 完成
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // 色调映射放到后处理合成阶段统一做，因此这里关闭
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.timer = new THREE.Timer();
    this.elapsed = 0;
    this.timeScale = 1;
    this.slowMotion = 1;
    this.hitStopTimer = 0;
    this.onUpdate = null;
    this.onRender = null;
    this.onResize = null;
    this._loop = this._loop.bind(this);
  }

  resize(width, height) {
    this.renderer.setSize(width, height, false);
    this.onResize?.(width, height);
  }

  // 顿帧：命中瞬间把时间几乎冻结一小段，让打击感更重
  hitStop(seconds) {
    this.hitStopTimer = Math.max(this.hitStopTimer, seconds);
  }

  start() {
    this.timer.update();
    requestAnimationFrame(this._loop);
  }

  _loop() {
    requestAnimationFrame(this._loop);
    this.timer.update();
    const rawDt = Math.min(this.timer.getDelta(), 1 / 30);
    let scale = this.timeScale * this.slowMotion;
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      scale *= 0.05;
    }
    const dt = rawDt * scale;
    this.elapsed += dt;
    this.onUpdate?.(dt, rawDt);
    this.onRender?.();
  }
}
