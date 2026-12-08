import { prepareClips } from './Animation.js';

// 动画剪辑数据：每个剪辑是一串关键帧 { t, pose }，pose 只写与"待机姿态"不同的骨骼。
// 角度单位是度。约定：负 X 旋转 = 向前(+Z)摆，正 X = 向后；右臂向外用 +Z，左臂向外用 -Z。

const IDLE = {
  armR: [12, 0, 10], forearmR: [-28, 0, 0], handR: [62, 0, 0],
  armL: [10, 0, -12], forearmL: [-30, 0, 0],
  thighL: [-8, 0, -4], shinL: [14, 0, 0], thighR: [8, 0, 4], shinR: [10, 0, 0], footR: [-18, 0, 0],
  turn: 8, pitch: 2, hipsY: -0.03,
};

const BREATH = { ...IDLE, spine: [-1.5, 0, 0], chest: [-1, 0, 0], hipsY: -0.045, head: [1.5, 0, 0] };

// 翻滚时的蜷缩姿态
const TUCK = {
  hipsY: -0.35, spine: [30, 0, 0], chest: [25, 0, 0], head: [20, 0, 0],
  armL: [-40, 0, -20], forearmL: [-100, 0, 0], armR: [-40, 0, 20], forearmR: [-100, 0, 0],
  thighL: [-90, 0, -6], shinL: [120, 0, 0], thighR: [-90, 0, 6], shinR: [120, 0, 0],
  footL: [20, 0, 0], footR: [20, 0, 0],
};

const BLOCK = {
  turn: 15, armR: [-50, 0, 25], forearmR: [-95, 0, 0], handR: [40, 0, 0],
  armL: [-40, 0, -20], forearmL: [-90, 0, 0], hipsY: -0.06, pitch: 4,
};

const STAGGER = {
  pitch: 12, spine: [15, 0, 0], chest: [8, 0, 0], head: [10, 0, 0], hipsY: -0.1,
  thighL: [-20, 0, -4], shinL: [35, 0, 0], thighR: [-20, 0, 4], shinR: [35, 0, 0],
  armL: [20, 0, -30], armR: [20, 0, 30], forearmL: [-10, 0, 0], forearmR: [-10, 0, 0],
};

const DEATH_END = {
  pitch: -86, hipsY: -0.75, spine: [8, 0, 0], chest: [6, 0, 0], head: [-12, 0, 0],
  armL: [25, 0, 45], armR: [25, 0, -45], forearmL: [-10, 0, 0], forearmR: [-10, 0, 0],
  thighL: [-12, 0, -8], shinL: [25, 0, 0], thighR: [-8, 0, 8], shinR: [20, 0, 0],
};

