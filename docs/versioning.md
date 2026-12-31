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
4. **主动 major/minor 提升**：当本次源码 `VERSION` 的基础版本相对上次发布的基础版本是 major 或 minor 提升（`VERSION` 的 major 更大，或 major 相同而 minor 更大，例如上次 `0.1.28`、本次 `VERSION` `0.2.1`）时，直接采用 `VERSION` 作为本次基础版本，不再叠加区间内的 feat patch（避免 `0.2.1` 被累加成 `0.2.10`）；发布日志的 `Version selection:` 行记为 `manual base bump: VERSION 0.2.1 supersedes N feat commit(s) since <短 sha> (<上次发布版本>)`。仅 patch 级 `VERSION` 提升（major/minor 相同，例如 `0.1.9` → `0.1.10`）或上次发布基础版本更高时保持原有规则，仍按下方 feat 规则累加。
5. **累加规则**：未触发主动 major/minor 提升时，每个 feat 提交使基线版本的 patch +1，多个 feat 提交累加（例如基线 `0.1.17`、区间内 2 个 feat 提交 → `0.1.19`）。破坏性 `feat!:` 同样只加一个 patch，不提升 major；没有 feat 提交时保持基线版本不变。
6. **安全回退**：没有 `last-release.json`（首次发布）时沿用 `VERSION` 且不升级；记录无法解析、上次发布提交不在本地历史中或不是本次 `origin/main` 的祖先时同样不升级。回退或升级原因会写入发布日志的 `Version selection:` 行。
7. **`--dry-run`**：不连接远端，因此默认不读取 `last-release.json`（按无记录回退）；需要预览自动提升时可通过环境变量 `RACEPRO_LAST_RELEASE_JSON` 传入上次发布记录内容。

## 发布与版本变更

- 日常提交继续在 `main` 累积；发布不修改本地 `VERSION`、不创建并推送发布提交、不维护单独的发布 ID 或基线流程。
- 新功能通过 `feat` 提交自动提升 patch；`fix`、`docs`、`docs+copy`、`refactor`、`test` 等非 feat 提交不会提升基础版本。
- `VERSION` 是基础版本下限：需要手动提高版本（例如新增非功能性的兼容修复或需要更高 major/minor 时），把对根目录 `VERSION` 的修改作为普通代码提交合入 `main`；发布时取 `VERSION` 与上次发布基础版本的较大值，下一次发布自动使用新的基础版本。若该 `VERSION` 相对上次发布基础版本是 major/minor 提升，发布直接采用 `VERSION` 且不叠加本次 feat patch；patch 级提升仍按 feat 累加规则递增。
- `frontend/package.json`、`mobile/package.json`、`backend/package.json` 中的包版本不参与发布版本计算。
- `/api/v1` 接口主版本独立于产品发布版本演进：v1 内只增加可选字段并保留旧默认值、权限与错误语义；删除或改变语义时先提供 v2 并完成迁移。

## 线上记录

每次成功的统一发布会在远端 `<部署根目录>/staging-dev/` 下留下：

- `last-release.json`：本次发布的 `version`、完整 `sha`、镜像标签、镜像 ID 与部署时间；下一次发布用它确定上次发布提交、基础版本基线，以及版本说明的提交起始边界。
- `release-history.json`：跨发布持久化的版本说明发布记录（见下文“版本说明（Release Notes）自动生成”）；首次发布时不存在，成功后随每次发布追加，不参与清理。
- `schema-probe.json`：发布时只读数据库 schema 探测结果。
- `amap-build-summary.txt`：本次构建的高德地图配置验证摘要（仅变量名与资产路径，不含密钥值）。
- `deploy-<发布版本>.log`：带 UTC 阶段时间戳的完整部署日志；保留当前及最近 4 份历史日志。
- `build-<发布版本>/`：本次镜像构建上下文；保留当前与上一发布构建，旧构建/临时归档/旧脚本按保留策略清理。可在线运行状态则由 `/status.json` 反映。

## 版本说明（Release Notes）自动生成

`/#releases` 时间线页消费 `frontend/src/data/releases.json`。该文件与远端持久化的发布记录由 `scripts/generate-releases.mjs` 从 **git 提交历史 + 发布记录** 自动生成；项目**不维护任何手写文案文件**，也不需要在发布时人工编辑条目。

### 数据结构

`frontend/src/data/releases.json`（机器生成、提交进仓库，结构固定供前端消费）：

