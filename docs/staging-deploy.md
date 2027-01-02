# RacePro 快速部署（统一发布入口）

快速部署与正式发布已合并为同一套流程，入口为 `scripts/deploy.sh`（默认命令 `deploy`）。遇到“快速部署”时直接运行它；`scripts/deploy-test.sh` 保留为向后兼容别名，参数与行为完全一致。

它不再是只用于预发的另一套流程：每次执行都会拉取最新 `origin/main`，以该提交的源码在 home-rocky 上构建 `racepro:<发布版本>` 镜像，检查并同步数据库结构，替换正在运行的 `racepro-web-1`，再执行健康检查与线上验收。不再要求发布 ID、基线 SHA、DBA 确认或现场输入。

## 使用

```sh
# 预览远端脚本，不连接服务器、不修改任何内容
scripts/deploy.sh --dry-run

# 统一发布（默认命令为 deploy）
scripts/deploy.sh

# 查看当前容器镜像、健康状态与线上 status.json
scripts/deploy.sh status
```

旧别名仍可使用，例如 `scripts/deploy-test.sh --dry-run`、`scripts/deploy-test.sh status`。

## 行为摘要

- **源码**：实际发布先执行 `git fetch origin main`，并用该提交的 `git archive` 内容替换远端 `source` 目录；本地未提交或未推送改动不会带入。`--dry-run` 只读取本地已有的 `origin/main` 引用，不发起网络请求，也不支持单独输出脚本手工执行（旧的 `netcatty-plan` 已移除）。
- **版本**：基础版本取本次 `VERSION` 与上次发布基础版本的较大值，并按上次发布以来的 feat 提交每个 patch +1；当 `VERSION` 相对上次发布基础版本是 major/minor 提升时直接采用 `VERSION` 且不再叠加 feat patch（详情见[版本约定](versioning.md)），自动生成 `v<基础版本>-<YYYYMMDD>-<4位短 SHA>`，例如 `v0.1.18-20261229-abcd`。完整 40 位 SHA 与该版本一起写入构建产物 `frontend/dist/status.json`，并作为线上 `/status.json` 的 `version`/`sha` 校验依据；不创建发布提交。
- **构建**：远端使用独立 Node.js 24 工具链（默认 `<REMOTE_ROOT>/tools/node24`，可用 `RACEPRO_BUILD_NODE_BIN` 覆盖）和受限文件，通过 Vite 构建前端、管理端和移动端，校验打包白名单、import 闭包、`.dockerignore` 与高德地图构建注入，然后执行 `docker build --pull=false`。前端/管理端显式清理输出目录，移动端 Web 拆分 vendor chunk；生产容器后端仍运行 Node.js 22。
- **数据库**：发布时先校验基础表与 `public.ai_import_keys` 旧表，再检查 `race_editor` 并按顺序同步幂等迁移，包括 `backend/photos-up.sql`、`backend/trainings-up.sql`、`backend/gear-up.sql`（装备库 `race_gear`、`race_gear_checklist` 与训练/成绩 `gear_id` 关联列）与 `backend/race-short-ids-up.sql`（存量 UUID 赛事 id 迁移为 8 位短码并建立 `race_id_redirects` 映射表）及 `backend/race-refresh-up.sql`（新建 `public.race_refresh_requests` 表与仅允许单个活跃请求的部分唯一索引，幂等可重复执行；回滚脚本 `backend/race-refresh-down.sql` 不随发布自动执行），随后运行只读 `schema-probe.mjs`。`editor-review-auto-import.sql` 只维护触发器，数据回填已拆分为手工一次性任务 `backend/editor-review-auto-import-backfill.sql`，不会随发布重跑。不做数据库备份，不执行 down migration。
- **切换与验收**：更新远端 `.env` 的 `VERSION` 后通过 Docker Compose 替换 `racepro-web-1`，核对镜像与健康状态，并运行 `scripts/acceptance.mjs` 检查页面、接口、版本/SHA、未登录 401（含 `GET /api/v1/results/1/track/file`、`GET /api/v1/trainings`、`GET /api/v1/gear`）、容器日志与高德构建摘要（不输出密钥）。成功后写入 `last-release.json`。**远端 `.env` 需设置 `ENTRYPOINT_FILE=admin.mjs`**：`compose.yaml` 默认回退为 `readonly.mjs` 只读网关（非 GET 请求一律 405），缺少该变量会导致登录、注册、管理接口与验收 POST 探针失败。
- **并发锁**：远端部署脚本以 `<REMOTE_ROOT>/staging-dev/.deploy.lock` 目录锁拒绝并发部署，结束或失败时自动清理；若上次部署被强制中断留下锁目录，确认无部署进程后可手动移除。
- **日志与清理**：远端日志带 UTC 阶段时间戳并保存为 `deploy-<发布版本>.log`；每次发布成功后按保留策略清理旧构建、旧 tar 与旧脚本，保留当前与上一发布构建、最近 5 份日志及当前必需文件。
- **失败处理**：发布任一步骤失败会立即停止；修复问题后提交到 `origin/main`，再次运行同一入口。

## 连接与高德地图配置

默认 SSH 为 `root@127.0.0.1:6000`，可用 `RACEPRO_TEST_SSH_HOST`、`RACEPRO_TEST_SSH_PORT`、`RACEPRO_TEST_SSH_USER`、`RACEPRO_TEST_REMOTE_ROOT`、`RACEPRO_TEST_BASE_ENV`、`RACEPRO_TEST_PUBLIC_HOST` 覆盖。相关前提、完整步骤和高德地图 `AMAP_WEB_*` 受限文件配置见 [部署指南](../DEPLOY.md) 与 [版本约定](versioning.md)。
