/**
 * 前端纯工具单元测试 · filter-groups.js（UT-FE-FILTER）
 * 搜索页与点位页共用的筛选分组构建器（后台 filter_group 布局驱动）
 */
import { describe, it, expect } from 'vitest';
import {
    ALL_TYPE_OPTIONS, SORT_OPTIONS, DEFAULT_PRESETS, PRICE_MIN, PRICE_MAX, RATING_MIN, RATING_MAX,
    default_layout, normalize_presets, default_keyword_groups, build_filter_groups,
} from '../../frontend/src/utils/filter-groups.js';

describe('常量', () => {
    it('ALL_TYPE_OPTIONS 覆盖五种点位类型', () => {
        expect(ALL_TYPE_OPTIONS.map((o) => o.value)).toEqual([0, 1, 2, 3, 4]);
        expect(ALL_TYPE_OPTIONS.map((o) => o.label)).toContain('外卖');
    });
    it('SORT_OPTIONS 含综合/最新/热门/价格升降', () => {
        expect(SORT_OPTIONS.map((s) => s.value)).toEqual(['comprehensive', 'new', 'hot', 'priceAsc', 'priceDesc']);
    });
    it('区间常量', () => {
        expect(PRICE_MIN).toBe(0);
        expect(PRICE_MAX).toBe(100);
        expect(RATING_MIN).toBe(0);
        expect(RATING_MAX).toBe(5);
    });
    it('default_layout 含 7 个分组 key', () => {
        expect(default_layout().map((g) => g.key)).toEqual(['canteen_type', 'price', 'rating', 'taste', 'taboo', 'sort', 'priority']);
    });
});

describe('normalize_presets', () => {
    it('接口缺字段时回落内置默认档位', () => {
        expect(normalize_presets(null).price).toEqual(DEFAULT_PRESETS.price);
        expect(normalize_presets({}).rating).toEqual(DEFAULT_PRESETS.rating);
        expect(normalize_presets({ price: [], rating: null }).price.length).toBe(5);
    });
    it('接口下发时按数值化归一', () => {
        const out = normalize_presets({
            price: [{ label: '10元内', lo: '0', hi: '10' }, { label: '50以上', lo: 50, hi: null }],
            rating: [{ label: '4.5分以上', min: '4.5' }],
        });
        expect(out.price).toEqual([{ label: '10元内', lo: 0, hi: 10 }, { label: '50以上', lo: 50, hi: null }]);
        expect(out.rating).toEqual([{ label: '4.5分以上', min: 4.5 }]);
    });
});

describe('default_keyword_groups', () => {
    it('默认含口味与忌口两组', () => {
        const g = default_keyword_groups();
        expect(g.map((x) => x.key)).toEqual(['taste', 'taboo']);
        expect(g[0].keywords.length).toBeGreaterThan(0);
        expect(g[1].keywords).toContain('无香菜');
    });
});

describe('build_filter_groups', () => {
    const base = {
        type_options: ALL_TYPE_OPTIONS,
        keyword_groups: default_keyword_groups(),
        keyword_values: { taste: ['偏辣'] },
        sort_options: SORT_OPTIONS,
        priority_options: [{ value: 'taste', label: '口味' }],
        price_presets: DEFAULT_PRESETS.price,
        rating_presets: DEFAULT_PRESETS.rating,
    };

    it('按默认布局顺序输出分组', () => {
        const groups = build_filter_groups(base);
        expect(groups.map((g) => g.key)).toEqual(['canteenType', 'price', 'rating', 'taste', 'taboo', 'sort', 'priority']);
    });

    it('点位类型分组带「不限」且按当前值标记 on', () => {
        const groups = build_filter_groups({ ...base, type_value: 2 });
        const g = groups.find((x) => x.key === 'canteenType');
        expect(g.options[0]).toEqual({ value: null, label: '不限', on: false });
        expect(g.options.find((o) => o.value === 2).on).toBe(true);
        expect(g.picked).toBe(true);
    });

    it('关键词分组按已选值标记 on 与 picked', () => {
        const groups = build_filter_groups(base);
        const taste = groups.find((x) => x.key === 'taste');
        expect(taste.picked).toBe(true);
        expect(taste.options.find((o) => o.value === '偏辣').on).toBe(true);
        expect(taste.options.find((o) => o.value === '清淡').on).toBe(false);
        expect(groups.find((x) => x.key === 'taboo').picked).toBe(false);
    });

    it('价格/评分区间：默认未选，偏离边界才算 picked', () => {
        let groups = build_filter_groups(base);
        expect(groups.find((x) => x.key === 'price').picked).toBe(false);
        expect(groups.find((x) => x.key === 'rating').picked).toBe(false);
        groups = build_filter_groups({ ...base, price_lo: 10, price_hi: 30, rating_lo: 4 });
        expect(groups.find((x) => x.key === 'price').picked).toBe(true);
        expect(groups.find((x) => x.key === 'rating').picked).toBe(true);
        expect(groups.find((x) => x.key === 'rating').lo).toBe(4);
    });

    it('评分档位带数量后缀，且首项为「不限」', () => {
        const groups = build_filter_groups({ ...base, rating_counts: { 4.5: 3 } });
        const rating = groups.find((x) => x.key === 'rating');
        expect(rating.presets[0]).toEqual({ label: '不限', lo: 0, hi: 5 });
        expect(rating.presets[1].label).toBe('4.5分以上 3');
        expect(rating.presets[2].label).toBe('4.0分以上');
    });

    it('排序分组：综合不视为已选，其他值视为已选', () => {
        let sort = build_filter_groups(base).find((x) => x.key === 'sort');
        expect(sort.picked).toBe(false);
        sort = build_filter_groups({ ...base, sort_value: 'hot' }).find((x) => x.key === 'sort');
        expect(sort.picked).toBe(true);
        expect(sort.options.find((o) => o.value === 'hot').on).toBe(true);
    });

    it('后台布局可改顺序 / 改名 / 隐藏分组', () => {
        const layout = [
            { key: 'rating', label: '评分优先' },
            { key: 'price', label: '人均' },
            { key: 'canteen_type', label: '类型' },
        ];
        const groups = build_filter_groups({ ...base, layout });
        expect(groups.map((g) => g.key)).toEqual(['rating', 'price', 'canteenType']);
        expect(groups[0].label).toBe('评分优先');
        expect(groups[2].label).toBe('类型');
    });

    it('未传选项时至少仍有价格与评分两个区间分组', () => {
        const groups = build_filter_groups();
        expect(groups.map((g) => g.key)).toEqual(['price', 'rating']);
    });
});
