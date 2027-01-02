# RacePro 部署指南（统一发布流程）

RacePro 的快速部署与正式部署已合并为同一套流程，唯一入口是 `scripts/deploy.sh`（默认命令 `deploy`）。`scripts/deploy-test.sh` 保留为向后兼容别名，直接转发到 `scripts/deploy.sh`。

一次发布会自动完成：拉取最新 `origin/main`、以该提交的源码在 home-rocky 本机构建镜像、检查并同步数据库结构、替换 `racepro-web-1` 容器、执行健康检查与线上验收。流程不要求发布 ID、基线 SHA、DBA 确认或现场人工输入，也不创建额外的发布提交；本地工作区中未进入 `origin/main` 的改动不会参与发布。

## 快速开始

```sh
# 预览将在远端执行的脚本，不连接服务器、不修改任何内容
scripts/deploy.sh --dry-run

# 统一发布：拉取 origin/main、构建、同步数据库、替换容器并验收
scripts/deploy.sh

# 查看当前容器镜像、健康状态、环境摘要与线上 status.json
scripts/deploy.sh status

# 查看帮助
scripts/deploy.sh --help
```

默认通过免交互 SSH 连接 home-rocky：

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 -p 6000 root@127.0.0.1 true
```

可按部署环境覆盖以下变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RACEPRO_TEST_SSH_HOST` | `127.0.0.1` | SSH 主机 |
| `RACEPRO_TEST_SSH_PORT` | `6000` | SSH 端口 |
| `RACEPRO_TEST_SSH_USER` | `root` | SSH 用户 |
| `RACEPRO_TEST_REMOTE_ROOT` | `/data1/docker/racepro` | 远端部署根目录 |
| `RACEPRO_TEST_BASE_ENV` | `<REMOTE_ROOT>/deployments/prod-20261222-my-races-fix-b/.env` | 首次初始化远端 `.env` 与复制的 `compose.yaml` 来源 |
| `RACEPRO_TEST_PUBLIC_HOST` | `www.racepro.run` | 公网 Host，用于 `PUBLIC_HOST` 与验收访问 |
| `RACEPRO_RELEASE_DATE` | 本地当天 `YYYYMMDD` | 覆盖版本号中的发布日期，主要用于测试 |
| `RACEPRO_LAST_RELEASE_JSON` | 未设置 | 本地提供上次发布记录 JSON（`version`、`sha`），用于 `--dry-run` 预览或测试覆盖远端 `last-release.json`。只覆盖“上次发布记录”，不会跳过远端 `release-history.json` 的读取：非 `--dry-run` 且未同时提供 `RACEPRO_RELEASE_HISTORY_JSON` 时仍会通过 SSH 读取远端历史（读取失败即中止） |
| `RACEPRO_RELEASE_HISTORY_JSON` | 未设置 | 本地提供版本说明发布历史 JSON，可单独或配合 `RACEPRO_LAST_RELEASE_JSON` 用于 `--dry-run` 预览，或测试覆盖远端 `release-history.json`（非 `--dry-run` 时提供它会跳过远端历史读取） |
| `RACEPRO_DEPLOY_ENV_FILE` | `<REMOTE_ROOT>/secrets/deploy.env` | 远端高德地图构建变量受限文件，见下文 |

`--dry-run` 只读取本地已有的 `origin/main` 引用，不发起网络请求，也不读取远端 `last-release.json` / `release-history.json`（默认按无记录回退、不自动提升版本；需要预览自动提升时可通过 `RACEPRO_LAST_RELEASE_JSON` 传入记录，需要单独预览版本说明合并时可通过 `RACEPRO_RELEASE_HISTORY_JSON` 传入历史，两者可独立使用）。实际运行 `deploy` 时一定会先执行 `git fetch origin main` 并上传该提交源码。

## 统一发布步骤

### 1. 拉取源码并生成发布版本

