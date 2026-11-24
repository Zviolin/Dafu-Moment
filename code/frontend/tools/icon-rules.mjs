/**
 * 图标尺寸规则（Ant 16/20/24/32）
 * 就近、偏大；>40px 视为插画/装饰图，不强制。
 */

export const ICON_TOKEN = {
    16: '--icon-sm',
    20: '--icon-md',
    24: '--icon-lg',
    32: '--icon-xl',
};

export const ICON_SCALE = [16, 20, 24, 32];

export function iconTarget(n) {
    if (!Number.isFinite(n) || n < 5 || n > 40) return null;
    if (n <= 16) return 16;
    for (let i = 0; i < ICON_SCALE.length - 1; i++) {
        const lo = ICON_SCALE[i];
        const hi = ICON_SCALE[i + 1];
        if (n === lo) return lo;
        if (n < hi) {
            const dLo = n - lo;
            const dHi = hi - n;
            return dHi <= dLo ? hi : lo;
        }
    }
    // 33–40：图标上限 32
    return 32;
}
