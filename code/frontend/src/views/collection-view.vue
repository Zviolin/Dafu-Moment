<template>
    <div class="page-wrap collection-page">
        <!-- 标题行：返回 + 居中标题（P22） -->
        <PageHeader title="我的收藏" />

        <!-- 分组 Tab：想吃[默认] / 常吃 / 自定义（可切 + 数量徽记） -->
        <div class="grouptabs">
            <span
                v-for="g in group_tabs" :key="g.key"
                :class="{ on: active_tab === g.key }"
                @click="switch_tab(g.key)"
            >{{ g.label }} {{ groups[g.key].length }}</span>
        </div>

        <!-- 自定义分组筛选：全部 / 各分组 / 新建 -->
        <div v-if="active_tab === 'custom'" class="subchips">
            <button class="schip" :class="{ on: active_group === 0 }" @click="active_group = 0">
                全部 {{ groups.custom.length }}
            </button>
            <button
                v-for="g in custom_groups" :key="g.id"
                class="schip" :class="{ on: active_group === g.id }"
                @click="active_group = g.id"
            >{{ g.group_name }} {{ count_in_group(g.id) }}</button>
            <button class="schip add" @click="new_on = true">＋ 新建分组</button>
        </div>

        <!-- 加载骨架（规范 5.8 三态之 loading） -->
        <div v-if="loading" class="fav-grid">
            <div v-for="n in 3" :key="`sk${n}`" class="card favrow skel">
                <div class="fav-img skel-b" />
                <div class="fav-info">
                    <div class="skel-l w60" />
                    <div class="skel-l w40" />
                </div>
            </div>
        </div>

        <!-- 加载失败：可重试（三态之 error，与空态区分） -->
        <div v-else-if="load_error" class="empty fade-up" role="alert">
            <img src="/assets/spare/R21.png" alt="" />
            <p>收藏列表加载失败</p>
            <button class="retry" @click="load_favorites">重试</button>
        </div>

        <!-- 收藏列表（档口/菜品行卡，素材图 + 类型签 + ★分）；fav-grid 仅为网格化容器，移动端 display:contents 不影响原布局 -->
        <template v-else-if="cur_list.length">
            <div class="fav-grid">
                <div
                    v-for="(f, i) in cur_list" :key="`${active_tab}_${f.subject_type}_${f.subject_id}`"
                    class="card favrow fade-up" :style="{ animationDelay: `${i * 0.04}s` }"
                    @click="go_object(f)"
                >
                    <img v-if="f.img" class="fav-img" :src="f.img" alt="" />
                    <div v-else class="fav-img img-fallback">{{ f.name?.slice(0, 1) }}</div>
                    <div class="fav-info">
                        <b class="fav-name">{{ f.name }} <span class="chip">{{ f.type_name }}</span></b>
                        <div class="fav-sub">{{ f.canteen }}<template v-if="f.price"> · {{ f.price }}</template></div>
                        <div class="fav-score-row">
                            <span class="star-score">★ {{ f.score }}</span>
                            <span class="cnt">{{ f.reviews }} 条评价</span>
                        </div>
                    </div>
                    <div class="row-ops">
                        <button class="unfav ghost" @click.stop="open_move(f)">移动</button>
                        <button class="unfav" @click.stop="unset_fav(f)">取消收藏</button>
                    </div>
                </div>
            </div>
        </template>

        <!-- 空态插画 -->
        <div v-else class="empty fade-up">
            <img src="/assets/spare/R21.png" alt="空空如也" />
            <p>{{ EMPTY_TEXT[active_tab] }}</p>
        </div>

        <div v-if="active_tab === 'want' && cur_list.length" class="foot-hint">「想吃」分组将作为餐品转盘的随机池</div>

        <!-- 移动分组弹层（T-09）：可选想吃/常吃或任一自定义分组，也可当场新建分组 -->
        <fav-group-picker
            v-model="move_on" :current="active_list_type" :current-group="move_group_id"
            @confirm="move_fav"
        />

        <!-- 新建自定义分组 -->
        <el-dialog v-model="new_on" title="新建分组" width="300px" append-to-body>
            <input
                v-model="new_name" class="gp-input" maxlength="20"
                placeholder="分组名称，如：夜宵清单" @keyup.enter="create_group"
            />
            <template #footer>
                <el-button @click="new_on = false">取消</el-button>
                <el-button type="primary" :loading="creating" @click="create_group">创建</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * 我的收藏（/collection）：对齐 P22 原型（T-09 分组化）
 * - 分组 Tab「想吃 / 常吃 / 自定义」可切换 + 数量徽记
 * - 行卡：food 素材图 / 名称 + 类型签 / 档口·人均 / ★分 / 移动分组 / 取消收藏
 * - 行点击 → /dish/:id 或 /station/:id（食堂 → /canteen/:id）
 * - 数据：api_favorite.mine()；loading / error（可重试）/ empty 三态齐全（规范 5.8）
 * - 取消收藏接 api_favorite.remove；移动分组接 api_favorite.set 改组（upsert），成功后本地迁移
 */

