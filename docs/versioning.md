# RacePro 版本与发布约定

每次完成修改都提交到 main。每次部署只取 main 上已固定的提交，包括热修复和回滚。日常提交靠 Git SHA 区分，只有准备正式发布时才升产品版本。

## 正式发布命令（已实现）

仅运维显式批准的新正式请求调用 prepare。开发、回滚、重部署和普通 push 不调用。禁止把仅改 VERSION 或主题以 `chore(release): ` 开头的提交作为触发源，保留该前缀给工具。当前 main 没有部署入口，运维在外部 stage 前调用。以下命令在专用、干净、完整历史的权威 main 根目录运行，使用 Node 22.16+ 和 Git，预先配置提交身份。

```sh
node scripts/release.mjs prepare ID BASE_SHA [PUBLISHED_VERSION]
node scripts/release.mjs lookup ID BASE_SHA
node scripts/release.mjs status ID BASE_SHA
```

- 在共享发布锁内核对 main、全部版本标签和运维台账。保存稳定的业务请求 ID（例如 prod-20261213-01，1–128 位 ASCII 字母、数字、点、横线或下划线，首位字母或数字）以及审定的 40 位小写 main SHA。重试沿用两者，不能重新取 HEAD 或用流水线运行号。台账有正式版本时传最高纯版本号。没有 VERSION 时从台账和本地 vX.Y.Z 或 X.Y.Z 标签最高值升 patch，均无则首版 0.1.0。已有 VERSION 时按其升 patch，落后于已知版本、格式异常或被删除则停止。其他升幅须另行评审。
- prepare 用独立 Git 索引从 BASE_SHA 生成仅改 VERSION 的提交，以旧 SHA 为条件原子更新 main。提交主题记录 ID，唯一父提交绑定源码。禁止改写 main 第一父链。lookup 只读。两者成功时 stdout 为单行 JSON，字段 id、base、version、sha，sha 是定版提交 S。旧 ID 配原基线始终复用，换基线报错。非零退出停止构建，锁忙或响应丢失先 lookup。进程中断需确认无活跃写入者再清理 Git 公共目录的 racepro-release.lock，若已登记但工作区未同步，人工检查 VERSION 差异后恢复。仓库锁只保护定版，跨机器必须共用一个分配仓库和贯穿验收的外层锁。
- 只用 git archive S 的内容构建，核对归档 VERSION 和返回值一致，Docker tag 直接用 version。保留 stage 源码摘要校验，固定白名单包含 VERSION，排除 .git 和 frontend/dist，保留赛事报名映射 backend/status.json。构建完成后在分配仓库执行 status，将 stdout 原始 UTF-8 字节写入frontend/dist/status.json（仅 version、sha），在封装镜像前校验两字段，服务端 GET /status.json 禁缓存，缺文件返回 404，运维需在代理放行此路径并沿用已有 Host 限制。禁止把生成结果或 S 写回源码。回滚查台账复用旧镜像及其状态文件。
- 回归测试运行 node --test scripts/release.test.mjs，使用独立临时 Git 仓库。

## 原设计基线（历史记录）

- 本地 main 和本地记录的 origin/main 均为 `f95e76c`，本地无 Git 标签。未查询远端实时状态或线上环境。
- `frontend/package.json` 和锁文件为 1.0.0，`backend/package.json` 未声明版本。Vite 构建用户端 `frontend/src/main.jsx` 和管理端 `frontend/admin/main.jsx`，Node 服务 `backend/server.mjs` 提供静态资源和 `/api/v1`。赛事的 `version` 用于并发编辑检查。以上均不能证明产品已发布 1.0.0。
- PostgreSQL 使用 `backend/editor-up.sql` 创建扩展表，`backend/check-postgres.mjs` 可只读检查，启动不自动迁移。`backend/editor-down.sql` 拒绝删除非空表。
- 此 main 不含 Docker 发布脚本。另核对了 hearturchin 工作区的 `DEPLOY.md`、`stage.mjs`、`Dockerfile`、`compose.yaml` 和 `smoke.mjs`。stage 按选定文件计算 SHA-256，构建前后复核，管理版使用 `--admin`；Compose 的 `VERSION` 是镜像标签，如记录中的 `90e9346e2cc4-1`。这些值与 Git SHA、产品版本、镜像摘要各自独立。该工作区另有 `backend/editor-details.sql`，不能据此认定目标库已执行。

## 建议规则

根目录新增纯文本 `VERSION`，一行 SemVer，作为前台、后台和服务端唯一产品版本来源。npm 包版本不参与发布。若无既有正式版本承诺，首次建议 **0.1.0**，表示接口尚在演进；确认稳定支持后发布 1.0.0。若核实已有正式版，从最高已发布版本递增。

| 变更 | 示例 |
| --- | --- |
| 兼容修复 | 0.1.0 → 0.1.1 |
| 兼容功能 | 0.1.1 → 0.2.0 |
| 破坏兼容 | 1.2.3 → 2.0.0；1.0 前升次版本并明确列出迁移步骤 |

自动定版默认仅升 patch。文档、重试和原镜像重部署不升版。每个提交构建时注入完整 SHA，界面缩写示例为 `0.1.0+gabcdef123456`。无正式发布记录的构建标为开发版。不要把自身 SHA 写回提交。

