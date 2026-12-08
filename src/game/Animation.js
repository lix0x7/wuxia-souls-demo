import { lerp, smoothstep } from '../core/math.js';
import { BONES } from '../render/CharacterRig.js';

// 动画播放器：在剪辑的关键帧之间插值得到当前姿态；切换剪辑时把旧剪辑的姿态混合到新剪辑上。
// 姿态格式：{ boneName: [x, y, z] 度, hipsY, turn, pitch, roll }

const SCALARS = ['hipsY', 'turn', 'pitch', 'roll'];
const _pose = {};
for (const name of BONES) _pose[name] = [0, 0, 0];
for (const name of SCALARS) _pose[name] = 0;

// 把只写了部分骨骼的关键帧补全成完整姿态，采样时就不必判断字段是否存在
function fullPose(pose) {
  const out = {};
  for (const name of BONES) {
    const r = pose[name] ?? [0, 0, 0];
    out[name] = [r[0] ?? 0, r[1] ?? 0, r[2] ?? 0];
  }
  for (const name of SCALARS) out[name] = pose[name] ?? 0;
  return out;
}

export function makeClip(frames, { loop = false } = {}) {
  const full = frames.map((f) => ({ t: f.t, pose: fullPose(f.pose) }));
  return { loop, frames: full, duration: full[full.length - 1].t };
}

// 把 CLIPS 表里的所有剪辑一次性补全
export function prepareClips(clips) {
  const out = {};
  for (const [name, clip] of Object.entries(clips)) out[name] = makeClip(clip.frames, { loop: !!clip.loop });
  return out;
}

// 在两个完整姿态之间按权重 t 插值，结果写入 target
function blendPose(a, b, t, target) {
  for (const name of BONES) {
    const pa = a[name];
    const pb = b[name];
    const pt = target[name];
    pt[0] = lerp(pa[0], pb[0], t);
    pt[1] = lerp(pa[1], pb[1], t);
    pt[2] = lerp(pa[2], pb[2], t);
  }
  for (const name of SCALARS) {
    if (name === 'roll') {
      // 翻滚角按最短路径插值，避免 360° → 0° 时倒转一圈
      const delta = ((b[name] - a[name] + 180) % 360 + 360) % 360 - 180;
      target[name] = a[name] + delta * t;
    } else {
      target[name] = lerp(a[name], b[name], t);
    }
  }
  return target;
}

function sample(clip, time, target) {
  const f = clip.frames;
  if (time <= f[0].t) return blendPose(f[0].pose, f[0].pose, 0, target);
  for (let i = 0; i < f.length - 1; i++) {
    if (time <= f[i + 1].t) {
      const u = smoothstep(0, 1, (time - f[i].t) / (f[i + 1].t - f[i].t));
      return blendPose(f[i].pose, f[i + 1].pose, u, target);
    }
  }
  const last = f[f.length - 1].pose;
  return blendPose(last, last, 0, target);
}

export class AnimationPlayer {
  constructor(rig) {
    this.rig = rig;
    this.current = null;
    this.from = null;
    this.blend = 1;
    this.blendDuration = 0.12;
    this.time = 0;
    this._poseA = fullPose({});
    this._poseB = fullPose({});
  }

  get name() {
    return this.current ? this.current.name : '';
  }

  get finished() {
    return !!this.current && !this.current.clip.loop && this.time >= this.current.clip.duration;
  }

  // play 同名剪辑不会重头播放；restart 为 true 时强制重播
  play(name, clip, { blend = 0.12, restart = false } = {}) {
    if (this.current && this.current.name === name && !restart) return;
    this.from = this.current ? { clip: this.current.clip, time: this.time } : null;
    this.current = { name, clip };
    this.time = 0;
    this.blend = this.from ? 0 : 1;
    this.blendDuration = Math.max(blend, 1e-4);
  }

  update(dt) {
    if (!this.current) return;
    this.time += dt;
    const clip = this.current.clip;
    if (this.time > clip.duration) this.time = clip.loop ? this.time % clip.duration : clip.duration;

    const pose = sample(clip, this.time, this._poseA);
    if (this.from && this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.blendDuration);
      const fromTime = this.from.time + this.time;
      const fromClip = this.from.clip;
      const fromPose = sample(fromClip, fromClip.loop ? fromTime % fromClip.duration : Math.min(fromTime, fromClip.duration), this._poseB);
      blendPose(fromPose, pose, smoothstep(0, 1, this.blend), pose);
    }
    this.rig.applyPose(pose);
  }

  // 直接跳到某个剪辑的某个时刻（截图与调试用）
  seek(name, clip, time) {
    this.current = { name, clip };
    this.from = null;
    this.blend = 1;
    this.time = time;
    this.rig.applyPose(sample(clip, time, this._poseA));
  }
}
