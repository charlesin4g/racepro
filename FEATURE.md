# RacePro 功能与规划

> 核查日期：2026-12-31。本文是对仓库代码的静态盘点与规划讨论稿，不是上线说明、排期或功能承诺。

## 核查范围与前提

- 静态核查对象：`origin/main` HEAD `3eb4c8088c1eedca06be8fb9f6f82e07ce38058d`（2026-12-31），主检出 `/Users/torolleys/Documents/kong-workspace/forgejo/racepro` 当前分支 `main` 与该提交一致。
- 上一版核查日期为 2026-12-24（基线 `9544303`）；本版按之后进入 `origin/main` 的提交更新「已完成」「现有边界」「进行中」「未来规划」，并纳入阶段 03 训练管理首版实现。
- 核查依据：受检提交中的前端、移动端、管理后台、后端、SQL 迁移与项目文档。
- 未核验：生产数据库实际表结构与数据、线上部署版本、外部定时任务及组织级 Items 看板。**进入 `origin/main` 不等于已部署到生产**。

## 产品主线

以赛事信息为起点，沿跑者的使用路径逐步连接个人参赛、成绩回顾和训练准备：

1. **发现赛事**：浏览、搜索和筛选赛事与组别，前往主办方渠道报名。
2. **管理参赛**：把关注的比赛纳入个人赛事，标记实际参加组别。
3. **沉淀成绩**：记录并回顾每场比赛的结果。
4. **安排训练**：围绕目标赛事规划与记录训练。

```mermaid
flowchart LR
    A[发现赛事] --> B[管理参赛]
    B --> C[沉淀成绩]
    C --> D[安排训练]
```

第 1–4 步均已有代码实现（阶段 03 训练管理首版为 2026-12-31 新增），是否部署到生产须另行核实。

## 已完成

以下仅指受检提交中可见的代码能力；是否部署到生产须另行核实。

### 用户端与管理端

