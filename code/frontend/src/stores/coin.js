/**
 * coin store：全站金币余额的唯一来源
 *
 * 为什么需要它：
 * 金币在四个页面出现（任务中心 / 每日签到 / 福宝小屋 / 福宝社区），
 * 改造前每页各拉各的接口、各存一份 state，签到完回到任务中心余额还是旧值。
 *
 * 用法约定：
 * - 页面**展示**金币一律读 `coin.balance`，不再各自维护副本；
 * - 页面**拉到**新余额时调 `coin.sync(n)`，其它页面下次激活时直接读到最新值；
 * - 写操作（签到 / 领取 / 喂食）拿到接口返回的余额后立即 sync，界面不用等重载。
 */
import { defineStore } from 'pinia';

export const useCoinStore = defineStore('coin', {
    state: () => ({
        /** 当前金币余额 */
        balance: 0,
        /** 最近一次同步时间戳（ms），用于判断是否需要重新拉取 */
        synced_at: 0,
    }),
    getters: {
        /** 是否已经同步过（未同步时页面可先显示占位） */
        ready: (s) => s.synced_at > 0,
    },
    actions: {
        /**
         * 同步余额（接口返回的 coin_balance / coins / balance 都走这里）
         * @param {number|string} v 新余额；非法值忽略，避免把界面写成 NaN
         */
        sync(v) {
            const n = Number(v);
            if (!Number.isFinite(n)) return;
            this.balance = Math.max(0, Math.trunc(n));
            this.synced_at = Date.now();
        },
        /** 退出登录时清零，避免下一个账号看到上一个账号的余额 */
        reset() {
            this.balance = 0;
            this.synced_at = 0;
        },
    },
});