1. 实际执行 `deploy` 时先在本地仓库执行 `git fetch origin main`，以 `FETCH_HEAD` 指向的完整 40 位提交作为本次发布源码 `SOURCE_SHA`。
2. 计算本次基础版本（规则详见 `docs/versioning.md`）：
   - 通过 SSH 读取远端 `<REMOTE_ROOT>/staging-dev/release-history.json`（版本说明发布历史，首次发布时不存在；也可用 `RACEPRO_RELEASE_HISTORY_JSON` 本地覆盖）以及同目录的 `last-release.json`（上次成功发布的记录；也可用 `RACEPRO_LAST_RELEASE_JSON` 本地覆盖）。两项读取彼此独立：设置 `RACEPRO_LAST_RELEASE_JSON` 只覆盖上次发布记录，非 `--dry-run` 且未设置 `RACEPRO_RELEASE_HISTORY_JSON` 时仍会读取远端 `release-history.json`。SSH 连接失败/超时、响应缺少开始标记 `RACEPRO_META_BEGIN`/结束标记 `RACEPRO_META_END`/分隔行 `RACEPRO_META_SEPARATOR` 时会以非零状态中止部署且不做任何远端写操作，不会把读取失败当作“无历史”而覆盖远端 `release-history.json`。
   - 基线版本取“上次发布版本中的基础版本”与本次源码 `VERSION` 的较大值（按 SemVer 数值比较），避免回退。
   - 主动提升：当本次源码 `VERSION` 的基础版本相对上次发布的基础版本是 major 或 minor 提升（major 更大，或 major 相同而 minor 更大，例如上次 `0.1.28`、`VERSION` `0.2.1`）时，直接采用 `VERSION` 作为基础版本，不再叠加区间内的 feat patch；日志 `Version selection:` 记 `manual base bump: VERSION ... supersedes N feat commit(s) since ...`。仅 patch 级 `VERSION` 提升（major/minor 相同，如 `0.1.9` → `0.1.10`）或上次发布基础版本更高时仍按下条 feat 规则累加。
   - 执行 `git log --no-merges <上次发布 sha>..<SOURCE_SHA>`，按约定式提交标题识别 `feat` 类型（`feat:`、`feat(scope):`、`feat!:`，大小写不敏感），忽略 merge 提交；未触发主动 major/minor 提升时，每个 feat 提交使 patch +1，多个累加，破坏性 feat 也只加 patch，不升 major。
   - 没有 `last-release.json`、记录无效、上次发布提交不在本地历史或不是本次 `origin/main` 的祖先时安全回退：不升级并沿用 `VERSION`/基线；选择原因写入远端发布日志的 `Version selection:` 行。
3. 用基础版本、本地发布日期与提交短 ID 生成发布版本：

   ```text
   v<基础版本>-<YYYYMMDD>-<4位 commit 短 ID>
   ```

   例如基线 `0.1.17`、区间内 1 个 feat 提交时生成 `v0.1.18-20261229-abcd`。版本号由部署时自动生成，不修改本地或 `origin/main` 的 `VERSION`，也不创建发布提交。
4. 本地运行 `scripts/generate-releases.mjs --publish` 生成版本说明数据（规则与失败策略见 `docs/versioning.md`）：按 `last-release.json` 的上次发布 `sha` 到本次 `SOURCE_SHA` 的 `feat`/`fix` 提交生成条目，与远端 `release-history.json` 历史合并；若上次发布 `sha` 早于最新历史 `VERSION` 锚点，本次区间从该锚点开始以避免与历史条目重复；若远端元数据为空且属于首次发布，则保留全部历史锚点。生成的 `releases.json` 与更新后的历史以 base64 内嵌到远端部署脚本，远端在 `stage.mjs` 构建前写入待构建源码的 `shared/releases.json` 随前端打包。生成失败会在上传源码前终止部署；远端构建目录不需要 `.git`。
5. 用 `git archive` 打包该提交的完整源码并上传到远端，先解压到临时目录再整体替换 `<REMOTE_ROOT>/staging-dev/source`，避免旧版本遗留文件混入。源码包不包含本地未提交文件、本地未推送提交或 `frontend/.env.local`。
6. 在远端把生成的发布版本写入待构建源码的 `VERSION`；`stage.mjs` 校验源码 `VERSION` 与本次发布版本一致，并在构建产物中写入 `frontend/dist/status.json`：

   ```json
   {"version":"v0.1.18-20261229-abcd","sha":"<完整40位SOURCE_SHA>"}
   ```

   线上 `/status.json` 的 `version` 即该发布版本，`sha` 为完整源码提交。