- **桌面赛事广场**：赛事列表与详情、统计、关键字搜索，按类型、地区、距离、报名状态（默认勾选「报名中」）筛选和排序、分页加载、外部报名链接、地图与分享；见 `frontend/src/pages/RaceList.jsx`、`RaceDetail.jsx`、`frontend/src/api.jsx`。
- **首页与主题**：新首页总览；全站（桌面端、admin、移动端）固定使用「山野日历」主题，不再提供经典主题与主题切换（原 `racepro-theme` 持久化与跨标签同步已移除）；见 `frontend/src/pages/RaceOverview.jsx`、`frontend/src/theme.css`、`mobile/src/auth.jsx`、`mobile/src/components/MobileLayout.jsx`。
- **跑者自助注册与角色权限**：跑者账号自助注册（`POST /api/v1/auth/register` 固定 `runner`、拒绝客户端指定角色、密码加盐 scrypt 哈希）、管理员/跑者角色矩阵、集中式 hash 路由表与 `RequireRole` 路由守卫、账号名注册频率限制；见 `backend/auth.mjs`、`frontend/src/data/roles.js`、`frontend/src/components/RequireRole.jsx`、`frontend/src/pages/RegisterPage.jsx`、`mobile/src/pages/MobileRegisterPage.jsx`。
- **个人赛事与参赛组别（阶段 01，2026-12-31）**：登录后加入/移出个人赛事、多选实际参加组别；**个人赛事已服务端化**：`public.race_my_races`、`GET/POST /api/v1/me/races`、`PUT/DELETE /api/v1/me/races/:raceId`，按账号保存、仅本人可见、同一用户同一赛事唯一（`selected_groups` 存组别名称）；`/#data-migration` 本地数据迁移向导：先下载备份、dry-run 差异预览（服务端权威优先）、幂等应用，默认不清理 `race-assistant-my-races-v1`（仅显式勾选且全部成功、无跳过条目时清理），迁移完成后写入 `race_user_migrations` 标记，跨端共享；`/#my-races` 增加迁移提示条与加载/错误态；见 `backend/race-my-races.mjs`、`backend/race-my-races-up.sql`、`backend/isolated-store.mjs`、`frontend/src/data/myRaces.js`、`frontend/src/pages/DataMigration.jsx`、`frontend/src/context/AppContext.jsx`、`mobile/src/myRaces.js`、`mobile/src/myRacesStore.js`。
- **个人成绩（服务端，按账号保存）**：`GET/POST/PUT/DELETE /api/v1/results[/:id]`，按 `user_id` 归属、软校验 `race_id`；同一用户同一赛事只允许一条成绩（部分唯一索引 `race_results_user_race_idx`，重复创建返回 409 `code: duplicate`）；枪声成绩与净成绩分开、净距离/净爬升/净下降、`status`（finished/dnf/dns/dq）、公路与越野名次（总/性别/组别 × 枪声/净成绩 + 人数）、ITRA 表现分、备注；查看态与编辑态分节卡片；见 `backend/results.mjs`、`backend/results-up.sql`、`frontend/src/data/results.js`、`resultPresentation.js`、`resultDraft.js`。
- **训练管理（阶段 03 首版，2026-12-31）**：仅手动打卡，按账号保存在服务端 `public.race_trainings`（`GET/POST/PUT/DELETE /api/v1/trainings[/:id]`，登录用户以会话 `user.id` 归属、仅本人可见）；字段契约：日期必填且不允许未来日期、类型（跑 / 越野 / 力量 / 休息）、距离 km（两位小数）、时长 min、爬升 m、RPE 1–10 整数、备注 ≤1000 字；`/#training` 页提供日历（月历网格、按日打卡条与「+」预填日期、上下月与回到本月）、列表（按日期倒序分组）、周汇总（按自然周统计次数/距离/时长/平均 RPE）三视图、日期范围（本周/本月/全部）与类型筛选、手动打卡抽屉（新建/编辑/删除、未保存改动二次确认）及空/加载/错误态；主导航与账号菜单均有「训练管理」入口；见 `backend/trainings.mjs`、`backend/trainings-up.sql`、`backend/isolated-store.mjs`、`frontend/src/pages/Training.jsx`、`frontend/src/components/TrainingDrawer.jsx`、`frontend/src/data/trainings.js`、`frontend/src/data/trainingCalendar.js`。**首版不含**计划/完成拆分、目标赛事关联、趋势/PB/负荷估算、设备同步与提醒。
- **装备管理（2026-12-31）**：桌面端装备库，按账号维护 `public.race_gear`（名称、品牌、型号、类别、购入日期、价格、寿命里程/爬升阈值、状态 active/retired、备注），累计里程/爬升/次数与寿命进度由服务端聚合；`/#gear` 提供类别/状态筛选、退役折叠、新建/编辑抽屉（含状态设为退役/恢复为在用、未保存改动二次确认）、详情抽屉（关联训练与成绩明细、删除二次确认，删除只解除关联）；训练与个人成绩表单可选关联在用装备，查看态显示装备名并可跳转 `/#gear?detail=<id>`；个人赛事详情嵌入强制装备清单（按已选组别解析公开详情「参赛要求」文本，支持勾选与失败重试，仅作赛前提示）；接口为 `GET/POST /api/v1/gear`、`GET/PUT/DELETE /api/v1/gear/:id`、`GET /api/v1/gear/:id/usage`、`GET/PUT /api/v1/gear/checklist`，勾选状态存 `public.race_gear_checklist`；见 `backend/gear.mjs`、`backend/gear-up.sql`、`backend/isolated-store.mjs`、`frontend/src/pages/Gear.jsx`、`frontend/src/components/GearDrawer.jsx`、`frontend/src/components/GearChecklist.jsx`、`frontend/src/data/gear.js`。
- **GPX 轨迹与统计**：越野成绩可上传/替换/删除 GPX，自动回填统计（固定参数 `GPX_FILTER`：位置窗口 3 三角加权+中值、0.25m 去重、1m 锚点位移、尖刺剔除、3m 升降迟滞）、每公里分段（按需从已保存轨迹计算，`GET /api/v1/results/:id/track/splits`，无时间戳不伪造）、轨迹卡片合并（展开全屏弹窗、宽屏地图与分段左右并排）、下载与回填消息；见 `backend/gpx-stats.mjs`、`backend/server.mjs`、`frontend/src/components/TrackMap.jsx`、`TrackSplits.jsx`、`frontend/src/data/gpx.js`。
- **赛事照片（个人相册）**：个人赛事详情内按 `raceId` 上传（批量、单赛事上限）、查看、灯箱切换与删除，仅本人可见；见 `backend/photos-schema.mjs`、`backend/photos-up.sql`、`frontend/src/data/photos.js`、`photoBatch.js`。
- **个人资料与头像**：昵称、姓名、手机号、性别、年龄、身高、证件、地址及紧急联系人维护，新增 ITRA ID / ITRA Index / ITRA 表现分（个人历史最高）；头像 1MB 上限、手工圆形裁剪、保持原始宽高比、S3 兼容代理读取；见 `backend/profile.mjs`、`backend/profile-up.sql`、`frontend/src/pages/Profile.jsx`、`frontend/src/data/profile.js`。
- **版本说明时间线**：页脚版本号可点击进入 `/#releases`；`scripts/generate-releases.mjs` 从 git 历史（feat/fix 约定式标题，排除 deploy/release/ops/ci/infra scope）自动生成，同步脚本随 `scripts/deploy.sh` 在发布时持久化到远端 `staging-dev/release-history.json`；见 `frontend/src/pages/Releases.jsx`、`docs/versioning.md`、`DEPLOY.md`。
- **移动端**：独立用户端路由、底部导航、赛事筛选与无限加载、详情与组别、登录/注册；「我的赛事」登录后读写服务端 `/api/v1/me/races`，未登录保留本地收藏 `racepro:my-races:v1`（列表标注「未同步」），并提供 `/data-migration` 本地数据迁移页；**暂无成绩维护与训练页面**；见 `mobile/src/App.jsx`、`mobile/src/pages/*`、`mobile/src/myRaces.js`、`mobile/src/myRacesStore.js`。
- **独立管理后台**：登录、赛事录入与编辑、组别/报名/来源/审核/推荐维护、上下架及批量上下架、赛事记录后端分页（`GET /api/v1/admin/races`、表格行数随页面自适应）、导入证据人工选定、AI 导入密钥管理、修改密码；见 `frontend/src/admin/AdminApp.jsx`、`frontend/admin/DataMaintenance.jsx`、`NewRace.jsx`、`AiImportKey.jsx`、`Password.jsx`。

