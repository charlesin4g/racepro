# RacePro

> 面向越野跑与马拉松赛事的轻量级展示与管理平台：赛事广场公开浏览，独立后台集中维护。

![Node.js](https://img.shields.io/badge/Node.js-22.16%2B-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Version](https://img.shields.io/badge/version-见根目录%20VERSION-blue)

## 目录

- [项目简介](#项目简介)
- [快速开始](#快速开始)
- [技术栈与项目结构](#技术栈与项目结构)
- [环境配置](#环境配置)
- [数据库](#数据库)
- [开发指南](#开发指南)
- [测试](#测试)
- [API 接口](#api-接口)
- [日常维护与权限](#日常维护与权限)
- [赛事录入字段升级](#赛事录入字段升级)
- [安全须知](#安全须知)
- [相关文档](#相关文档)

## 项目简介

RacePro 由两部分组成：

- **赛事广场**：面向所有人的只读赛事浏览页面，不提供任何管理入口。
- **独立管理后台**：通过单独的登录界面完成赛事录入、编辑、上下架和密码修改。

服务只读取 PostgreSQL，不使用静态赛事回退；所有变更通过后台写入数据库后立即生效。

## 快速开始

在 Windows 上双击 `start-racepro.cmd`，**保持窗口打开**即可运行。默认服务只监听本机 `127.0.0.1:8787`。

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| 赛事广场 | <http://127.0.0.1:8787/> | 公开浏览，无管理入口 |
| 独立管理后台 | <http://127.0.0.1:8787/admin/> | 登录、录入、编辑、上下架及修改密码 |

> ⚠️ 原有 `/data` 和 `/races/new` 路径不再提供管理功能。建议收藏后台网址。
>
> ℹ️ 现有管理员须先确认密码协议，或经授权重置后才能登录。

## 技术栈与项目结构

- **前端**：React 19 + Vite 6 + React Router 7。用户端与后台是两个独立构建入口。
- **后端**：Node.js 22.16+，原生 HTTP 服务，通过 `pg` 访问 PostgreSQL。
- **数据库**：PostgreSQL，核心表为 `public.races`、`race_groups` 与 `race_editor`。

```text
racepro/
├── frontend/
│   ├── src/          # 用户端页面与共享组件
│   ├── admin/        # 独立后台：独立 HTML、路由与登录界面
│   └── dist/         # 构建产物（其中 admin/ 子目录仅供后台使用）
├── backend/
│   ├── server.mjs    # HTTP 服务入口
│   ├── *.sql         # 建表 / 升级 / 回滚脚本
│   └── .env.local    # 本地数据库配置（已忽略，切勿提交）
├── docs/             # API、导入与版本约定文档
├── scripts/          # 发布与部署脚本
├── start-racepro.cmd # Windows 一键启动脚本
├── compose.yaml / Dockerfile / DEPLOY.md  # 部署相关
└── README.md
```

> 💡 直接打开 `frontend/dist/RacePro.html` 会提示需通过本地服务访问。

## 环境配置

设置以下环境变量，或将示例替换为实际值后保存到仅本人可读的 `backend/.env.local`（该文件已被 Git 忽略）。**同名环境变量优先于本地文件**；自动化测试使用独立的内存数据库，不读取这些连接配置。

```dotenv
RACEPRO_DB_HOST=db.example.invalid
RACEPRO_DB_PORT=5433
RACEPRO_DB_NAME=example_db
RACEPRO_DB_USER=example_user
RACEPRO_DB_PASSWORD=replace_with_local_password

# 头像 S3 存储（详见 .env.example；勿提交真实密钥）
RUSTFS_API_URL=http://127.0.0.1:9000
RUSTFS_ACCESS_KEY=replace_with_access_key
RUSTFS_SECRET_KEY=replace_with_secret_key
RUSTFS_BUCKET=racepro
RUSTFS_REGION=us-east-1
```

## 数据库

- `backend` 通过 `pg` 访问由环境变量或 `backend/.env.local` 指定的数据库，使用 `public.races`、`race_groups` 和 `race_editor`。环境变量优先于本地文件。
- 用户头像保存在 RustFS（S3 兼容，path-style）桶 `RUSTFS_BUCKET`（默认 `racepro`），数据库 `public.racepro_profiles` 仅存相对对象 key（`avatars/<userId>/<uuid>.<ext>`），浏览器头像 URL 统一为站点相对路径 `/api/v1/avatars/<相对 key>`，由后端用 S3 凭据带签名读取对象，不依赖 RustFS 桶匿名读策略；旧版浏览器 data URL / 完整 URL / 本地路径继续兼容。`public.racepro_profiles` 同时保存姓名、手机号、性别、年龄、身高、身份证号、地址与紧急联系人等信息，身份证号只在写入时接收明文，查询与保存响应仅返回脱敏结果。上线前须在目标库执行 `backend/profile-up.sql` 创建表并补齐新增列、执行 `backend/roles-up.sql` 为跑者账号建立大小写不敏感全局唯一索引（脚本均可重复执行）。
- 密码可通过 `RACEPRO_DB_PASSWORD` 配置，也可由 `%APPDATA%\postgresql\pgpass.conf` 或 `PGPASSFILE` 指定的受限文件提供。**`backend/.env.local` 已忽略，禁止提交密码**。连接失败时服务停止启动。
- 旧的 `backend/data/races.sqlite` 原样留存，不导入、不回退。**启动不建表、不写示例数据**。
- 目标库须已执行 `backend/editor-up.sql` 创建一对一扩展表 `public.race_editor`；启动需要此表。可在 `backend` 执行 `node check-postgres.mjs` 只读核对版本和字段。
- 没有扩展行时沿用原赛事信息；`hidden = true` 时公开列表不显示，详情返回 `404`。
- 公开扩展信息包含主办方、报名开始日期、方式、费用、推荐星级及有效的 HTTP / HTTPS 官网与来源链接。**审核状态仅管理端可见**，公开接口不返回内部备注、版本或上下架字段。
- 装备管理：装备库保存在 `public.race_gear`，赛事强制装备勾选保存在 `public.race_gear_checklist`，训练 `public.race_trainings` 与成绩 `public.race_results` 通过可空列 `gear_id` 关联装备（删除装备只解除关联）。上线前须在目标库执行 `backend/gear-up.sql` 创建装备表、清单表并补齐 `gear_id` 列（脚本可重复执行）。
- 实库禁止在线开户，只接受唯一 `admin` 的 `racepro-scrypt-v1` 格式；未知密码格式将拒绝登录。`backend/editor-down.sql` 拒绝删除非空扩展表，回滚前须先停用依赖此表的服务。

## 开发指南

新环境运行后端请使用 Node.js **22.16 或更高**的兼容版本；执行统一部署或移动端原生同步（`@capacitor/cli` 9）的构建环境需使用 Node.js **24+**（部署脚本默认使用远端 `<REMOTE_ROOT>/tools/node24` 的独立工具链，不覆盖系统 Node）。

**生产 / 构建运行：**

```sh
# 1. 构建前端（用户端 + 后台 + 离线处理）
cd frontend
npm ci
npm run build

# 2. 启动后端服务
cd ../backend
npm ci
npm start
```

**开发模式：**

```sh
cd frontend
npm run dev        # 用户端开发服务器
npm run dev:admin  # 后台开发服务器
```

两个开发服务器都把 API 代理到本机 `8787`。后台开发入口为 <http://localhost:5174/admin/>。

## 测试

后端自动化测试使用 PGlite 在进程内启动临时数据库，并通过本机 PostgreSQL wire 连接供测试服务访问。每个 fixture 都是全新的内存数据库，测试结束即销毁；无需安装或配置 PostgreSQL，也无需填写数据库凭据。在 `backend` 目录运行：

```sh
npm test
```

覆盖内容：账号初始化、登录 / 注销、接口权限、记录校验、上下架、版本冲突、来源证据审核与服务重启。PGlite 适合日常本地验证；它不能替代真实 PostgreSQL 上对行锁、咨询锁及并发事务行为的集成验证。

构建前端后，安装 Edge 和 `playwright-core`，还可在 `backend` 执行 `node browser.cjs` 验证打包后的双端交互。

## API 接口

### 公开接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/races` | 赛事列表（只读） |
| `GET` | `/api/v1/races/{id}` | 赛事详情（只读） |

### 认证接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/auth/session` | 查询登录状态（含 `role`） |
| `POST` | `/api/v1/auth/register` | 跑者自助注册（固定 `runner` 角色，不接受客户端指定角色） |
| `POST` | `/api/v1/auth/login` | 登录（管理员或跑者） |
| `POST` | `/api/v1/auth/logout` | 注销 |
| `POST` | `/api/v1/auth/setup` | 仅用于隔离测试 |

- 所有写请求须提供**同源 Origin** 和 JSON；原生移动端 App（`CapacitorHttp`，无浏览器 Origin）在携带 `X-RacePro-Client: native` 请求头时由网关与后端按原生客户端放行，仍须通过会话 Cookie 鉴权。
- 登录后使用 `HttpOnly` 会话 Cookie（`Path=/api/v1; SameSite=Strict; Max-Age=28800`），有效期 **8 小时**；会话保存在数据库 `public.user_sessions`（只存 token 摘要与密码指纹），服务重启不会使已登录会话失效，退出或到期后需要重新登录。

### 个人信息接口

登录后可在独立页面 `/profile` 维护个人信息：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/profile` | 读取昵称、头像、姓名、手机号、性别、年龄、身高、地址、紧急联系人，身份证号仅返回 `hasIdCard` 与 `idCardMasked` |
| `PUT` | `/api/v1/profile` | 保存个人信息；未提交字段沿用原值以兼容旧版昵称/头像调用，身份证号仅在填写时提交新明文 |
| `POST` | `/api/v1/profile/avatar` | 上传圆形头像图片 |

- 个人信息字段校验：手机号须为 11 位大陆手机号；身份证号须为通过校验位的 18 位居民身份证号；年龄 1–120 岁、身高 100–250 cm；姓名、性别、年龄、身高、身份证号、紧急联系人姓名与手机号为必填，地址选填。
- `GET`/`PUT` 响应均不回传身份证号明文，页面编辑状态下才接收明文输入，且不写入浏览器本地缓存。

### 个人数据与业务接口

以下接口均需登录会话，按会话中的 `user.id` 归属且仅本人可见（管理员与跑者账号均可使用个人数据接口）；完整路由与字段校验以 `backend/server.mjs` 及各领域模块为准：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET`/`POST` | `/api/v1/me/races` | 个人赛事列表 / 加入个人赛事 |
| `PUT`/`DELETE` | `/api/v1/me/races/{raceId}` | 更新所选参加组别 / 移出个人赛事 |
| `GET` | `/api/v1/me/races/migration-status` | 本地旧收藏迁移状态 |
| `POST` | `/api/v1/me/races/migrate/dry-run`、`/api/v1/me/races/migrate/apply` | 本地旧收藏迁移差异预检 / 幂等应用 |
| `GET`/`POST` | `/api/v1/results` | 个人成绩列表 / 新建（`GET /api/v1/results/summary` 为 PB 汇总，`POST /api/v1/results/import-url` 为来源 URL 导入） |
| `PUT`/`PATCH`/`DELETE` | `/api/v1/results/{id}` | 更新 / 删除个人成绩 |
| `POST` | `/api/v1/results/{id}/track` | 上传 GPX 轨迹（`GET .../track/file` 下载、`GET .../track/splits` 分段、`DELETE .../track/delete` 删除） |
| `GET`/`POST` | `/api/v1/trainings` | 训练打卡列表 / 新建 |
| `PUT`/`PATCH`/`DELETE` | `/api/v1/trainings/{id}` | 更新 / 删除训练打卡 |
| `GET`/`POST` | `/api/v1/gear` | 装备库列表 / 新建 |
| `PUT`/`PATCH`/`DELETE` | `/api/v1/gear/{id}` | 更新 / 删除装备（`GET /api/v1/gear/{id}/usage` 为使用明细） |
| `GET`/`PUT` | `/api/v1/gear/checklist` | 赛事强制装备清单勾选读取 / 保存 |
| `POST` | `/api/v1/gear-photos` | 上传装备照片（返回 `photoKey` / `photoUrl`；`GET /api/v1/gear-photos/{userId}/{file}` 仅本人可读） |
| `GET`/`POST` | `/api/v1/race-photos` | 赛事照片列表 / 上传（`GET /api/v1/race-photos/{id}/file` 读取） |
| `DELETE` | `/api/v1/race-photos/{id}` | 删除赛事照片 |
| `GET` | `/api/v1/races/{id}/result-stats` | 同场成绩分布 / 百分位（登录只读） |
| `GET` | `/api/v1/races/{id}/reviews` | 公开赛事口碑列表（无需登录，可携带会话识别本人点评） |
| `PUT`/`DELETE` | `/api/v1/races/{id}/review` | 跑者创建或更新 / 删除本人点评（需该赛事完赛成绩） |

### 管理接口

`/api/v1/admin/races` 下的所有接口均要求有效管理员会话：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/admin/races` | 查询 |
| `POST` | `/api/v1/admin/races` | 新增 |
| `PUT` | `/api/v1/admin/races/{id}` | 按 ID 更新（需传 `version` 防止覆盖其他窗口的修改） |
| `PATCH` | `/api/v1/admin/races/{id}` | 按 ID 设置 `hidden` |
| `GET`/`POST` | `/api/v1/admin/races/{id}/import-evidence` | 查看导入来源证据 / 人工选定采用值 |
| `GET`/`POST`/`DELETE` | `/api/v1/admin/ai-import-keys[/:id]` | AI 导入专属密钥管理（旧单密钥端点 `GET /api/v1/admin/ai-import-key` 保留查询，写操作已停用返回 410） |
| `GET` | `/api/v1/admin/quality-summary`、`/api/v1/admin/accounts`、`/api/v1/admin/audit-log` | 运营质量汇总 / 跑者账号列表 / 管理员审计日志（另有 `POST /api/v1/admin/accounts/{id}/reset-password` 重置跑者密码） |
| `GET`/`POST` | `/api/v1/admin/reviews`、`/api/v1/admin/reviews/{id}/hide` | 赛事口碑列表 / 隐藏或恢复评价 |

- AI 新建接口会自动设置审核状态；兼容导入程序使用旧 `POST` 接口时，来源类型为 `AI 抓取` 或 `每日赛事检索(补录)` 也会自动设为 `auto_fetched`。
- AI 抓取导入使用专用 Bearer Key，详见 [`docs/ai-import-api.md`](docs/ai-import-api.md)。

## 日常维护与权限

- 通过后台手动录入赛事，支持多组别、编辑、下架和恢复；保存立即生效，草稿仅在当前标签页临时保存。
- 公开详情隐藏内部备注，下架记录只在后台可见；报名状态由管理员更新。
- 管理员与跑者角色权限已启用：跑者可通过 `POST /api/v1/auth/register` 自助注册（固定 `runner` 角色），管理员账号仍仅由本机初始化且不开放注册；管理员同样可使用个人赛事、成绩、训练与装备等个人功能。站内报名、通知订阅、邮件与多人协作权限暂未启用。
- 外部赛事采集由外部执行者通过专用 AI 导入接口（Bearer Key）写入，仓库内不含常驻抓取器或定时任务。

## 赛事录入字段升级

以下顺序与 [`DEPLOY.md`](DEPLOY.md)「检查并同步数据库」及 `scripts/deploy.sh` 的自动迁移列表保持一致（`DEPLOY.md` 为唯一维护来源）；除 `backend/editor-up.sql` 外均为幂等脚本，可重复执行。**新库**从 `editor-up.sql` 开始按序执行，已有库升级前也应按序补齐缺失脚本：

1. `backend/editor-up.sql`：**新库**创建 `public.race_editor`（该脚本不可重复执行；表已存在时跳过）。
2. `backend/editor-details.sql`：补齐 `race_editor` 的 `organizations`、`register_start_at`，以及 `race_groups` 的 `early_bird_fee`、`editor_options`；同时创建/升级 `public.ai_import_keys_v2`（旧 `public.ai_import_keys` 保留为单键镜像）。该脚本依赖 legacy 表 `public.ai_import_keys`，缺失时统一部署前置检查会拒绝继续。
3. `backend/editor-review-recommendation.sql`：增加审核状态和推荐星级。
4. `backend/editor-review-auto-import.sql`：为后续同来源的直接写入设置审核状态（只维护触发器/函数，不改写已有个人审核记录）。如需回填历史 `每日赛事检索(补录)` 记录，仅在确认后由人工一次性执行 `backend/editor-review-auto-import-backfill.sql`；统一部署不会自动重跑该数据回填。
5. `backend/editor-ai-import.sql`：扩展审核状态约束并创建 `public.race_import_identities`、`public.race_import_evidence`（AI 导入与管理端导入证据查询依赖这些表）。
6. `backend/profile-up.sql`：创建 `public.racepro_profiles` 并补齐个人资料列（启动时强校验）。
7. `backend/roles-up.sql`：为账号建立大小写不敏感全局唯一索引（启动时强校验）。
8. `backend/results-up.sql`：**所有环境**在升级到含个人成绩功能的版本前，确认 `public.race_results` 是个人成绩表结构并执行该脚本；启动时会核对 `user_id`、`race_name` 等列，结构不匹配将直接拒绝启动。注意线上旧库可能存在同名的赛事成绩统计表（`id uuid, race_id text, year integer, stats jsonb, podium jsonb, distribution jsonb`），`CREATE TABLE IF NOT EXISTS` 会静默跳过旧表；需由数据库负责人先备份/迁移旧表数据并移除旧表，再执行 `backend/results-up.sql`。`backend/results-down.sql` 会拒绝删除非空表。
9. `backend/photos-up.sql`：创建 `public.race_photos` 赛事照片表（启动时强校验）。
10. `backend/trainings-up.sql`：创建 `public.race_trainings` 训练打卡表（启动时强校验）。
11. `backend/race-my-races-up.sql`：创建/复用 `public.race_my_races` 与 `public.race_user_migrations` 迁移标记表（启动时强校验）。
12. `backend/accounts-up.sql`：创建或补齐 `public.user_sessions`、`public.auth_attempts`、`public.admin_audit_log` 以及 `users` 的 `must_change_password`、`created_at` 等列（启动时强校验）。
13. `backend/reviews-up.sql`：创建 `public.race_reviews` 赛事口碑表（启动时强校验）。
14. `backend/gear-up.sql`：**所有环境**在升级到含装备管理功能的版本前执行：创建 `public.race_gear` 与 `public.race_gear_checklist`，并为 `public.race_trainings`、`public.race_results` 补齐可选外键列 `gear_id`（全部使用 `IF NOT EXISTS`，脚本可重复执行）。启动时会核对装备表结构与唯一索引，不匹配将拒绝启动。

要点：

- 审核状态默认为**未审核**；推荐星级可空，仅允许 **1 ~ 5 星**。回退应用时保留新增列和触发器。
- 报名开放保留原日期，另存可选的北京时间；报名截止按北京时间转换为带时区时间戳，起跑时间按北京时间录入。
- 按顺序汇总组别名称和距离，爬升取首组，名额合计已填组别。
- 公开报名费取早鸟价和正常价中的最低值。
- ITRA 积分由管理员维护并向用户公开展示。
- 团报价、特殊价格、UTMB 和自定义完赛积分仅供管理端维护，允许 `0`，清空后保存可移除。资格积分仍表示报名条件。

## 安全须知

- 当前为**单机 HTTP 服务**，不要将服务或开发代理直接转发到公网。
- 只有明确授权覆盖现有管理员凭据后，可信操作者才可在项目根目录**交互运行**：

```sh
.runtime\node.exe backend\reset-admin.mjs
```

- 该工具要求现有用户名、两次新密码和确认短语，输入会被隐藏。更新 `public.users` 的密码可能影响共用此账号的其他服务。
- **不要通过聊天、命令参数或日志传递密码**。

## 相关文档

- [部署与快速发布（统一入口 `scripts/deploy.sh`）](DEPLOY.md)
- [快速部署说明](docs/staging-deploy.md)
- [AI 抓取赛事导入 API](docs/ai-import-api.md)
- [每日赛事检索来源](docs/daily-race-import-sources.md)
- [每日赛事检索任务](docs/daily-race-import-task.md)
- [版本与发布约定](docs/versioning.md)
