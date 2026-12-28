<template>
    <div class="mod">
        <div class="page-head">
            <div>
                <h2>内容治理</h2>
                <p class="page-sub">
                    待审 <b>{{ audit_total }}</b> 条 · 待处理举报 <b>{{ open_reports }}</b> 条
                    · 审核 / 举报 / 内容 / 用户 / 词库五类处置集中在这里，不用跨页对照
                </p>
            </div>
            <div class="head-ops">
                <el-button size="small" :loading="busy[tab]" @click="reload_all">刷新当前页签</el-button>
            </div>
        </div>

        <el-tabs v-model="tab" class="tabs" @tab-change="on_tab">
            <!-- ==================== 1. 待审评价 ==================== -->
            <el-tab-pane :label="`待审评价 ${audit_total}`" name="audit">
                <p v-if="audit_error && !busy.audit" class="empty" role="alert">
                    待审评价加载失败。<el-button link type="primary" @click="load_audit">重试</el-button>
                </p>
                <p v-else-if="!busy.audit && !audit_list.length" class="empty">当前没有待审评价</p>

                <div v-loading="busy.audit" class="cards">
                    <article v-for="r in audit_list" :key="r.id" class="card review-card">
                        <header class="card-head">
                            <div class="ch-left">
                                <el-tag size="small" :type="subject_tag(r.subject_type).type" effect="plain">
                                    {{ subject_tag(r.subject_type).text }}
                                </el-tag>
                                <b>{{ r.subject_name || ('#' + r.subject_id) }}</b>
                                <span class="muted">{{ r.nickname || ('用户' + r.user_id) }}</span>
                                <span class="muted">{{ fmt_time(r.created_at) }}</span>
                            </div>
                            <div class="score"><b>{{ r.overall_score }}</b><span>分</span></div>
                        </header>

                        <div class="dims">
                            <span v-for="(v, k) in dims_of(r)" :key="k" class="kv">{{ DIM_LABEL[k] || k }} <b>{{ v }}</b></span>
                        </div>

                        <p class="content">{{ r.content }}</p>

                        <div v-if="tags_of(r).length" class="tags">
                            <el-tag v-for="t in tags_of(r)" :key="t" size="small" type="info" effect="plain">{{ t }}</el-tag>
                        </div>

                        <div v-if="images_of(r).length" class="imgs">
                            <el-image
                                v-for="(src, i) in images_of(r)" :key="i" :src="src"
                                :preview-src-list="images_of(r)" :initial-index="i"
                                fit="cover" class="thumb" preview-teleported
                            />
                        </div>

                        <footer class="card-foot">
                            <span v-if="r.status_reason" class="muted">上次处置理由：{{ r.status_reason }}</span>
                            <div class="actions">
                                <el-button size="small" type="success" plain @click="open_audit(r, 'pass')">通过</el-button>
                                <el-button size="small" type="warning" plain @click="open_audit(r, 'fold')">下架</el-button>
                                <el-button size="small" type="danger" plain @click="open_audit(r, 'ban')">屏蔽</el-button>
                            </div>
                        </footer>
                    </article>
                </div>

                <div v-if="audit_total > audit_size" class="pager">
                    <el-pagination
                        layout="prev, pager, next" background
                        :total="audit_total" :page-size="audit_size"
                        :current-page="audit_page" @current-change="turn_audit"
                    />
                </div>
            </el-tab-pane>

            <!-- ==================== 2. 举报处理 ==================== -->
            <el-tab-pane :label="`举报 ${open_reports}`" name="reports">
                <div class="bar">
                    <el-radio-group v-model="report_status" size="small" @change="turn_reports(1)">
                        <el-radio-button value="open">待处理</el-radio-button>
                        <el-radio-button value="resolved">已处理</el-radio-button>
                        <el-radio-button value="rejected">已驳回</el-radio-button>
                    </el-radio-group>
                    <div class="bar-ops">
                        <el-button size="small" :loading="busy.reports" @click="load_reports">刷新</el-button>
                    </div>
                </div>

                <p v-if="report_error && !busy.reports" class="empty" role="alert">
                    举报列表加载失败。<el-button link type="primary" @click="load_reports">重试</el-button>
                </p>
                <p v-else-if="!busy.reports && !reports.length" class="empty">该状态下没有举报记录</p>

                <div class="cards" v-loading="busy.reports">
                    <article v-for="r in reports" :key="r.id" class="card">
                        <header class="card-head">
                            <div class="ch-left">
                                <el-tag size="small" effect="plain" type="danger">举报 #{{ r.id }}</el-tag>
                                <b>{{ r.reason || '未填写理由' }}</b>
                            </div>
                            <span class="muted">{{ fmt_time(r.created_at) }}</span>
                        </header>

                        <div class="kv-row">
                            <span class="kv">举报人：<b>{{ r.reporter_name || ('用户' + r.reporter_id) }}</b></span>
                            <span class="kv">对象类型：<b>{{ subject_text(r.subject_type) }}</b></span>
                            <span class="kv">对象 ID：<b>{{ r.subject_id }}</b></span>
                        </div>

                        <p v-if="r.review_content" class="quote">被举报内容：{{ r.review_content }}</p>

                        <footer v-if="r.status === 'open'" class="card-foot">
                            <el-button size="small" type="success" plain @click="open_report(r, 'resolved')">成立并处理</el-button>
                            <el-button size="small" plain @click="open_report(r, 'rejected')">驳回举报</el-button>
                        </footer>
                    </article>
                </div>
                <el-pagination
                    v-if="!report_error && report_total > REPORT_SIZE"
                    class="pager" layout="prev, pager, next, total"
                    :current-page="report_page" :page-size="REPORT_SIZE" :total="report_total"
                    @current-change="turn_reports"
                />
            </el-tab-pane>

            <!-- ==================== 3. 内容管理 ==================== -->
            <el-tab-pane label="内容管理" name="content">
                <div class="bar">
                    <el-radio-group v-model="content_kind" size="small" @change="switch_content_kind">
                        <el-radio-button value="posts">动态</el-radio-button>
                        <el-radio-button value="reviews">点评</el-radio-button>
                        <el-radio-button value="checkins">打卡</el-radio-button>
                    </el-radio-group>
                    <el-input
                        v-model="content_kw" size="small" class="search"
                        :placeholder="content_kw_ph" clearable
                        @keyup.enter="load_content" @clear="load_content"
                    />
                    <el-select
                        v-if="content_kind === 'reviews'" v-model="content_status" size="small" class="status-sel"
                        @change="reset_content"
                    >
                        <el-option label="全部状态" value="" />
                        <el-option label="已发布" value="0" />
                        <el-option label="待审核" value="1" />
                        <el-option label="已下架" value="2" />
                    </el-select>
                    <div class="bar-ops">
                        <el-button size="small" :loading="busy.content" @click="load_content">刷新</el-button>
                    </div>
                </div>

                <el-table :data="content_rows" v-loading="busy.content" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="64" />
                    <el-table-column label="作者" width="120" show-overflow-tooltip>
                        <template #default="{ row }">{{ row.nickname || row.username || '—' }}</template>
                    </el-table-column>
                    <el-table-column v-if="content_kind === 'reviews'" label="对象" min-width="150" show-overflow-tooltip>
                        <template #default="{ row }">
                            <span class="chip">{{ subject_tag(row.subject_type).text }}</span>{{ row.subject_name || ('#' + row.subject_id) }}
                        </template>
                    </el-table-column>
                    <el-table-column v-if="content_kind === 'reviews'" label="评分" width="66">
                        <template #default="{ row }"><b class="score-inline">{{ fmt_score(row.overall_score) }}</b></template>
                    </el-table-column>
                    <el-table-column v-if="content_kind === 'checkins'" label="点位" min-width="160" show-overflow-tooltip>
                        <template #default="{ row }">{{ row.canteen_name || ('点位 #' + row.canteen_id) }}</template>
                    </el-table-column>
                    <el-table-column v-if="content_kind === 'checkins'" label="打卡日期" width="110">
                        <template #default="{ row }"><span class="mono">{{ fmt_date(row.check_in_date) }}</span></template>
                    </el-table-column>
                    <el-table-column :label="content_kind === 'posts' ? '正文' : (content_kind === 'reviews' ? '内容' : '备注')" min-width="240">
                        <template #default="{ row }">
                            <span class="text">{{ row.content || row.note || '（无文字）' }}</span>
                        </template>
                    </el-table-column>
                    <el-table-column v-if="content_kind === 'posts'" label="赞 / 评" width="88">
                        <template #default="{ row }">{{ row.like_count || 0 }} / {{ row.comment_count || 0 }}</template>
                    </el-table-column>
                    <el-table-column v-if="content_kind === 'reviews'" label="状态" width="86">
                        <template #default="{ row }">
                            <el-tag size="small" :type="review_tag(row.status).type" effect="plain">{{ review_tag(row.status).text }}</el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column v-if="content_kind !== 'reviews'" label="可见" width="70">
                        <template #default="{ row }">{{ vis_text(row.visibility) }}</template>
                    </el-table-column>
                    <el-table-column label="时间" width="140">
                        <template #default="{ row }"><span class="mono">{{ fmt_time(row.created_at) }}</span></template>
                    </el-table-column>
                    <el-table-column label="操作" width="72" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="danger" size="small" @click="remove_content(row)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>

                <div class="pager">
                    <el-pagination
                        layout="prev, pager, next" small background
                        :total="content_total" :page-size="CONTENT_SIZE"
                        :current-page="content_page" @current-change="turn_content"
                    />
                </div>
            </el-tab-pane>

            <!-- ==================== 4. 用户治理 ==================== -->
            <el-tab-pane label="用户治理" name="users">
                <div class="bar">
                    <el-input
                        v-model="user_kw" size="small" class="search"
                        placeholder="按用户名 / 昵称搜索（最多 50 条）" clearable
                        @keyup.enter="load_users" @clear="load_users"
                    />
                    <div class="bar-ops">
                        <el-button size="small" :loading="busy.users" @click="load_users">搜索</el-button>
                    </div>
                </div>

                <el-table :data="users" v-loading="busy.users" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="60" />
                    <el-table-column prop="username" label="用户名" min-width="120" show-overflow-tooltip />
                    <el-table-column prop="nickname" label="昵称" min-width="120" show-overflow-tooltip />
                    <el-table-column label="角色" width="82">
                        <template #default="{ row }">
                            <el-tag size="small" :type="Number(row.role) === 1 ? 'warning' : 'info'" effect="plain">
                                {{ Number(row.role) === 1 ? '管理员' : '普通用户' }}
                            </el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column label="状态" width="82">
                        <template #default="{ row }">
                            <el-tag size="small" :type="status_tag(row.status).type" effect="plain">{{ status_tag(row.status).text }}</el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column prop="review_count" label="评价" width="72" />
                    <el-table-column prop="post_count" label="动态" width="72" />
                    <el-table-column prop="checkin_count" label="打卡" width="72" />
                    <el-table-column label="注册时间" width="112">
                        <template #default="{ row }"><span class="mono">{{ fmt_date(row.created_at) }}</span></template>
                    </el-table-column>
                    <el-table-column label="操作" width="200" fixed="right">
                        <template #default="{ row }">
                            <el-button link size="small" @click="open_content(row)">内容</el-button>
                            <template v-if="Number(row.role) === 1">
                                <span class="muted">不可处置</span>
                            </template>
                            <template v-else>
                                <el-button link type="warning" size="small" @click="open_user(row, 1)">禁言</el-button>
                                <el-button link type="danger" size="small" @click="open_user(row, 2)">封禁</el-button>
                                <el-button
                                    v-if="Number(row.status) !== 0" link type="success" size="small"
                                    @click="open_user(row, 0)"
                                >恢复</el-button>
                            </template>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>

            <!-- ==================== 5. 敏感词库 ==================== -->
            <el-tab-pane label="敏感词库" name="words">
                <div class="bar">
                    <div class="add-word">
                        <el-input v-model="word_form.word" size="small" placeholder="新增词语" maxlength="32" class="word-input" />
                        <el-select v-model="word_form.level" size="small" class="word-level">
                            <el-option :value="1" label="1 · 替换（打码后展示）" />
                            <el-option :value="2" label="2 · 进人工审核" />
                            <el-option :value="3" label="3 · 直接拦截" />
                        </el-select>
                        <el-button size="small" type="primary" :loading="word_adding" @click="add_word">添加</el-button>
                    </div>
                    <div class="bar-ops">
                        <el-button size="small" :loading="busy.words" @click="load_words">刷新</el-button>
                    </div>
                </div>

                <p class="hint">
                    级别语义：<b>1 替换</b> = 命中后字词打码仍展示；<b>2 进人工</b> = 命中即转评价审核队列；<b>3 拦截</b> = 命中直接拒绝提交。
                </p>

                <el-table :data="words" v-loading="busy.words" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="66" />
                    <el-table-column prop="word" label="词语" min-width="180" />
                    <el-table-column label="级别" width="180">
                        <template #default="{ row }">
                            <el-tag size="small" :type="level_tag(row.level).type" effect="plain">{{ level_tag(row.level).text }}</el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column label="操作" width="80" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="danger" size="small" @click="remove_word(row)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>
        </el-tabs>

        <!-- ==================== 弹窗：评价处置 ==================== -->
        <el-dialog v-model="dlg_audit.show" :title="dlg_audit.title" width="440px">
            <p class="dlg-tip">{{ dlg_audit.tip }}</p>
            <el-input
                v-model="dlg_audit.reason" type="textarea" :autosize="{ minRows: 3, maxRows: 7 }"
                maxlength="200" show-word-limit placeholder="处置理由必填（会以站内通知发给作者）"
            />
            <template #footer>
                <el-button @click="dlg_audit.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_audit.submitting" @click="do_audit">确认处置</el-button>
            </template>
        </el-dialog>

        <!-- ==================== 弹窗：账户内容概览 ==================== -->
        <el-dialog v-model="content_dlg.show" :title="'账户内容 · ' + content_dlg.title" width="720px">
            <el-tabs v-model="content_dlg.tab">
                <el-tab-pane :label="`点评 ${content_dlg.reviews.length}`" name="reviews">
                    <el-table :data="content_dlg.reviews" size="small" max-height="360" empty-text="暂无点评">
                        <el-table-column prop="id" label="ID" width="60" />
                        <el-table-column label="对象" min-width="120" show-overflow-tooltip>
                            <template #default="{ row }">{{ row.subject_name || ('#' + row.subject_id) }}</template>
                        </el-table-column>
                        <el-table-column label="评分" width="60">
                            <template #default="{ row }">{{ Number(row.overall_score || 0).toFixed(1) }}</template>
                        </el-table-column>
                        <el-table-column prop="content" label="内容" min-width="220" show-overflow-tooltip />
                        <el-table-column label="时间" width="132">
                            <template #default="{ row }"><span class="mono">{{ fmt_time(row.created_at) }}</span></template>
                        </el-table-column>
                    </el-table>
                </el-tab-pane>
                <el-tab-pane :label="`动态 ${content_dlg.posts.length}`" name="posts">
                    <el-table :data="content_dlg.posts" size="small" max-height="360" empty-text="暂无动态">
                        <el-table-column prop="id" label="ID" width="60" />
                        <el-table-column prop="content" label="正文" min-width="300" show-overflow-tooltip />
                        <el-table-column label="赞/评" width="80">
                            <template #default="{ row }">{{ row.like_count || 0 }} / {{ row.comment_count || 0 }}</template>
                        </el-table-column>
                        <el-table-column label="时间" width="132">
                            <template #default="{ row }"><span class="mono">{{ fmt_time(row.created_at) }}</span></template>
                        </el-table-column>
                    </el-table>
                </el-tab-pane>
                <el-tab-pane :label="`打卡 ${content_dlg.checkins.length}`" name="checkins">
                    <el-table :data="content_dlg.checkins" size="small" max-height="360" empty-text="暂无打卡">
                        <el-table-column prop="id" label="ID" width="60" />
                        <el-table-column label="点位" min-width="150" show-overflow-tooltip>
                            <template #default="{ row }">{{ row.canteen_name || ('#' + row.canteen_id) }}</template>
                        </el-table-column>
                        <el-table-column label="日期" width="100">
                            <template #default="{ row }"><span class="mono">{{ fmt_date(row.check_in_date) }}</span></template>
                        </el-table-column>
                        <el-table-column prop="note" label="备注" min-width="180" show-overflow-tooltip />
                        <el-table-column label="时间" width="132">
                            <template #default="{ row }"><span class="mono">{{ fmt_time(row.created_at) }}</span></template>
                        </el-table-column>
                    </el-table>
                </el-tab-pane>
            </el-tabs>
            <p class="dlg-hint">删除请在「内容管理」标签下按 ID 或关键词检索处理。</p>
        </el-dialog>

        <!-- ==================== 弹窗：举报处置 ==================== -->
        <el-dialog v-model="dlg_report.show" :title="dlg_report.action === 'resolved' ? '举报成立' : '驳回举报'" width="460px">
            <el-form label-width="94px">
                <el-form-item label="处理说明">
                    <el-input v-model="dlg_report.reason" type="textarea" :autosize="{ minRows: 3, maxRows: 7 }" maxlength="200" show-word-limit placeholder="会通知举报人与被举报作者" />
                </el-form-item>
                <el-form-item v-if="dlg_report.can_fold" label="连带下架">
                    <el-switch v-model="dlg_report.foldReview" />
                    <span class="dlg-hint">成立时同时把被举报评价下架并重算聚合</span>
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_report.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_report.submitting" @click="do_report">确认</el-button>
            </template>
        </el-dialog>

        <!-- ==================== 弹窗：用户处置 ==================== -->
        <el-dialog v-model="dlg_user.show" :title="dlg_user.title" width="440px">
            <el-form label-width="82px">
                <el-form-item v-if="dlg_user.status === 1" label="禁言天数">
                    <el-input v-model="dlg_user.days" placeholder="如 3" />
                </el-form-item>
                <el-form-item label="理由">
                    <el-input v-model="dlg_user.reason" type="textarea" :autosize="{ minRows: 3, maxRows: 7 }" maxlength="200" show-word-limit placeholder="会以站内通知发给该用户" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_user.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_user.submitting" @click="do_user">确认</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * 内容治理（/admin/moderation）—— 合并原 audit / community / governance 三页
 *
 * 为什么合并：三个页面处理的是同一条流水线「看到一条内容 → 决定处置 → 通知作者」，
 * 管理员处理一条举报要在「举报处理」看理由、再到「点评管理」按 ID 找原文，跨两页对照。
 *
 * 五个标签：
 *   待审评价  GET /admin/audit/pending?page=        POST /admin/audit/:id {action,reason}
 *   举报处理  GET /admin/reports?status=            POST /admin/reports/:id/handle
 *   内容管理  GET /admin/community/posts | /admin/reviews | /admin/checkins
 *             DELETE 对应资源
 *   用户治理  GET /admin/users?q=                   POST /admin/users/:id/status
 *             GET /admin/users/:id/content（内容概览弹窗）
 *   敏感词库  GET /admin/words                      POST/DELETE /admin/words
 *
 * 旧地址 /admin/audit、/admin/community、/admin/governance 在路由里 redirect 到本页并带标签。
 */
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_admin } from '../../api/admin';
import { img_url, fmt_score } from '../../utils/format';

