<template>
    <div class="content">
        <div class="page-head">
            <div>
                <h2>内容维护</h2>
                <p class="page-sub">点位 / 档口 / 菜品 / 公告 / 点位提交审核（后台直改，改动即时生效）</p>
            </div>
        </div>

        <el-tabs v-model="tab" class="tabs" @tab-change="select_tab">
            <!-- ============ 点位 ============ -->
            <el-tab-pane label="点位" name="canteens">
                <div class="bar">
                    <span class="count">共 {{ canteens.length }} 个点位</span>
                    <div class="bar-ops">
                        <el-button size="small" @click="load_canteens" :loading="busy.canteens">刷新</el-button>
                        <el-button size="small" type="primary" @click="open_canteen()">新增点位</el-button>
                    </div>
                </div>
                <el-table :data="canteens" v-loading="busy.canteens" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="56" />
                    <el-table-column prop="name" label="名称" min-width="150" show-overflow-tooltip />
                    <el-table-column prop="campus" label="校区" width="100" />
                    <el-table-column prop="location" label="位置" min-width="150" show-overflow-tooltip />
                    <el-table-column label="类型" width="90">
                        <template #default="{ row }">{{ CANTEEN_TYPE[row.type] || row.type }}</template>
                    </el-table-column>
                    <el-table-column label="人均" width="76">
                        <template #default="{ row }">{{ row.avg_price == null ? '—' : '¥' + row.avg_price }}</template>
                    </el-table-column>
                    <el-table-column label="坐标" width="150">
                        <template #default="{ row }">
                            <span v-if="row.lat && row.lng" class="mono">{{ Number(row.lat).toFixed(4) }}, {{ Number(row.lng).toFixed(4) }}</span>
                            <span v-else class="muted">未标定</span>
                        </template>
                    </el-table-column>
                    <el-table-column label="上架" width="72">
                        <template #default="{ row }">
                            <el-switch
                                :model-value="Number(row.enabled) === 1"
                                size="small"
                                @change="(v) => toggle_canteen(row, v)"
                            />
                        </template>
                    </el-table-column>
                    <el-table-column label="操作" width="72" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="primary" size="small" @click="open_canteen(row)">编辑</el-button>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>

            <!-- ============ 档口 ============ -->
            <el-tab-pane label="档口" name="stations">
                <div class="bar">
                    <span class="count">共 {{ stations.length }} 个档口</span>
                    <div class="bar-ops">
                        <el-button size="small" @click="load_stations" :loading="busy.stations">刷新</el-button>
                        <el-button size="small" type="primary" @click="open_station()">新增档口</el-button>
                    </div>
                </div>
                <el-table :data="stations" v-loading="busy.stations" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="56" />
                    <el-table-column prop="name" label="档口名" min-width="140" show-overflow-tooltip />
                    <el-table-column prop="canteen_name" label="所属点位" min-width="120" show-overflow-tooltip />
                    <el-table-column prop="category" label="分类" width="100" />
                    <el-table-column prop="manager_name" label="负责人" width="100">
                        <template #default="{ row }">{{ row.manager_name || '—' }}</template>
                    </el-table-column>
                    <el-table-column label="状态" width="112">
                        <template #default="{ row }">
                            <el-select
                                :model-value="Number(row.status)"
                                size="small"
                                @change="(v) => set_station_status(row, v)"
                            >
                                <el-option :value="0" label="营业" />
                                <el-option :value="1" label="休摊" />
                                <el-option :value="2" label="下架" />
                            </el-select>
                        </template>
                    </el-table-column>
                    <el-table-column label="操作" width="132" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="primary" size="small" @click="open_station(row)">编辑</el-button>
                            <el-button link size="small" @click="open_manager(row)">负责人</el-button>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>

            <!-- ============ 菜品 ============ -->
            <el-tab-pane label="菜品" name="dishes">
                <div class="bar">
                    <el-input
                        v-model="dish_kw"
                        size="small"
                        placeholder="按菜名搜索（最多 200 条）"
                        clearable
                        class="search"
                        @keyup.enter="load_dishes"
                        @clear="load_dishes"
                    />
                    <div class="bar-ops">
                        <el-button size="small" @click="load_dishes" :loading="busy.dishes">搜索</el-button>
                        <el-button size="small" type="primary" @click="open_dish()">新增菜品</el-button>
                    </div>
                </div>
                <el-table :data="dishes" v-loading="busy.dishes" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="56" />
                    <el-table-column prop="name" label="菜名" min-width="140" show-overflow-tooltip />
                    <el-table-column prop="station_name" label="所属档口" min-width="120" show-overflow-tooltip />
                    <el-table-column label="价格" width="80">
                        <template #default="{ row }">¥{{ Number(row.price || 0).toFixed(1) }}</template>
                    </el-table-column>
                    <el-table-column prop="taste_tags" label="口味标签" min-width="120" show-overflow-tooltip />
                    <el-table-column label="推荐" width="66">
                        <template #default="{ row }">
                            <el-tag v-if="Number(row.is_recommended) === 1" size="small" type="warning" effect="plain">推荐</el-tag>
                            <span v-else class="muted">—</span>
                        </template>
                    </el-table-column>
                    <el-table-column label="状态" width="76">
                        <template #default="{ row }">
                            <el-tag size="small" :type="Number(row.status) === 0 ? 'success' : 'info'" effect="plain">
                                {{ Number(row.status) === 0 ? '在售' : '下架' }}
                            </el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column label="操作" width="128" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="primary" size="small" @click="open_dish(row)">编辑</el-button>
                            <el-button
                                link
                                :type="Number(row.status) === 0 ? 'warning' : 'success'"
                                size="small"
                                @click="toggle_dish(row)"
                            >{{ Number(row.status) === 0 ? '下架' : '上架' }}</el-button>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>

            <!-- ============ 公告 ============ -->
            <el-tab-pane label="公告" name="posts">
                <div class="bar">
                    <span class="count">最近 200 条</span>
                    <div class="bar-ops">
                        <el-button size="small" @click="load_posts" :loading="busy.posts">刷新</el-button>
                        <el-button size="small" type="primary" @click="open_post">发布公告</el-button>
                    </div>
                </div>
                <el-table :data="posts" v-loading="busy.posts" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="56" />
                    <el-table-column prop="station_name" label="档口" min-width="120" show-overflow-tooltip />
                    <el-table-column label="类型" width="90">
                        <template #default="{ row }">{{ POST_TYPE[row.type] || row.type }}</template>
                    </el-table-column>
                    <el-table-column prop="content" label="内容" min-width="220" show-overflow-tooltip />
                    <el-table-column label="有效期" width="180">
                        <template #default="{ row }">
                            <span class="mono">{{ fmt_date(row.starts_at) }} → {{ fmt_date(row.ends_at) }}</span>
                        </template>
                    </el-table-column>
                    <el-table-column prop="author_name" label="发布人" width="92" />
                    <el-table-column label="操作" width="72" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="danger" size="small" @click="remove_post(row)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>

            <!-- ============ 点位提交审核 ============ -->
            <el-tab-pane label="点位提交" name="submits">
                <div class="bar">
                    <el-radio-group v-model="submit_status" size="small" @change="turn_submits(1)">
                        <el-radio-button :value="0">待审</el-radio-button>
                        <el-radio-button :value="1">已通过</el-radio-button>
                        <el-radio-button :value="2">已驳回</el-radio-button>
                    </el-radio-group>
                    <div class="bar-ops">
                        <el-button size="small" @click="load_submits" :loading="busy.submits">刷新</el-button>
                    </div>
                </div>

                <p v-if="submit_error && !busy.submits" class="empty" role="alert">
                    点位提交加载失败。<el-button link type="primary" @click="load_submits">重试</el-button>
                </p>
                <p v-else-if="!busy.submits && !submits.length" class="empty">该状态下没有提交记录</p>

                <div class="submits" v-loading="busy.submits">
                    <article v-for="s in submits" :key="s.id" class="submit">
                        <header class="submit-head">
                            <div class="sh-left">
                                <el-tag size="small" effect="plain" type="info">{{ SUBMIT_TYPE[s.submit_type] || '未知' }}</el-tag>
                                <b>{{ payload_of(s).name || ('#' + s.id) }}</b>
                                <span class="muted">提交人 {{ s.submitter_name }}</span>
                            </div>
                            <span class="muted">{{ fmt_time(s.created_at) }}</span>
                        </header>

                        <div class="submit-body">
                            <span v-if="s.target_name" class="kv">挂靠：<b>{{ s.target_name }}</b></span>
                            <span v-for="it in payload_rest(s)" :key="it.k" class="kv">{{ it.label }}：<b>{{ it.v }}</b></span>
                        </div>

                        <p v-if="s.audit_comment" class="submit-comment">审核意见：{{ s.audit_comment }}</p>

                        <footer v-if="Number(s.audit_status) === 0" class="submit-foot">
                            <el-button size="small" type="success" plain @click="open_submit(s, 'approve')">通过</el-button>
                            <el-button size="small" type="danger" plain @click="open_submit(s, 'reject')">驳回</el-button>
                        </footer>
                    </article>
                </div>
                <el-pagination
                    v-if="!submit_error && submit_total > SUBMIT_SIZE"
                    class="pager" layout="prev, pager, next, total"
                    :current-page="submit_page" :page-size="SUBMIT_SIZE" :total="submit_total"
                    @current-change="turn_submits"
                />
            </el-tab-pane>

            <!-- ============ 排序维度（点位列表排序关键词） ============ -->
            <el-tab-pane label="排序维度" name="dimensions">
                <div class="bar">
                    <span class="count">共 {{ dimensions.length }} 个排序关键词</span>
                    <div class="bar-ops">
                        <el-button size="small" @click="load_dimensions" :loading="busy.dimensions">刷新</el-button>
                        <el-button size="small" type="primary" @click="open_dimension()">新增维度</el-button>
                    </div>
                </div>
                <p class="dlg-tip">点位列表「排序」条由此维护：新增后前台自动出现，按排序号升序展示。key 用于数据聚合，创建后不可修改。</p>
                <el-table :data="dimensions" v-loading="busy.dimensions" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="56" />
                    <el-table-column prop="key" label="key" width="120" />
                    <el-table-column prop="name" label="名称" min-width="110" />
                    <el-table-column label="适用点位类型" min-width="200">
                        <template #default="{ row }">
                            <el-tag v-for="t in row.applicableTypes" :key="t" size="small" effect="plain" class="dim-tag">{{ DIM_TYPE[t] || t }}</el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column prop="weight" label="权重" width="70" />
                    <el-table-column prop="sort" label="排序号" width="80" />
                    <el-table-column label="操作" width="120" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="primary" size="small" @click="open_dimension(row)">编辑</el-button>
                            <el-button link type="danger" size="small" @click="remove_dimension(row)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>

            <!-- ============ 筛选配置（分组 + 关键词） ============ -->
            <el-tab-pane label="筛选配置" name="filter-options">
                <div class="bar">
                    <span class="count">筛选分组 {{ filter_groups.length }} 个 · 关键词 {{ filter_options.length }} 个 · 常驻档位 {{ filter_presets.length }} 个</span>
                    <div class="bar-ops">
                        <el-button size="small" @click="load_filter_options" :loading="busy.filter_options">刷新</el-button>
                        <el-button size="small" @click="open_filter_group()">新增分组</el-button>
                        <el-button size="small" @click="open_filter_preset()">新增档位</el-button>
                        <el-button size="small" type="primary" @click="open_filter_option()">新增关键词</el-button>
                    </div>
                </div>
                <p class="dlg-tip">分组名称、排序号与启用状态决定前台筛选面板左侧分类的顺序与显隐；关键词按所属分组、排序号升序展示。改动保存后前台刷新即可生效。</p>
                <el-table :data="filter_groups" v-loading="busy.filter_groups" size="small" stripe>
                    <el-table-column prop="groupKey" label="分组标识" width="110" />
                    <el-table-column prop="label" label="分组名称" min-width="100" />
                    <el-table-column prop="sort" label="排序号" width="80" />
                    <el-table-column label="状态" width="90">
                        <template #default="{ row }">
                            <el-tag size="small" :type="row.enabled ? 'success' : 'info'" effect="plain">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column label="操作" width="120" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="primary" size="small" @click="open_filter_group(row)">编辑</el-button>
                            <el-button link type="danger" size="small" @click="remove_filter_group(row)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>

                <div class="sub-title">分组关键词</div>
                <el-table :data="filter_options" v-loading="busy.filter_options" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="56" />
                    <el-table-column prop="groupName" label="分组" width="90" />
                    <el-table-column prop="name" label="关键词" min-width="120" />
                    <el-table-column prop="sort" label="排序号" width="80" />
                    <el-table-column label="状态" width="90">
                        <template #default="{ row }">
                            <el-tag size="small" :type="row.enabled ? 'success' : 'info'" effect="plain">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column label="操作" width="120" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="primary" size="small" @click="open_filter_option(row)">编辑</el-button>
                            <el-button link type="danger" size="small" @click="remove_filter_option(row)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>

                <div class="sub-title">人均 / 评分常驻档位</div>
                <p class="dlg-tip">这里配置前台筛选面板可直接点选的常用档位；用户仍可在面板里拖动双端滚轮或输入自定义区间。停用的档位前台不再展示。</p>
                <el-table :data="filter_presets" v-loading="busy.filter_presets" size="small" stripe>
                    <el-table-column prop="id" label="ID" width="56" />
                    <el-table-column label="类型" width="90">
                        <template #default="{ row }">{{ PRESET_KIND[row.kind] || row.kind }}</template>
                    </el-table-column>
                    <el-table-column prop="label" label="档位文案" min-width="120" />
                    <el-table-column label="区间" min-width="140">
                        <template #default="{ row }">{{ preset_range(row) }}</template>
                    </el-table-column>
                    <el-table-column prop="sort" label="排序号" width="80" />
                    <el-table-column label="状态" width="90">
                        <template #default="{ row }">
                            <el-tag size="small" :type="row.enabled ? 'success' : 'info'" effect="plain">{{ row.enabled ? '启用' : '停用' }}</el-tag>
                        </template>
                    </el-table-column>
                    <el-table-column label="操作" width="120" fixed="right">
                        <template #default="{ row }">
                            <el-button link type="primary" size="small" @click="open_filter_preset(row)">编辑</el-button>
                            <el-button link type="danger" size="small" @click="remove_filter_preset(row)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>
        </el-tabs>

        <!-- ============ 点位表单 ============ -->
        <el-dialog v-model="dlg_canteen.show" :title="dlg_canteen.id ? '编辑点位' : '新增点位'" width="460px">
            <el-form label-width="82px" label-position="right">
                <el-form-item label="名称" required>
                    <el-input v-model="dlg_canteen.form.name" maxlength="64" placeholder="如：紫荆园餐厅" />
                </el-form-item>
                <el-form-item label="校区">
                    <el-input v-model="dlg_canteen.form.campus" placeholder="默认旗山校区" />
                </el-form-item>
                <el-form-item label="位置">
                    <el-input v-model="dlg_canteen.form.location" placeholder="如：紫荆园一楼" />
                </el-form-item>
                <el-form-item label="类型">
                    <el-select v-model="dlg_canteen.form.type" style="width:100%">
                        <el-option v-for="(t, k) in CANTEEN_TYPE" :key="k" :value="Number(k)" :label="t" />
                    </el-select>
                </el-form-item>
                <el-form-item label="人均">
                    <el-input v-model="dlg_canteen.form.avgPrice" placeholder="留空表示未知" />
                </el-form-item>
                <el-form-item label="坐标">
                    <div class="coord">
                        <el-input v-model="dlg_canteen.form.lat" placeholder="纬度 lat" />
                        <el-input v-model="dlg_canteen.form.lng" placeholder="经度 lng" />
                    </div>
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_canteen.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_canteen.submitting" @click="save_canteen">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 档口表单 ============ -->
        <el-dialog v-model="dlg_station.show" :title="dlg_station.id ? '编辑档口' : '新增档口'" width="440px">
            <el-form label-width="82px">
                <el-form-item label="所属点位" required>
                    <el-select v-model="dlg_station.form.canteenId" style="width:100%" :disabled="!!dlg_station.id" filterable>
                        <el-option v-for="c in canteens" :key="c.id" :value="c.id" :label="c.name" />
                    </el-select>
                </el-form-item>
                <el-form-item label="档口名" required>
                    <el-input v-model="dlg_station.form.name" maxlength="64" placeholder="如：老碗面" />
                </el-form-item>
                <el-form-item label="分类">
                    <el-input v-model="dlg_station.form.category" placeholder="如：面食 / 快餐" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_station.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_station.submitting" @click="save_station">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 档口负责人 ============ -->
        <el-dialog v-model="dlg_manager.show" title="设置档口负责人" width="420px">
            <el-form label-width="82px">
                <el-form-item label="档口">
                    <b>{{ dlg_manager.station?.name }}</b>
                    <span class="muted">（{{ dlg_manager.station?.canteen_name }}）</span>
                </el-form-item>
                <el-form-item label="负责人">
                    <el-select
                        v-model="dlg_manager.userId"
                        filterable remote clearable
                        :remote-method="search_users"
                        :loading="dlg_manager.searching"
                        placeholder="输入昵称 / 账号搜索用户"
                        style="width:100%"
                    >
                        <el-option
                            v-for="u in dlg_manager.options" :key="u.id" :value="u.id"
                            :label="`${u.nickname || u.username || '用户' + u.id}（${u.username || '#' + u.id}）`"
                        />
                    </el-select>
                </el-form-item>
                <p class="muted">当前负责人：{{ dlg_manager.station?.manager_name || '未设置' }}</p>
            </el-form>
            <template #footer>
                <el-button @click="dlg_manager.show = false">取消</el-button>
                <el-button type="primary" :disabled="!dlg_manager.userId" :loading="dlg_manager.submitting" @click="save_manager">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 菜品表单 ============ -->
        <el-dialog v-model="dlg_dish.show" :title="dlg_dish.id ? '编辑菜品' : '新增菜品'" width="460px">
            <el-form label-width="82px">
                <el-form-item label="所属档口" required>
                    <el-select v-model="dlg_dish.form.stationId" style="width:100%" :disabled="!!dlg_dish.id" filterable>
                        <el-option
                            v-for="s in stations"
                            :key="s.id"
                            :value="s.id"
                            :label="`${s.name}（${s.canteen_name}）`"
                        />
                    </el-select>
                </el-form-item>
                <el-form-item label="菜名" required>
                    <el-input v-model="dlg_dish.form.name" maxlength="64" />
                </el-form-item>
                <el-form-item label="价格">
                    <el-input v-model="dlg_dish.form.price" placeholder="如 12.5" />
                </el-form-item>
                <el-form-item label="口味标签">
                    <el-input v-model="dlg_dish.form.tasteTags" placeholder="逗号分隔，如：麻辣,鲜香" />
                </el-form-item>
                <el-form-item label="忌口标签">
                    <el-input v-model="dlg_dish.form.tabooTags" placeholder="逗号分隔，如：辣,花生" />
                </el-form-item>
                <el-form-item label="推荐">
                    <el-switch v-model="dlg_dish.form.recommended" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_dish.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_dish.submitting" @click="save_dish">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 公告表单 ============ -->
        <el-dialog v-model="dlg_post.show" title="发布档口公告" width="460px">
            <el-form label-width="82px">
                <el-form-item label="档口" required>
                    <el-select v-model="dlg_post.form.stationId" style="width:100%" filterable placeholder="仅营业中档口可发">
                        <el-option
                            v-for="s in stations.filter((x) => Number(x.status) === 0)"
                            :key="s.id"
                            :value="s.id"
                            :label="`${s.name}（${s.canteen_name}）`"
                        />
                    </el-select>
                </el-form-item>
                <el-form-item label="类型" required>
                    <el-select v-model="dlg_post.form.type" style="width:100%">
                        <el-option v-for="(t, k) in POST_TYPE" :key="k" :value="k" :label="t" />
                    </el-select>
                </el-form-item>
                <el-form-item label="内容" required>
                    <el-input v-model="dlg_post.form.content" type="textarea" :autosize="{ minRows: 3, maxRows: 7 }" maxlength="200" show-word-limit />
                </el-form-item>
                <el-form-item label="有效天数">
                    <el-input v-model="dlg_post.form.days" placeholder="默认 3" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_post.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_post.submitting" @click="save_post">发布</el-button>
            </template>
        </el-dialog>

        <!-- ============ 点位提交审核弹窗 ============ -->
        <el-dialog v-model="dlg_submit.show" :title="dlg_submit.mode === 'approve' ? '通过点位提交' : '驳回点位提交'" width="420px">
            <p class="dlg-tip">
                {{ dlg_submit.mode === 'approve'
                    ? '通过后将按提交内容写入主表并上架，同时通知提交人。'
                    : '驳回必须填写意见（1-255 字），意见会通知提交人。' }}
            </p>
            <el-input
                v-model="dlg_submit.comment"
                type="textarea"
                :autosize="{ minRows: 3, maxRows: 7 }"
                maxlength="255"
                show-word-limit
                :placeholder="dlg_submit.mode === 'approve' ? '审核备注（可留空）' : '驳回意见（必填）'"
            />
            <template #footer>
                <el-button @click="dlg_submit.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_submit.submitting" @click="do_submit">确认</el-button>
            </template>
        </el-dialog>

        <!-- ============ 排序维度弹窗 ============ -->
        <el-dialog v-model="dlg_dimension.show" :title="dlg_dimension.id ? '编辑排序维度' : '新增排序维度'" width="440px">
            <el-form label-width="96px" label-position="right">
                <el-form-item label="key" required>
                    <el-input v-model="dlg_dimension.form.key" :disabled="!!dlg_dimension.id" maxlength="20" placeholder="如 spicy（小写字母/数字/下划线）" />
                </el-form-item>
                <el-form-item label="名称" required>
                    <el-input v-model="dlg_dimension.form.name" maxlength="10" placeholder="前台排序条显示，如 辣度" />
                </el-form-item>
                <el-form-item label="适用类型" required>
                    <el-select v-model="dlg_dimension.form.applicableTypes" multiple style="width:100%" placeholder="至少选一个">
                        <el-option v-for="(t, k) in DIM_TYPE" :key="k" :value="Number(k)" :label="t" />
                    </el-select>
                </el-form-item>
                <el-form-item label="权重">
                    <el-input v-model="dlg_dimension.form.weight" placeholder="0.1-10，默认 1" />
                </el-form-item>
                <el-form-item label="排序号">
                    <el-input v-model="dlg_dimension.form.sort" placeholder="越小越靠前，默认 99" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_dimension.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_dimension.submitting" @click="save_dimension">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 筛选分组弹窗 ============ -->
        <el-dialog v-model="dlg_filter_group.show" :title="dlg_filter_group.id ? '编辑筛选分组' : '新增筛选分组'" width="400px">
            <el-form label-width="82px" label-position="right">
                <el-form-item label="分组标识" required>
                    <el-input v-model="dlg_filter_group.form.groupKey" maxlength="16" placeholder="小写字母 / 数字 / 下划线，如 taste" />
                </el-form-item>
                <el-form-item label="分组名称" required>
                    <el-input v-model="dlg_filter_group.form.label" maxlength="12" placeholder="前台展示名称，如 口味" />
                </el-form-item>
                <el-form-item label="排序号">
                    <el-input v-model="dlg_filter_group.form.sort" placeholder="越小越靠前，默认 99" />
                </el-form-item>
                <el-form-item label="启用">
                    <el-switch v-model="dlg_filter_group.form.enabled" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_filter_group.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_filter_group.submitting" @click="save_filter_group">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 筛选关键词弹窗 ============ -->
        <el-dialog v-model="dlg_filter_option.show" :title="dlg_filter_option.id ? '编辑筛选关键词' : '新增筛选关键词'" width="400px">
            <el-form label-width="82px" label-position="right">
                <el-form-item label="分组" required>
                    <el-select v-model="dlg_filter_option.form.groupKey" style="width:100%" placeholder="请选择分组">
                        <el-option v-for="g in keyword_group_options" :key="g.groupKey" :value="g.groupKey" :label="`${g.label}（${g.groupKey}）`" />
                    </el-select>
                </el-form-item>
                <el-form-item label="关键词" required>
                    <el-input v-model="dlg_filter_option.form.name" maxlength="20" placeholder="如 偏辣 / 无香菜" />
                </el-form-item>
                <el-form-item label="排序号">
                    <el-input v-model="dlg_filter_option.form.sort" placeholder="越小越靠前，默认 99" />
                </el-form-item>
                <el-form-item label="启用">
                    <el-switch v-model="dlg_filter_option.form.enabled" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_filter_option.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_filter_option.submitting" @click="save_filter_option">保存</el-button>
            </template>
        </el-dialog>

        <!-- ============ 筛选常驻档位弹窗（人均 / 评分） ============ -->
        <el-dialog v-model="dlg_filter_preset.show" :title="dlg_filter_preset.id ? '编辑常驻档位' : '新增常驻档位'" width="400px">
            <el-form label-width="82px" label-position="right">
                <el-form-item label="类型" required>
                    <el-select v-model="dlg_filter_preset.form.kind" style="width:100%">
                        <el-option value="price" label="人均价格" />
                        <el-option value="rating" label="评分" />
                    </el-select>
                </el-form-item>
                <el-form-item label="档位文案" required>
                    <el-input v-model="dlg_filter_preset.form.label" maxlength="20" placeholder="如 10-20元 / 4.5分以上" />
                </el-form-item>
                <el-form-item :label="dlg_filter_preset.form.kind === 'rating' ? '最低分' : '下限'">
                    <el-input v-model="dlg_filter_preset.form.lo" :placeholder="dlg_filter_preset.form.kind === 'rating' ? '如 4.5' : '留空表示无下限'" />
                </el-form-item>
                <el-form-item v-if="dlg_filter_preset.form.kind !== 'rating'" label="上限">
                    <el-input v-model="dlg_filter_preset.form.hi" placeholder="留空表示无上限" />
                </el-form-item>
                <el-form-item label="排序号">
                    <el-input v-model="dlg_filter_preset.form.sort" placeholder="越小越靠前，默认 99" />
                </el-form-item>
                <el-form-item label="启用">
                    <el-switch v-model="dlg_filter_preset.form.enabled" />
                </el-form-item>
            </el-form>
            <template #footer>
                <el-button @click="dlg_filter_preset.show = false">取消</el-button>
                <el-button type="primary" :loading="dlg_filter_preset.submitting" @click="save_filter_preset">保存</el-button>
            </template>
        </el-dialog>
    </div>