import PageHeader from '../components/page-header.vue';
import { ref, computed, watch, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api_favorite } from '../api';
import { cover_url } from '../utils/format';
import FavGroupPicker from '../components/fav-group-picker.vue';

const router = useRouter();

const group_tabs = [
    { key: 'want', label: '想吃' },
    { key: 'often', label: '常吃' },
    { key: 'custom', label: '自定义' },
];
const active_tab = ref('want');

/** 空态文案（按分组） */
const EMPTY_TEXT = {
    want: '还没有想吃的东西，去首页逛逛吧',
    often: '常吃清单还是空的，多吃几家就有了',
    custom: '这个分组还没有收藏内容',
};

/** 三分组数据（接口成功后按 listType 覆盖） */
const groups = ref({ want: [], often: [], custom: [] });

/** 本人自定义分组（favorite_group 列表，含 fav_count）与当前筛选的分组（0=全部） */
const custom_groups = ref([]);
const active_group = ref(0);

/** 新建分组弹层 */
const new_on = ref(false);
const new_name = ref('');
const creating = ref(false);

/** 加载 / 错误态（规范 5.8 三态） */
const loading = ref(true);
const load_error = ref(false);

/** 当前分组列表：自定义 Tab 下按所选分组再过滤 */
const cur_list = computed(() => {
    const list = groups.value[active_tab.value];
    if (active_tab.value !== 'custom' || !active_group.value) return list;
    return list.filter((f) => Number(f.group_id) === Number(active_group.value));
});

/** 当前分组对应的 listType（移动弹层的「当前」标识） */
const active_list_type = computed(() => ({ want: 0, often: 1, custom: 2 })[active_tab.value] ?? 0);

/** 移动分组弹层 + 目标行 */
const move_on = ref(false);
const move_target = ref(null);
/** 目标行所在自定义分组 ID（用于弹层高亮） */
const move_group_id = ref(null);

/** listType → 分组键 */
const key_of = (t) => (Number(t) === 0 ? 'want' : Number(t) === 1 ? 'often' : 'custom');

/**
 * 切换分组
 * @param {string} k - want / often / custom
 */
function switch_tab(k) {
    active_tab.value = k;
    active_group.value = 0;
}

/**
 * 某自定义分组下的收藏数（本地数据即时统计，不依赖接口 fav_count）
 * @param {number} gid
 */
function count_in_group(gid) {
    return groups.value.custom.filter((f) => Number(f.group_id) === Number(gid)).length;
}

/** 拉取本人自定义分组清单 */
async function load_groups() {
    try {
        const raw = await api_favorite.groups();
        custom_groups.value = Array.isArray(raw) ? raw : (raw?.list || []);
    } catch {
        custom_groups.value = [];
    }
}

/** 新建分组：成功后切到自定义 Tab 并选中新组 */
async function create_group() {
    const name = new_name.value.trim();
    if (!name) { ElMessage.warning('请输入分组名称'); return; }
    if (creating.value) return;
    creating.value = true;
    try {
        const g = await api_favorite.create_group(name);
        await load_groups();
        active_tab.value = 'custom';
        active_group.value = Number(g.id);
        new_on.value = false;
        new_name.value = '';
        ElMessage.success(`已创建「${g.groupName || name}」`);
    } catch {
        // 重名/上限由拦截器提示
    } finally {
        creating.value = false;
    }
}

/**
 * 返回上一页
 */
function go_back() {
    router.back();
}

/**
 * 行点击 → 对象详情（0 菜品 / 1 窗口 / 2 食堂）
 * @param {Object} f
 */
function go_object(f) {
    const t = Number(f.subject_type);
    router.push(t === 0 ? `/dish/${f.subject_id}` : t === 1 ? `/station/${f.subject_id}` : `/canteen/${f.subject_id}`);
}

/**
 * 取消收藏：调 api_favorite.remove(targetType, targetId)，成功后才移除本地行（失败由拦截器提示）
 * @param {Object} f
 */
async function unset_fav(f) {
    try {
        await api_favorite.remove(Number(f.subject_type), f.subject_id);
    } catch {
        return;
    }
    const list = groups.value[active_tab.value];
    groups.value[active_tab.value] = list.filter(
        (x) => !(x.subject_type === f.subject_type && x.subject_id === f.subject_id)
    );
    ElMessage.success('已取消收藏');
}