/* ---------------- 常量 ---------------- */

/** 维度键 → 中文（未知键原样展示，兼容后续开放维度） */
const DIM_LABEL = {
    taste: '口味', portion: '份量', price: '价格实惠',
    queue: '排队时间', env: '环境', delivery: '配送速度', package: '包装',
};

const AUDIT_ACTIONS = {
    pass: { title: '通过审核', tip: '通过后该评价对外展示并计入评分聚合。', btn: '通过' },
    fold: { title: '下架评价', tip: '下架后该评价不对外展示，且不计入评分聚合。', btn: '下架' },
    ban: { title: '屏蔽评价', tip: '屏蔽为最严处置，评价对外不可见并保留处置痕迹。', btn: '屏蔽' },
};

const CONTENT_SIZE = 20;
const CONTENT_KIND_TEXT = { posts: '动态', reviews: '点评', checkins: '打卡' };
const CONTENT_KW_PH = {
    posts: '按正文 / 作者搜索',
    reviews: '按内容 / 作者搜索',
    checkins: '按点位 / 用户 / 备注搜索',
};

/* ---------------- 状态 ---------------- */

const tab = ref('audit');
const busy = reactive({ audit: false, reports: false, content: false, users: false, words: false });

/* 待审评价 */
const audit_list = ref([]);
const audit_total = ref(0);
const audit_page = ref(1);
const audit_size = ref(20);