```json
{
  "schemaVersion": 1,
  "releases": [
    {
      "version": "0.1.17",
      "date": "2026-12-30",
      "items": [
        { "type": "feat", "text": "…" },
        { "type": "fix", "text": "…" }
      ]
    }
  ]
}
```

- `version`：基础版本 `X.Y.Z`（无 `v` 前缀）；`date`：`YYYY-MM-DD`；`items[].type` 仅 `"feat"` 或 `"fix"`；`items[].text` 为去掉类型/scope 前缀后的标题文本。
- `releases` 按基础版本号**数值**从新到旧排序（major/minor/patch 逐段比较，例如 `0.1.22 > 0.1.17 > 0.1.9`，不按字符串排序）；版本合并后唯一，排序结果确定。
- 文件不含生成时间戳等非确定性字段：同一 git 历史与发布记录重复运行输出字节一致；格式固定为 2 空格缩进 + 末尾换行。
- 仓库中提交的 `frontend/src/data/releases.json` 是历史区间的补录快照（按仓库中修改 `VERSION` 的提交锚点划分，当前覆盖 `0.1.11` 至最新 `VERSION` 锚点），保证本地 `vite dev` / 普通构建无需生成步骤即可显示历史版本；新发布产生的条目由发布流程在构建时注入，不回写仓库文件。

远端持久化的 `release-history.json` 是生成器的输入/输出（不提交进仓库，避免改变“部署不产生提交”的约定）：

```json
{
  "schemaVersion": 1,
  "releases": [
    {
      "version": "v0.1.18-20261231-abcd",
      "baseVersion": "0.1.18",
      "date": "2026-12-31",
      "sha": "<40 位发布源码 SHA>",
      "fromSha": "<上一次发布的 SHA，无法确定时为 null>",
      "items": [{ "type": "feat", "text": "…" }]
    }
  ]
}
```

每个实际发布版本对应一条记录（含每日同基础版本的多条记录）；生成 `releases.json` 时按 `baseVersion` 合并。输出到 `releases.json` 时会剥离 `baseVersion`/`sha`/`fromSha` 等元数据，只保留固定字段。

### 版本边界

- **历史版本（`0.1.11`–`0.1.17`）**：由仓库中修改 `VERSION` 的提交划分。`0.1.11` 区间为仓库最初提交到 `0.1.11` 对应的 `VERSION` 提交；其后每个版本为上一版本 `VERSION` 提交之后到本版本 `VERSION` 提交（即 `上一VERSION提交..本版本VERSION提交`）。只改写 `VERSION` 但值未变化的提交不产生新边界。日期取对应 `VERSION` 提交的作者日期（`YYYY-MM-DD`，固定折算为东八区，不依赖本机时区）。一旦存在发布记录（`release-history.json`），历史 `VERSION` 边界只保留首个发布记录源码提交（`sha`）可达的锚点（即截至首个发布 `sha` 已存在的 `VERSION` 提交），之后的基础版本一律由发布记录定义，避免后续手工改 `VERSION` 被误当成历史版本；早于首个发布 `sha` 但位于最新历史锚点之前的锚点不会被丢弃。
- **新版本**：边界由发布记录提供。基础版本号直接取本次实际发布版本 `vX.Y.Z-YYYYMMDD-xxxx` 中的 `X.Y.Z`，不自行推算、不补齐跳过的中间版本号（例如上次 `0.1.17`、本次 `0.1.22`，则不产生 `0.1.18`–`0.1.21` 的空条目）。
- **同一基础版本多次发布（每日构建）**：合并为同一个条目，不单独成条。条目日期取该基础版本最早（首次）发布日期；条目内容为各次发布区间条目的并集并按文本去重；发布记录中每次发布的区间为 `上次发布 sha..本次源码 sha`，所以合并后的条目覆盖该基础版本下已发布的全部提交。若同一基础版本与历史 `VERSION` 条目重合（例如新发布仍为基础版本 `0.1.17`），也会合并进历史条目并保留较早日期。
- **区间与历史 `VERSION` 锚点重叠**：若上次发布 `sha` 早于本次源码可达的最新已收录历史 `VERSION` 锚点（例如上次发布记录停在 `0.1.17` `VERSION` 提交之前），本次条目的计算区间起点会从该锚点开始（`锚点提交..本次源码`），因为该锚点之前的提交已由历史条目覆盖；这样首次发布的 `0.1.17` 条目不会与新版本重复，后续发布会继续保留该历史条目且不丢条目。发布记录中的 `fromSha` 仍保存原始上次发布 `sha`。
- **回退**：发布时若没有可用的 `last-release.json`（无记录、版本/`sha` 无效、`sha` 不在本地历史或不是本次源码祖先），版本号沿用原回退规则不提升；生成版本说明时区间起点依次回退为：发布历史中最近一条记录的 `sha` → 该基础版本对应的历史 `VERSION` 提交；都没有时本次条目不新增提交条目（`items: []`），仍记录本次发布供后续发布使用。`--publish` 显式传入的 `--last-sha` 无效时会直接报错而不是静默跳过。