### 2. 远端构建镜像

远端工作目录为 `<REMOTE_ROOT>/staging-dev`。部署开始时创建 `deploy-<发布版本>.log`，各阶段日志带 UTC 时间戳并同时输出到终端；日志开头的 `Version selection:` 行记录本次基础版本的自动提升或回退原因；失败时记录退出码与失败行号。

1. 若远端 `.env` 不存在，从 `BASE_ENV` 复制初始化；同步 `PUBLIC_HOST` 以及已有环境中的 `RUSTFS_*` 配置；复制 `compose.yaml`。
2. 校验并使用远端独立 Node.js 24 构建工具链（默认 `<REMOTE_ROOT>/tools/node24/bin/node`，可用远端环境变量 `RACEPRO_BUILD_NODE_BIN` 覆盖）；要求 Node.js >=24 且 `npm` 位于同一 `bin` 目录。缺失或版本不足时明确报错并停止。生产后端容器仍由 `Dockerfile` 的 Node.js 22 运行，不修改宿主机系统 Node；这样可以合法满足移动端 `@capacitor/cli@9` 的 `node >=24` engines 要求。当前已验证使用 Node.js `v24.24.0`。
3. 删除遗留的 `source/frontend/.env.local`，校验 `backend/status.json` 的赛事报名状态映射完整。
4. 清理旧依赖后分别执行 `npm ci`（前端、移动端）、`npm ci --omit=dev`（后端），全部使用上述 Node.js 24 工具链。
5. 通过 `scripts/deploy-env.mjs write-vite-env` 解析高德地图构建变量（见下文），在子 shell 中仅向前端 Vite 构建注入映射后的 `VITE_*` 变量。
6. 调用 `stage.mjs` 内部构建助手，按打包白名单与 import 闭包校验生成管理版构建目录 `build-<发布版本>`：构建用户端、管理端与移动端 Web，并写入 `status.json`。前端/管理端 Vite 构建显式使用 `--emptyOutDir`；移动端 Web 构建拆分 React、Router、Glisse 与 Capacitor vendor chunk，避免大 chunk 告警。
7. 运行 `scripts/deploy-env.mjs verify-dist` 核对高德地图变量只进入预期构建资源；日志只输出一次构建验证摘要（变量名与资产路径，不输出值），摘要同时保存到 `<REMOTE_ROOT>/staging-dev/amap-build-summary.txt`；随后删除临时 secret 环境文件。
8. 执行 `docker build --pull=false -t "racepro:<发布版本>" <构建目录>`，不拉取远端同名镜像。

### 3. 检查并同步数据库

数据库操作通过 `docker exec` 在 `race-intel-db` 容器内使用 `psql` 执行，目标库名取自远端 `.env` 的 `RACEPRO_DB_NAME`。部署不做数据库备份，也不执行 down migration；任何检查或 SQL 失败都会立即停止，不会替换现有容器。