</template>

<script setup>
/**
 * 内容维护（/admin/content）
 * 5 个页签：点位(canteens) / 档口(stations) / 菜品(dishes) / 公告(posts) / 点位提交审核(point-submits)
 * 字段口径与后端一致（camelCase 入参，后端 service 层落库）：
 *   canteen: { name, campus, location, type, avgPrice, lat, lng, tags[] }
 *   station: { canteenId, name, category }
 *   dish:    { stationId, name, price, tasteTags[], tabooTags[], recommended }
 *   post:    { stationId, type, content, days }
 */
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api_admin } from '../../api/admin';
// 点位五类型文案统一取自 utils/format（0 校内食堂 / 1 永嘉天地 / 2 学生街 / 3 周边其他 / 4 外卖）
import { CANTEEN_TYPE_NAME as CANTEEN_TYPE } from '../../utils/format';
const POST_TYPE = { new_dish: '上新', menu_change: '菜品调整', away: '歇业', promo: '优惠' };
const SUBMIT_TYPE = { 0: '新点位', 1: '新档口', 2: '新菜品', 3: '档口入驻申请' };
/** 点位提交 payload 的键 → 中文（payload 是提交时自由填的表单 JSON，键名英文，直接展示审核看不懂） */
const PAYLOAD_LABEL = {
    location: '位置', type: '点位类型', avgPrice: '人均', campus: '校区',
    category: '分类', price: '价格', tasteTags: '口味标签', tabooTags: '忌口标签',
    // submit_type=3 档口入驻申请
    contact: '联系人', phone: '手机号', position: '位置说明', intro: '简介',
};

