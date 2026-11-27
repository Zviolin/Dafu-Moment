/**
 * search store：全站统一搜索弹窗的开关状态
 * 任何页面调起搜索都走这里，避免每个页面各做一个内联搜索框。
 * - open() 打开弹窗，可带一个初始关键词（如结果页点已有搜索词重新编辑）
 * - close() 关闭；搜索提交由弹窗组件负责跳 /search?q=xxx
 */
import { defineStore } from 'pinia';

export const useSearchStore = defineStore('search', {
    state: () => ({
        visible: false,
        initialKeyword: '',
    }),
    actions: {
        /**
         * 打开统一搜索弹窗
         * @param {string} [keyword] - 预填关键词
         */
        open(keyword = '') {
            this.initialKeyword = String(keyword || '');
            this.visible = true;
        },
        close() {
            this.visible = false;
            this.initialKeyword = '';
        },
    },
});