const RAW_CLIPS = {
  idle: { loop: true, frames: [{ t: 0, pose: IDLE }, { t: 2.4, pose: BREATH }, { t: 4.8, pose: IDLE }] },

  walk: {
    loop: true,
    frames: [
      { t: 0, pose: { thighL: [-25, 0, -2], shinL: [10, 0, 0], footL: [8, 0, 0], thighR: [20, 0, 2], shinR: [30, 0, 0], footR: [-20, 0, 0], armR: [-18, 0, 10], forearmR: [-30, 0, 0], armL: [18, 0, -12], forearmL: [-30, 0, 0], hipsY: -0.04, turn: -4, pitch: 3 } },
      { t: 0.25, pose: { thighL: [0, 0, -2], shinL: [5, 0, 0], thighR: [0, 0, 2], shinR: [60, 0, 0], footR: [-30, 0, 0], armR: [0, 0, 10], armL: [0, 0, -12], hipsY: -0.075, turn: 0, pitch: 3 } },
      { t: 0.5, pose: { thighL: [20, 0, -2], shinL: [30, 0, 0], footL: [-20, 0, 0], thighR: [-25, 0, 2], shinR: [10, 0, 0], footR: [8, 0, 0], armR: [18, 0, 10], forearmR: [-30, 0, 0], armL: [-18, 0, -12], forearmL: [-30, 0, 0], hipsY: -0.04, turn: 4, pitch: 3 } },
      { t: 0.75, pose: { thighL: [0, 0, -2], shinL: [60, 0, 0], footL: [-30, 0, 0], thighR: [0, 0, 2], shinR: [5, 0, 0], armR: [0, 0, 10], armL: [0, 0, -12], hipsY: -0.075, turn: 0, pitch: 3 } },
      { t: 1.0, pose: { thighL: [-25, 0, -2], shinL: [10, 0, 0], footL: [8, 0, 0], thighR: [20, 0, 2], shinR: [30, 0, 0], footR: [-20, 0, 0], armR: [-18, 0, 10], forearmR: [-30, 0, 0], armL: [18, 0, -12], forearmL: [-30, 0, 0], hipsY: -0.04, turn: -4, pitch: 3 } },
    ],
  },

  run: {
    loop: true,
    frames: [
      { t: 0, pose: { thighL: [-45, 0, -2], shinL: [20, 0, 0], footL: [10, 0, 0], thighR: [40, 0, 2], shinR: [70, 0, 0], footR: [-30, 0, 0], armR: [-40, 0, 12], forearmR: [-70, 0, 0], armL: [40, 0, -12], forearmL: [-70, 0, 0], hipsY: -0.06, turn: -8, pitch: 10 } },
      { t: 0.175, pose: { thighL: [0, 0, -2], shinL: [30, 0, 0], thighR: [0, 0, 2], shinR: [90, 0, 0], armR: [0, 0, 12], armL: [0, 0, -12], hipsY: -0.12, turn: 0, pitch: 10 } },
      { t: 0.35, pose: { thighL: [40, 0, -2], shinL: [70, 0, 0], footL: [-30, 0, 0], thighR: [-45, 0, 2], shinR: [20, 0, 0], footR: [10, 0, 0], armR: [40, 0, 12], forearmR: [-70, 0, 0], armL: [-40, 0, -12], forearmL: [-70, 0, 0], hipsY: -0.06, turn: 8, pitch: 10 } },
      { t: 0.525, pose: { thighL: [0, 0, -2], shinL: [90, 0, 0], thighR: [0, 0, 2], shinR: [30, 0, 0], armR: [0, 0, 12], armL: [0, 0, -12], hipsY: -0.12, turn: 0, pitch: 10 } },
      { t: 0.7, pose: { thighL: [-45, 0, -2], shinL: [20, 0, 0], footL: [10, 0, 0], thighR: [40, 0, 2], shinR: [70, 0, 0], footR: [-30, 0, 0], armR: [-40, 0, 12], forearmR: [-70, 0, 0], armL: [40, 0, -12], forearmL: [-70, 0, 0], hipsY: -0.06, turn: -8, pitch: 10 } },
    ],
  },

  // 右 → 左横斩
  attack1: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.22, pose: { ...IDLE, turn: 40, armR: [-70, 0, 70], forearmR: [-60, 0, 0], handR: [80, 0, 0], armL: [20, 0, -30], pitch: -4 } },
      { t: 0.28, pose: { ...IDLE, turn: -20, armR: [-90, 0, -15], forearmR: [-10, 0, 0], handR: [90, 0, 0], armL: [10, 0, -20], pitch: 8, hipsY: -0.06 } },
      { t: 0.36, pose: { ...IDLE, turn: -40, armR: [-75, 0, -50], forearmR: [-20, 0, 0], handR: [90, 0, 0], pitch: 6 } },
      { t: 0.64, pose: IDLE },
    ],
  },

  // 左 → 右反手
  attack2: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.2, pose: { ...IDLE, turn: -45, armR: [-80, 0, -45], forearmR: [-50, 0, 0], handR: [80, 0, 0], pitch: -4 } },
      { t: 0.26, pose: { ...IDLE, turn: 20, armR: [-90, 0, 15], forearmR: [-10, 0, 0], handR: [90, 0, 0], pitch: 8, hipsY: -0.06 } },
      { t: 0.34, pose: { ...IDLE, turn: 40, armR: [-75, 0, 50], forearmR: [-20, 0, 0], handR: [90, 0, 0], pitch: 6 } },
      { t: 0.64, pose: IDLE },
    ],
  },

  // 过头竖劈
  attack3: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.3, pose: { ...IDLE, armR: [-165, 0, 15], forearmR: [-50, 0, 0], handR: [60, 0, 0], armL: [-150, 0, -15], forearmL: [-40, 0, 0], pitch: -10, hipsY: -0.05, turn: 0 } },
      { t: 0.37, pose: { ...IDLE, armR: [-35, 0, 10], forearmR: [-5, 0, 0], handR: [95, 0, 0], armL: [-30, 0, -10], pitch: 22, hipsY: -0.12, turn: 0 } },
      { t: 0.46, pose: { ...IDLE, armR: [-45, 0, 10], forearmR: [-10, 0, 0], handR: [95, 0, 0], armL: [-35, 0, -10], pitch: 18, hipsY: -0.1, turn: 0 } },
      { t: 0.89, pose: IDLE },
    ],
  },

  attackHeavy: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.55, pose: { ...IDLE, armR: [-170, 0, 20], forearmR: [-60, 0, 0], handR: [55, 0, 0], armL: [-160, 0, -20], forearmL: [-50, 0, 0], pitch: -14, hipsY: -0.08, turn: -10 } },
      { t: 0.63, pose: { ...IDLE, armR: [-25, 0, 10], forearmR: [-5, 0, 0], handR: [100, 0, 0], armL: [-20, 0, -10], pitch: 28, hipsY: -0.16, turn: 5 } },
      { t: 0.75, pose: { ...IDLE, armR: [-40, 0, 10], forearmR: [-10, 0, 0], handR: [100, 0, 0], armL: [-30, 0, -10], pitch: 22, hipsY: -0.12, turn: 0 } },
      { t: 1.31, pose: IDLE },
    ],
  },

  // 处决：对踉跄的敌人突刺
  critical: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.3, pose: { ...IDLE, armR: [-90, 0, 0], forearmR: [0, 0, 0], handR: [90, 0, 0], armL: [-30, 0, -30], pitch: 10, hipsY: -0.1, turn: -10 } },
      { t: 0.5, pose: { ...IDLE, armR: [-90, 0, 0], forearmR: [0, 0, 0], handR: [90, 0, 0], armL: [-30, 0, -30], pitch: 10, hipsY: -0.1, turn: -10 } },
      { t: 1.2, pose: IDLE },
    ],
  },

  roll: {
    frames: [
      { t: 0, pose: { ...IDLE, hipsY: -0.15, spine: [15, 0, 0], chest: [12, 0, 0], head: [10, 0, 0], roll: 0 } },
      { t: 0.05, pose: { ...TUCK, roll: 0 } },
      { t: 0.27, pose: { ...TUCK, roll: 180 } },
      { t: 0.5, pose: { ...TUCK, roll: 360 } },
      { t: 0.6, pose: { ...IDLE, roll: 360 } },
    ],
  },

  block: { loop: true, frames: [{ t: 0, pose: BLOCK }, { t: 1.2, pose: { ...BLOCK, hipsY: -0.07 } }, { t: 2.4, pose: BLOCK }] },

  parry: {
    frames: [
      { t: 0, pose: BLOCK },
      { t: 0.1, pose: { ...BLOCK, turn: -20, armR: [-80, 0, 10], forearmR: [-40, 0, 0], handR: [90, 0, 0] } },
      { t: 0.35, pose: BLOCK },
    ],
  },

  hurt: {
    frames: [
      { t: 0, pose: { ...IDLE, pitch: -8, spine: [-10, 0, 0], head: [-10, 0, 0], armL: [30, 0, -30], armR: [30, 0, 30], hipsY: -0.05 } },
      { t: 0.35, pose: IDLE },
    ],
  },

  stagger: {
    frames: [
      { t: 0, pose: STAGGER },
      { t: 0.6, pose: { ...STAGGER, pitch: 9, head: [6, 0, 0] } },
      { t: 1.0, pose: IDLE },
    ],
  },

  death: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.5, pose: { ...IDLE, pitch: -40, hipsY: -0.3, spine: [10, 0, 0], armL: [30, 0, 30], armR: [30, 0, -30] } },
      { t: 1.2, pose: DEATH_END },
    ],
  },

  heal: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.3, pose: { ...IDLE, armL: [-70, 0, -10], forearmL: [-110, 0, 0], head: [-15, 0, 0] } },
      { t: 1.0, pose: { ...IDLE, armL: [-70, 0, -10], forearmL: [-110, 0, 0], head: [-15, 0, 0] } },
      { t: 1.4, pose: IDLE },
    ],
  },

  // ---------- 锤（双手握柄，动作比刀更重、更慢）----------
  // 过头砸
  hammer1: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.36, pose: { ...IDLE, armR: [-150, 0, 20], forearmR: [-50, 0, 0], handR: [60, 0, 0], armL: [-140, 0, -20], forearmL: [-50, 0, 0], pitch: -12, hipsY: -0.06, turn: -5 } },
      { t: 0.43, pose: { ...IDLE, armR: [-65, 0, 10], forearmR: [-5, 0, 0], handR: [95, 0, 0], armL: [-60, 0, -10], forearmL: [-5, 0, 0], pitch: 20, hipsY: -0.16, turn: 0 } },
      { t: 0.55, pose: { ...IDLE, armR: [-70, 0, 10], forearmR: [-10, 0, 0], handR: [95, 0, 0], armL: [-65, 0, -10], pitch: 16, hipsY: -0.12 } },
      { t: 1.0, pose: IDLE },
    ],
  },

  // 横扫
  hammer2: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.3, pose: { ...IDLE, turn: -50, armR: [-100, 0, -50], forearmR: [-60, 0, 0], handR: [80, 0, 0], armL: [-90, 0, -40], pitch: -6 } },
      { t: 0.37, pose: { ...IDLE, turn: 20, armR: [-90, 0, 15], forearmR: [-10, 0, 0], handR: [90, 0, 0], armL: [-80, 0, 10], pitch: 10, hipsY: -0.08 } },
      { t: 0.5, pose: { ...IDLE, turn: 45, armR: [-80, 0, 50], forearmR: [-20, 0, 0], handR: [90, 0, 0], armL: [-70, 0, 40], pitch: 8 } },
      { t: 0.99, pose: IDLE },
    ],
  },

  // 跃起下砸：先蹲再起再落
  hammer3: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.25, pose: { ...IDLE, hipsY: -0.25, pitch: -8, armR: [-120, 0, 20], forearmR: [-60, 0, 0], handR: [60, 0, 0], armL: [-110, 0, -20], thighL: [-20, 0, -4], shinL: [40, 0, 0], thighR: [-20, 0, 4], shinR: [40, 0, 0] } },
      { t: 0.4, pose: { ...IDLE, hipsY: 0.05, pitch: -14, armR: [-165, 0, 20], forearmR: [-40, 0, 0], handR: [55, 0, 0], armL: [-155, 0, -20], shinL: [10, 0, 0], shinR: [10, 0, 0] } },
      { t: 0.48, pose: { ...IDLE, hipsY: -0.2, pitch: 26, armR: [-72, 0, 10], forearmR: [0, 0, 0], handR: [100, 0, 0], armL: [-68, 0, -10], shinL: [40, 0, 0], shinR: [40, 0, 0] } },
      { t: 0.65, pose: { ...IDLE, hipsY: -0.18, pitch: 20, armR: [-70, 0, 10], forearmR: [-5, 0, 0], handR: [100, 0, 0], armL: [-65, 0, -10], shinL: [35, 0, 0], shinR: [35, 0, 0] } },
      { t: 1.21, pose: IDLE },
    ],
  },

  // 蓄力重砸：举到最高点停一下再落下
  hammerHeavy: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.5, pose: { ...IDLE, armR: [-170, 0, 20], forearmR: [-60, 0, 0], handR: [55, 0, 0], armL: [-160, 0, -20], forearmL: [-50, 0, 0], pitch: -14, hipsY: -0.08, turn: -10 } },
      { t: 0.8, pose: { ...IDLE, armR: [-172, 0, 20], forearmR: [-60, 0, 0], handR: [55, 0, 0], armL: [-162, 0, -20], forearmL: [-50, 0, 0], pitch: -16, hipsY: -0.1, turn: -10 } },
      { t: 0.89, pose: { ...IDLE, armR: [-70, 0, 10], forearmR: [0, 0, 0], handR: [100, 0, 0], armL: [-66, 0, -10], pitch: 26, hipsY: -0.2, turn: 5 } },
      { t: 1.1, pose: { ...IDLE, armR: [-72, 0, 10], forearmR: [0, 0, 0], handR: [100, 0, 0], armL: [-68, 0, -10], pitch: 20, hipsY: -0.16 } },
      { t: 1.78, pose: IDLE },
    ],
  },

  // 处决：对踉跄的敌人当头砸下
  hammerCritical: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.3, pose: { ...IDLE, armR: [-165, 0, 20], forearmR: [-50, 0, 0], handR: [60, 0, 0], armL: [-155, 0, -20], forearmL: [-50, 0, 0], pitch: -12, hipsY: -0.06 } },
      { t: 0.36, pose: { ...IDLE, armR: [-70, 0, 10], forearmR: [0, 0, 0], handR: [100, 0, 0], armL: [-66, 0, -10], pitch: 24, hipsY: -0.18 } },
      { t: 0.6, pose: { ...IDLE, armR: [-72, 0, 10], forearmR: [0, 0, 0], handR: [100, 0, 0], armL: [-68, 0, -10], pitch: 20, hipsY: -0.15 } },
      { t: 1.32, pose: IDLE },
    ],
  },

  // ---------- Boss ----------
  bossSlash: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.6, pose: { ...IDLE, turn: 50, armR: [-100, 0, 60], forearmR: [-70, 0, 0], handR: [80, 0, 0], armL: [-60, 0, -40], pitch: -8 } },
      { t: 0.675, pose: { ...IDLE, turn: -20, armR: [-90, 0, -15], forearmR: [-10, 0, 0], handR: [90, 0, 0], armL: [-20, 0, -30], pitch: 10, hipsY: -0.08 } },
      { t: 0.8, pose: { ...IDLE, turn: -45, armR: [-80, 0, -50], forearmR: [-20, 0, 0], handR: [90, 0, 0], pitch: 8 } },
      { t: 1.45, pose: IDLE },
    ],
  },

  bossSlash2: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.25, pose: { ...IDLE, turn: -50, armR: [-100, 0, -50], forearmR: [-60, 0, 0], handR: [80, 0, 0], pitch: -6 } },
      { t: 0.325, pose: { ...IDLE, turn: 20, armR: [-90, 0, 15], forearmR: [-10, 0, 0], handR: [90, 0, 0], pitch: 10, hipsY: -0.08 } },
      { t: 0.45, pose: { ...IDLE, turn: 45, armR: [-80, 0, 50], forearmR: [-20, 0, 0], handR: [90, 0, 0], pitch: 8 } },
      { t: 1.1, pose: IDLE },
    ],
  },

  bossSpin: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.5, pose: { ...IDLE, hipsY: -0.2, pitch: 6, armR: [-90, 0, 0], forearmR: [0, 0, 0], handR: [90, 0, 0], armL: [-90, 0, 0], forearmL: [0, 0, 0], head: [10, 0, 0] } },
      { t: 1.0, pose: { ...IDLE, hipsY: -0.2, pitch: 6, armR: [-90, 0, 0], forearmR: [0, 0, 0], handR: [90, 0, 0], armL: [-90, 0, 0], forearmL: [0, 0, 0], head: [10, 0, 0] } },
      { t: 1.7, pose: IDLE },
    ],
  },

  bossSlam: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.7, pose: { ...IDLE, armR: [-170, 0, 15], forearmR: [-60, 0, 0], handR: [55, 0, 0], armL: [-160, 0, -15], forearmL: [-50, 0, 0], pitch: -12, hipsY: -0.05 } },
      { t: 0.775, pose: { ...IDLE, armR: [-20, 0, 10], forearmR: [0, 0, 0], handR: [100, 0, 0], armL: [-15, 0, -10], pitch: 30, hipsY: -0.2 } },
      { t: 0.9, pose: { ...IDLE, armR: [-25, 0, 10], forearmR: [0, 0, 0], handR: [100, 0, 0], armL: [-20, 0, -10], pitch: 28, hipsY: -0.18 } },
      { t: 1.65, pose: IDLE },
    ],
  },

  bossLunge: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.4, pose: { ...IDLE, pitch: -6, armR: [-60, 0, 20], forearmR: [-90, 0, 0], handR: [70, 0, 0], hipsY: -0.1 } },
      { t: 0.5, pose: { ...IDLE, pitch: 20, armR: [-90, 0, 0], forearmR: [0, 0, 0], handR: [90, 0, 0], armL: [-40, 0, -40], hipsY: -0.15 } },
      { t: 0.9, pose: { ...IDLE, pitch: 20, armR: [-90, 0, 0], forearmR: [0, 0, 0], handR: [90, 0, 0], armL: [-40, 0, -40], hipsY: -0.15 } },
      { t: 1.5, pose: IDLE },
    ],
  },

  bossWave: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.5, pose: { ...IDLE, turn: 40, armR: [-120, 0, 50], forearmR: [-60, 0, 0], handR: [80, 0, 0], pitch: -6 } },
      { t: 0.575, pose: { ...IDLE, turn: -20, armR: [-90, 0, -15], forearmR: [-10, 0, 0], handR: [90, 0, 0], pitch: 8 } },
      { t: 0.7, pose: { ...IDLE, turn: -45, armR: [-85, 0, -45], forearmR: [-15, 0, 0], handR: [90, 0, 0], pitch: 6 } },
      { t: 1.25, pose: IDLE },
    ],
  },

  bossRoar: {
    frames: [
      { t: 0, pose: IDLE },
      { t: 0.3, pose: { ...IDLE, pitch: -10, spine: [-10, 0, 0], head: [-20, 0, 0], armL: [-30, 0, -60], armR: [-30, 0, 60], forearmL: [-20, 0, 0], forearmR: [-20, 0, 0], hipsY: -0.1 } },
      { t: 1.2, pose: { ...IDLE, pitch: -10, spine: [-10, 0, 0], head: [-20, 0, 0], armL: [-30, 0, -60], armR: [-30, 0, 60], forearmL: [-20, 0, 0], forearmR: [-20, 0, 0], hipsY: -0.1 } },
      { t: 1.6, pose: IDLE },
    ],
  },
};

// 启动时一次性把所有关键帧补全成完整姿态，运行时采样不再需要判断字段是否存在
export const CLIPS = prepareClips(RAW_CLIPS);
