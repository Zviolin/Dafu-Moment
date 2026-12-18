/**
 * 前端纯工具单元测试 · storage / asset-base / page-cache（UT-FE-MISC）
 * 纯内存桩：不依赖浏览器，不连后端
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { load_json, save_json, remove_key } from '../../frontend/src/utils/storage.js';
import { abs_url, asset_url, site_url, site_origin, ASSET_BASE, SITE_ORIGIN } from '../../frontend/src/utils/asset-base.js';
import { invalidate_page, page_version, save_scroll, get_scroll, save_inner_scroll, get_inner_scroll, track_inner, snapshot_inner_scroll } from '../../frontend/src/utils/page-cache.js';

/** 简易 localStorage 桩（Node 环境无 DOM） */
function make_storage() {
    const m = new Map();
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
        clear: () => m.clear(),
    };
}

describe('storage.js（localStorage JSON 读写）', () => {
    beforeEach(() => {
        globalThis.localStorage = make_storage();
    });
    it('save_json → load_json 往返', () => {
        save_json('k1', { a: 1, b: ['x'] });
        expect(load_json('k1', null)).toEqual({ a: 1, b: ['x'] });
    });
    it('键不存在返回 fallback', () => {
        expect(load_json('missing', { d: 1 })).toEqual({ d: 1 });
    });
    it('内容损坏（非法 JSON）返回 fallback 不抛错', () => {
        globalThis.localStorage.setItem('bad', '{not json');
        expect(load_json('bad', 'fallback')).toBe('fallback');
    });
    it('remove_key 删除后回落 fallback', () => {
        save_json('k2', 123);
        remove_key('k2');
        expect(load_json('k2', 0)).toBe(0);
    });
});

describe('asset-base.js（资源根 / 站点根）', () => {
    it('Web 部署未注入构建变量时 ASSET_BASE / SITE_ORIGIN 为空', () => {
        expect(ASSET_BASE).toBe('');
        expect(SITE_ORIGIN).toBe('');
    });
    it('未配置资源根时 abs_url / asset_url 原样返回', () => {
        expect(abs_url('/img/a.jpg')).toBe('/img/a.jpg');
        expect(asset_url('/img/a.jpg')).toBe('/img/a.jpg');
        expect(abs_url('relative/path')).toBe('relative/path');
        expect(abs_url(null)).toBeNull();
    });
    it('site_url 以 / 开头路径拼站点根；非 / 开头自动补 /', () => {
        expect(site_url('/post/1')).toBe(`${site_origin()}/post/1`);
        expect(site_url('post/1')).toBe(`${site_origin()}/post/1`);
        expect(site_url('')).toBe(`${site_origin()}/`);
    });
    it('site_origin 在无 window 时返回空串，不抛错', () => {
        expect(typeof site_origin()).toBe('string');
    });
});

describe('page-cache.js（keep-alive 页面缓存版本 / 滚动记忆）', () => {
    beforeEach(() => {
        // invalidate_page 会读 location.pathname 判断「是否当前页」；Node 环境注入桩
        globalThis.location = { pathname: '/current-page' };
    });
    it('page_version 初始为 0；invalidate_page 让目标页版本 +1', () => {
        expect(page_version('/circle')).toBe(0);
        invalidate_page('/circle');
        expect(page_version('/circle')).toBe(1);
        invalidate_page('/circle');
        expect(page_version('/circle')).toBe(2);
    });
    it('invalidate_page 不影响其他页面版本', () => {
        const before = page_version('/list');
        invalidate_page('/circle');
        expect(page_version('/list')).toBe(before);
    });
    it('save_scroll / get_scroll：按 fullPath 记忆，未记录返回 null，含 0', () => {
        expect(get_scroll('/x?page=1')).toBeNull();
        save_scroll('/x?page=1', 420);
        expect(get_scroll('/x?page=1')).toBe(420);
        save_scroll('/x?page=2', 0);
        expect(get_scroll('/x?page=2')).toBe(0);
        expect(get_scroll('')).toBeNull();
    });
    it('save_scroll 负数/小数归一为 0 与取整', () => {
        save_scroll('/neg', -50);
        expect(get_scroll('/neg')).toBe(0);
        save_scroll('/frac', 12.7);
        expect(get_scroll('/frac')).toBe(13);
    });
    it('内部滚动容器：save_inner_scroll / get_inner_scroll 按路由+元素记录', () => {
        const el = { scrollTop: 88 };
        expect(get_inner_scroll('/sheet')).toBeNull();
        save_inner_scroll('/sheet', el, 88);
        const m = get_inner_scroll('/sheet');
        expect(m).toBeInstanceOf(Map);
        expect(m.get(el)).toBe(88);
        save_inner_scroll('', el, 10);
        expect(get_inner_scroll('')).toBeNull();
    });
    it('track_inner / snapshot_inner_scroll：不可见容器跳过、未连接元素被剔除', () => {
        const invisible = { scrollTop: 30, isConnected: true, getBoundingClientRect: () => ({ height: 0 }) };
        const gone = { scrollTop: 30, isConnected: false, getBoundingClientRect: () => ({ height: 10 }) };
        track_inner(invisible);
        track_inner(gone);
        globalThis.document = { querySelectorAll: () => [] };
        snapshot_inner_scroll('/snap');
        expect(get_inner_scroll('/snap')).toBeNull();
        delete globalThis.document;
    });
    it('snapshot_inner_scroll 会兜底扫描已滚动且可见的内部容器', () => {
        const el = {
            scrollTop: 120, isConnected: true,
            getBoundingClientRect: () => ({ height: 100 }),
            scrollWidth: 100,
        };
        const doc = {
            querySelectorAll: () => [el],
            scrollingElement: null,
        };
        globalThis.document = doc;
        globalThis.getComputedStyle = () => ({ overflowY: 'auto' });
        snapshot_inner_scroll('/scan');
        expect(get_inner_scroll('/scan').get(el)).toBe(120);
        delete globalThis.document;
        delete globalThis.getComputedStyle;
    });
});
