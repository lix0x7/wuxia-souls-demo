// 输入：把键盘、鼠标、指针锁定统一成"按住 / 本帧按下 / 本帧松开"三种状态。
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.mouse = { dx: 0, dy: 0, down: new Set(), pressed: new Set(), released: new Set() };
    this.locked = false;
    this.onLockChange = null;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    });
    window.addEventListener('blur', () => this.down.clear());

    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      this.mouse.down.add(e.button);
      this.mouse.pressed.add(e.button);
    });
    window.addEventListener('mouseup', (e) => {
      this.mouse.down.delete(e.button);
      this.mouse.released.add(e.button);
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouse.dx += e.movementX;
      this.mouse.dy += e.movementY;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) {
        this.down.clear();
        this.mouse.down.clear();
      }
      this.onLockChange?.(this.locked);
    });
  }

  requestLock() {
    // 浏览器要求用户手势；自动开始等场景下没有手势会返回一个被拒绝的 Promise，忽略即可
    try {
      this.canvas.requestPointerLock()?.catch?.(() => {});
    } catch {
      // 旧浏览器在非手势调用时直接抛错，同样忽略
    }
  }

  isDown(code) {
    return this.down.has(code);
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  mouseDown(button) {
    return this.mouse.down.has(button);
  }

  mousePressed(button) {
    return this.mouse.pressed.has(button);
  }

  // 每帧末尾调用，清空"本帧"事件
  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mouse.pressed.clear();
    this.mouse.released.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
  }
}
