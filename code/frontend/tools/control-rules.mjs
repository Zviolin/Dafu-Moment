/**
 * 控件高度规则（Ant controlHeight 对齐）
 *
 * 档位：24（SM）/ 32（默认）/ 40（LG）/ 44（移动触控下限）/ 48（页面级 CTA）
 * 规则：就近、偏大；只处理按钮类选择器，不动图片/头像/装饰高。
 */

export const CONTROL_TOKEN = {
    24: '--control-height-xs',
    32: '--control-height-sm',
    40: '--control-height-md',
    44: '--control-height-touch',
    48: '--control-height-lg',
};

export const CONTROL_SCALE = [24, 32, 40, 44, 48];

export function controlTarget(n) {
    if (!Number.isFinite(n) || n <= 0) return null;
    if (n <= 24) return 24;
    if (n > 48) return null;
    for (let i = 0; i < CONTROL_SCALE.length - 1; i++) {
        const lo = CONTROL_SCALE[i];
        const hi = CONTROL_SCALE[i + 1];
        if (n === lo) return lo;
        if (n < hi) {
            const dLo = n - lo;
            const dHi = hi - n;
            return dHi <= dLo ? hi : lo;
        }
    }
    return 48;
}