/* 举报 */
const reports = ref([]);
const audit_error = ref(false);
const report_error = ref(false);
const report_status = ref('open');
const report_page = ref(1);
const report_total = ref(0);
const REPORT_SIZE = 20;
let report_request = 0;
const open_reports = ref(0);

/* 内容管理（动态 / 点评 / 打卡共用一个表格） */
const content_kind = ref('posts');
const content_rows = ref([]);
const content_kw = ref('');
const content_status = ref('');
const content_page = ref(1);
const content_total = ref(0);

/* 用户 */
const users = ref([]);
const user_kw = ref('');

/* 敏感词 */
const words = ref([]);
const word_form = reactive({ word: '', level: 2 });
const word_adding = ref(false);

/* 弹窗 */
const dlg_audit = reactive({ show: false, id: 0, action: 'pass', title: '', tip: '', reason: '', submitting: false });
const content_dlg = reactive({ show: false, title: '', tab: 'reviews', reviews: [], posts: [], checkins: [] });
const dlg_report = reactive({ show: false, id: 0, action: 'resolved', reason: '', foldReview: false, can_fold: false, submitting: false });
const dlg_user = reactive({ show: false, id: 0, status: 0, days: '3', reason: '', title: '', submitting: false });

/* ---------------- 格式化 ---------------- */