/**
 * 打开移动分组弹层
 * @param {Object} f - 行卡数据
 */
function open_move(f) {
    move_target.value = f;
    move_group_id.value = f.group_id ? Number(f.group_id) : null;
    move_on.value = true;
}

/**
 * 移动分组：set 改组（upsert），成功后本地在两组间迁移（两个 Tab 数量徽记即时变化）
 * @param {number|Object} p - 0 想吃 / 1 常吃，或 {listType:2, groupId, label} 自定义分组
 */
async function move_fav(p) {
    const f = move_target.value;
    if (!f) return;
    const listType = typeof p === 'object' ? Number(p.listType) : Number(p);
    const groupId = typeof p === 'object' ? p.groupId : null;
    const label = typeof p === 'object' ? p.label : { 0: '想吃', 1: '常吃', 2: '自定义' }[listType];
    if (listType === 2 && !groupId) return;
    const to_key = key_of(listType);
    if (to_key === active_tab.value && listType !== 2) return; // 原地确认：不改组
    try {
        await api_favorite.set({
            subjectType: Number(f.subject_type), subjectId: f.subject_id, listType,
            ...(groupId ? { groupId } : {}),
        });
    } catch {
        return; // 拦截器已提示
    }
    groups.value[active_tab.value] = groups.value[active_tab.value].filter(
        (x) => !(x.subject_type === f.subject_type && x.subject_id === f.subject_id)
    );
    const moved = { ...f, group_id: groupId || null };
    const target = groups.value[to_key];
    if (!target.some((x) => x.subject_type === f.subject_type && x.subject_id === f.subject_id)) target.push(moved);
    await load_groups();
    ElMessage.success(`已移到「${label}」`);
}

/**
 * 装载收藏：接 api_favorite.mine()，按 listType 分组（0 想吃 / 1 常吃 / 其他归自定义）；
 * 三态齐全（规范 5.8）：loading 骨架 / 失败可重试 / 空数据空态，不使用页内假数据
 */
async function load_favorites() {
    loading.value = true;
    load_error.value = false;
    try {
        const raw = await api_favorite.mine();
        const list = Array.isArray(raw) ? raw : [];
        const next = { want: [], often: [], custom: [] };
        for (const it of list) {
            // 兼容蛇形 / 驼峰两种字段名
            const st = it.subject_type ?? it.subjectType;
            const sid = it.subject_id ?? it.subjectId;
            const lt = Number(it.list_type ?? it.listType ?? 0);
            const key = lt === 0 ? 'want' : lt === 1 ? 'often' : 'custom';
            next[key].push({
                subject_type: st,
                subject_id: sid,
                name: it.subject_name ?? it.subjectName ?? '未知对象',
                type_name: Number(st) === 0 ? '菜品' : Number(st) === 1 ? '档口' : '食堂',
                canteen: it.canteen_name ?? it.canteenName ?? '',
                price: it.price ?? '',
                score: it.rating_avg != null ? Number(it.rating_avg).toFixed(1) : '—',
                reviews: it.review_count ?? it.reviewCount ?? 0,
                group_id: it.group_id ?? it.groupId ?? null,
                // 封面：优先接口给的 object_key（后端口径），前端按 /img/ 约定解析；
                // 之前这里写死 ''，导致列表永远只剩首字兜底、看不到真实菜品图
                img: cover_url(it.cover_object_key ?? it.coverObjectKey ?? ''),
            });
        }
        groups.value = next;
    } catch {
        // 失败与空数据区分开：失败展示重试入口，不伪装成「还没有收藏」
        load_error.value = true;
    } finally {
        loading.value = false;
    }
}

onMounted(() => {
    load_favorites();
    load_groups();
});

// 分组弹层关闭后刷新分组清单：弹层内可能新建了分组
watch(move_on, (v) => { if (!v) load_groups(); });
</script>

<style scoped>
/* 标题行：返回浮钮 + 居中标题 */
.back { position: absolute; left: 0; }
.title { font-size: var(--text-base); font-weight: 700; }

/* 分组 Tab：琥珀下划指示（P22） */
.grouptabs {
    display: flex;
    gap: var(--sp-4);
    padding: var(--sp-2) var(--sp-hair) 0;
    align-items: baseline;
}
.grouptabs span {
    font-size: var(--text-sm);
    color: var(--ink-2);
    font-weight: 600;
    position: relative;
    padding-bottom: var(--sp-2);
    cursor: pointer;
}
.grouptabs span.on { color: var(--ink); font-weight: 800; }
.grouptabs span.on::after {
    content: '';
    position: absolute;
    left: 20%; right: 20%; bottom: 0;
    height: 2.5px;
    border-radius: var(--radius-2);
    background: var(--brand);
}

