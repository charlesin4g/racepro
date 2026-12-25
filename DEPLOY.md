# RacePro 部署到目标服务器

流程为将目标版本源码同步到目标服务器的部署目录，在服务器本机构建镜像，再用 Docker Compose 启动。所有远程操作通过已配置的 Netcatty MCP 会话执行。

## 当前部署门槛

常规部署不以数据库迁移条件或回滚条件作为前置门槛。发布仍须按下文完成授权、固定版本构建、部署锁与待发布记录流程，并执行容器健康检查及应用验收。部署流程不自动执行数据库建表、迁移、回滚或恢复；数据库变更须由负责人另行决策和执行。

当前 Compose 要求显式设置绑定地址 `SERVER_BIND_IP`，需要先确认它就是目标服务器的地址。`PUBLIC_HOST` 必须与用户访问时发送的 Host 完全一致；经 HTTPS 代理访问时不含端口（例如 `www.racepro.run`），直连内网端口时才包含端口。PG 密码文件须已在服务器上准备好，并且容器用户可读取。凭据不得写入源码或打入镜像。

## 1. 部署前准备与可选安全审查

### 可选安全审查（默认不执行）

安全审查默认跳过，不是常规部署的隐式前置步骤。只有用户在当前部署任务中明确确认启动审查，才使用 [Cloudflare `security-audit` 技能](https://github.com/cloudflare/security-audit-skill) 审查本次准备发布的完整源码。确认后，运行环境必须已安装并启用该技能；让具备该技能的 coding agent 在 RacePro 仓库执行 `security audit this codebase`，按技能的 `advise.cjs` 计划完成 unit review、发现项复核、cross-unit pass，以及 advise 标出的依赖、生命周期、入口和变体审查。不要把常规 lint、依赖扫描或人工 checklist 标记为这项审计的替代品。

审计记录应保存在源码目录之外的受限目录（报告可能披露未修复弱点），记录技能来源及版本、RacePro 被审查的基线标识、报告目录、已完成步骤、跳过步骤、发现项及处置结论。技能的 source-first 流程不执行项目代码；只有在技能要求且有 OS 级隔离沙箱时才运行目标代码。

若用户明确批准并启动审计，以下情况阻断后续发布和部署：

- 存在未修复的已确认 Critical/High 安全问题，或安全修复尚未进入待发布源码。
- 关键攻击路径仍有影响上线判断的 `needs-validation` 项；先向系统负责人核实并记录结论，再继续。
- 审计报告所审版本与将要构建的发布版本不一致，或审计完成后相关源码发生变化。修复后按技能要求对变更重新审查；必要时重新跑完整审计。

无威胁模型文件时，默认由审查者按技能说明的攻击者假设进行审查；如需专属威胁模型，先由系统负责人确认攻击者、信任边界和需要保护的资源，再保存到安全审查的报告目录，不要把草稿混成项目运行配置。

首次使用时按技能文档安装到 coding agent 的技能目录，并在新会话确认 `security-audit` 已加载。启动审计后，技能分析器先估算工作量和外部步骤；OSV 查询会发送公开依赖的名称/版本，读取依赖源码会访问公共 registry。每项外部步骤也必须得到用户明确批准；未批准时不执行，并在审计记录中标为未完成。用户未主动确认启动审计时，不安装或运行该技能，也不进行 OSV 查询或依赖源码获取。

## 2. 用 Netcatty MCP 连接目标服务器并准备源码

### 启用连接并选择服务器会话

1. 在 Netcatty 的 **Settings → AI → External MCP** 启用 External MCP，按页面中的 Codex 客户端配置指引连接 Netcatty MCP。客户端的 MCP server 标识为 `netcatty-remote-hosts`；以 Netcatty 设置页面生成的配置为准，不手写本地端口或 token。
2. 在 MCP 工具中调用 `get_environment`，参数为空 `{}`。它返回当前 Netcatty 工作区中已连接终端及其 `sessionId`、主机标签和 hostname。优先选标签/hostname 与目标服务器匹配的已连接终端。
3. 如果当前没有连接到服务器，调用 `vault_hosts_list`，传 `{"query":"<服务器主机标签>"}`。从结果里取匹配主机的 `hostId`，再调用 `host_open`，传 `{"hostId":"<hostId>"}`。它会在 Netcatty 打开该已保存主机并返回终端 `sessionId`。若没有匹配项，先在 Netcatty Vault 里配置服务器主机；MCP 调用不会替你猜服务器地址或凭据。
4. 确认拿到的 `sessionId` 确属目标服务器。之后每次 `terminal_execute` 或 `terminal_start` 都必须传该 `sessionId`。

### MCP 工具名与参数

这些是 Netcatty External MCP 的工具参数（不是 Netcatty CLI 的 `--session` 参数）：

| MCP 工具 | 参数 | 用途 |
| --- | --- | --- |
| `get_environment` | `{}` | 查看当前工作区的连接主机、终端会话 ID 和环境信息 |
| `vault_hosts_list` | `{"query":"<服务器主机标签>"}`；`query` 可省略 | 从 Vault 搜索服务器主机，返回 `hostId` |
| `host_open` | `{"hostId":"<hostId>"}`；可选 `workspaceId`、`newTab` | 打开已保存主机；返回 `sessionId`。`newTab` 是字符串 `"true"`/`"false"` |
| `terminal_execute` | `{"sessionId":"<sessionId>","command":"<shell命令>"}` | 执行短命令并等待结果；命令和输出包含退出码 |
| `terminal_start` | `{"sessionId":"<sessionId>","command":"<shell命令>"}` | 启动耗时命令，返回 `jobId` 和状态 |
| `terminal_poll` | `{"jobId":"<jobId>"}`；可选 `offset`（非负整数） | 读取后台任务输出；续读时传上次返回的 `nextOffset` 作为 `offset` |
| `terminal_stop` | `{"jobId":"<jobId>"}` | 请求停止后台任务；它不会断开 SSH 会话 |
| `session_close` | `{"sessionId":"<sessionId>"}` | 关闭由 `host_open` 打开的终端会话 |

`terminal_execute` 仅用于预计约 60 秒内完成的命令。`stage.mjs` 前端依赖安装/构建、`docker build` 等可能较慢的任务用 `terminal_start`，等待后用 `terminal_poll` 逐步读取结果，直至任务完成并核对退出状态。不要把 MCP 参数误写成 CLI 形式；MCP 工具直接接收上表 JSON 参数。短命令里用 `cd <部署目录>/source && ...` 指定工作目录，避免依赖终端当前目录。

部署结束后可调用 `session_close` 关闭本次 `host_open` 创建的连接；若使用的是用户原先打开的终端会话，保留该会话，不要关闭。Netcatty 的 `terminal_stop` 只停止后台任务，不等同于关闭服务器会话。

官方实现与 schema： [Netcatty MCP 工具注册](https://github.com/binaricat/Netcatty/blob/main/electron/mcp/progressiveMcpTools.cjs)、[MCP 参数定义](https://github.com/binaricat/Netcatty/blob/main/electron/capabilities/schemas/toolInputs.cjs)、[MCP 工具派发](https://github.com/binaricat/Netcatty/blob/main/electron/capabilities/codegen/mcpToolRegistry.cjs)。不同 Netcatty 版本可能有差异，执行前以客户端实际发现的 MCP 工具 schema 为准。

### 连接后预检

通过 MCP 调用 `terminal_execute`，把下列命令作为 `command` 字段的值传入，并把 `<sessionId>` 替换为上一步确认的服务器会话 ID：

```json
{"sessionId":"<sessionId>","command":"hostname && id && pwd && node --version && npm --version && docker version --format '{{.Server.Version}}' && docker compose version"}
```

检查返回的 hostname/账号、Docker daemon 和版本输出；Node.js 需为 22.16+。再检查部署目录：

```json
{"sessionId":"<sessionId>","command":"ls -la <部署目录>"}
```

若 Docker daemon 不可访问、缺少必要命令、主机身份不符或目录有未知内容，先由服务器管理员处理再继续。

### 准备部署目录与源码

通过 MCP 的 `terminal_execute` 确保部署目录存在（将 `<部署目录>` 替换为实际服务器部署路径）：

```sh
mkdir -p <部署目录>
cd <部署目录>
```

将已核验的待发布源码同步到 `<部署目录>/source`（例如通过 SFTP 上传或归档包解压），确认目录内文件完整，不要在包含本地未核验改动的源码目录中直接覆盖构建。

## 3. 定版并在服务器准备镜像上下文

本项目不应直接用源码根目录执行 `docker build`：前端产物由 `stage.mjs` 构建，而且不同入口会生成不同权限的运行包。正式镜像使用管理版入口 `admin.mjs`，只读版则使用 `readonly.mjs`。

正式版本定版前，发布负责人持有共享发布锁，核对台账、基线、版本和回退镜像；在干净的源码目录中准备正式版本（ID 和 BASE_SHA 必须由发布记录提供，BASE_SHA 应与待发布代码基线一致）：

```sh
node scripts/release.mjs prepare <发布ID> <基线完整SHA> [已发布最高版本]
```

没有既有发布版本时，省略最后一个参数。定版之后不得再修改源码或 `VERSION`，并确保目标服务器上 `<部署目录>/source` 中的代码与定版内容一致。

生成管理版上下文。该步骤会安装依赖并构建前端，通常超过短命令时限，因此用 `terminal_start`：

```json
{"sessionId":"<sessionId>","command":"cd <部署目录>/source && node stage.mjs <发布ID> <基线完整SHA> admin"}
```

将该 JSON 作为 `terminal_start` 的参数调用；记录返回的 `jobId`。稍后调用 `terminal_poll`：首次传 `{"jobId":"<jobId>"}`，续读时传 `{"jobId":"<jobId>","offset":<nextOffset>}`。直至任务结束，核对输出及退出状态。`stage.mjs` 会调用 `release.mjs lookup/status`，归档源码、安装依赖、构建赛事端和管理端，并输出 JSON。记下 `out`、`version`、`sha`、`sourceDigest`。`out` 是唯一 Docker build context；不要把其父级临时目录或源码目录作为构建上下文。发布台账应保存源码摘要、归档摘要、版本和回退镜像记录。

## 4. 服务器本机打包镜像

核对 stage 输出 JSON 中 `out` 目录内的 `VERSION`、`frontend/dist/status.json` 与发布记录相符，然后用 `terminal_start` 在服务器上构建一次：

```json
{"sessionId":"<sessionId>","command":"cd <stage输出的out目录> && docker build -t racepro:<版本> ."}
```

通过 `terminal_start` 调用上面的参数，记录返回的 `jobId` 并用 `terminal_poll` 等待完成。构建成功后用 `terminal_execute` 检查镜像 ID：`{"sessionId":"<sessionId>","command":"docker image inspect racepro:<版本> --format '{{.Id}}'"}`。记录镜像 ID。每个版本只构建一次；同版本重试复用已登记镜像，不覆盖标签，不从远端拉取同名镜像。

## 5. 配置服务器并启动

在 `<部署目录>` 保存 Compose 部署文件和仅本机可读的环境文件。可从源码目录复制 `compose.yaml`，并配置以下变量：

```dotenv
VERSION=<版本>
ENTRYPOINT_FILE=admin.mjs
WEB_PORT=8787
PUBLIC_HOST=www.racepro.run
PGPASS_PATH=<部署目录>/secrets/pgpass
RUSTFS_API_URL=<S3 内网地址>
RUSTFS_ACCESS_KEY=<access key>
RUSTFS_SECRET_KEY=<secret key>
RUSTFS_BUCKET=racepro
RUSTFS_REGION=us-east-1
```

Compose 当前要求通过 `SERVER_BIND_IP` 指定端口绑定地址，`PUBLIC_HOST` 必须与用户访问时使用的 Host 一致（公网 Caddy 入口为 `www.racepro.run`，不带端口）。请在部署副本中按实际服务器地址配置后再启动；不要把服务器专属地址提交回源码。确认 pgpass 文件权限及 RustFS 凭据仅授权服务器运维账号与 Docker 服务读取；头像 URL 使用站点相对路径 `/api/v1/avatars/<相对 key>`，由后端带签名读取 RustFS，无需为 `avatars/*` 配置桶匿名读策略；并确认目标 PostgreSQL 已由数据库负责人按项目 SQL（含 `backend/profile-up.sql`、`backend/roles-up.sql` 与 `backend/results-up.sql`）完成兼容性核对（前两者均可重复执行）。`backend/results-up.sql` 使用 `CREATE TABLE IF NOT EXISTS`，不会替换同名的旧赛事成绩统计表；服务启动时会核对 `public.race_results` 的个人成绩列，若旧库结构不匹配则直接退出，须由数据库负责人先备份/处置旧表数据再执行迁移，不得依赖重新部署镜像修复。Compose 使用宿主机已有镜像，不会构建或拉取镜像。

切换前确认备份、现行容器、目标版本和回滚镜像均已登记。获批后通过 MCP 调用 `terminal_execute`（命令会触发 Netcatty 写操作审批，按客户端提示审核批准）：

```json
{"sessionId":"<sessionId>","command":"cd <部署目录> && docker compose up -d --no-build --pull never --wait --wait-timeout 90 web"}
```

若该命令可能超过短命令等待时间，改用 `terminal_start`，再以 `terminal_poll` 查询同一个 `jobId`；不要重复发起第二次启动。

## 6. 验收与回滚

通过 Netcatty MCP 检查容器运行状态、健康状态及实际镜像 ID；从服务器可达网络检查首页、`/admin/`、公开赛事接口及 `/status.json`。确认未登录时管理写接口被拒绝，状态文件中的版本和 SHA 与发布台账一致，日志没有数据库连接错误。不得向生产库写入测试数据。记录验收结果后释放发布锁。

验收失败时停止继续切换，持发布锁核对已验证且兼容当前数据库结构的旧版本，按原目录和配置将 `VERSION` 指向该镜像并重启 Compose。回滚只复用已登记镜像，禁止重建、拉取、自动执行 down migration 或自动恢复数据库备份。确认旧应用不兼容当前库结构时停止回滚并按故障处理流程评估。

### AI 导入密钥的双版本兼容约束

从 0.1.14 起，多密钥表为 `public.ai_import_keys_v2`；旧表 `public.ai_import_keys` 保留给 0.1.13 回滚使用。新版本通过 `racepro_create_ai_import_key`、`racepro_revoke_ai_import_key` 在单个事务内显式更新多密钥表及旧表镜像，禁止应用直接 INSERT/UPDATE 这两张表。旧表镜像只保留当前有效的一把全局密钥；吊销最后一把密钥时镜像行会被删除。0.1.13 只能识别镜像中的一把全局密钥，旧版创建、删除或轮换密钥会破坏双向一致性，因此回滚后至重新升级前禁止通过旧版管理 AI 导入密钥。回滚只复用已登记镜像，不得对密钥表执行 down migration；若必须恢复数据库备份，须由数据库负责人评估并单独授权。

## 部署变量速查

| 项目 | 配置 |
| --- | --- |
| 服务器目标 | 目标服务器（Netcatty MCP） |
| 部署目录 | `<部署目录>`（由服务器运维规划） |
| 镜像构建位置 | 目标服务器，stage 生成的 `out` 目录 |
| 镜像标签 | `racepro:<VERSION>` |
| 入口 | `admin.mjs`（管理版）或 `readonly.mjs`（只读版） |
| 容器端口 | `8080` |
| 默认宿主机端口 | `8787` |

## 自动化部署脚本

`scripts/deploy.mjs` 把上述定版、stage、服务器本地镜像构建和 Compose 切换串成一条受控流程。只在目标服务器上已配置 Docker、Docker Compose、Node.js 22.16+ 和数据库连接环境的完整源码目录中运行：

```sh
RACEPRO_DB_HOST=... \
RACEPRO_DB_PORT=... \
RACEPRO_DB_NAME=... \
RACEPRO_DB_USER=... \
PGPASSFILE=<部署目录>/secrets/pgpass \
node scripts/deploy.mjs --deploy
```

脚本生成 `prod-时间戳-随机后缀` 发布 ID，记录完整基线标识。运行 `--deploy` 是运维人员对本次部署的明确授权。脚本安装锁定的 PostgreSQL 客户端依赖，以只读事务运行应用的公开端和管理端查询。查询通过后，数据库负责人还需在提示中输入本次发布 ID；输入不匹配或任一只读查询失败时会停止，不切容器。该探测证明当前代码所需的读取结构可用，不替代数据库负责人对写入字段、数据约束、备份和回滚兼容性的判断。

确认后脚本运行 `release.mjs prepare`，调用 `stage.mjs` 生成管理版上下文，在服务器本机构建唯一版本镜像，然后用 Compose 启动并核对运行容器的镜像 ID。部署记录和私有 Compose 环境文件保存在 `<部署目录>/deployments/<发布ID>/`；环境文件权限设为 `0600`。绑定地址及访问地址通过 `SERVER_BIND_IP`、`WEB_PORT` 和 `PUBLIC_HOST` 指定。数据库连接参数和密码文件路径需要由服务器运维环境提供；密码只从 `PGPASSFILE` 指向的文件读取，不写入镜像。

脚本在 `<部署目录>/.racepro-deploy.lock` 使用独占锁。异常退出会保留 `.racepro-pending-release.json`，后续重试复用同一 ID 和基线；如果异常退出导致锁目录残留，先确认无发布进程后由运维检查并清理锁。成功部署后脚本清除待发布记录。它不会自动执行数据库迁移或回滚。
