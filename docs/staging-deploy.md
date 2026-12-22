# RacePro 快速测试部署（home-rocky / staging）

`scripts/deploy-test.sh` 用当前工作区源码构建 `racepro:dev-<timestamp>` 镜像，并替换 home-rocky 上同一个 `racepro-web-1` 容器。脚本不调用 `release.mjs`、不修改正式 `VERSION`、不改动正式发布目录，默认也不改数据库。现有 `racepro-web-1` + `race-intel-db` 就是 staging 环境，不再另建独立 staging。

## 连接

脚本默认使用免交互 SSH：

```sh
ssh -o BatchMode=yes -o ConnectTimeout=5 -p 6000 root@127.0.0.1 true
```

可用 `RACEPRO_TEST_SSH_HOST`、`RACEPRO_TEST_SSH_PORT`、`RACEPRO_TEST_SSH_USER`、`RACEPRO_TEST_REMOTE_ROOT` 覆盖。若 SSH 不可用，先运行 `RACEPRO_NETCATTY_SESSION_ID=<sessionId> scripts/deploy-test.sh netcatty-plan`：其中 sessionId 需通过 Netcatty `get_environment` 选中当前 `home-rocky` 会话获得，然后使用 `terminal_execute` 在同一会话执行打印出的命令。脚本会在本地打包当前工作区，通过 SSH 把源码上传到远端 `/data1/docker/racepro/staging-dev/source`，再在远端安装依赖、构建镜像并等待健康检查。

## 使用

```sh
# 只预览将要在远端执行的脚本，不修改任何东西
scripts/deploy-test.sh --dry-run

# 构建当前工作区并替换容器；数据库保持不变
scripts/deploy-test.sh

# 查看当前容器、版本和访问地址
scripts/deploy-test.sh status

# 回滚到已存在的本地镜像（默认 0.1.15）
scripts/deploy-test.sh rollback 0.1.15
```

成功后脚本输出 dev tag、健康状态、访问地址，并核对首页、管理页、公开 API、未登录密钥接口与写接口状态，以及 `/status.json`。

## 数据库选项

默认 `--db none`：不读写数据库。`--db reset` 和 `--db import` 都需要显式 `--yes`。

- `--db reset --yes`：创建新的 `race_intel_dev_<timestamp>` 数据库并执行项目迁移，只把 staging 容器指向该库；不删除 `race_intel`。
- `--db import --yes`：先备份 `race_intel`，然后导出本地 PGlite 中经验证的 `races`、`race_groups` 和 `race_editor` 行，以 `ON CONFLICT DO NOTHING` 插入；排除 `users`、浏览器 localStorage 和 AI 密钥表。源目录可通过 `--pglite-dir` 或 `RACEPRO_TEST_PGLITE_DIR` 指定；如果本机没有安装 `@electric-sql/pglite`，可先用 `scripts/export-pglite-races.mjs <pglite-dir> <output.sql>` 生成 SQL，再通过 `--pglite-sql PATH` 提供。

容器回滚不会撤销数据库导入或切换数据库；需要恢复数据库时使用 `race-intel-db` 的 `pg_dump` 备份。

## 回滚

1. 运行 `scripts/deploy-test.sh rollback 0.1.15`（或指定已存在的旧镜像 tag）。
2. 脚本恢复 `.env` 的预部署 `VERSION` 和数据库名、复用本地镜像、重建容器并等待 healthy。
3. 若数据库也被改动，先从 `/data1/docker/racepro/backups/` 选择对应备份手动恢复；脚本不会自动恢复数据库。

正式发布仍使用 `DEPLOY.md` 与 `scripts/release.mjs` / `scripts/deploy.mjs`，本脚本不属于正式发布流程。