构建时从同一份元数据生成两端静态版本串、服务启动日志和 OCI 镜像 version/revision 标签。用户端页脚显示版本和短 SHA，后台“关于”同时显示页面构建号与服务构建号。建议新增只读、禁缓存的 `GET /api/v1/version`，仅返回 `version` 和 `commit`，同步检查部署入口放行规则。两者不符时提示刷新，避免用接口值覆盖旧页面的真实版本。

API 主版本独立演进。v1 只增可选字段并保留旧默认值、权限与错误语义。删除或改义先提供 v2，双跑至旧页面、缓存与回滚窗口退出，再公告停用 v1。产品升版不自动改路由。

## 发布清单（建议）

> 适用范围：以下清单为发布建议。**备份、恢复演练、停写窗口、旧镜像回滚+再升级预演等仅在破坏性迁移或经评估的高风险变更时按需执行，不是常规发布的默认前置门槛**；常规发布按 `DEPLOY.md` 的只读探测、构建、健康检查与自动验收流程执行即可。

1. **提交**。每人完成一项即核对 main 最新提交和差异，按路径提交本人文件。多人改同一文件时先协调拆分，禁止整树暂存。提交冲突则基于新头重新检查、测试，禁止强推或重写历史。
2. **定版**。每次指定一人持有共享发布锁，从选版直到验收结束。锁内复查权威 main、标签及发布台账，确认包含的改动，单独提交 VERSION，核对父提交仍为审定基线。记录 `git rev-parse refs/heads/main` 的完整结果 S。若混入未审改动则停止重审。后续 main 前进不改变 S。
3. **构建一次**。用 `git archive S`（S 替换为完整 SHA）解到空目录，按锁文件安装依赖，执行前端构建、隔离 PG 的后端测试和双端冒烟。沿用 stage 的源码摘要校验，独立记录归档 SHA-256。镜像用唯一标签定位。仓库模式固定 `仓库名@sha256:…`，本机 Compose 模式记录 `docker image inspect <镜像> --format '{{.Id}}'`，核对标签仍指向该 ID，禁拉取、禁重建。镜像 ID 与仓库清单摘要不能互换。
4. **去重**。共享台账以版本、S 分别唯一，保存源码摘要、归档摘要、镜像引用及 ID、迁移范围、前一可回退版本、操作者、时间和状态（自动化流程记录在 `release.json` 与 `deployments/history.jsonl`）。验收前在 S 创建不可移动的附注标签 `v0.1.0`。同版本同 S 重试复用已登记产物，已成功则跳过。同号异提交、同提交异号或摘要变化立即停止。已封版后改代码须另发新版本。标签标识封版，台账标识实际上线结果。
5. **上线**。先用 `git merge-base --is-ancestor S refs/heads/main` 确认来源，核对标签与镜像引用；**仅破坏性迁移或高风险变更时**，再按需核对备份、迁移条件与停写安排。按原部署步骤切换，比较运行容器的 `.Image` 与登记 ID。检查健康状态、`/`、`/admin/`、`/m/`、公开赛事列表、未登录管理请求被拒、`/status.json` 版本与 S 一致及日志无数据库错误。写入测试只用隔离库。记录结果后释放锁，失败时按下节处理。

## PG 与故障处理（建议）

- 首次逐库核对实际表、列、约束及旧 SQL，匹配后登记基线，差异先修正。后续采用 `backend/migrations/0001_add_field.up.sql`，可逆时配同号 `.down.sql`。按 main 最大编号加一，并发撞号由后提交者重排。已执行文件禁止修改。
- 专用迁移步骤持 PG advisory lock，按序核对 `racepro_schema_migrations` 中的编号、校验和、执行时间及 S。同号同内容跳过，缺号或校验不符停止。可事务化的 SQL 与登记一起提交。先扩表、再回填和切换读写，旧版退出回滚窗口后另版删列。**上述迁移与备份/停写要求仅在破坏性迁移或高风险变更时适用，不是常规发布的前置门槛。**
- 验收失败先停切换。旧程序能读写当前结构和数据时，只回切台账/发布记录内已验证源自 main 的旧镜像，复验同一清单。禁止自动执行 down。**仅破坏性迁移或高风险变更时**才需要在迁移前验证备份可恢复、旧程序不兼容时停写并优先前向修复；恢复备份须确认恢复点、增量数据损失及授权。常规兼容发布不需要备份、停写或恢复演练即可回切旧镜像。
- 例如 0.1.0 上线后发现报名日期错误，将修复和回归测试提交 main，另提交 0.1.1 并走完整清单。若 main 已含未就绪功能，先用开关关闭或提交回退，再核定版本，禁止从旧标签旁路部署。

## 过渡顺序

先人工登记旧镜像和库结构，来源无法证明的镜像只作历史记录。审查并单独纳入 main 的发布脚本与必要 SQL，确保首次切换前已有可验证的 main 回退产物。再引入 VERSION、元数据注入和版本接口，验证 stage 白名单与摘要覆盖新增输入。首次发布先用单人串行清单和共享台账（`release.json` + `deployments/history.jsonl`），后续再自动化锁与校验。部署由运维衔接上述命令。
