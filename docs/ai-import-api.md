# AI 抓取赛事导入 API

专用导入接口只接受管理员生成的 `Authorization: Bearer <API key>`。管理员 session cookie 不能替代 API key；其他后台接口继续使用原有管理员 session。同一把 `scope = ai-import` 密钥既用于 `POST /api/v1/admin/races/ai-import`，也用于赛事详情「用 AI 重新抓取」的执行器回调（拉取待处理刷新请求、回填候选或失败原因，见下文「赛事刷新请求回调」）。

## 密钥管理

在管理平台登录后打开“AI 导入密钥”。每把密钥都有自己的标签（例如 `racepro-bot` 或某台抓取机名称），用于 `POST /api/v1/admin/races/ai-import` 及赛事刷新请求的执行器回调（`GET /api/v1/admin/races/refresh-requests`、`POST /api/v1/admin/races/:id/refresh-requests/:requestId/result`）；不能当作管理员 session 调用其他后台接口。密钥为 256 位随机值（64 位小写十六进制），数据库只保存 SHA-256 摘要，明文只在创建响应和管理页生成时显示一次。复制到调用方的密钥管理设施；页面关闭或刷新后不能再次读取。每把密钥可单独吊销，吊销后立即失效，不影响其他密钥；服务会记录每次鉴权成功的 `last_used_at`，便于识别从未使用或异常使用的密钥。

管理 API 全部要求有效管理员 session：

- `GET /api/v1/admin/ai-import-keys`：返回密钥数组，字段为 `id`、`label`、`scope`、`created_at`、`last_used_at`、`revoked_at`，不返回摘要或明文。
- `POST /api/v1/admin/ai-import-keys`：请求体 `{ "label": "racepro-bot" }`。标签必填，去除首尾空白后长度为 1 至 64 个字符，不能包含控制字符/换行；有效密钥中标签不能重名（同名标签在吊销后可重新创建）。成功返回 `201` 和 `{ id, label, scope, created_at, key }`，其中 `key` 明文只在此响应出现一次。不会影响其他密钥。
- `DELETE /api/v1/admin/ai-import-keys/:id`：只软吊销这一把（写入 `revoked_at`）。不存在的 id 返回 `404`；对已吊销的同一 id 再次调用是幂等的，返回 `200` 且不改变原吊销时间。

旧版单密钥端点 `GET|POST|DELETE /api/v1/admin/ai-import-key` 的兼容行为：`GET` 仍返回 `{ "configured": <是否存在任意有效密钥> }`；`POST`（旧的全量轮换）和 `DELETE`（旧的全局撤销）已停用并返回 `410`，请改用上面的多密钥 API。旧管理页如仍调用旧接口，需要更新；当前管理平台页面已改用新接口。数据库中已有的全局密钥由 `backend/editor-details.sql` 幂等迁移为 `label = 'legacy'`、`scope = 'ai-import'`、`created_by = 'legacy'` 的记录，继续可用，不破坏线上现有调用方；确认新调用方切换后可单独吊销它。新表结构（`public.ai_import_keys_v2`）包含 `id`、`key_hash`（唯一索引）、`label`、`scope`（仅允许 `ai-import`）、`created_at`、`created_by`、`last_used_at`、`revoked_at`；legacy `public.ai_import_keys` 仅保留为单键镜像表（由 `backend/editor-details.sql` 的触发器同步当前有效全局密钥，供旧版本只读兼容），新密钥的创建、鉴权与吊销均以 `public.ai_import_keys_v2` 为准。

### 本地生成专属密钥（运维/联调）

本地服务可用现有数据库连接配置（环境变量 `RACEPRO_DB_*` 或 `backend/.env.local`，与后端一致）直接创建一把带标签的密钥，无需走管理员登录页面：

```sh
node backend/ai-import-key-cli.mjs --label racepro-bot-local --scope ai-import
```

脚本把明文密钥只打印到当前终端一次（不写文件或日志），`created_by` 记为 `local-cli`，并把摘要写入 `public.ai_import_keys_v2`。请先确保已执行 `backend/editor-details.sql`（创建 `ai_import_keys_v2` 及相关函数；脚本提示 `ai_import_keys_v2 表结构未升级` 时同样需先补执行该脚本）。数据库连接配置缺失或不可用时会直接报错退出；同名有效标签已存在时也会报错，需换标签或先吊销旧密钥。

## 调用

```sh
curl --fail-with-body \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <API key>' \
  -d @race.json \
  https://<PUBLIC_HOST>/api/v1/admin/races/ai-import
```

