// 通用数学工具：插值、阻尼、角度、随机数。游戏里所有"平滑过渡"都依赖这里的 damp。

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// 指数阻尼：无论帧率如何，每秒靠近目标约 lambda 的比例，比固定比例插值更稳定
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

// 把角度差归一到 (-PI, PI]，避免转身时绕远路
export function shortestAngle(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const dampAngle = (a, b, lambda, dt) => a + shortestAngle(a, b) * (1 - Math.exp(-lambda * dt));

// 由方向向量得到 yaw：约定 yaw=0 时朝向 +Z，yaw 增大时朝 +X 方向旋转
export const yawOf = (x, z) => Math.atan2(x, z);

// 可复现的伪随机数生成器（mulberry32），保证每次打开页面场景布局一致
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randRange = (rng, min, max) => min + (max - min) * rng();