/**
 * 提交对象类型标签
 * @param {number|string} t 0 菜品 1 档口 其他 点位
 */
function subject_tag(t) {
    const n = Number(t);
    if (n === 0) return { text: '菜品', type: 'success' };
    if (n === 1) return { text: '档口', type: 'warning' };
    return { text: '点位', type: 'info' };
}

/**
 * 举报对象类型文案（举报口径与评价不同：0 评价 1 档口 2 点位）
 * @param {number|string} t
 */
function subject_text(t) {
    const n = Number(t);
    if (n === 0) return '评价';
    if (n === 1) return '档口';
    if (n === 2) return '点位';
    return `类型 ${t}`;
}

/**
 * 评价状态标签
 * @param {number|string} s 0 已发布 1 待审核 2 已下架
 */
function review_tag(s) {
    const n = Number(s);
    if (n === 1) return { text: '待审核', type: 'warning' };
    if (n === 2) return { text: '已下架', type: 'info' };
    return { text: '已发布', type: 'success' };
}

/**
 * 用户状态标签
 * @param {number|string} s 0 正常 1 禁言 2 封禁
 */
function status_tag(s) {
    const n = Number(s);
    if (n === 1) return { text: '禁言中', type: 'warning' };
    if (n === 2) return { text: '已封禁', type: 'danger' };
    return { text: '正常', type: 'success' };
}