### 条目内容筛选

- 只统计区间内**非 merge 提交**；merge 提交（即使标题为 `feat:`）忽略。
- 只接受约定式 `feat`（新功能）与 `fix`（修复）标题：`feat:`、`feat(scope):`、`feat!:`、`feat(scope)!:` 及其 `fix` 形式，类型大小写不敏感；去掉类型、scope 与 `!` 前缀（例如 `feat(frontend): 文本` → `文本`），`items[].type` 归一化为小写 `feat`/`fix`。破坏性 `!` 只保留在标题文本语义中，类型仍为 `feat`/`fix`。
- 排除内部运维 scope：`deploy`、`release`、`ops`、`ci`、`infra`（支持 `feat(deploy)`、`fix(deploy)!`、多 scope 如 `feat(deploy,ci)` 等写法，定义集中在 `scripts/generate-releases.mjs` 的 `EXCLUDED_SCOPES`）。
- `chore(release)` 发布提交、`chore: sync VERSION …` 版本同步提交因类型不是 `feat`/`fix` 自动忽略；`docs`、`style`、`test`、`refactor`、`chore`、`build` 等其他类型以及非约定式标题（如 `Improve readability…`、`管理员账号…`）同样忽略。
- 同一基础版本条目内文本相同的条目去重（按 `text` 去重，保留区间内最早出现的一条）；条目顺序为区间内从旧到新，合并同基础版本时新条目追加在后。
- 某版本区间筛选后没有条目时仍保留 `version` 与 `date`，`items: []`（如 `0.1.11`、`0.1.13`）。

### 发布时自动更新与持久化

`scripts/deploy.sh` 在按既有规则算出本次 `v<基础版本>-<日期>-<短 SHA>` 后，在本地（不是远端）执行生成：

1. 通过一次 SSH 读取远端 `staging-dev/release-history.json` 与 `staging-dev/last-release.json`（`--dry-run` 不连接远端，可用 `RACEPRO_RELEASE_HISTORY_JSON`、`RACEPRO_LAST_RELEASE_JSON` 单独或同时传入内容预览）。`RACEPRO_LAST_RELEASE_JSON` 只覆盖上次发布记录，不会跳过远端 `release-history.json` 的读取：非 `--dry-run` 且未显式提供 `RACEPRO_RELEASE_HISTORY_JSON` 时仍会通过 SSH 读取远端历史（读取失败即中止）。远端命令仅在 SSH 连接成功后输出 `RACEPRO_META_BEGIN`、内容分隔行 `RACEPRO_META_SEPARATOR` 与结束标记 `RACEPRO_META_END`：如果 SSH 返回非零/超时/连接失败，或响应缺少开始标记、缺少结束标记（被截断）或缺少分隔行，`deploy.sh` 会立即报错并以非零状态退出，**不会**把读取失败当作“无历史”，也不会执行上传源码或任何远端正向写操作；只有连接成功、标记完整且文件确实不存在时才按无历史处理（首次发布）。
2. 以 `node scripts/generate-releases.mjs --publish --repo <本地仓库> --version <发布版本> --source-sha <源码 SHA> [--last-sha <上次发布 SHA>] --history <远端历史> --out <releases.json> --history-out <新历史>` 生成：
   - 本次 `releases.json`：历史补录条目 + 已记录发布条目 + 本次发布条目（同基础版本自动合并、去重）；
   - 更新后的 `release-history.json`：保留全部旧记录并追加本次记录（同版本号重复发布幂等，不覆盖已记录条目）。