const route = useRoute();
const router = useRouter();
const TABS = ['canteens', 'stations', 'dishes', 'posts', 'submits', 'dimensions', 'filter-options'];
const tab = ref('canteens');

const canteens = ref([]);
const stations = ref([]);
const dishes = ref([]);
const posts = ref([]);
const submits = ref([]);
const dimensions = ref([]);
const filter_groups = ref([]);
const filter_options = ref([]);
const filter_presets = ref([]);
// 系统分组（点位类型 / 人均 / 评分 / 排序 / 优先）内容由前台固定渲染，后台只调名称与排序，不承载关键词
const SYSTEM_GROUP_KEYS = ['canteen_type', 'price', 'rating', 'sort', 'priority'];
const keyword_group_options = computed(() => filter_groups.value.filter((g) => !SYSTEM_GROUP_KEYS.includes(g.groupKey)));
const dish_kw = ref('');
const submit_status = ref(0);
const submit_page = ref(1);
const submit_total = ref(0);
const submit_error = ref(false);
const SUBMIT_SIZE = 20;
let submit_request = 0;

/** 排序维度适用点位类型（与 content.service 的 canteen.type 口径一致） */
const DIM_TYPE = { 0: '校内食堂', 1: '永嘉天地', 2: '学生街', 3: '周边其他', 4: '外卖' };
/** 常驻档位类型中文名（price 人均 / rating 评分） */
const PRESET_KIND = { price: '人均', rating: '评分' };