/**
 * 敏感词级别标签
 * @param {number|string} l 1 替换 2 进人工 3 拦截
 */
function level_tag(l) {
    const n = Number(l);
    if (n === 3) return { text: '3 · 直接拦截', type: 'danger' };
    if (n === 2) return { text: '2 · 进人工审核', type: 'warning' };
    return { text: '1 · 替换打码', type: 'info' };
}

/**
 * 可见性文案
 * @param {number|string} v 0 公开 1 仅关注 2 仅自己
 */
function vis_text(v) {
    const n = Number(v);
    if (n === 1) return '仅关注';
    if (n === 2) return '仅自己';
    return '公开';
}

/**
 * 时间截到分钟（后端返回 ISO 串，直接切片避免时区二次转换）
 * @param {string} v
 */
function fmt_time(v) {
    if (!v) return '';
    return String(v).replace('T', ' ').replace('Z', '').slice(0, 16);
}

/**
 * 日期截到天
 * @param {string} v
 */
function fmt_date(v) {
    if (!v) return '—';
    return String(v).replace('T', ' ').slice(0, 10);
}

/** dimension_scores 为 JSON 列，驱动可能返回字符串，统一解析为对象 */
function dims_of(r) {
    let d = r.dimension_scores;
    if (typeof d === 'string') {
        try { d = JSON.parse(d); } catch { d = {}; }
    }
    return d && typeof d === 'object' ? d : {};
}

/** tags：JSON 列或逗号串 */
function tags_of(r) {
    let t = r.tags;
    if (typeof t === 'string') {
        try {
            const arr = JSON.parse(t);
            t = Array.isArray(arr) ? arr : String(t).split(',');
        } catch { t = String(t).split(','); }
    }
    if (!Array.isArray(t)) return [];
    return t.map((x) => String(x).trim()).filter(Boolean);
}

/** images：GROUP_CONCAT(object_key) 逗号串 */
function images_of(r) {
    if (!r.images) return [];
    return String(r.images).split(',').map((k) => k.trim()).filter(Boolean).map(img_url);
}

/* ---------------- 加载 ---------------- */