### 后端与数据

- **公开与管理 API**：`GET /api/v1/races`、`GET /api/v1/races/:id`；认证（登录/注册/登出、会话 `role`）；个人资料与头像；个人赛事（`/api/v1/me/races` 及 migrate/dry-run、migrate/apply、migration-status）；个人成绩与 GPX 轨迹/分段；训练打卡 CRUD；装备 CRUD、使用明细与强制装备清单（`/api/v1/gear`、`/api/v1/gear/:id`、`/api/v1/gear/:id/usage`、`/api/v1/gear/checklist`）；赛事照片；管理端赛事 CRUD、上下架、来源证据、导入密钥；见 `backend/server.mjs`、`backend/auth.mjs`、`backend/public-store.mjs`、`backend/isolated-store.mjs`、`backend/gear.mjs`。
- **外部结构化赛事导入**：接收外部已整理赛事，进行身份匹配、来源证据、冲突审核、人工值保护和组别字段保守回填；见 `backend/ai-import.mjs`、`backend/ai-import-keys.mjs`、`backend/private-ai-import.mjs`、`backend/admin-proxy.mjs`、`docs/ai-import-api.md`。代码内未见完整自动联网采集或由大模型自行生成内容的流程。
- **持久化模型**：`races`、`race_groups`、`race_editor`、`race_import_identities`、`race_import_evidence`、`racepro_profiles`、`ai_import_keys_v2`、`users`（含角色）、`race_my_races`、`race_user_migrations`、`race_results`、`race_photos`、`race_trainings`、`race_gear`、`race_gear_checklist`（另含 `race_trainings.gear_id`、`race_results.gear_id` 关联）；见 `backend/race-my-races-up.sql`、`backend/results-up.sql`、`backend/photos-up.sql`、`backend/roles-up.sql`、`backend/profile-up.sql`、`backend/trainings-up.sql`、`backend/gear-up.sql`、`backend/editor-*.sql`。
- **每日检索指引**：`docs/daily-race-import-task.md`、`docs/daily-race-import-sources.md` 描述外部执行者的检索、核实和回写要求。
- **发布与部署工具**：`scripts/deploy.sh`（按上次发布 sha..本次源码自动生成版本说明、按 feat 提交自动提升基础版本 patch、高德地图 Key 构建配置、精简部署流程）、`docs/versioning.md`、`DEPLOY.md`、`docs/staging-deploy.md`、`stage.mjs`。

## 现有边界

