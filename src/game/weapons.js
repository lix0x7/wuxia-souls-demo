// 武器定义：每把武器决定"轻击连招是哪几招、重击是哪招、处决是哪招、刀光什么颜色"。
// 每一招的具体数值（前摇 / 判定 / 后摇 / 伤害 / 削韧 / 判定形状）在 Combat.js 的 ATTACKS 表里，
// 动作在 animations.js 里。加一把新武器只需要在这三处各加几行，再在 CharacterRig 里拼一个网格。

export const WEAPONS = {
  blade: {
    key: 'blade',
    name: '单刀',
    trailColor: 0xcfe8ff,
    combo: ['attack1', 'attack2', 'attack3'],
    heavy: 'attackHeavy',
    critical: 'critical',
  },
  hammer: {
    key: 'hammer',
    name: '铁锤',
    trailColor: 0xffc070,
    combo: ['hammer1', 'hammer2', 'hammer3'],
    heavy: 'hammerHeavy',
    critical: 'hammerCritical',
  },
};

// Tab 键按这个顺序轮换
export const WEAPON_ORDER = ['blade', 'hammer'];