/** 待审评价 */
async function load_audit() {
    busy.audit = true;
    audit_error.value = false;
    try {
        const d = await api_admin.audit_list(audit_page.value);
        audit_list.value = d.list || [];
        audit_total.value = Number(d.total) || 0;
        audit_size.value = Number(d.pageSize) || 20;
        // 末页被清空时回退一页
        if (!audit_list.value.length && audit_page.value > 1) {
            audit_page.value = Math.max(1, Math.min(audit_page.value - 1, Math.ceil(audit_total.value / audit_size.value)));
            await load_audit();
        }
    } catch { audit_error.value = true; } finally { busy.audit = false; }
}

/** 举报：顺带刷新「待处理」角标 */
async function load_reports() {
    const request = ++report_request;
    const status = report_status.value;
    busy.reports = true;
    report_error.value = false;
    reports.value = [];
    try {
        const { list, total } = await api_admin.reports(status, report_page.value, REPORT_SIZE);
        if (request !== report_request) return;
        report_total.value = total;
        if (!list.length && report_page.value > 1) {
            const last_page = Math.ceil(total / REPORT_SIZE);
            return await turn_reports(Math.max(1, Math.min(report_page.value - 1, last_page)));
        }
        reports.value = list;
        if (status === 'open') open_reports.value = total;
        else {
            const open = await api_admin.reports('open', 1, 1);
            if (request === report_request) open_reports.value = open.total;
        }
    } catch {
        if (request === report_request) report_error.value = true;
    } finally {
        if (request === report_request) busy.reports = false;
    }
}

/** 内容管理：按当前类型调对应接口 */
async function load_content() {
    busy.content = true;
    const params = { q: content_kw.value.trim(), page: content_page.value, size: CONTENT_SIZE };
    try {
        let res;
        if (content_kind.value === 'posts') res = await api_admin.community_posts(params);
        else if (content_kind.value === 'reviews') res = await api_admin.reviews({ ...params, status: content_status.value });
        else res = await api_admin.checkins(params);
        content_rows.value = res.list || [];
        content_total.value = Number(res.total) || 0;
    } catch (e) { /* 已提示 */ } finally { busy.content = false; }
}

/** 用户列表 */
async function load_users() {
    busy.users = true;
    try { users.value = (await api_admin.users(user_kw.value || '')) || []; } catch (e) { /* 已提示 */ } finally { busy.users = false; }
}

/** 敏感词库 */
async function load_words() {
    busy.words = true;
    try { words.value = (await api_admin.words()) || []; } catch (e) { /* 已提示 */ } finally { busy.words = false; }
}

/** 刷新当前标签（顶部「刷新当前页签」按需拉，避免一次打五个接口） */
async function reload_all() {
    if (tab.value === 'audit') await load_audit();
    else if (tab.value === 'reports') await load_reports();
    else if (tab.value === 'content') await load_content();
    else if (tab.value === 'users') await load_users();
    else await load_words();
}

/**
 * 标签切换：首次进入才拉，避免每次切换都请求
 * @param {string} name 标签名
 */
function on_tab(name) {
    if (route.query.tab !== name) router.replace({ query: { ...route.query, tab: name } });
    load_tab(name);
}

function load_tab(name) {
    if (busy[name]) return;
    if (name === 'audit' && !audit_list.value.length) load_audit();
    if (name === 'reports' && !reports.value.length) load_reports();
    if (name === 'content' && !content_rows.value.length) load_content();
    if (name === 'users' && !users.value.length) load_users();
    if (name === 'words' && !words.value.length) load_words();
}

/* ---------------- 分页 ---------------- */

function turn_audit(p) { audit_page.value = p; load_audit(); }
function turn_reports(page) {
    report_page.value = page;
    return load_reports();
}
function turn_content(p) { content_page.value = p; load_content(); }
function reset_content() { content_page.value = 1; load_content(); }

/** 切换内容类型：清空关键词与分页后重查 */
function switch_content_kind() {
    content_kw.value = '';
    content_status.value = '';
    content_page.value = 1;
    content_rows.value = [];
    load_content();
}

/* ---------------- 评价处置 ---------------- */

/**
 * 打开处置弹窗
 * @param {Object} r 评价行
 * @param {'pass'|'fold'|'ban'} action 动作
 */
function open_audit(r, action) {
    const cfg = AUDIT_ACTIONS[action];
    dlg_audit.show = true;
    dlg_audit.id = r.id;
    dlg_audit.action = action;
    dlg_audit.title = `${cfg.title} · ${r.subject_name || ('#' + r.subject_id)}`;
    dlg_audit.tip = cfg.tip;
    dlg_audit.reason = '';
}

/** 提交评价处置（理由必填，会通知作者） */
async function do_audit() {
    const reason = dlg_audit.reason.trim();
    if (!reason) { ElMessage.warning('处置理由必填'); return; }
    dlg_audit.submitting = true;
    try {
        await api_admin.audit_handle(dlg_audit.id, { action: dlg_audit.action, reason });
        ElMessage.success(`已${AUDIT_ACTIONS[dlg_audit.action].btn}`);
        dlg_audit.show = false;
        await load_audit();
    } catch (e) { /* 已提示 */ } finally { dlg_audit.submitting = false; }
}

/* ---------------- 内容删除 ---------------- */