/** 常驻档位区间文案：评分 → ≥N 分；人均 → 上下限组合 */
function preset_range(row) {
    if (row.kind === 'rating') return row.lo == null ? '—' : `≥ ${row.lo} 分`;
    if (row.lo == null && row.hi == null) return '不限';
    if (row.hi == null) return `${row.lo} 元以上`;
    if (row.lo == null) return `${row.hi} 元以内`;
    return `${row.lo}-${row.hi} 元`;
}

const busy = reactive({ canteens: false, stations: false, dishes: false, posts: false, submits: false, dimensions: false, filter_groups: false, filter_options: false, filter_presets: false });

/* ---------- 数据加载 ---------- */
async function load_canteens() {
    busy.canteens = true;
    try { canteens.value = (await api_admin.canteens()) || []; } catch (e) { /* 已提示 */ } finally { busy.canteens = false; }
}
async function load_stations() {
    busy.stations = true;
    try { stations.value = (await api_admin.stations()) || []; } catch (e) { /* 已提示 */ } finally { busy.stations = false; }
}
async function load_dishes() {
    busy.dishes = true;
    try { dishes.value = (await api_admin.dishes(dish_kw.value || '')) || []; } catch (e) { /* 已提示 */ } finally { busy.dishes = false; }
}
async function load_posts() {
    busy.posts = true;
    try { posts.value = (await api_admin.posts()) || []; } catch (e) { /* 已提示 */ } finally { busy.posts = false; }
}
async function load_submits() {
    const request = ++submit_request;
    busy.submits = true;
    submit_error.value = false;
    submits.value = [];
    try {
        const { list, total } = await api_admin.point_submits(submit_status.value, submit_page.value, SUBMIT_SIZE);
        if (request !== submit_request) return;
        submit_total.value = total;
        if (!list.length && submit_page.value > 1) {
            const last_page = Math.ceil(total / SUBMIT_SIZE);
            return await turn_submits(Math.max(1, Math.min(submit_page.value - 1, last_page)));
        }
        submits.value = list;
    } catch {
        if (request === submit_request) submit_error.value = true;
    } finally {
        if (request === submit_request) busy.submits = false;
    }
}
function turn_submits(page) {
    submit_page.value = page;
    return load_submits();
}
async function load_dimensions() {
    busy.dimensions = true;
    try { dimensions.value = (await api_admin.dimensions()) || []; } catch (e) { /* 已提示 */ } finally { busy.dimensions = false; }
}
async function load_filter_options() {
    busy.filter_groups = true;
    busy.filter_options = true;
    busy.filter_presets = true;
    try {
        const [groups, options, presets] = await Promise.all([
            api_admin.filter_groups(),
            api_admin.filter_options(),
            api_admin.filter_presets(),
        ]);
        filter_groups.value = groups || [];
        filter_options.value = options || [];
        filter_presets.value = presets || [];
    } catch (e) { /* 已提示 */ } finally {
        busy.filter_groups = false;
        busy.filter_options = false;
        busy.filter_presets = false;
    }
}