3. 生成结果编码后嵌入远端部署脚本的头部变量：远端源码是 `git archive` 产物、没有 `.git`，不需要在远端执行 git 或生成逻辑。远端在 `stage.mjs` 构建前把生成的 `releases.json` 写入待构建源码的 `frontend/src/data/releases.json`，随 Vite 构建打包进前端产物（静态资源内嵌，不依赖运行环境文件或白名单改动）；`/status.json` 的字段与验收规则保持不变。
4. 验收检查全部通过后，远端先把更新后的历史原子写入 `<部署根目录>/staging-dev/release-history.json`，再写 `last-release.json`。发布失败或验收失败时不会更新这两个文件，下一次发布会按旧记录重新生成。
5. 部署仍**不产生提交、不推送、不修改本地或 `origin/main` 的 `VERSION`/`releases.json`**；持久化只发生在远端 `staging-dev/release-history.json`。因此从一个全新 clone 发版时，只要 `last-release.json` 的 `sha` 及其历史在本地仓库可得，就能通过 SSH 读回全部历史，旧版本条目不丢；不依赖运维手工操作，也不需要额外的 git 凭据。
6. 失败策略：生成器存在但执行失败（历史文件损坏、git 历史不可用、参数/版本/`sha` 不匹配等）时，`deploy.sh` 在**上传源码与任何远端写操作之前**以非零状态退出并打印原因（不会静默产出坏数据，也不会改动远端历史）；SSH 读取远端元数据失败或响应缺少标记同样在**任何远端写操作之前**中止部署（分别报 `Failed to read remote release metadata …`、`Malformed remote release metadata response …`、`Truncated remote release metadata response …`），不会用空历史覆盖远端 `release-history.json`；若本地仓库缺少 `scripts/generate-releases.mjs`（例如只复制了 `deploy.sh` 的最小化测试仓库），部署会继续，但发布日志记录 `Release notes: skipped: …` 并沿用源码包内已提交的 `releases.json`。
7. 前置条件：本地执行部署的机器需要 Node.js（生成脚本无第三方依赖，任意现代 Node 均可用）以及包含上次发布提交的 git 历史；远端需要可读写 `staging-dev/release-history.json` 的 SSH 权限（与现有部署相同）。

### 本地只读预览与校验

```sh
# 预览仅由 git 历史补录生成的 releases.json（不发请求、不改文件）
node scripts/generate-releases.mjs --print

# 校验已提交的 frontend/src/data/releases.json 是否与当前 git 历史补录一致
node scripts/generate-releases.mjs --check
# 预期：OK: .../frontend/src/data/releases.json matches generated release notes (<N> releases)，退出码 0；不一致时退出码 1（N 随仓库 VERSION 锚点数量变化，不写死）

# 重新生成已提交的历史补录快照（新增历史 VERSION 区间后才需要）
node scripts/generate-releases.mjs --write

# 带远端历史文件预览/校验（把 release-history.json 从远端拷到本地后）
node scripts/generate-releases.mjs --print --history /path/to/release-history.json
node scripts/generate-releases.mjs --check --out /path/to/releases.json --history /path/to/release-history.json

# 发布试运行：结合上次发布记录预览版本号与本次版本说明摘要，不访问远端
RACEPRO_LAST_RELEASE_JSON="$(cat /path/to/last-release.json)" scripts/deploy.sh --dry-run
# 仅凭发布历史预览版本说明合并结果（无需同时设置 RACEPRO_LAST_RELEASE_JSON）
RACEPRO_RELEASE_HISTORY_JSON="$(cat /path/to/release-history.json)" scripts/deploy.sh --dry-run
# 远端脚本头部 RELEASE_NOTES_NOTE='dry-run preview: base=… date=… newItems=… entryItems=… releases=… records=… record=…'
```

其他参数见 `node scripts/generate-releases.mjs --help`：`--repo`、`--out`、`--history`、`--history-out`、`--version`、`--source-sha`、`--last-sha`。`--print`/`--check`/`--write` 默认读取脚本所在仓库；`--publish` 必须显式给出 `--out`，避免误改仓库内文件。

### 已知边界

- 新版本条目只覆盖上次发布 `sha` 到本次源码之间的提交；更早的历史区间由仓库中修改 `VERSION` 的提交补录。上线本机制前、上次发布 `sha` 与当时最新历史锚点之间的提交不会追溯补进历史条目。
- 仓库内提交的 `releases.json` 只包含历史补录；后续新发布条目随时间存在于远端 `release-history.json` 并在构建时注入，本地开发默认看到的是历史快照。
- 文本去重按 `text` 字符串精确匹配（区分大小写与措辞），并非语义去重。

版本号、构建产物与发布流程的回归测试见 `scripts/deploy.test.mjs`、`scripts/deploy-env.test.mjs`、`scripts/acceptance.test.mjs` 与 `backend/server.test.mjs`；版本说明生成与发布集成的回归测试见 `scripts/generate-releases.test.mjs` 与 `scripts/deploy-releases.test.mjs`。