从部署的公网入口调用时，`PUBLIC_HOST` 必须是管理平台配置的确切 Host；当前 `admin.mjs` 会校验 Host 和 Origin，并将 Authorization 原样转发到只监听 loopback 的应用服务。自动化客户端需发送与 `PUBLIC_HOST` 匹配的 `Origin`，例如 `https://<PUBLIC_HOST>`。不要把密钥放在 URL、命令历史、源码或日志中；通过环境变量/secret manager 注入，并确保调用方不输出请求头。

`POST /api/v1/admin/races/ai-import` 请求体与管理端新增赛事一致，最大 256 KiB。成功返回 `201`；缺少、无效、格式不符（必须为 64 位小写十六进制）或已吊销密钥返回 `401 {"error":"Invalid API key"}`，不区分具体原因。该路由不使用管理员 session 作为备用认证。调用方应使用专属标签密钥，不要把同一把密钥混用于多个 bot；需要排查时可在管理页或 `GET /api/v1/admin/ai-import-keys` 查看 `last_used_at`。不要记录 Authorization 头或密钥明文。

抓取方在请求前按[赛事说明整理规则](daily-race-import-task.md#赛事说明整理)处理赛事级 `description`。该字段接收最多 4000 字符的纯文本，段落换行在 JSON 中用 `\n\n` 表达。将说明对应的来源名与链接一并传入 `sourceName`、`sourceUrl`，以便记录来源证据。

将核实后的当届官方报名入口传入赛事级 `officialUrl`，使用完整 HTTP(S) URL。`sourceUrl` 记录用于核对的来源详情页。没有核实到公开报名网页时，省略 `officialUrl`，已有赛事的报名链接会保留。写入后可从公开赛事详情的 `form.officialUrl` 读取保存的报名链接。

越野组别可用 `distance` 记录官方标称距离，用 `actualDistance` 记录已核实的实际公里数，例如 `"41.8"`。没有公布实际距离时可省略 `actualDistance`。累计爬升和下降可一并写入 `elevation`，例如 `"+1946 / -1946"`，单位为米。

**组别说明与积分落位（禁止重复）**：`groups[].description` 只保留该组别真实的参赛资格/要求（资格、装备、赛道要求、年龄/成绩门槛、关门规则等），不得重复已经独立展示的比赛时间、实际距离、累计爬升、报名费与 ITRA/UTMB 积分等结构化数据；例如「42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分」应拆为 `actualDistance="41.7"`、`elevation="+2413"`、`startTime`、`cutoff` 与 `itraPoints="2"`，并把 `groups[].description` 留空或仅写真实要求。ITRA/UTMB 积分必须落到 `groups[].itraPoints`/`groups[].utmbPoints`（存于 `editor_options`），不要在 `requirements.itra` 或说明文字里保留积分；详情页只从积分字段渲染 `ITRA N 分` 标签。多个组别积分不同时逐组填写，核验前不得凭组别名推断或补全缺失的 `cutoff`。

**组别费用落位**：核实到的报名费应直接写入 `groups[].fee`（以及同组的 `cutoff`/`startTime`/`elevation`）。赛事级 `fee` 在有组别费用时由各组费用最低值派生；仅当组别费用为空、且顶层 `fee` 或 `description` 给出无歧义的统一金额时（单一组别，或明确「统一/均为」且只有一个金额），服务端才会回填空白的 `groups[].fee`。「X元起」、多个不同金额或已有不同的组别费用都不会被盲目复制；多组别不同费用必须逐组填写。

**组别时间/爬升落位**：发枪/起跑时间写 `groups[].startTime`（`HH:MM` 或完整日期时间）；关门时长写纯数字 `groups[].cutoff`（服务端自动补「 小时」），例如 `6` → `6 小时`；「15:00关门」仅在同时给出唯一发枪时间且差值 ≤ 24 小时时换算为时长，否则不猜测。累计爬升写 `groups[].elevation`（如 `"+1233"`）。服务端仅对**全部组别均为空**的 `startTime`/`cutoff`/`elevation`/`itraPoints`/`utmbPoints` 做保守回填：说明中必须只有一个明确的对应值，且无「分波次/分批起跑/多个发车/不同时间/另行通知」等不确定措辞；已有组别值绝不覆盖。积分支持 `ITRA拟N分` / `ITRA N分` / `ITRA积分N分` / `UTMB积分N分`（「拟」为暂定分，仍取数字），出现区间、多个不同值或待定时跳过；混合组别按各组自己的说明或历史 `requirements.itra` 逐组回填，绝不把某组的积分复制到其它组别。

## 赛事刷新请求回调（AI 导入 key）

管理员在赛事详情页点击「用 AI 重新抓取」后，管理端会创建一条 `public.race_refresh_requests` 记录（同一赛事同时最多一条 `pending` / `ready` 请求）。仓库外的抓取执行器使用与 `ai-import` 相同的 `scope = ai-import` 密钥（`Authorization: Bearer <API key>`）轮询并回填候选；管理员 session 不作为这两个接口的备用认证，无有效 key 一律返回 `401 {"error":"Invalid API key"}`。经公网入口调用时与其他写接口一样需发送与 `PUBLIC_HOST` 匹配的 `Origin`（如 `https://<PUBLIC_HOST>`），网关会原样转发 `Authorization`。

### 拉取待处理请求

```sh
curl --fail-with-body \
  -H 'Authorization: Bearer <API key>' \
  'https://<PUBLIC_HOST>/api/v1/admin/races/refresh-requests?status=pending'
```

- `GET /api/v1/admin/races/refresh-requests?status=pending`：`status` 默认 `pending`，仅允许 `pending` / `ready` / `applied` / `dismissed` / `failed`（其余返回 `422`）。
- 返回 `200 { "requests": [ { "requestId", "raceId", "status", "createdAt", "requestedBy", "race" } ] }`，按 `created_at` 升序；无匹配请求时返回 `{ "requests": [] }`。
- `race` 是该赛事的管理端记录（与 `GET /api/v1/admin/races/:id` 同结构，含 `id`、`name`、`date`、`location`、`type`、`status`、`deadline`、`officialUrl`、`sourceUrl`、`description`、`groups`、`form`、`version` 等），供执行器检索与整理候选。`requestId` 为 uuid 字符串，回调路径中的 `:id` 使用 `raceId`（旧 UUID 赛事 id 会自动解析到新短码）。

### 回填候选或失败原因

```sh
curl --fail-with-body \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <API key>' \
  -H 'Origin: https://<PUBLIC_HOST>' \
  -d @candidate.json \
  'https://<PUBLIC_HOST>/api/v1/admin/races/<raceId>/refresh-requests/<requestId>/result'
```

`POST /api/v1/admin/races/:id/refresh-requests/:requestId/result` 只接受 `pending` / `ready` 状态的请求；请求不存在或 `race_id` 不匹配返回 `404`，已 `applied` / `dismissed` / `failed` 的请求返回 `409 {"error":"..."}` 且不改动数据。请求体二选一：

- **成功候选** `{ "payload": { ... }, "sourceName": "...", "sourceUrl": "..." }`：
  - `payload` 与管理端新增赛事 / `ai-import` 的原始表单字段一致（`name`、`type`、`date`、`location`、`deadline`、`officialUrl`、`sourceUrl`、`description`、`groups[]` 等；组别字段同样支持 `distance`、`actualDistance`、`elevation`、`cutoff`、`startTime`、`fee`、`capacity`、`qualifying`、`experience`、`itraPoints`、`utmbPoints`、`extraPoints` 等）。
  - 服务端以 `validate({ ...payload, aiFetched: true, sourceType: 'AI 抓取' })` 归一化（例如 `cutoff: "6"` → `"6 小时"`），再以 `manual(form, false)` 存为请求的 `payload`（与管理端赛事 `payload` 同结构，含 `form`，前端差异表读取 `payload.form`）；校验失败返回 `422`，请求保持 `pending` 可重试。
  - `sourceName` 去除首尾空白后截断至 120 字符，缺省为 `AI 抓取`；`sourceUrl` 须为有效 HTTP(S) 链接，省略时取 `form.sourceUrl`。
  - 成功后请求置 `status = 'ready'`、`error = ''`，返回 `200 { "requestId", "status": "ready", "sourceName", "sourceUrl" }`；**只回填候选，不写 `races` / `race_editor` 等赛事表**，需管理员在页面确认后由管理端 `apply` 才覆盖赛事。
- **失败** `{ "error": "<非空字符串>" }`：`error` 去除首尾空白后截断至 2000 字符，请求置 `status = 'failed'`、`error` 为该文本、`payload = NULL`，返回 `200 { "requestId", "status": "failed" }`；同样不写赛事表。空白或非字符串 `error` 返回 `422`；失败后的请求不可再回填（再次调用返回 `409`），管理员重试会创建新请求。

执行器整理候选时沿用上文「调用」与「冲突合并规则」中的字段落位约定（组别费用/时间/爬升/积分写在各组字段，说明不重复结构化数据）；候选本身不可在页面编辑，管理员只能整体确认覆盖或取消。

## 冲突合并规则

同一场比赛再次导入时，接口按赛事身份（名称 + 日期 + 地点，见 `backend/ai-import.mjs` 的 `raceIdentityKey`）**合并到已有赛事**，而不是新增一条记录。字段冲突按以下优先级处理：

**人工数据 > 多来源冲突（需人工审核） > 同源取最新**

### 1. 多个来源的数据冲突 → 标记“需人工审核”

- **判定**：同一字段存在来自不同 `sourceName` 的观测值且值不一致；或抓取值与已人工确认的值不一致。
- **处理**：合并后的赛事 `review_status = needs_review`，该字段的最新观测值 `accepted = false`。
- **原因留痕**：每次导入把字段、来源名、来源链接、观测值和导入时间写入 `race_import_evidence`。管理端“来源 ⓘ”面板按“字段 · 来源：值（已采用/待审核）”逐条展示，即为冲突原因。当前没有单独的 `reason` 文本字段，原因由证据记录表达。

### 2. 今天与昨天的数据冲突 → 以最新导入为准

- **判定**：同一 `sourceName` 对同一字段重复观测，且该字段当前采用的观测值也来自同一来源。
- **处理**：以**最近一次导入时间**（`race_import_evidence.observed_at`，数据库时间，不是赛事官宣或页面发布时间）为准，新值覆盖旧值，证据记为 `accepted = true`，`review_status = auto_fetched`。
- **边界**：若新数据来自**不同** `sourceName`，不适用本规则，回到规则 1 标记“需人工审核”，不能静默覆盖。

### 3. 人工维护数据与自动抓取数据冲突 → 以人工数据为准

- **判定**：字段被标记为 `protected`，来源包括人工录入、管理端人工编辑，以及管理员在证据中“采用此值”后的字段。
- **处理**：保留人工值，抓取值只作为证据记录；若抓取值与人工值不同，标记 `needs_review`。人工字段在后续导入中不会被自动覆盖。

### 4. `groups` 按数组全量覆盖

- **判定与处理**：每次导入传入的 `groups` 是完整组别列表。服务端按组名匹配已有组并保留旧组上本次未提交的字段后，用本次 `groups` 整体替换现有组别；本次列表中省略的组会被删除。若被删除的组仍被报名窗口、状态历史或订阅记录引用，整次导入回滚并返回 `409`。
- **调用方注意**：每次导入必须发送完整的组别列表（未变化的组也要一并提交），不能只传新增或变更的组。

### 写入与审核闭环

无论是否冲突，合并后的赛事内容都会在同一事务内写入；冲突只影响证据的 `accepted` 状态和审核状态，不会回滚整次导入（保护字段除外，它保留人工值）。无冲突时 `review_status = auto_fetched`，有冲突时为 `needs_review`。

管理员通过 `GET /api/v1/admin/races/:id/import-evidence` 查看全部观测值，`POST /api/v1/admin/races/:id/import-evidence` 传 `{ field, source, value }` 选定值；选定后该值变为 `accepted = true` 且 `protected = true`，`review_status` 置为 `reviewed`，此后规则 3 生效。

### 调用方注意

- `sourceName` 必须显式传入且各来源互不相同；缺省值统一为 `AI 抓取`，缺省情况下不同站点的数据会被当成同一来源，规则 1 不会触发，只能按规则 2 覆盖。
- 赛事身份要求名称、日期、地点齐全；任写法不同（改名、日期调整、地点写法差异）会被视为新赛事，不会合并。
- 同身份存在多条候选赛事时返回 `409`，需先人工厘清。

## 独立内网监听（默认关闭）

现有服务器内网网关及域名路径保持不变。免 key 只对实际 socket peer 位于精确 LAN allowlist、Host 精确为配置的 `SERVER_BIND_IP:WEB_PORT` 且 method/path 恰为目标 POST 的请求分流到容器 loopback 私有上游；Host 只是缩窄入口的附加条件，单独伪造 Host 不能授权。session cookie 不替代域名路径上的 Bearer key，`Origin`、`X-Forwarded-*` 和 Cookie 不用于 peer 判断，其他所有请求继续走原有鉴权网关。分流默认关闭；打开时必须提供非空、精确 IP allowlist。

仓库没有 Caddyfile 或可查询的服务器网络配置。Compose 现有入口 `SERVER_BIND_IP:WEB_PORT -> admin.mjs:8080` 保持不变，所以首页、后台和其他 API 仍由原网关处理。网关只在启用后检查实际 TCP peer 地址；peer 在 `RACEPRO_AI_IMPORT_LAN_CLIENTS` 精确名单内、Host 等于配置的 `SERVER_BIND_IP:WEB_PORT` 且 method/path 恰为目标 POST 时，才把请求转到容器 loopback `127.0.0.1:8788` 的私有 handler。这个上游不发布到宿主端口。所有其他请求继续转到原应用 loopback `127.0.0.1:8787`，其域名路径仍要求 Bearer key。若现有 Caddy 已回源到该服务器地址，无需改 upstream；仍须从只读 Caddy 配置核对其实际源 IP，并确保不在 LAN allowlist。

Caddy 若回源到原服务器地址，仍经过同一个网关，但 Caddy 的实际 TCP peer 必须不在 LAN allowlist；不要把 Caddy、Docker 网桥/共享 NAT 网关、`127.0.0.1` 或代理地址放入名单。Host/Origin 仅用于原有请求校验，不参与 LAN 信任判断。只有确认客户端经 LAN 直连、Docker 未把其来源改写成共享代理地址、服务器防火墙限制相关源并阻断 WAN 入站后，才可以显式设置：

```dotenv
RACEPRO_AI_IMPORT_PRIVATE_ENABLED=true
SERVER_BIND_IP=<服务器内网IP>
WEB_PORT=8787
AI_IMPORT_PRIVATE_PORT=8788
RACEPRO_AI_IMPORT_LAN_CLIENTS=<admin.mjs TCP socket 实际看到的调用机源IP，可逗号分隔>
```

`RACEPRO_AI_IMPORT_LAN_CLIENTS` 只能填通过抓包或受控连接确认的直接调用机 IP，不能填 `X-Forwarded-For`。若 Docker/服务器把 LAN 和 Caddy 请求都转换成相同网关 peer，就无法安全区分，不能把网关加入 allowlist；应改变网络路径以保留真实来源，或保持免 key 功能关闭。不要修改 Caddy 的公网回源到私有 `127.0.0.1:8788`；它仅供容器内原代理使用。

启用前还要确认宿主机绑定 IP 确属专用内网接口、调用机器经该接口直接连接、Caddy 实际 peer 不在 LAN allowlist、loopback 私有端口未发布到宿主网络、来源地址在容器中保持可区分，并执行本页接口测试。不要以公网代理转发头、Host、Origin 或代理连接本身判断客户端是否在内网。

### 不写入赛事数据的验收

先在服务器防火墙和 Docker 路径上核实 TCP peer 地址，再仅在临时/已批准配置下启用 allowlist。以下请求体故意无效：私有入口应返回 `422`（已到达字段校验），不会插入数据；公网域名和 allowlist 外来源应返回 `401`，说明仍走 key 鉴权。

```sh
curl -i -X POST http://<SERVER_BIND_IP>:8787/api/v1/admin/races/ai-import \
  -H 'Origin: http://<SERVER_BIND_IP>:8787' \
  -H 'Content-Type: application/json' -d '{"name":""}'

curl -i -X POST https://<PUBLIC_HOST>/api/v1/admin/races/ai-import \
  -H 'Origin: https://<PUBLIC_HOST>' \
  -H 'Content-Type: application/json' -d '{"name":""}' \
  -H 'X-Forwarded-For: <某个 allowlisted LAN IP>'
```

还需确认 `GET /`、`GET /api/v1/races` 及管理页面仍经 `8787` 正常提供，非目标写接口仍要求原管理员 session；不要用有效赛事请求做生产验收。仓库不包含服务器上的 Caddy 配置，实际 Caddy upstream 和防火墙规则必须只读核对后再启用。

要应用数据库结构，按顺序执行 `backend/editor-details.sql` → `backend/editor-review-recommendation.sql` → `backend/editor-review-auto-import.sql` → `backend/editor-ai-import.sql`：`editor-details.sql` 创建或幂等升级 `public.ai_import_keys_v2` 多密钥表（含旧单密钥记录的 `legacy` 迁移，并保留 `public.ai_import_keys` 作为单键镜像）；`editor-review-recommendation.sql` 增加审核状态和推荐星级；`editor-review-auto-import.sql` 维护同来源导入的审核状态触发器；`editor-ai-import.sql` 扩展审核状态约束并创建 `public.race_import_identities` 与 `public.race_import_evidence`（AI 导入依赖）。

旧调用脚本必须迁移为 Bearer key，session cookie 不再适用于此端点。其他管理 API 和浏览器管理平台保持原 session 鉴权。