/** 页签切换：按需懒加载（点位/档口是其他页签的下拉数据源，进页面时先取） */
function select_tab(name) {
    if (route.query.tab !== name) router.replace({ query: { ...route.query, tab: name } });
    on_tab(name);
}

async function on_tab(name) {
    if (name === 'canteens' && !canteens.value.length) await load_canteens();
    if (name === 'stations') {
        if (!canteens.value.length) await load_canteens();
        if (!stations.value.length) await load_stations();
    }
    if (name === 'dishes') {
        if (!stations.value.length) await load_stations();
        if (!dishes.value.length) await load_dishes();
    }
    if (name === 'posts') {
        if (!stations.value.length) await load_stations();
        await load_posts();
    }
    if (name === 'submits') await load_submits();
    if (name === 'dimensions') await load_dimensions();
    if (name === 'filter-options') await load_filter_options();
}

/* ---------- 工具 ---------- */
function fmt_date(v) {
    if (!v) return '—';
    return String(v).replace('T', ' ').slice(0, 10);
}
function fmt_time(v) {
    if (!v) return '';
    return String(v).replace('T', ' ').slice(0, 16);
}
function payload_of(s) {
    let p = s.payload;
    if (typeof p === 'string') {
        try { p = JSON.parse(p); } catch { p = {}; }
    }
    return p && typeof p === 'object' ? p : {};
}
/** payload 除 name 外的键值，转中文标签后展示（审核时要能一眼看懂提交内容） */
function payload_rest(s) {
    const p = payload_of(s);
    const out = [];
    Object.keys(p).forEach((k) => {
        if (k === 'name') return;
        const raw = p[k];
        if (raw === null || raw === undefined || raw === '') return;
        let v = Array.isArray(raw) ? raw.join('/') : String(raw);
        // 点位类型是 0-4 枚举，直接给数字看不出含义
        if (k === 'type' && /^\d$/.test(v) && CANTEEN_TYPE[v]) v = CANTEEN_TYPE[v];
        out.push({ k, label: PAYLOAD_LABEL[k] || k, v });
    });
    return out;
}

