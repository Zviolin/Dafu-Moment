/**
 * 前端纯工具单元测试 · format.js（UT-FE-FORMAT）
 * 运行：npx vitest run（在 code/tests 下）
 */
import { describe, it, expect } from 'vitest';
import {
    SUBJECT_TYPE_NAME, CANTEEN_TYPE_NAME, REVIEW_STATUS,
    fmt_score, score_color, cover_url, img_url, avatar_url,
    pwd_strength, PWD_STRENGTH_TEXT, time_ago,
} from '../../frontend/src/utils/format.js';

describe('常量映射', () => {
    it('SUBJECT_TYPE_NAME 覆盖 菜品/窗口/食堂', () => {
        expect(SUBJECT_TYPE_NAME[0]).toBe('菜品');
        expect(SUBJECT_TYPE_NAME[1]).toBe('窗口');
        expect(SUBJECT_TYPE_NAME[2]).toBe('食堂');
    });
    it('CANTEEN_TYPE_NAME 覆盖五种点位类型（含外卖）', () => {
        expect(CANTEEN_TYPE_NAME).toEqual({ 0: '校内食堂', 1: '永嘉天地', 2: '学生街', 3: '周边其他', 4: '外卖' });
    });
    it('REVIEW_STATUS 四种审核状态都有文案与类型', () => {
        for (const k of [0, 1, 2, 3]) {
            expect(REVIEW_STATUS[k].text).toBeTruthy();
            expect(REVIEW_STATUS[k].type).toBeTruthy();
        }
    });
});

describe('fmt_score', () => {
    it('正常分数保留 1 位小数（字符串数字也兼容）', () => {
        expect(fmt_score(4.26)).toBe('4.3');
        expect(fmt_score('3.14')).toBe('3.1');
        expect(fmt_score(5)).toBe('5.0');
    });
    it('null / undefined / 空串 / 0 / 负数 / 非数字 返回 —', () => {
        for (const v of [null, undefined, '', 0, -1, 'abc', NaN]) {
            expect(fmt_score(v)).toBe('—');
        }
    });
});

describe('score_color', () => {
    it('≥4.5 绿 / 3.5~4.5 橙 / <3.5 红', () => {
        expect(score_color(4.5)).toBe('var(--good)');
        expect(score_color('4.9')).toBe('var(--good)');
        expect(score_color(3.5)).toBe('var(--brand)');
        expect(score_color(4.4)).toBe('var(--brand)');
        expect(score_color(3.49)).toBe('var(--bad)');
        expect(score_color(0)).toBe('var(--bad)');
    });
});

describe('图片 URL 拼接', () => {
    it('cover_url：MinIO objectKey → /img/ 前缀', () => {
        expect(cover_url('cover/202610/a.jpg')).toBe('/img/cover/202610/a.jpg');
    });
    it('cover_url：preset: 前缀 → /preset-cover/ 静态 SVG', () => {
        expect(cover_url('preset:foo')).toBe('/preset-cover/foo.svg');
    });
    it('cover_url / img_url：空值返回空串', () => {
        expect(cover_url('')).toBe('');
        expect(cover_url(null)).toBe('');
        expect(img_url('')).toBe('');
        expect(img_url('cover/x.jpg')).toBe('/img/cover/x.jpg');
    });
    it('avatar_url：空 → 默认头像；绝对路径原样；裸 objectKey 补 /img/', () => {
        expect(avatar_url('')).toBe('/assets/avatar-user.png');
        expect(avatar_url(null)).toBe('/assets/avatar-user.png');
        expect(avatar_url('/assets/a.png')).toBe('/assets/a.png');
        expect(avatar_url('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
        expect(avatar_url('cover/202610/u.jpg')).toBe('/img/cover/202610/u.jpg');
        expect(avatar_url('preset:abc')).toBe('/preset-cover/abc.svg');
    });
});

describe('pwd_strength', () => {
    it('不足 6 位或空 → 0（未达）', () => {
        expect(pwd_strength('')).toBe(0);
        expect(pwd_strength(null)).toBe(0);
        expect(pwd_strength('12345')).toBe(0);
    });
    it('弱 / 中 / 强三档', () => {
        expect(pwd_strength('123456')).toBe(1);
        expect(pwd_strength('abcdef')).toBe(1);
        expect(pwd_strength('abc123')).toBe(2);
        expect(pwd_strength('abcdefgh1')).toBe(2);
        expect(pwd_strength('Abc12345')).toBe(3);
        expect(pwd_strength('Abc123!@#')).toBe(3);
        expect(pwd_strength('abcdefghij1')).toBe(3);
    });
    it('PWD_STRENGTH_TEXT 与档位对齐', () => {
        expect(PWD_STRENGTH_TEXT).toEqual(['', '弱', '中', '强']);
    });
});

describe('time_ago', () => {
    it('空值或非法时间返回空串', () => {
        expect(time_ago('')).toBe('');
        expect(time_ago(null)).toBe('');
        expect(time_ago('not-a-date')).toBe('');
    });
    it('1 小时内 → 刚刚；24 小时内 → N 小时前；7 天内 → N 天前；更早 → M-D', () => {
        const now = Date.now();
        expect(time_ago(new Date(now - 5 * 60 * 1000).toISOString())).toBe('刚刚');
        expect(time_ago(new Date(now - 3 * 3600 * 1000).toISOString())).toBe('3 小时前');
        expect(time_ago(new Date(now - 2 * 86400 * 1000).toISOString())).toBe('2 天前');
        const old = new Date(now - 30 * 86400 * 1000);
        expect(time_ago(old.toISOString())).toBe(`${old.getMonth() + 1}-${old.getDate()}`);
    });
    it('兼容 YYYY-MM-DD HH:mm:ss 形态', () => {
        const local = new Date(Date.now() - 2 * 3600 * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        const s = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())} ${pad(local.getHours())}:${pad(local.getMinutes())}:${pad(local.getSeconds())}`;
        expect(time_ago(s)).toBe('2 小时前');
    });
});
