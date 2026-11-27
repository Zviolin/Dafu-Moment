/**
 * 字号规则（来源：Ant Design v6 源码）
 *
 * Ant Design v6 以 fontSize=14 为基准，按 e^(i/5) 推导 10 档字号：
 *   12 / 14 / 16 / 20 / 24 / 30 / 38 / 46 / 56 / 68
 * 对应源码：
 *   components/theme/themes/shared/genFontSizes.js
 *   components/theme/themes/shared/genFontMapToken.js
 *
 * 其中 12/14/16/20/24/30/38 为 UI/标题档（fontSizeSM … fontSizeHeading1），
 * 46/56/68 为同一条推导曲线上的展示型档位（大数字、装饰字）。
 *
 * 吸附：距离最近档位；正好居中时取较大档（「就近、偏大」）。
 * >68px 视为额外的超大展示值，保留原值不强制收敛。
 */

export const FONT_TOKEN = {
    12: '--text-xs',
    14: '--text-sm',
    16: '--text-base',
    20: '--text-lg',
    24: '--text-xl',
    30: '--text-2xl',
    38: '--text-3xl',
    46: '--text-display-1',
    56: '--text-display-2',
    68: '--text-display-3',
};

export const FONT_SCALE = [12, 14, 16, 20, 24, 30, 38, 46, 56, 68];

/** 返回目标档位；<=0 或 >68 返回 null（超大展示值不处理） */
export function fontTarget(n) {
    if (!Number.isFinite(n) || n <= 0) return null;
    if (n <= FONT_SCALE[0]) return FONT_SCALE[0];
    if (n === FONT_SCALE[FONT_SCALE.length - 1]) return n;
    if (n > FONT_SCALE[FONT_SCALE.length - 1]) return null;
    for (let i = 0; i < FONT_SCALE.length - 1; i++) {
        const lo = FONT_SCALE[i];
        const hi = FONT_SCALE[i + 1];
        if (n === lo) return lo;
        if (n < hi) {
            const dLo = n - lo;
            const dHi = hi - n;
            return dHi <= dLo ? hi : lo;
        }
    }
    return null;
}
