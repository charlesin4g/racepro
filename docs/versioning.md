# RacePro 版本与发布约定

RacePro 的源码发布目标为 `origin/main`。每次发布通过统一入口 `scripts/deploy.sh` 拉取最新 `origin/main`，直接用该提交的源码构建并上线，不创建额外的发布提交。

## 发布版本格式

根目录 `VERSION` 保存基础 SemVer 版本（例如 `0.1.17`）。每次部署时，发布脚本按以下介绍的基础版本计算规则（见“自动提升基础版本”）得到本次基础版本，再生成：

```text
v<基础版本>-<YYYYMMDD>-<4位源码短 SHA>
```

示例：基础版本 `0.1.17`、发布日期 `20261229`、`origin/main` 提交短 SHA 为 `abcd` 时，发布版本为：

```text
v0.1.17-20261229-abcd
```

- `YYYYMMDD` 默认取执行部署当天的本地日期，测试可用 `RACEPRO_RELEASE_DATE` 覆盖。
- 短 SHA 取本次发布的完整 `origin/main` 提交的前 4 位小写十六进制字符。
- 发布版本写入远端待构建源码的 `VERSION`，并由 `stage.mjs` 写入构建产物 `frontend/dist/status.json`：

  ```json
  {"version":"v0.1.17-20261229-abcd","sha":"<完整40位提交>"}
  ```

  线上 `GET /status.json` 返回同样字段；`scripts/acceptance.mjs` 会核对 `version` 与完整 `sha`。
- `backend/server.mjs` 与 `scripts/acceptance.mjs` 接受新格式 `vX.Y.Z-YYYYMMDD-xxxx`，同时兼容旧的纯 SemVer 状态文件；SHA 仍必须是 40 位小写十六进制。
- 前端页脚展示状态文件中的版本号，并保证只显示一个 `v` 前缀。

## 自动提升基础版本

每次 `scripts/deploy.sh` 发布时都会按“上次发布”以来的新功能自动提升基础版本，不修改仓库 `VERSION`，也不产生额外提交：

1. **上次发布记录**：读取远端 `<部署根目录>/staging-dev/last-release.json` 的 `sha`（上次成功发布的提交）与 `version`，并取 `version` 中的基础版本（例如 `v0.1.17-20261230-b9aa` 的基础版本为 `0.1.17`）。
2. **基线版本**：取“上次发布版本的基础版本”与本次源码 `VERSION` 的较大值（按 SemVer 的 major/minor/patch 数值比较），避免 `VERSION` 未及时修改导致版本回退。
3. **统计 feat 提交**：在本地仓库执行 `git log --no-merges <上次发布 sha>..<本次 origin/main sha>`，按约定式提交标题识别 `feat` 类型：`feat:`、`feat(scope):`、`feat!:`、`feat(scope)!:`，大小写不敏感；merge 提交不参与统计。
4. **累加规则**：每个 feat 提交使基线版本的 patch +1，多个 feat 提交累加（例如基线 `0.1.17`、区间内 2 个 feat 提交 → `0.1.19`）。破坏性 `feat!:` 同样只加一个 patch，不提升 major；没有 feat 提交时保持基线版本不变。
5. **安全回退**：没有 `last-release.json`（首次发布）时沿用 `VERSION` 且不升级；记录无法解析、上次发布提交不在本地历史中或不是本次 `origin/main` 的祖先时同样不升级。回退或升级原因会写入发布日志的 `Version selection:` 行。
6. **`--dry-run`**：不连接远端，因此默认不读取 `last-release.json`（按无记录回退）；需要预览自动提升时可通过环境变量 `RACEPRO_LAST_RELEASE_JSON` 传入上次发布记录内容。

## 发布与版本变更

- 日常提交继续在 `main` 累积；发布不修改本地 `VERSION`、不创建并推送发布提交、不维护单独的发布 ID 或基线流程。
- 新功能通过 `feat` 提交自动提升 patch；`fix`、`docs`、`docs+copy`、`refactor`、`test` 等非 feat 提交不会提升基础版本。
- `VERSION` 是基础版本下限：需要手动提高版本（例如新增非功能性的兼容修复或需要更高 major/minor 时），把对根目录 `VERSION` 的修改作为普通代码提交合入 `main`；发布时取 `VERSION` 与上次发布基础版本的较大值，下一次发布自动使用新的基础版本。
- `frontend/package.json`、`mobile/package.json`、`backend/package.json` 中的包版本不参与发布版本计算。
- `/api/v1` 接口主版本独立于产品发布版本演进：v1 内只增加可选字段并保留旧默认值、权限与错误语义；删除或改变语义时先提供 v2 并完成迁移。

## 线上记录

每次成功的统一发布会在远端 `<部署根目录>/staging-dev/` 下留下：

- `last-release.json`：本次发布的 `version`、完整 `sha`、镜像标签、镜像 ID 与部署时间；下一次发布用它确定上次发布提交与基础版本基线。
- `schema-probe.json`：发布时只读数据库 schema 探测结果。
- `amap-build-summary.txt`：本次构建的高德地图配置验证摘要（仅变量名与资产路径，不含密钥值）。
- `deploy-<发布版本>.log`：带 UTC 阶段时间戳的完整部署日志；保留当前及最近 4 份历史日志。
- `build-<发布版本>/`：本次镜像构建上下文；保留当前与上一发布构建，旧构建/临时归档/旧脚本按保留策略清理。可在线运行状态则由 `/status.json` 反映。

版本号、构建产物与发布流程的回归测试见 `scripts/deploy.test.mjs`、`scripts/deploy-env.test.mjs`、`scripts/acceptance.test.mjs` 与 `backend/server.test.mjs`。
