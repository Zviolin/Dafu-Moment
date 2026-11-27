<template>
    <!-- 分享卡：750×1000 逻辑画布，屏幕预览 = 导出 PNG（同口径，与手账导出一致） -->
    <div class="share-card-stage">
        <canvas ref="cv" width="750" height="1000" aria-label="成就分享卡预览"></canvas>
    </div>
</template>

<script setup>
/**
 * 成就分享卡（AC13）：
 * - 固定逻辑画布 750×1000，屏幕按容器等比缩放，导出按逻辑尺寸（复用 journal-editor 的
 *   「逻辑画布 + 同口径重绘 + toBlob 下载」范式：不截屏、不引 html2canvas、不加依赖）
 * - 卡面必含免责行「头衔表示贡献与活跃情况，不代表内容真实性」（照成就页原口径，
 *   外发图片脱离页面语境后仍合规）
 * - 对外暴露 download()：父页面「保存图片」按钮调用
 */
import { ref, watch, onMounted, nextTick } from 'vue';
import { save_blob } from '../utils/save-file';

const CANVAS = { w: 750, h: 1000 };

const props = defineProps({
    /** 用户昵称 */
    nickname: { type: String, default: '美食家' },
    /** 当前头衔名 */
    title: { type: String, default: '美食新客' },
    /** 当前头衔徽章图 URL */
    badgeImg: { type: String, default: '' },
    /** 已点亮徽章数 */
    badgeCount: { type: Number, default: 0 },
    /** 徽章总数 */
    badgeTotal: { type: Number, default: 3 },
    /** 四项成就 [{label, cur, target, unit}]，与成就页进度卡同口径 */
    stats: { type: Array, default: () => [] },
    /** 卡面日期（YYYY-MM-DD） */
    date: { type: String, default: '' },
});

const cv = ref(null);

/** 图片加载（徽章图），失败由调用方回退占位 */
function load_img(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
    });
}

/** 圆角矩形路径 */
function round_rect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

/** 文字（居中） */
function text(ctx, str, x, y, font, color, align = 'center') {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(str, x, y);
}

/**
 * 绘制整卡：背景 → 徽章 → 头衔/昵称 → 四项进度 → 枚数 → 免责/日期 → 外框
 */