- **个人赛事已服务端化**：桌面与移动端登录后使用 `GET/POST /api/v1/me/races` + `PUT/DELETE /api/v1/me/races/:raceId`（`race_my_races` 表，按账号、跨设备）；旧 `race-assistant-my-races-v1` / `racepro:my-races:v1` 不再自动当作账号数据，需经迁移向导（`/#data-migration` 或移动端 `/data-migration`）迁移；本地旧键保留不动，除非用户显式勾选清理。
- **跨端状态**：登录用户的个人赛事与迁移完成标记（`race_user_migrations`）桌面与移动端共享；移动端未登录仍使用独立本地收藏 `racepro:my-races:v1` 并标注「未同步」，登录后切换为服务端列表；移动端未见成绩编辑与训练页面。
- **成绩旧数据迁移未做**：`/#data-migration` 与移动端 `/data-migration` 仅迁移本地**个人赛事**（`race-assistant-my-races-v1` / `racepro:my-races:v1`）；旧本地**成绩**记录没有迁移入口。个人赛事迁移只迁移赛事与所选组别，不移除本次范围内的成绩、照片与训练数据。
- **训练首版边界**：阶段 03 训练管理首版已实现（手动打卡 + 日历/列表/周汇总 + 正文筛选）；阶段 04-A 已补齐周跑量趋势（含 4 周滚动均值，近 12 周）、训练负荷估算（周负荷 Σ 距离/时长×RPE、4 周均值、急性:慢性比、按距离/按时长切换、「估算值，非医学建议」常驻）、周汇总口径说明（全部日期、类型筛选生效）与周柱/数据表下钻该周训练；个人赛事详情新增只读「赛前 4 周训练」摘要（开赛日前 28 天次数与累计距离）。**未实现**：计划/完成拆分、目标赛事关联、设备同步与提醒（Q8 暂缓）。移动端未见训练页面。
- **PB（个人最佳）过渡口径**：`race_results` 新增 `standard_group`（`5 / 10 / 半马 / 全马 / 50 / 100 / 其他`）；PB 用 finished 且 `COALESCE(net_time, gun_time)` 非空的手动成绩按标准距离组别取最短用时（净成绩优先回退枪声、支持 >24h、空组别不参与），`GET /api/v1/results/summary` 单次聚合查询返回；`verified` 列沿用阶段 04-B 既有字段与来源规则，UI 明确标注「未验证」自报成绩，待 04-B 验证流程收紧为仅已验证。PB 展示在个人赛事详情「我的成绩」面板与我的赛事列表页 hero 概览卡，不新增独立成绩入口。
- **成绩 AI 识别暂缓**：个人成绩 `source` 字段允许 `ai_import`，但当前无成绩单 AI 识别或导入接口/页面；按 2026-12-26 记录 AI 识别保留为后续功能，暂不实现。
- **互联网成绩抓取未做**：无来源白名单、多源一致验证或管理端成绩来源核对工作台（`docs/feature-pages-design.md` P3-A 为设计稿）。
- **报名与服务边界**：官方报名链接为外部跳转，站内报名、开放注册（仅跑者自助注册已开放）、通知订阅、邮件和多人权限未启用，见 `README.md`。
- **路由形态**：桌面端个人页仍使用 hash 路由（`/#my-races`、`/#my-race/:id`、`/#training`、`/#gear`、`/#data-migration`、`/#register`、`/#releases` 等，`/my-races` 重定向到 `/#my-races`），桌面端 hash → path 迁移为独立后续阶段，未排期。移动端使用 path 路由（`/`、`/races/:id`、`/my-races`、`/data-migration`、`/login`、`/register`），不使用 hash。
- **调度边界**：仓库内未发现实际 cron 配置或常驻定时执行器；`docs/daily-race-import-task.md` 明确“单次运行完成本轮搜索与录入，不自行另建定时任务”。

## 进行中

- **跨端功能页面（阶段 04 剩余，未实现）**：`docs/feature-pages-design.md`（2026-12-24）记录 owner Q1–Q9 决策后的页面设计稿。其中阶段 00（注册与角色底座）、阶段 01（个人赛事服务端化与本地迁移向导）、阶段 02「赛事成绩首版」、阶段 03「训练管理首版」已落地；阶段 04-A 已全部落地（周跑量趋势、负荷、PB、赛前 4 周训练摘要，PB 为未验证过渡口径）；阶段 04-B 已实现成绩来源字段与成绩页 URL 导入，来源白名单/多源核对工作台仍为设计稿。
- **未决 owner 决策**：设计稿第 8 节 R2–R7 仍待拍板（移出个人赛事是否连带删除或保留成绩、跑者密码找回与管理员风控界面、移动端底部导航与主题入口、抓取来源白名单与合规责任人、hash→path 迁移窗口、注册风控强度/人机验证）。
- **事项看板**：`#142`「开发个人成绩功能」在 Orca 看板仍为 `Planned`，但阶段 02 个人成绩已在 `origin/main` 实现（见「已完成」）；是否关闭/改写待维护人确认。