1. 校验基础表已存在：`public.users`、`public.races`、`public.race_groups`。缺失时拒绝继续。
2. 前置检查 legacy 表 `public.ai_import_keys` 存在；`backend/editor-details.sql` 依赖该表，缺失时明确报错并停止。
3. 检查 `public.race_editor`：仅当表不存在时执行 `backend/editor-up.sql`（该 SQL 不可重复执行）；已存在则跳过。
4. 按以下顺序执行幂等结构同步 SQL（均通过 `psql -v ON_ERROR_STOP=1`，并用 `PGOPTIONS='-c client_min_messages=warning'` 抑制已有对象 NOTICE、用 `-o /dev/null` 抑制 SELECT 结果表输出）：

   - `backend/editor-details.sql`
   - `backend/editor-review-recommendation.sql`
   - `backend/editor-review-auto-import.sql`
   - `backend/editor-ai-import.sql`
   - `backend/profile-up.sql`
   - `backend/roles-up.sql`
   - `backend/results-up.sql`
   - `backend/photos-up.sql`
   - `backend/trainings-up.sql`
   - `backend/race-my-races-up.sql`
   - `backend/accounts-up.sql`
   - `backend/reviews-up.sql`
   - `backend/gear-up.sql`
   - `backend/race-short-ids-up.sql`
   - `backend/race-refresh-up.sql`

   其中 `backend/photos-up.sql`、`backend/trainings-up.sql`、`backend/race-my-races-up.sql`、`backend/accounts-up.sql`、`backend/reviews-up.sql` 与 `backend/gear-up.sql` 已纳入每次发布的数据库同步步骤，照片表、训练打卡表、个人赛事表、账号体系表（`user_sessions`/`auth_attempts`/`admin_audit_log` 与 `users.must_change_password`/`users.created_at`）、赛事口碑表（`race_reviews`）及装备库表（`race_gear`、`race_gear_checklist` 与训练/成绩的可选关联列 `gear_id`）结构会随发布检查并补齐。`backend/race-short-ids-up.sql` 会把存量 UUID 赛事 id 迁移为 8 位短码并建立 `public.race_id_redirects` 旧→新映射表，供页面与 API 的旧链接 301 重定向及写请求解析（幂等，可重复执行；回滚脚本 `backend/race-short-ids-down.sql` 不随发布自动执行；详见 `docs/race-short-ids.md`）。`backend/race-refresh-up.sql` 新建 `public.race_refresh_requests` 表（赛事「用 AI 重新抓取」请求与结果暂存）、赛事/状态索引及仅允许单个活跃请求（`pending`/`ready`）的部分唯一索引（幂等，可重复执行；回滚脚本 `backend/race-refresh-down.sql` 不随发布自动执行）。`backend/race-my-races-up.sql` 沿用生产库已存在的空表 `public.race_my_races`，全部使用 `IF NOT EXISTS`（不 DROP/重建、不改动已有列），并新建账号维度的迁移完成标记表 `public.race_user_migrations`。`backend/editor-review-auto-import.sql` 现在只幂等维护审核状态触发器与函数，不再包含 `UPDATE race_editor`；历史记录的一次性回填 SQL 拆分为 `backend/editor-review-auto-import-backfill.sql`，仅作为受控的一次性维护任务手动执行，不在每次发布中自动重跑。
5. 从远端 `.env` 读取 `RACEPRO_DB_HOST`、`RACEPRO_DB_PORT`、`RACEPRO_DB_NAME`、`RACEPRO_DB_USER` 与 `PGPASS_PATH`（如为容器内 `/run/secrets/pgpass` 会映射回宿主机路径），运行只读的 `scripts/schema-probe.mjs`，核对共享 schema 检查与公开/管理读取。探测结果先写入临时文件 `<REMOTE_ROOT>/staging-dev/schema-probe.json.tmp`，校验通过后才原子替换为 `schema-probe.json`；探测失败或输出无效时保留上一次成功结果并停止发布。探测过程不输出连接对象/主机端口信息；数据库连接通过显式异步密码函数读取 pgpass，避免 `pg@8` 的 pgpass 弃用警告。

### 4. 替换容器与验收

