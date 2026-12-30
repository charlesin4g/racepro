# RacePro 快速部署（home-rocky / 正式服务）

用户说“快速部署”时，执行 `scripts/deploy.sh`（默认 `deploy` 命令）：直接从当前工作区最新代码在 home-rocky 上重新编译 `racepro:dev-<timestamp>` 镜像，并替换正在运行的正式服务容器 `racepro-web-1`。这是快速部署的正式入口；`scripts/deploy-test.sh` 保留为向后兼容别名，转发到 `scripts/deploy.sh`。

脚本沿用现有 `racepro-web-1` + `race-intel-db` 环境，不调用 `release.mjs`、不修改正式 `VERSION`、不改动正式发布目录，默认（`--db none`）也不改数据库。它只用于快速验证/预发工作区代码（`dev-<timestamp>` 镜像），**不属于 `DEPLOY.md` 的正式定版发布流程**：正式版本定版、发布记录与验收仍使用 `DEPLOY.md`、`scripts/release.mjs` 和 `scripts/deploy.mjs`（自动只读 schema 探测、`--confirm` 仅用于 `backend/*-up.sql` 变更、`release.json` + `deployments/history.jsonl` 记录）。两条流程共用 `scripts/acceptance.mjs` 的 HTTP 验收与容器日志扫描。

## 连接

脚本默认使用免交互 SSH：

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 -p 6000 root@127.0.0.1 true
```

可用 `RACEPRO_TEST_SSH_HOST`、`RACEPRO_TEST_SSH_PORT`、`RACEPRO_TEST_SSH_USER`、`RACEPRO_TEST_REMOTE_ROOT`、`RACEPRO_TEST_BASE_ENV`、`RACEPRO_TEST_PGLITE_DIR` 覆盖；`RACEPRO_NETCATTY_SESSION_ID` 仅用于 `netcatty-plan` 提示。若 SSH 不可用，先运行 `RACEPRO_NETCATTY_SESSION_ID=<sessionId> scripts/deploy.sh netcatty-plan`：其中 sessionId 需通过 Netcatty `get_environment` 选中当前 `home-rocky` 会话获得，然后使用 `terminal_execute` 在同一会话执行打印出的命令。脚本会在本地打包当前工作区，通过 SSH 把源码上传到远端 `/data1/docker/racepro/staging-dev/source`，再在远端安装依赖、构建镜像并等待健康检查。

## 使用

```sh
# 只预览将要在远端执行的脚本，不修改任何东西
scripts/deploy.sh --dry-run

# 快速部署：从当前工作区最新代码重新构建并替换 racepro-web-1；数据库保持不变
scripts/deploy.sh

# 查看当前容器、版本和访问地址
scripts/deploy.sh status

# 回滚到已存在的本地镜像（默认 0.1.15）
scripts/deploy.sh rollback 0.1.15

# 读取 release.json 中记录的 previousImageId/previousVersion 回滚（不碰数据库）
scripts/deploy.sh rollback --release prod-20261230-abcdef
```

旧命令 `scripts/deploy-test.sh` 仍可使用，参数与行为完全一致，例如 `scripts/deploy-test.sh --dry-run`、`scripts/deploy-test.sh status`。

成功后脚本输出 dev tag、健康状态、访问地址，并由共用的 `scripts/acceptance.mjs` 核对首页 `/`、管理页 `/admin/`、移动端 `/m/`、公开 API `/api/v1/races`、`/status.json`、未登录 `/api/v1/results`、`/api/v1/admin/ai-import-keys` 与写接口 `POST /api/v1/admin/races` 均返回 401，以及容器日志无数据库/启动错误。公网入口 Host 默认为 `www.racepro.run`（可用 `RACEPRO_TEST_PUBLIC_HOST` 覆盖）；快速部署会同步把远端 `.env` 与 `.env.pre-dev` 的 `PUBLIC_HOST` 固定为该值，避免回滚或下次部署变回内网地址。

## 数据库选项

默认 `--db none`：部署脚本不对数据库执行迁移或写入；应用启动和运行仍会连接数据库。照片/成绩/资料/角色表结构须在部署前由数据库负责人单独准备（正式 `deploy.mjs` 会自动只读探测这些结构，快速部署不自动迁移）。`--db reset` 和 `--db import` 都需要显式 `--yes`，且都不是常规部署的前置步骤。

- `--db reset --yes`：创建新的 `race_intel_dev_<timestamp>` 数据库并执行项目迁移，只把服务容器指向该库；不删除 `race_intel`。
- `--db import --yes`：这是显式数据写入；为防误操作保留导入前对 `race_intel` 的 `pg_dump` 备份，然后导出本地 PGlite 中经验证的 `races`、`race_groups` 和 `race_editor` 行，以 `ON CONFLICT DO NOTHING` 插入；排除 `users`、浏览器 localStorage 和 AI 密钥表。源目录可通过 `--pglite-dir` 或 `RACEPRO_TEST_PGLITE_DIR` 指定；如果本机没有安装 `@electric-sql/pglite`，可先用 `scripts/export-pglite-races.mjs <pglite-dir> <output.sql>` 生成 SQL，再通过 `--pglite-sql PATH` 提供。

容器回滚不会撤销数据库导入或切换数据库；需要恢复数据库时使用 `race-intel-db` 的 `pg_dump` 备份（仅在显式导入或破坏性迁移需要时按需恢复）。

## 回滚

1. 运行 `scripts/deploy.sh rollback 0.1.15`（指定已存在的旧镜像 tag），或 `scripts/deploy.sh rollback --release <发布ID>` 读取 `/data1/docker/racepro/deployments/<发布ID>/release.json` 的 `previousImageId`/`previousVersion`/`previousSha` 并校验本地镜像存在。
2. 脚本恢复 `.env` 的预部署 `VERSION`/对应镜像、校验运行容器镜像 ID 与健康状态，并由共用 `scripts/acceptance.mjs` 执行验收；正式流程的等价命令为 `node scripts/deploy.mjs --rollback <发布ID>`。
3. 若数据库在之前步骤中被显式改动（例如 `--db import` 或人工破坏性迁移），先按需从 `/data1/docker/racepro/backups/` 选择对应备份手动恢复；脚本不会自动恢复数据库、不会执行 down migration。