/* 自定义分组筛选 chips：自动换行，「新建分组」始终可见 */
.subchips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
    padding: var(--sp-3) 0 var(--sp-hair);
}
.schip {
    flex-shrink: 0;
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-16);
    border: 1px solid var(--line);
    background: var(--paper);
    font-size: var(--text-xs);
    color: var(--ink-2);
    font-weight: 600;
    cursor: pointer;
}
.schip.on {
    background: var(--brand-light);
    border-color: var(--brand);
    color: var(--brand-dark);
    font-weight: 800;
}
.schip.add { border-style: dashed; color: var(--brand-dark); }

/* 新建分组输入框 */
.gp-input {
    width: 100%;
    height: 38px;
    padding: 0 var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--paper);
    font-size: var(--text-sm);
    color: var(--ink);
    outline: none;
    box-sizing: border-box;
}
.gp-input:focus { border-color: var(--brand); }

/* 收藏行卡（P22）：无框卡 + 弥散阴影 */
.favrow {
    margin-top: var(--sp-3);
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-3);
    cursor: pointer;
}
.fav-img {
    width: 58px;
    height: 58px;
    border-radius: var(--radius-12);
    object-fit: cover;
    flex-shrink: 0;
    font-size: var(--text-lg);
}
.fav-info { flex: 1; min-width: 0; }
.fav-name {
    font-size: var(--text-sm);
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    white-space: nowrap;
    overflow: hidden;
}
.fav-name .chip { padding: 1px var(--sp-2); flex-shrink: 0; }
.fav-sub { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-1); font-weight: 400; }
.fav-score-row { margin-top: var(--sp-2); display: flex; align-items: baseline; gap: var(--sp-2); }
.star-score { color: var(--star); font-weight: 700; font-size: var(--text-xs); }
.cnt { font-size: var(--text-xs); color: var(--ink-2); }

/* 取消收藏：淡描边轻按钮（微圆角，禁胶囊）；移动分组为同规格幽灵款 */
.unfav {
    font-size: var(--text-xs);
    color: var(--ink-2);
    border: 1px solid #E0D4B8;
    border-radius: var(--radius-sm);
    padding: var(--sp-1) var(--sp-3);
    background: var(--paper);
    cursor: pointer;
    flex-shrink: 0;
    font-weight: 600;
    transition: color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out);
}
.unfav:hover { color: var(--bad); border-color: #f2c9c9; }
.unfav.ghost { border-color: transparent; color: var(--ink-3); }
.unfav.ghost:hover { color: var(--brand-dark); border-color: var(--line); }
/* 行尾操作组：移动 + 取消并排 */
.row-ops { display: flex; gap: var(--sp-1); flex-shrink: 0; }

/* 加载骨架（三态之 loading） */
.skel .skel-b, .skel .skel-l { background: var(--line); border-radius: var(--radius-sm); animation: skel-breath 1.2s ease-in-out infinite; }
.skel .skel-l { height: 12px; margin: var(--sp-1) 0; }
.skel .w60 { width: 60%; }
.skel .w40 { width: 40%; }
@keyframes skel-breath { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }

/* 失败重试按钮 */
.retry {
    margin-top: var(--sp-3);
    padding: var(--sp-2) var(--sp-5);
    border: none;
    border-radius: var(--radius-sm);
    background: var(--brand);
    color: var(--ink);
    font-size: var(--text-xs);
    font-weight: 700;
    cursor: pointer;
}
.retry:hover { background: var(--brand-dark); color: var(--paper); }

/* 空态插画 */
.empty { text-align: center; padding: var(--sp-7) 0 var(--sp-3); }
.empty img { width: 180px; margin: 0 auto; opacity: .9; }
.empty p { font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-3); }

.foot-hint { text-align: center; font-size: var(--text-xs); color: var(--ink-2); margin-top: var(--sp-4); }

/* ===== 桌面适配（≥769）：收藏列表双列网格，标题/Tab/空态/页脚跨全宽 ===== */
/* 网格化容器：移动端 display:contents 不产生任何盒影响，桌面才变 grid */
.fav-grid { display: contents; }
@media (min-width: 769px) {
    /* 收藏卡桌面 2 列网格，纵向间距由网格接管 */
    .fav-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--sp-3) var(--sp-4); }
    .favrow { margin-top: 0; }
}

/* ===== 桌面适配（≥1200）：行卡与图片再加一档 ===== */
@media (min-width: 1200px) {
    /* 超宽屏：收藏卡 3 列铺满，封面图加大 */
    .fav-grid { grid-template-columns: repeat(3, 1fr); }
    .fav-img { width: 64px; height: 64px; }
}
</style>