1. 把远端 `.env` 的 `VERSION` 更新为本次发布版本，并同步 `PUBLIC_HOST`。**远端 `.env` 必须包含 `ENTRYPOINT_FILE=admin.mjs`**：`compose.yaml` 默认 `ENTRYPOINT_FILE:-readonly.mjs`（只读网关，非 GET 请求一律 405），而管理后台、登录/注册及验收的 POST 探针都依赖 `admin.mjs` 管理网关；缺少该变量会导致容器以只读网关启动、功能缺失且验收失败。
2. 执行：

   ```sh
   docker compose -f <REMOTE_ROOT>/staging-dev/compose.yaml \
     --project-directory <REMOTE_ROOT>/staging-dev \
     --env-file <REMOTE_ROOT>/staging-dev/.env \
     up -d --no-build --pull never --wait --wait-timeout 90 web
   ```

3. 核对运行中的 `racepro-web-1` 镜像为 `racepro:<发布版本>` 且健康状态为 `healthy`。
4. 运行 `scripts/acceptance.mjs`，检查线上首页 `/`、管理端 `/admin/`、移动端 `/m/`、公开赛事接口 `/api/v1/races`、`/status.json` 的版本与完整 SHA、未登录敏感/写接口（含匿名 `GET /api/v1/results/1/track/file`、`GET /api/v1/trainings`、`GET /api/v1/gear`）返回 401，以及容器日志无数据库/结构错误；同时输出高德构建摘要（仅变量名与资产路径，不包含任何密钥值）。
5. 成功后先把更新后的版本说明历史原子写入 `<REMOTE_ROOT>/staging-dev/release-history.json`（跨发布保留版本时间线，不随清理删除），再写入 `<REMOTE_ROOT>/staging-dev/last-release.json`（包含 `version`、`sha`、`image`、`imageId`、`deployedAt`），并输出访问地址与端口绑定摘要；下一次发布会用它们确定上次发布提交、基础版本基线与版本说明历史。
6. 发布成功后自动清理 `<REMOTE_ROOT>/staging-dev` 中旧产物：删除 `build-dev-*`、`incoming-*`、`source-before-*`、`source-prev-*`、旧 tar 归档、旧 deploy/rollback 脚本与 `last-dev-image.txt`；保留当前发布构建与上一发布构建、当前及最近 4 份部署日志（共 5 份）、当前 `source`、`secrets`、`.env`、`compose.yaml`、`last-release.json`、`release-history.json`、`schema-probe.json` 与 `amap-build-summary.txt`。

构建、数据库检查或同步失败时脚本会立即停止，不会替换现有容器；切换后若健康检查或验收失败，脚本以非零状态退出并停止继续操作。修复问题后提交到 `origin/main`，再次运行 `scripts/deploy.sh` 即可；不要在未确认数据库兼容性的情况下手工拼接旧镜像切换步骤。

## 高德轨迹地图构建配置（可选）

轨迹地图默认无需 Key：未配置时前端自动使用免 Key 的 SVG 轨迹预览。需要高德地图时，只在**构建期**提供以下可选变量，不要写入仓库、源码 tar、Docker 构建上下文或容器运行环境。

| 部署环境变量（优先级从高到低） | 映射到的前端 Vite 变量 | 说明 |
| --- | --- | --- |
| `AMAP_WEB_JS_KEY`、`VITE_AMAP_JS_KEY` | `VITE_AMAP_JS_KEY` | 高德 Web 端 JS API Key；`AMAP_WEB_*` 优先 |
| `AMAP_WEB_SECURITY_JS_CODE`、`VITE_AMAP_SECURITY_JS_CODE` | `VITE_AMAP_SECURITY_JS_CODE` | 高德 JS API 2.0 安全密钥（可选） |
| `VITE_TRACK_MAP_PROVIDER` | `VITE_TRACK_MAP_PROVIDER` | 可选：`auto`（默认）、`amap`、`svg`；缺少 Key 时仍回退 SVG |