## 未来规划

以下顺序、字段与交互均为**建议**，尚未确认立项，不含上线时间或交付承诺；详细页面设计见 `docs/feature-pages-design.md`。

### 建议顺序与依赖

| 阶段 | 内容 | 现状 | 前置依赖 |
| --- | --- | --- | --- |
| 00 角色与权限底座 | 跑者自助注册、集中式路由与角色守卫 | **已实现** | — |
| 01 个人赛事服务端化与本地迁移 | 个人赛事/组别服务端存储、按账号隔离、跨设备；`/api/v1/me/races`、`/#data-migration` 备份 + dry-run diff + 幂等迁移 | **已实现**（2026-12-31，桌面与移动端，见「已完成」） | 现有登录会话与角色底座 |
| 02 赛事成绩首版 | 服务端成绩、CRUD、结构化字段、校验、GPX 与照片 | **已实现**（见「已完成」）；剩余：旧本地数据迁移 | 现有认证；迁移属阶段 01 |
| 03 训练管理首版 | 手动打卡（日期、类型、距离、时长、爬升、RPE、备注）、日历+列表+周汇总 | **已实现**（2026-12-31，见「已完成」）；剩余：目标赛事关联 | 阶段 01 的个人数据归属；与成绩联动依赖阶段 02 |
| 04-A 趋势 / PB / 负荷 | 周跑量与 4 周滚动均值、按标准距离组别 PB、周负荷与急性:慢性比 | **已实现（过渡口径）**：周跑量趋势（4 周滚动均值）与训练负荷/急性:慢性比嵌入 `/#training` 周汇总；PB 按标准距离组别取最短用时（净成绩优先回退枪声，暂以未验证手动成绩计算并标注）；赛前 4 周训练摘要 | 阶段 02、03 的稳定数据；仅已验证成绩的紧缩依赖 04-B |
| 04-B 互联网成绩抓取与多方验证 | 来源白名单、≥2 独立来源一致才确认、冲突待人工复核、出处标注、管理端核对工作台 | **部分实现**：成绩来源字段（manual/ai_import/web_import）与成绩页 URL 单次导入；白名单/多源核对工作台未实现 | 阶段 00、02；合规方案独立立项 |
| 独立后续 | 桌面端 hash → path 路由迁移与旧 hash 重定向（移动端已是 path 路由） | **未实现**（仅桌面端） | 阶段 00–04 完成 |

### 训练管理

- **首版（已实现）**：`/#training` 手动打卡，类型（跑 / 越野 / 力量 / 休息）、距离 km、时长 min、爬升、RPE 1–10、备注；日历 + 列表 + 周汇总三视图与日期范围/类型筛选；服务端按账号保存（`/api/v1/trainings`）。见「已完成」。
- **已实现（阶段 04-A）**：周汇总视图内嵌入周跑量趋势（近 12 周 + 4 周滚动均值，仅计跑/越野距离）、训练负荷估算（按距离/按时长口径、4 周平均、急性:慢性比、RPE 缺失标注、免责声明常驻）、口径说明（全部日期、类型筛选生效）与周柱/数据表下钻；个人赛事详情 `#prep` 展示赛前 4 周训练次数与累计距离。
- **后续方向（未实现）**：关联目标赛事、周期目标与计划提醒；设备或第三方平台同步与运动数据分析（Q8 暂缓）。首版不含穿戴设备同步与提醒。

### 赛事成绩深化（未实现部分）

- **旧本地成绩迁移**：阶段 01 已实现个人赛事本地数据（`race-assistant-my-races-v1` 与 `racepro:my-races:v1`）的备份、dry-run 差异预览、幂等迁移；旧本地成绩数据仍无迁移入口。
- **后续方向（未实现）**：多组别或多次成绩、细分排名、证书附件（每公里分段已实现）；成绩单 AI 识别（暂缓，保留为后续功能）；个人最佳（PB）与赛前 4 周摘要已按 04-A 过渡口径实现（见「现有边界」）；成绩侧趋势（完赛次数/里程/爬升）列第二期。

### 仓库内文档索引

- 产品主线见本文开头；未来规划见本节，不引用仓库外的规划草稿。
- 仓库内既有文档：`README.md`、`docs/ai-import-api.md`、`docs/daily-race-import-task.md`、`docs/daily-race-import-sources.md`、`docs/versioning.md`、`docs/feature-pages-design.md`（阶段 00–04 页面设计稿）、`DEPLOY.md`、`docs/staging-deploy.md`。
