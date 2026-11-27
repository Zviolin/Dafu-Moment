/**
 * 行高规则（Ant Design v6 公式）
 *
 * Ant 的 lineHeight = (fontSize + 8) / fontSize：
 *   12 → 1.6667   14 → 1.5714   16 → 1.5000   20 → 1.4000   24 → 1.3333
 *   30 → 1.2667   38 → 1.2105   46 → 1.1739   56 → 1.1429   68 → 1.1176
 *
 * 与字号 token 一一对应，行高使用无单位比值，跟随字号缩放。
 */

export const LEADING_BY_FONT_TOKEN = {
    '--text-xs': '--leading-xs',
    '--text-sm': '--leading-sm',
    '--text-base': '--leading-base',
    '--text-lg': '--leading-lg',
    '--text-xl': '--leading-xl',
    '--text-2xl': '--leading-2xl',
    '--text-3xl': '--leading-3xl',
    '--text-display-1': '--leading-display-1',
    '--text-display-2': '--leading-display-2',
    '--text-display-3': '--leading-display-3',
};

export const LEADING_VALUE = {
    '--leading-xs': 1.6667,
    '--leading-sm': 1.5714,
    '--leading-base': 1.5,
    '--leading-lg': 1.4,
    '--leading-xl': 1.3333,
    '--leading-2xl': 1.2667,
    '--leading-3xl': 1.2105,
    '--leading-display-1': 1.1739,
    '--leading-display-2': 1.1429,
    '--leading-display-3': 1.1176,
};