配置来源与规则：

1. **远端受限文件（推荐）**：`<REMOTE_ROOT>/secrets/deploy.env`（默认 `/data1/docker/racepro/secrets/deploy.env`，可用 `RACEPRO_DEPLOY_ENV_FILE` 覆盖），目录 `chmod 700`、文件 `chmod 600`，属主为部署账号。拒绝组或其他用户可读写的文件。示例（仅占位符）：

   ```dotenv
   AMAP_WEB_JS_KEY=<高德 Web 端 JS API Key>
   AMAP_WEB_SECURITY_JS_CODE=<高德安全密钥>
   VITE_TRACK_MAP_PROVIDER=auto
   ```

2. **本地环境变量覆盖**：在本地导出同名变量后运行 `scripts/deploy.sh`。脚本通过 SSH stdin 写入远端 `staging-dev/secrets/deploy-override.env`（目录 `700`、文件 `600`，值含换行会被拒绝）；远端脚本退出时清理该文件和临时构建环境文件。变量值不会进入源码归档、SSH 参数、远端脚本、日志或输出。
3. 同名变量本地导出优先于远端受限文件；映射固定按 `AMAP_WEB_*` → `VITE_*` 顺序取第一个非空值；未配置时不注入任何 `VITE_AMAP_*`。
4. 远端先由 `scripts/deploy-env.mjs write-vite-env` 生成受限的临时 `frontend-build.env`，只在两个前端 Vite 构建子 shell 中加载并映射为 `VITE_*`；移动端与后端构建不接收这些变量。
5. 构建后自动运行 `verify-dist`：已配置 Key 时，Key/安全密钥只能出现在 `frontend/dist/assets/*.js`，缺失或出现在其他文件（如 `status.json`）即失败并停止发布；未配置时跳过并预期 SVG 预览。日志只显示变量名，不显示变量值。
6. 手动检查（不打印变量值）：

   ```sh
   node scripts/deploy-env.mjs check
   node scripts/deploy-env.mjs verify-dist --dir <构建目录>
   ```

注意：高德 JS API Key/安全密钥最终会内联进浏览器端 JavaScript（属于公开前端配置），不要将服务端密钥放入这些变量；请在高德控制台限制 Key 的域名白名单。`frontend/.env.local` 不再作为配置入口，每次构建前都会删除远端遗留文件，且源码归档本就不包含未跟踪文件。

## 远端前提与运行方式

目标服务器需已配置 Docker、Docker Compose、位于 `<REMOTE_ROOT>/tools/node24`（或通过远端 `RACEPRO_BUILD_NODE_BIN` 指定）的 Node.js >=24 与同目录 `npm`、可用的 `race-intel-db` 容器与数据库凭据、远端 `.env` 中的 `ENTRYPOINT_FILE=admin.mjs`（`compose.yaml` 缺省为只读网关 `readonly.mjs`），以及可写部署目录。`scripts/deploy.sh` 是唯一发布入口，在本地或 Orca 终端通过普通 SSH 直接运行即可；脚本会拉取并上传 `origin/main` 源码，不支持单独打印远端脚本来手工执行（旧的 `netcatty-plan` 已移除，避免误用旧 `source` 目录）。远端部署脚本使用目录锁 `<REMOTE_ROOT>/staging-dev/.deploy.lock` 拒绝并发部署，失败或结束时会由退出陷阱清理；若上次部署被强制中断留下锁目录，确认无部署进程后可手动移除。

## 本地验证

相关回归测试：

```sh
node --test scripts/deploy.test.mjs scripts/deploy-env.test.mjs scripts/acceptance.test.mjs \
  scripts/stage-manifest.test.mjs scripts/schema-probe.test.mjs \
  backend/schema-checks.test.mjs backend/server.test.mjs \
  backend/ai-import-keys.test.mjs backend/postgres.test.mjs \
  backend/editor-review-auto-import.test.mjs
```
