/**
 * 大福食刻 · CSS 规范（Stylelint 16 flat config）
 *
 * 核心目的：把「间距只准用 8pt 阶梯 token」「字号只准用 Ant 推导档位 token」变成可检查的硬约束，
 * 防止新代码继续写 10px / 14px / 13.5px 这类无法解释的魔法值。
 *
 * 配套：node tools/spacing-audit.mjs / node tools/font-audit.mjs；
 *       迁移前清单见 开发文档/11-间距审计报告.md 与 14-字号系统与统一记录.md
 * 安装：npm i -D stylelint stylelint-declaration-strict-value
 * 运行：npm run lint:css
 *
 * 策略：存量已清零；stylelint 对新魔法值仍给 warning，CI 由 audit:spacing / audit:font 阻断。
 */
export default {
    plugins: ['stylelint-declaration-strict-value'],
    /* .vue 单文件组件要用 postcss-html 解析，否则模板里的 {{ }} 会被当成 CSS 报 CssSyntaxError */
    overrides: [
        {
            files: ['**/*.vue'],
            customSyntax: 'postcss-html',
        },
    ],
    rules: {
        /* 间距 / 字号必须走 token（迁移已完成；新魔法值直接警告）
         * 注意 ignoreFunctions 必须是 hash 而不是数组（插件 1.13 的 schema 要求）。 */
        'scale-unlimited/declaration-strict-value': [
            ['/^(margin|padding|gap|row-gap|column-gap)(-|$)/', 'font-size', 'line-height', 'border-radius'],
            {
                ignoreValues: {
                    // 所有属性的通用豁免
                    '': [
                        '0',
                        '1px', // 描边级 hairline 微调
                        'auto', 'inherit', 'initial', 'unset', 'none', 'revert',
                        // 百分比 / 视口单位用于整页留白或自适应高度，不参与 8pt 吸附
                        '/^[0-9.]+(?:%|vh|vw|em|rem)$/',
                        // 负值=布局补偿；>=50px=tabbar/悬浮按钮让位等页面级偏移
                        '/^-[0-9.]+px$/',
                        '/^(5[0-9]|[6-9][0-9]|[1-9][0-9]{2,})px$/',
                    ],
                    // 字号不进大间距例外，必须走 --text-* / --text-display-*
                    'font-size': [
                        '0',
                        'auto', 'inherit', 'initial', 'unset', 'none', 'revert',
                        '/^[0-9.]+(?:%|vh|vw|em|rem)$/',
                    ],
                    // 行高只允许 Ant 无单位比值 token / 1 / 0 / normal；30px 为地图控件高度
                    'line-height': [
                        '0', '1', 'normal', 'inherit', 'initial', 'unset', 'revert', '30px',
                        '/^[0-9.]+(?:%|vh|vw|em|rem)$/',
                    ],
                    // 圆角必须走 --radius-* / 0；inherit 用于伪元素继承父级圆角
                    'border-radius': ['0', 'inherit'],
                },
                ignoreFunctions: { '': true },
                disableFix: true,
                severity: 'warning',
            },
        ],

        /* 基础卫生。
         * no-duplicate-selectors 刻意不开：Element Plus 深度覆写与响应式
         * 媒体查询里重复选择器是正常写法，开了全是误报。 */
        'color-no-invalid-hex': true,
        'declaration-block-no-duplicate-properties': [
            true,
            { ignore: ['consecutive-duplicates-with-different-values'] },
        ],
        'block-no-empty': true,
        'selector-pseudo-element-no-unknown': [
            true,
            { ignorePseudoElements: ['v-deep', 'deep', 'slotted', 'global'] },
        ],
        'function-no-unknown': [true, { ignoreFunctions: ['theme', 'v-bind'] }],

        /* 不做的：属性排序等纯风格项 —— 69 个文件重排会造成巨大 diff，
         * 价值低、风险高。只约束真正影响视觉一致性的间距与颜色。 */
    },
};
