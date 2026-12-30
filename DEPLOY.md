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

# 打印远端脚本，供 Netcatty 手动执行
scripts/deploy.sh netcatty-plan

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
| `RACEPRO_NETCATTY_SESSION_ID` | 空 | 仅用于 `netcatty-plan` 输出提示 |
| `RACEPRO_RELEASE_DATE` | 本地当天 `YYYYMMDD` | 覆盖版本号中的发布日期，主要用于测试 |
| `RACEPRO_DEPLOY_ENV_FILE` | `<REMOTE_ROOT>/secrets/deploy.env` | 远端高德地图构建变量受限文件，见下文 |

`--dry-run` 与 `netcatty-plan` 只读取本地已有的 `origin/main` 引用，不发起网络请求；实际运行 `deploy` 时一定会先执行 `git fetch origin main`。

## 统一发布步骤

### 1. 拉取源码并生成发布版本

1. 实际执行 `deploy` 时先在本地仓库执行 `git fetch origin main`，以 `FETCH_HEAD` 指向的完整 40 位提交作为本次发布源码 `SOURCE_SHA`。
2. 从该提交的 `VERSION` 文件读取基础版本（例如 `0.1.17`），加上本地发布日期与提交短 ID，生成发布版本：

   ```text
   v<基础版本>-<YYYYMMDD>-<4位 commit 短 ID>
   ```

   例如 `v0.1.17-20261229-abcd`。版本号由部署时自动生成，不修改本地 `VERSION`，也不创建发布提交。
3. 用 `git archive` 打包该提交的完整源码并上传到远端，先解压到临时目录再整体替换 `<REMOTE_ROOT>/staging-dev/source`，避免旧版本遗留文件混入。源码包不包含本地未提交文件、本地未推送提交或 `frontend/.env.local`。
4. 在远端把生成的发布版本写入待构建源码的 `VERSION`；`stage.mjs` 校验源码 `VERSION` 与本次发布版本一致，并在构建产物中写入 `frontend/dist/status.json`：

   ```json
   {"version":"v0.1.17-20261229-abcd","sha":"<完整40位SOURCE_SHA>"}
   ```

   线上 `/status.json` 的 `version` 即该发布版本，`sha` 为完整源码提交。

### 2. 远端构建镜像

远端工作目录为 `<REMOTE_ROOT>/staging-dev`：

1. 若远端 `.env` 不存在，从 `BASE_ENV` 复制初始化；同步 `PUBLIC_HOST` 以及已有环境中的 `RUSTFS_*` 配置；复制 `compose.yaml`。
2. 删除遗留的 `source/frontend/.env.local`，校验 `backend/status.json` 的赛事报名状态映射完整。
3. 清理旧依赖后分别执行 `npm ci`（前端、移动端）、`npm ci --omit=dev`（后端）。
4. 通过 `scripts/deploy-env.mjs write-vite-env` 解析高德地图构建变量（见下文），在子 shell 中仅向前端 Vite 构建注入映射后的 `VITE_*` 变量。
5. 调用 `stage.mjs` 内部构建助手，按打包白名单与 import 闭包校验生成管理版构建目录 `build-<发布版本>`：构建用户端、管理端与移动端 Web，并写入 `status.json`。
6. 运行 `scripts/deploy-env.mjs verify-dist` 核对高德地图变量只进入预期构建资源；随后删除临时 secret 环境文件。
7. 执行 `docker build --pull=false -t "racepro:<发布版本>" <构建目录>`，不拉取远端同名镜像。

### 3. 检查并同步数据库

数据库操作通过 `docker exec` 在 `race-intel-db` 容器内使用 `psql` 执行，目标库名取自远端 `.env` 的 `RACEPRO_DB_NAME`。部署不做数据库备份，也不执行 down migration；任何检查或 SQL 失败都会立即停止，不会替换现有容器。

1. 校验基础表已存在：`public.users`、`public.races`、`public.race_groups`。缺失时拒绝继续。
2. 检查 `public.race_editor`：仅当表不存在时执行 `backend/editor-up.sql`（该 SQL 不可重复执行）；已存在则跳过。
3. 按以下顺序执行幂等结构同步 SQL（均通过 `psql -v ON_ERROR_STOP=1`）：

   - `backend/editor-details.sql`
   - `backend/editor-review-recommendation.sql`
   - `backend/editor-review-auto-import.sql`
   - `backend/editor-ai-import.sql`
   - `backend/profile-up.sql`
   - `backend/roles-up.sql`
   - `backend/results-up.sql`
   - `backend/photos-up.sql`

   其中 `backend/photos-up.sql` 已恢复纳入每次发布的数据库同步步骤，照片表结构会随发布检查并补齐。
4. 从远端 `.env` 读取 `RACEPRO_DB_HOST`、`RACEPRO_DB_PORT`、`RACEPRO_DB_NAME`、`RACEPRO_DB_USER` 与 `PGPASS_PATH`（如为容器内 `/run/secrets/pgpass` 会映射回宿主机路径），运行只读的 `scripts/schema-probe.mjs`，核对共享 schema 检查与公开/管理读取，并将结果写入 `<REMOTE_ROOT>/staging-dev/schema-probe.json`；结果不满足 `ok` 与 `readOnly` 时停止发布。

### 4. 替换容器与验收

1. 把远端 `.env` 的 `VERSION` 更新为本次发布版本，并同步 `PUBLIC_HOST`。
2. 执行：

   ```sh
   docker compose -f <REMOTE_ROOT>/staging-dev/compose.yaml \
     --project-directory <REMOTE_ROOT>/staging-dev \
     --env-file <REMOTE_ROOT>/staging-dev/.env \
     up -d --no-build --pull never --wait --wait-timeout 90 web
   ```

3. 核对运行中的 `racepro-web-1` 镜像为 `racepro:<发布版本>` 且健康状态为 `healthy`。
4. 运行 `scripts/acceptance.mjs`，检查线上首页 `/`、管理端 `/admin/`、移动端 `/m/`、公开赛事接口 `/api/v1/races`、`/status.json` 的版本与完整 SHA、未登录写接口与敏感接口返回 401，以及容器日志无数据库/结构错误。
5. 成功后写入 `<REMOTE_ROOT>/staging-dev/last-release.json`（包含 `version`、`sha`、`image`、`imageId`、`deployedAt`），并输出访问地址与端口绑定摘要。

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

## 远端前提与手动 Netcatty 执行

目标服务器需已配置 Docker、Docker Compose、Node.js 22.16+、npm、可用的 `race-intel-db` 容器与数据库凭据，以及可写部署目录。若不能直接 SSH，可设置 `RACEPRO_NETCATTY_SESSION_ID` 后运行 `scripts/deploy.sh netcatty-plan`：脚本会打印待执行的远端脚本和 Netcatty 提示。通过 Netcatty MCP 的 `get_environment` 选中当前 `home-rocky` 会话，再用 `terminal_execute` 执行。手动方式不会转发本地环境变量，请改用远端 `secrets/deploy.env`。

Netcatty MCP 常用工具：`get_environment`、`vault_hosts_list`、`host_open`、`terminal_execute`、`terminal_start`、`terminal_poll`、`session_close`。耗时命令使用 `terminal_start` 并轮询 `terminal_poll`；不要把密钥写入命令参数、日志或聊天。

## 本地验证

相关回归测试：

```sh
node --test scripts/deploy.test.mjs scripts/deploy-env.test.mjs scripts/acceptance.test.mjs \
  scripts/stage-manifest.test.mjs scripts/schema-probe.test.mjs \
  backend/schema-checks.test.mjs backend/server.test.mjs
```