/* ---------- 点位 ---------- */
const dlg_canteen = reactive({ show: false, id: 0, submitting: false, form: {} });

function open_canteen(row) {
    dlg_canteen.id = row ? row.id : 0;
    dlg_canteen.form = row
        ? {
            name: row.name || '', campus: row.campus || '旗山校区', location: row.location || '',
            type: row.type == null ? 0 : Number(row.type),
            avgPrice: row.avg_price == null ? '' : String(row.avg_price),
            lat: row.lat == null ? '' : String(row.lat), lng: row.lng == null ? '' : String(row.lng),
        }
        : { name: '', campus: '旗山校区', location: '', type: 0, avgPrice: '', lat: '', lng: '' };
    dlg_canteen.show = true;
}

async function save_canteen() {
    const f = dlg_canteen.form;
    if (!String(f.name || '').trim()) { ElMessage.warning('点位名称必填'); return; }
    dlg_canteen.submitting = true;
    try {
        const body = {
            name: String(f.name).trim(),
            campus: f.campus || '旗山校区',
            location: f.location || '',
            type: Number(f.type) || 0,
            avgPrice: f.avgPrice === '' ? null : Number(f.avgPrice),
            lat: f.lat === '' ? null : Number(f.lat),
            lng: f.lng === '' ? null : Number(f.lng),
        };
        if (dlg_canteen.id) await api_admin.update_canteen(dlg_canteen.id, body);
        else await api_admin.create_canteen(body);
        ElMessage.success('已保存');
        dlg_canteen.show = false;
        await load_canteens();
    } catch (e) { /* 已提示 */ } finally { dlg_canteen.submitting = false; }
}

async function toggle_canteen(row, v) {
    try {
        await api_admin.set_canteen_status(row.id, v ? 1 : 0);
        row.enabled = v ? 1 : 0;
        ElMessage.success(v ? '已上架' : '已下架');
    } catch (e) { await load_canteens(); }
}

/* ---------- 档口 ---------- */
const dlg_station = reactive({ show: false, id: 0, submitting: false, form: {} });

/* 档口负责人：远程搜索用户 → 调 /admin/stations/:id/manager（后端已就绪，之前后台没有入口） */
const dlg_manager = reactive({ show: false, station: null, userId: null, options: [], searching: false, submitting: false });

function open_manager(row) {
    dlg_manager.station = row;
    dlg_manager.userId = row.manager_user_id ? Number(row.manager_user_id) : null;
    // 已设置的负责人先放进选项，避免下拉打开时看不到当前值
    dlg_manager.options = row.manager_user_id
        ? [{ id: Number(row.manager_user_id), nickname: row.manager_name || '', username: '' }]
        : [];
    dlg_manager.show = true;
}

async function search_users(kw) {
    const q = String(kw || '').trim();
    if (!q) return;
    dlg_manager.searching = true;
    try {
        const list = await api_admin.users(q);
        dlg_manager.options = (list || []).slice(0, 20).map((u) => ({
            id: u.id, nickname: u.nickname || '', username: u.username || '',
        }));
    } catch (e) { /* 已提示 */ } finally { dlg_manager.searching = false; }
}

async function save_manager() {
    if (!dlg_manager.userId || !dlg_manager.station) return;
    dlg_manager.submitting = true;
    try {
        await api_admin.set_station_manager(dlg_manager.station.id, dlg_manager.userId);
        ElMessage.success('负责人已更新');
        dlg_manager.show = false;
        await load_stations();
    } catch (e) { /* 已提示 */ } finally { dlg_manager.submitting = false; }
}

function open_station(row) {
    dlg_station.id = row ? row.id : 0;
    dlg_station.form = row
        ? { canteenId: row.canteen_id, name: row.name || '', category: row.category || '' }
        : { canteenId: canteens.value[0] ? canteens.value[0].id : null, name: '', category: '' };
    dlg_station.show = true;
}

async function save_station() {
    const f = dlg_station.form;
    if (!f.canteenId) { ElMessage.warning('请选择所属点位'); return; }
    if (!String(f.name || '').trim()) { ElMessage.warning('档口名称必填'); return; }
    dlg_station.submitting = true;
    try {
        const body = { canteenId: f.canteenId, name: String(f.name).trim(), category: f.category || '' };
        if (dlg_station.id) await api_admin.update_station(dlg_station.id, body);
        else await api_admin.create_station(body);
        ElMessage.success('已保存');
        dlg_station.show = false;
        await load_stations();
    } catch (e) { /* 已提示 */ } finally { dlg_station.submitting = false; }
}

async function set_station_status(row, v) {
    try {
        await api_admin.set_station_status(row.id, v);
        row.status = v;
        ElMessage.success('状态已更新');
    } catch (e) { await load_stations(); }
}

/* ---------- 菜品 ---------- */
const dlg_dish = reactive({ show: false, id: 0, submitting: false, form: {} });

function open_dish(row) {
    dlg_dish.id = row ? row.id : 0;
    dlg_dish.form = row
        ? {
            stationId: row.station_id, name: row.name || '',
            price: row.price == null ? '' : String(row.price),
            tasteTags: row.taste_tags || '', tabooTags: row.taboo_tags || '',
            recommended: Number(row.is_recommended) === 1,
        }
        : {
            stationId: stations.value[0] ? stations.value[0].id : null,
            name: '', price: '', tasteTags: '', tabooTags: '', recommended: false,
        };
    dlg_dish.show = true;
}

function split_tags(s) {
    return String(s || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean);
}

async function save_dish() {
    const f = dlg_dish.form;
    if (!f.stationId) { ElMessage.warning('请选择所属档口'); return; }
    if (!String(f.name || '').trim()) { ElMessage.warning('菜名必填'); return; }
    dlg_dish.submitting = true;
    try {
        const body = {
            stationId: f.stationId,
            name: String(f.name).trim(),
            price: f.price === '' ? 0 : Number(f.price),
            tasteTags: split_tags(f.tasteTags),
            tabooTags: split_tags(f.tabooTags),
            recommended: !!f.recommended,
        };
        if (dlg_dish.id) await api_admin.update_dish(dlg_dish.id, body);
        else await api_admin.create_dish(body);
        ElMessage.success('已保存');
        dlg_dish.show = false;
        await load_dishes();
    } catch (e) { /* 已提示 */ } finally { dlg_dish.submitting = false; }
}

async function toggle_dish(row) {
    const next = Number(row.status) === 0 ? 1 : 0;
    try {
        await api_admin.set_dish_status(row.id, next);
        row.status = next;
        ElMessage.success(next === 0 ? '已上架' : '已下架');
    } catch (e) { await load_dishes(); }
}

/* ---------- 公告 ---------- */
const dlg_post = reactive({ show: false, submitting: false, form: {} });

