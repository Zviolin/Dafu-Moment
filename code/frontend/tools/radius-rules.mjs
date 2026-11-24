/**
 * 圆角规则（Ant Design 参考 + 项目容器档）
 *
 * 档位：0 / 2 / 4 / 6 / 8 / 12 / 16 / 24
 * 特殊：999px（胶囊）/ 50%（正圆）单独 token，不参与数值吸附。
 * 规则：距离最近档位；正好居中取较大档（「就近、偏大」）。
 */

export const RADIUS_TOKEN = {
    2: '--radius-2',
    4: '--radius-4',
    6: '--radius-6',
    8: '--radius-8',
    12: '--radius-12',
    16: '--radius-16',
    24: '--radius-24',
};

export const RADIUS_SCALE = [2, 4, 6, 8, 12, 16, 24];

/** 返回 px 目标档位；<=0 或 >24 返回 null（>24 仅允许 999/50% 特殊值） */
export function radiusTarget(n) {
    if (!Number.isFinite(n) || n <= 0) return null;
    if (n < RADIUS_SCALE[0]) return RADIUS_SCALE[0];
    if (n === RADIUS_SCALE[RADIUS_SCALE.length - 1]) return n;
    if (n > RADIUS_SCALE[RADIUS_SCALE.length - 1]) {
        return n === 999 ? 999 : null;
    }
    for (let i = 0; i < RADIUS_SCALE.length - 1; i++) {
        const lo = RADIUS_SCALE[i];
        const hi = RADIUS_SCALE[i + 1];
        if (n === lo) return lo;
        if (n < hi) {
            const dLo = n - lo;
            const dHi = hi - n;
            return dHi <= dLo ? hi : lo;
        }
    }
    return null;
}

export function radiusTokenFor(v) {
    if (v === 999) return '--radius-pill';
    if (v === 50) return '--radius-circle';
    return RADIUS_TOKEN[v] || null;
}