async function draw() {
    const canvas = cv.value;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = CANVAS.w, H = CANVAS.h;

    /* 米纸底 + 淡金点阵（手账 bg=0 同款质感） */
    ctx.fillStyle = '#fffdf5';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(201,138,30,0.10)';
    for (let x = 30; x < W; x += 40) {
        for (let y = 30; y < H; y += 40) {
            ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
        }
    }

    /* 顶部琥珀条 + 标题 */
    ctx.fillStyle = '#C98A1E';
    ctx.fillRect(0, 0, W, 8);
    text(ctx, '大福食刻 · 成就卡', W / 2, 92, '700 26px "PingFang SC","Microsoft YaHei",sans-serif', '#8A6A3A');

    /* 徽章图（加载失败画琥珀圆占位） */
    const bx = W / 2, by = 232, bs = 170;
    ctx.save();
    ctx.shadowColor = 'rgba(140,110,60,0.18)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#f5e8cc';
    round_rect(ctx, bx - bs / 2, by - bs / 2, bs, bs, 24);
    ctx.fill();
    ctx.restore();
    try {
        const img = await load_img(props.badgeImg);
        ctx.save();
        round_rect(ctx, bx - bs / 2, by - bs / 2, bs, bs, 24);
        ctx.clip();
        ctx.drawImage(img, bx - bs / 2, by - bs / 2, bs, bs);
        ctx.restore();
    } catch {
        ctx.fillStyle = '#C98A1E';
        ctx.beginPath(); ctx.arc(bx, by, bs / 2 - 20, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fffdf5';
        ctx.font = '800 56px sans-serif';
        ctx.fillText('食', bx, by + 20);
    }
    round_rect(ctx, bx - bs / 2, by - bs / 2, bs, bs, 24);
    ctx.strokeStyle = '#E8D5C0';
    ctx.lineWidth = 2;
    ctx.stroke();

    /* 头衔 + 昵称 */
    text(ctx, `当前头衔 · ${props.title}`, W / 2, 388, '800 34px "PingFang SC","Microsoft YaHei",sans-serif', '#3A2E1A');
    text(ctx, `@${props.nickname} 的美食成就`, W / 2, 434, '600 22px "PingFang SC","Microsoft YaHei",sans-serif', '#B0A18A');

    /* 点线分隔 */
    ctx.strokeStyle = 'rgba(201,138,30,0.30)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 8]);
    ctx.beginPath(); ctx.moveTo(64, 472); ctx.lineTo(W - 64, 472); ctx.stroke();
    ctx.setLineDash([]);

    /* 四项成就进度（与成就页进度卡同口径） */
    let y = 528;
    for (const s of props.stats) {
        text(ctx, s.label, 64, y, '600 18px "PingFang SC","Microsoft YaHei",sans-serif', '#5C4A2E', 'left');
        const pct = Math.min(100, Math.round((s.cur / Math.max(1, s.target)) * 100));
        // 底槽
        ctx.fillStyle = '#EDE0C2';
        round_rect(ctx, 210, y - 12, 380, 12, 6); ctx.fill();
        // 填充
        const grad = ctx.createLinearGradient(210, 0, 590, 0);
        grad.addColorStop(0, '#E8B93C'); grad.addColorStop(1, '#D89A2A');
        ctx.fillStyle = grad;
        round_rect(ctx, 210, y - 12, Math.max(12, 380 * pct / 100), 12, 6); ctx.fill();
        text(ctx, `${s.cur} / ${s.target} ${s.unit}`, W - 64, y, '500 16px "PingFang SC","Microsoft YaHei",sans-serif', '#B0A18A', 'right');
        y += 62;
    }

    /* 已点亮枚数 */
    text(ctx, `已点亮 ${props.badgeCount} / ${props.badgeTotal} 枚徽章`, W / 2, y + 34, '700 20px "PingFang SC","Microsoft YaHei",sans-serif', '#8A6A3A');

    /* 免责行（外发必带，口径照成就页原文）+ 日期 */
    text(ctx, '头衔表示贡献与活跃情况，不代表内容真实性', W / 2, H - 84, '400 15px "PingFang SC","Microsoft YaHei",sans-serif', '#B0A18A');
    if (props.date) text(ctx, props.date, W / 2, H - 52, '400 15px "PingFang SC","Microsoft YaHei",sans-serif', '#B0A18A');

    /* 内外细框 */
    ctx.strokeStyle = 'rgba(201,138,30,0.25)';
    ctx.lineWidth = 1.5;
    round_rect(ctx, 20, 20, W - 40, H - 40, 24);
    ctx.stroke();
}

/* props 任何字段变化（含徽章点亮）都重绘 */
watch(() => ({ ...props, stats: props.stats }), () => nextTick(draw), { deep: true });
onMounted(() => nextTick(draw));

/**
 * 导出 PNG：预览 canvas 与导出同一张（同口径），toBlob 后触发下载
 */
async function download() {
    await draw();
    const blob = await new Promise((r) => cv.value.toBlob(r, 'image/png'));
    if (!blob) return;
    // 原生壳：写缓存并调起系统分享；Web：浏览器下载
    return save_blob(blob, `大福食刻成就卡_${props.date || 'share'}.png`, { title: '保存成就卡' });
}

defineExpose({ download });
</script>

<style scoped>
.share-card-stage { width: 100%; border-radius: var(--radius-8); overflow: hidden; border: 1px solid var(--line, var(--line)); background: var(--paper); }
.share-card-stage canvas { display: block; width: 100%; height: auto; }
</style>