/**
 * 删除当前类型的一条内容（二次确认；点评为硬删并重算聚合）
 * @param {Object} row 行数据
 */
async function remove_content(row) {
    const kind_text = CONTENT_KIND_TEXT[content_kind.value];
    try {
        await ElMessageBox.confirm(`确认删除这条${kind_text}（ID ${row.id}）？删除后前台立即不可见。`, '删除确认', { type: 'warning' });
    } catch (e) { return; }
    try {
        if (content_kind.value === 'posts') await api_admin.delete_community_post(row.id);
        else if (content_kind.value === 'reviews') await api_admin.delete_review(row.id);
        else await api_admin.delete_checkin(row.id);
        ElMessage.success('已删除');
        await load_content();
    } catch (e) { /* 已提示 */ }
}

/* ---------------- 举报处置 ---------------- */

/**
 * 打开举报处置弹窗
 * @param {Object} row 举报行
 * @param {'resolved'|'rejected'} action 动作
 */
function open_report(row, action) {
    dlg_report.id = row.id;
    dlg_report.action = action;
    dlg_report.reason = '';
    dlg_report.foldReview = false;
    // 仅「对象是评价 + 成立」时才允许连带下架（后端同口径：subject_type === 0）
    dlg_report.can_fold = action === 'resolved' && Number(row.subject_type) === 0;
    dlg_report.show = true;
}

/** 提交举报处置 */
async function do_report() {
    dlg_report.submitting = true;
    try {
        await api_admin.handle_report(dlg_report.id, {
            action: dlg_report.action,
            reason: dlg_report.reason.trim(),
            foldReview: dlg_report.action === 'resolved' ? !!dlg_report.foldReview : false,
        });
        ElMessage.success('举报已处理');
        dlg_report.show = false;
        await load_reports();
    } catch (e) { /* 已提示 */ } finally { dlg_report.submitting = false; }
}

/* ---------------- 用户治理 ---------------- */

/**
 * 打开账户内容概览（点评 / 动态 / 打卡各最近 20 条）
 * @param {Object} row 用户行
 */
async function open_content(row) {
    content_dlg.show = true;
    content_dlg.title = row.nickname || row.username || `用户 ${row.id}`;
    content_dlg.tab = 'reviews';
    content_dlg.reviews = [];
    content_dlg.posts = [];
    content_dlg.checkins = [];
    try {
        const d = await api_admin.user_content(row.id);
        content_dlg.reviews = d.reviews || [];
        content_dlg.posts = d.posts || [];
        content_dlg.checkins = d.checkins || [];
    } catch (e) { /* 已提示 */ }
}

/**
 * 打开用户处置弹窗
 * @param {Object} row 用户行
 * @param {0|1|2} status 目标状态
 */
function open_user(row, status) {
    dlg_user.id = row.id;
    dlg_user.status = status;
    dlg_user.days = '3';
    dlg_user.reason = '';
    dlg_user.title = {
        0: `恢复账号 · ${row.nickname || row.username}`,
        1: `禁言账号 · ${row.nickname || row.username}`,
        2: `封禁账号 · ${row.nickname || row.username}`,
    }[status];
    dlg_user.show = true;
}

/** 提交用户状态变更 */
async function do_user() {
    if (dlg_user.status === 1 && !(Number(dlg_user.days) > 0)) {
        ElMessage.warning('禁言天数需为正整数');
        return;
    }
    dlg_user.submitting = true;
    try {
        await api_admin.set_user_status(dlg_user.id, {
            status: dlg_user.status,
            days: dlg_user.status === 1 ? Number(dlg_user.days) : 0,
            reason: dlg_user.reason.trim(),
        });
        ElMessage.success('账号状态已更新');
        dlg_user.show = false;
        await load_users();
    } catch (e) { /* 已提示 */ } finally { dlg_user.submitting = false; }
}

/* ---------------- 敏感词 ---------------- */

/** 新增敏感词（后端热更新 DFA，无需重启） */
async function add_word() {
    const w = word_form.word.trim();
    if (!w) { ElMessage.warning('请填写词语'); return; }
    word_adding.value = true;
    try {
        await api_admin.add_word({ word: w, level: word_form.level });
        ElMessage.success('已添加，词库已热更新');
        word_form.word = '';
        await load_words();
    } catch (e) { /* 已提示 */ } finally { word_adding.value = false; }
}

/**
 * 删除敏感词
 * @param {Object} row 词条
 */
async function remove_word(row) {
    try {
        await ElMessageBox.confirm(`确认从词库删除「${row.word}」？`, '删除确认', { type: 'warning' });
    } catch (e) { return; }
    try {
        await api_admin.delete_word(row.id);
        ElMessage.success('已删除');
        await load_words();
    } catch (e) { /* 已提示 */ }
}

/* ---------------- 生命周期 ---------------- */

const content_kw_ph = computed(() => CONTENT_KW_PH[content_kind.value]);

/* 旧地址带 ?tab= 跳进来时，落到对应标签（/admin/audit → audit，/admin/governance → reports） */
const route = useRoute();
const router = useRouter();
const TABS = ['audit', 'reports', 'content', 'users', 'words'];