function open_post() {
    dlg_post.form = {
        stationId: null,
        type: 'new_dish',
        content: '',
        days: '3',
    };
    dlg_post.show = true;
}

async function save_post() {
    const f = dlg_post.form;
    if (!f.stationId) { ElMessage.warning('请选择档口'); return; }
    if (!String(f.content || '').trim()) { ElMessage.warning('公告内容必填'); return; }
    dlg_post.submitting = true;
    try {
        await api_admin.create_post({
            stationId: f.stationId,
            type: f.type,
            content: String(f.content).trim(),
            days: Number(f.days) || 3,
        });
        ElMessage.success('已发布');
        dlg_post.show = false;
        await load_posts();
    } catch (e) { /* 已提示 */ } finally { dlg_post.submitting = false; }
}

async function remove_post(row) {
    try {
        await ElMessageBox.confirm(`确认删除公告 #${row.id}？`, '删除确认', { type: 'warning' });
    } catch (e) { return; }
    try {
        await api_admin.delete_post(row.id);
        ElMessage.success('已删除');
        await load_posts();
    } catch (e) { /* 已提示 */ }
}

/* ---------- 点位提交审核 ---------- */
const dlg_submit = reactive({ show: false, id: 0, mode: 'approve', comment: '', submitting: false });

function open_submit(row, mode) {
    dlg_submit.id = row.id;
    dlg_submit.mode = mode;
    dlg_submit.comment = '';
    dlg_submit.show = true;
}

async function do_submit() {
    const comment = dlg_submit.comment.trim();
    if (dlg_submit.mode === 'reject' && !comment) {
        ElMessage.warning('驳回必须填写意见');
        return;
    }
    dlg_submit.submitting = true;
    try {
        if (dlg_submit.mode === 'approve') await api_admin.approve_point_submit(dlg_submit.id, comment);
        else await api_admin.reject_point_submit(dlg_submit.id, comment);
        ElMessage.success(dlg_submit.mode === 'approve' ? '已通过并上架' : '已驳回');
        dlg_submit.show = false;
        await load_submits();
    } catch (e) { /* 已提示 */ } finally { dlg_submit.submitting = false; }
}

/* ---------- 排序维度 ---------- */
const dlg_dimension = reactive({ show: false, id: 0, submitting: false, form: {} });

function open_dimension(row) {
    dlg_dimension.id = row ? row.id : 0;
    dlg_dimension.form = row
        ? {
            key: row.key || '',
            name: row.name || '',
            applicableTypes: Array.isArray(row.applicableTypes) ? row.applicableTypes.map(Number) : [],
            weight: String(row.weight == null ? 1 : row.weight),
            sort: String(row.sort == null ? 99 : row.sort),
        }
        : { key: '', name: '', applicableTypes: [0, 1, 2, 3, 4], weight: '1', sort: '99' };
    dlg_dimension.show = true;
}

async function save_dimension() {
    const f = dlg_dimension.form;
    if (!dlg_dimension.id && !/^[a-z][a-z0-9_]{0,29}$/.test(String(f.key || '').trim())) {
        ElMessage.warning('key 需小写字母开头，仅字母/数字/下划线');
        return;
    }
    if (!String(f.name || '').trim()) { ElMessage.warning('维度名称必填'); return; }
    if (!f.applicableTypes.length) { ElMessage.warning('至少选择一个适用类型'); return; }
    dlg_dimension.submitting = true;
    try {
        const body = {
            name: String(f.name).trim(),
            applicableTypes: f.applicableTypes,
            weight: Number(f.weight) || 1,
            sort: Number.isInteger(Number(f.sort)) ? Number(f.sort) : 99,
        };
        if (dlg_dimension.id) await api_admin.update_dimension(dlg_dimension.id, body);
        else await api_admin.create_dimension({ ...body, key: String(f.key).trim() });
        ElMessage.success('已保存，前台排序条将按新配置展示');
        dlg_dimension.show = false;
        await load_dimensions();
    } catch (e) { /* 已提示 */ } finally { dlg_dimension.submitting = false; }
}

async function remove_dimension(row) {
    try {
        await ElMessageBox.confirm(`删除排序维度「${row.name}」？前台排序条将不再展示该关键词。`, '删除确认', { type: 'warning' });
    } catch { return; }
    try {
        await api_admin.delete_dimension(row.id);
        ElMessage.success('已删除');
        await load_dimensions();
    } catch (e) { /* 已提示 */ }
}

/* ---------- 筛选分组 ---------- */
const dlg_filter_group = reactive({ show: false, id: 0, submitting: false, form: {} });

function open_filter_group(row) {
    dlg_filter_group.id = row ? row.id : 0;
    dlg_filter_group.form = row
        ? {
            groupKey: row.groupKey || '',
            label: row.label || '',
            sort: String(row.sort == null ? 99 : row.sort),
            enabled: row.enabled !== false,
        }
        : { groupKey: '', label: '', sort: '99', enabled: true };
    dlg_filter_group.show = true;
}

async function save_filter_group() {
    const f = dlg_filter_group.form;
    if (!String(f.groupKey || '').trim() || !String(f.label || '').trim()) {
        ElMessage.warning('分组标识与名称必填');
        return;
    }
    dlg_filter_group.submitting = true;
    try {
        const body = {
            groupKey: String(f.groupKey).trim().toLowerCase(),
            label: String(f.label).trim(),
            sort: Number.isInteger(Number(f.sort)) ? Number(f.sort) : 99,
            enabled: !!f.enabled,
        };
        if (dlg_filter_group.id) await api_admin.update_filter_group(dlg_filter_group.id, body);
        else await api_admin.create_filter_group(body);
        ElMessage.success('已保存，前台筛选面板将按新配置展示');
        dlg_filter_group.show = false;
        await load_filter_options();
    } catch (e) { /* 已提示 */ } finally { dlg_filter_group.submitting = false; }
}

async function remove_filter_group(row) {
    try {
        await ElMessageBox.confirm(
            `删除分组「${row.label}」会同时删除该组的全部关键词，且前台不再展示该筛选分类，确认删除？`,
            '删除确认', { type: 'warning' }
        );
    } catch { return; }
    try {
        await api_admin.delete_filter_group(row.id);
        ElMessage.success('已删除');
        await load_filter_options();
    } catch (e) { /* 已提示 */ }
}

/* ---------- 筛选关键词 ---------- */
const dlg_filter_option = reactive({ show: false, id: 0, submitting: false, form: {} });

function open_filter_option(row) {
    const fallback_group = keyword_group_options.value[0] && keyword_group_options.value[0].groupKey;
    dlg_filter_option.id = row ? row.id : 0;
    dlg_filter_option.form = row
        ? {
            groupKey: row.groupKey || fallback_group || '',
            name: row.name || '',
            sort: String(row.sort == null ? 99 : row.sort),
            enabled: row.enabled !== false,
        }
        : { groupKey: fallback_group || '', name: '', sort: '99', enabled: true };
    dlg_filter_option.show = true;
}