onMounted(async () => {
    const q = String(route.query.tab || '');
    if (TABS.includes(q)) tab.value = q;
    // 顶部角标要的是「待审数」和「待处理举报数」，与当前标签无关，先拉这两个；
    // 再从 URL 直接进某个标签时，el-tabs 不会触发 tab-change，这里补一次首屏加载。
    const jobs = [load_audit(), load_reports()];
    if (tab.value === 'content') jobs.push(load_content());
    if (tab.value === 'users') jobs.push(load_users());
    if (tab.value === 'words') jobs.push(load_words());
    await Promise.all(jobs);
});

// 同页内再次带 tab 跳转（例如从别处点 /admin/moderation?tab=reports）也要跟随
watch(() => route.query.tab, (query) => {
    if (route.path !== '/admin/moderation') return;
    const name = TABS.includes(query) ? query : 'audit';
    if (name === tab.value) return;
    tab.value = name;
    load_tab(name);
});
</script>

<style scoped>
.mod { width: 100%; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-4); margin-bottom: var(--sp-4); flex-wrap: wrap; }
.page-head h2 { margin: 0; font-size: var(--text-lg); font-weight: 800; color: var(--ink); }
.page-sub { margin: var(--sp-2) 0 0; font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }
.page-sub b { color: var(--brand-dark); font-size: var(--text-sm); }
.head-ops { display: flex; gap: var(--sp-2); }
.tabs :deep(.el-tabs__header) { margin-bottom: var(--sp-3); }

.empty { text-align: center; padding: var(--sp-7) 0; font-size: var(--text-sm); color: var(--ink-2); }
.muted { font-size: var(--text-xs); color: var(--ink-2); }
.mono { font-size: var(--text-xs); color: var(--ink-2); font-variant-numeric: tabular-nums; }
.hint { margin: 0 0 var(--sp-3); font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }
.hint b { color: var(--ink); }
.dlg-hint { margin-left: var(--sp-3); font-size: var(--text-xs); color: var(--ink-2); }
.dlg-tip { margin: 0 0 var(--sp-3); font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }

/* 工具条：类型切换与搜索同一行，窄屏才折行 */
.bar { display: flex; align-items: center; gap: var(--sp-3); margin-bottom: var(--sp-3); flex-wrap: wrap; }
.bar-ops { display: flex; gap: var(--sp-2); margin-left: auto; }
.search { width: 240px; }
.status-sel { width: 120px; }

/* 卡片列表（评价审核 / 举报共用） */
.cards { display: flex; flex-direction: column; gap: var(--sp-3); }
.card { background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius); padding: var(--sp-3) var(--sp-4); }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
.ch-left { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; flex-wrap: wrap; }
.ch-left b { font-size: var(--text-sm); color: var(--ink); }
.card-foot { display: flex; gap: var(--sp-2); margin-top: var(--sp-3); padding-top: var(--sp-3); border-top: 1px dashed var(--line); flex-wrap: wrap; align-items: center; }
.actions { display: flex; gap: var(--sp-2); margin-left: auto; }

/* 评价卡专属 */
.score { flex: none; display: flex; align-items: baseline; gap: var(--sp-hair); }
.score b { font-size: var(--text-xl); font-weight: 800; color: var(--brand-dark); }
.score span { font-size: var(--text-xs); color: var(--ink-2); }
.score-inline { color: var(--brand-dark); font-weight: 700; }
.dims { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin: var(--sp-3) 0 0; }
.kv {
    font-size: var(--text-xs); color: var(--ink-2);
    background: #FDF8EA; border: 1px solid var(--line);
    border-radius: var(--radius-4); padding: var(--sp-hair) var(--sp-2);
}
.kv b { color: var(--ink); font-weight: 700; }
.kv-row { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-3); }
.content { margin: var(--sp-3) 0 0; font-size: var(--text-sm); line-height: var(--leading-sm); color: var(--ink); white-space: pre-wrap; word-break: break-word; }
.tags { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-3); }
.imgs { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-3); }
.thumb { width: 84px; height: 84px; border-radius: var(--radius-sm); border: 1px solid var(--line); cursor: zoom-in; }
.quote {
    margin: var(--sp-3) 0 0; padding: var(--sp-3);
    background: #FDF8EA; border-left: 3px solid var(--brand-light);
    border-radius: 0 var(--radius-4) var(--radius-4) 0;
    font-size: var(--text-xs); line-height: var(--leading-xs); color: var(--ink-3);
    white-space: pre-wrap; word-break: break-word;
}

/* 表格 */
.text { font-size: var(--text-xs); color: var(--ink); }
.chip {
    display: inline-block; margin-right: var(--sp-1);
    font-size: var(--text-xs); color: var(--ink-2);
    background: #FDF8EA; border-radius: var(--radius-4); padding: 0 var(--sp-1);
}
.pager { display: flex; justify-content: center; margin-top: var(--sp-4); }

/* 敏感词新增栏 */
.add-word { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
.word-input { width: 180px; }
.word-level { width: 176px; }

@media (max-width: 640px) {
    .thumb { width: 70px; height: 70px; }
    .search, .status-sel, .add-word, .word-input, .word-level { width: 100%; }
    .bar-ops { width: 100%; margin-left: 0; }
    .actions { width: 100%; }
    .actions :deep(.el-button) { flex: 1; }
}
</style>