async function save_filter_option() {
    const f = dlg_filter_option.form;
    if (!String(f.groupKey || '').trim()) { ElMessage.warning('请先选择分组'); return; }
    if (!String(f.name || '').trim()) { ElMessage.warning('关键词必填'); return; }
    dlg_filter_option.submitting = true;
    try {
        const body = {
            groupKey: f.groupKey,
            name: String(f.name).trim(),
            sort: Number.isInteger(Number(f.sort)) ? Number(f.sort) : 99,
            enabled: !!f.enabled,
        };
        if (dlg_filter_option.id) await api_admin.update_filter_option(dlg_filter_option.id, body);
        else await api_admin.create_filter_option(body);
        ElMessage.success('已保存，前台筛选面板将按新配置展示');
        dlg_filter_option.show = false;
        await load_filter_options();
    } catch (e) { /* 已提示 */ } finally { dlg_filter_option.submitting = false; }
}

async function remove_filter_option(row) {
    try {
        await ElMessageBox.confirm(`删除筛选关键词「${row.name}」？前台筛选面板将不再展示。`, '删除确认', { type: 'warning' });
    } catch { return; }
    try {
        await api_admin.delete_filter_option(row.id);
        ElMessage.success('已删除');
        await load_filter_options();
    } catch (e) { /* 已提示 */ }
}

/* ---------- 筛选常驻档位（人均 / 评分） ---------- */
const dlg_filter_preset = reactive({ show: false, id: 0, submitting: false, form: {} });

function open_filter_preset(row) {
    dlg_filter_preset.id = row && row.id ? row.id : 0;
    dlg_filter_preset.form = row
        ? {
            kind: row.kind || 'price',
            label: row.label || '',
            lo: row.lo == null ? '' : String(row.lo),
            hi: row.hi == null ? '' : String(row.hi),
            sort: String(row.sort == null ? 99 : row.sort),
            enabled: row.enabled !== false,
        }
        : { kind: 'price', label: '', lo: '', hi: '', sort: '99', enabled: true };
    dlg_filter_preset.show = true;
}

async function save_filter_preset() {
    const f = dlg_filter_preset.form;
    if (!String(f.label || '').trim()) { ElMessage.warning('档位文案必填'); return; }
    const lo = f.lo === '' || f.lo == null ? null : Number(f.lo);
    const hi = f.hi === '' || f.hi == null ? null : Number(f.hi);
    if (lo != null && !Number.isFinite(lo)) { ElMessage.warning('下限需为数字'); return; }
    if (hi != null && !Number.isFinite(hi)) { ElMessage.warning('上限需为数字'); return; }
    if (lo != null && hi != null && lo > hi) { ElMessage.warning('下限不能大于上限'); return; }
    if (f.kind === 'rating' && lo == null) { ElMessage.warning('评分档位需填写最低分'); return; }
    dlg_filter_preset.submitting = true;
    try {
        const body = {
            kind: f.kind,
            label: String(f.label).trim(),
            lo,
            hi: f.kind === 'rating' ? null : hi,
            sort: Number.isInteger(Number(f.sort)) ? Number(f.sort) : 99,
            enabled: !!f.enabled,
        };
        if (dlg_filter_preset.id) await api_admin.update_filter_preset(dlg_filter_preset.id, body);
        else await api_admin.create_filter_preset(body);
        ElMessage.success('已保存，前台筛选面板将按新配置展示');
        dlg_filter_preset.show = false;
        await load_filter_options();
    } catch (e) { /* 已提示 */ } finally { dlg_filter_preset.submitting = false; }
}

async function remove_filter_preset(row) {
    if (!row.id) { ElMessage.warning('该档位尚未落库，请先执行筛选档位迁移'); return; }
    try {
        await ElMessageBox.confirm(`删除常驻档位「${row.label}」？前台筛选面板将不再展示该档位。`, '删除确认', { type: 'warning' });
    } catch { return; }
    try {
        await api_admin.delete_filter_preset(row.id);
        ElMessage.success('已删除');
        await load_filter_options();
    } catch (e) { /* 已提示 */ }
}

onMounted(async () => {
    const q = String(route.query.tab || '');
    if (q && TABS.includes(q)) tab.value = q;
    await load_canteens();
    await on_tab(tab.value);
});
watch(() => route.query.tab, (query) => {
    if (route.path !== '/admin/content') return;
    const name = TABS.includes(query) ? query : 'canteens';
    if (name === tab.value) return;
    tab.value = name;
    on_tab(name);
});
</script>

<style scoped>
.content { max-width: 1180px; }
.page-head { margin-bottom: var(--sp-2); }
.page-head h2 { margin: 0; font-size: var(--text-lg); font-weight: 800; color: var(--ink); }
.page-sub { margin: var(--sp-2) 0 0; font-size: var(--text-xs); color: var(--ink-2); }
.tabs :deep(.el-tabs__header) { margin-bottom: var(--sp-3); }

.bar {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3);
    margin-bottom: var(--sp-3); flex-wrap: wrap;
}
.bar-ops { display: flex; gap: var(--sp-2); margin-left: auto; }
.count { font-size: var(--text-xs); color: var(--ink-2); }
.search { width: 260px; }
.mono { font-size: var(--text-xs); color: var(--ink-2); font-variant-numeric: tabular-nums; }
.muted { font-size: var(--text-xs); color: var(--ink-2); }
.pager { margin-top: var(--sp-4); }
.empty { text-align: center; padding: var(--sp-7) 0; font-size: var(--text-sm); color: var(--ink-2); }
.coord { display: flex; gap: var(--sp-2); width: 100%; }
.dlg-tip { margin: 0 0 var(--sp-3); font-size: var(--text-xs); color: var(--ink-2); line-height: var(--leading-xs); }
.sub-title { margin: var(--sp-5) 0 var(--sp-2); font-size: var(--text-sm); font-weight: 800; color: var(--ink-1); }
.dim-tag { margin-right: var(--sp-1); }

/* 点位提交卡片 */
.submits { display: flex; flex-direction: column; gap: var(--sp-3); }
.submit {
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: var(--sp-3) var(--sp-4);
}
.submit-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
.sh-left { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; min-width: 0; }
.sh-left b { font-size: var(--text-sm); color: var(--ink); }
.submit-body { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-3); }
.kv {
    font-size: var(--text-xs); color: var(--ink-2);
    background: #FDF8EA; border: 1px solid var(--line);
    border-radius: var(--radius-4); padding: var(--sp-hair) var(--sp-2);
}
.kv b { color: var(--ink); font-weight: 700; }
.submit-comment { margin: var(--sp-3) 0 0; font-size: var(--text-xs); color: var(--ink-3); }
.submit-foot { display: flex; gap: var(--sp-2); margin-top: var(--sp-3); padding-top: var(--sp-3); border-top: 1px dashed var(--line); }

@media (max-width: 640px) {
    .search { width: 100%; }
    .bar-ops { width: 100%; }
    .coord { flex-direction: column; }
}
</style>
