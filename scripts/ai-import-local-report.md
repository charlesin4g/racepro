# RacePro AI 导入本地联调结论与卡点清单

- 联调日期：2026-12-21
- 代码基线：`charlesin4g/guillemot` @ `c72dbac`（未修改仓库业务代码）
- 本地环境：macOS，Node `v26.15.0`，PostgreSQL `14.17`（临时独立集群，库 `racepro_local`，端口 `55432`）
- 生产约束：未访问生产写接口、未改生产数据库、未在生产生成/轮换密钥；所有验证均在本地临时库与本地进程完成。
- 本地端口说明：本机已有另一进程占用 `127.0.0.1:8787`（`start-services.mjs` 拉起，PID 34720），未终止该进程。因此后端实际用 `PORT=28787` 启动；`admin.mjs` 固定后端 `8787`、代理 `8080`，本地改用同一 `backend/admin-proxy.mjs` 的 `createAdminProxy` 起在 `127.0.0.1:28080`，`publicPort=28787`。由于 `admin-proxy.mjs:34` 硬编码上游 `Origin: http://127.0.0.1:8787`，成功转发用例使用仅把该行端口改为 `publicPort` 的临时副本；6b 的“无 Origin 403 空体”和失败路径使用原始模块验证。生产 `admin.mjs` 会固定 `PORT=8787`，不存在该端口错位。

## 联调结论总览

| 项目 | 结论 | 关键证据 |
| --- | --- | --- |
| 1. 本地起服务与数据库初始化 | 卡点（迁移文档漏 `editor-ai-import.sql`；`ai_import_keys` 确实必需） | `README.md:180-183`、`docs/ai-import-api.md:101`、`backend/editor-details.sql:4-12`、`backend/editor-ai-import.sql:5-28`；缺表/缺列实际 500，补齐后 201 |
| 2. 生成密钥与管理员 session | 通过（但本地非测试库需手工种子管理员） | `backend/auth.mjs:39-42,61`、`backend/server.mjs:225-238`、`backend/isolated-store.mjs:300-312`；setup 403，种子后 login 200，key 明文仅 POST 响应出现一次 |
| 3. 最小合法 payload / deadline | 通过 | 缺 deadline 422 `请输入有效日期时间`；`YYYY-MM-DD` 落库 `2027-06-01 00:00+08:00`（UTC `2027-05-31T16:00:00Z`） |
| 4. 幂等 / 合并 / 冲突证据 | 通过（需注意证据会重复追加） | 同源二次导入同 ID、不新增、`auto_fetched`；换 sourceName 改 deadline 后 `needs_review`，evidence 有两条不同来源 |
| 5. groups 全量覆盖 | 通过（需注意会静默删除未关联旧组） | 2 组→1 组返回 201 且旧组删除；旧组被 `status_history` 引用时 409 并回滚 |
| 6. 鉴权边界 | 通过 | 仅 session cookie 调 ai-import 返回 401 `Invalid API key`；admin-proxy 无 Origin 非 GET 返回 403 空体 |
| 7. 公开回读 | 通过 | 公开 `GET /api/v1/races/<id>` 含 `form.officialUrl`、换行 `description`、`groups`；无 `reviewStatus`/`review_status`/`note` |
| 8. 请求限制 | 通过 | 262145 B → 413 `请求过大`；数组体 → 400 `JSON 格式错误`；fee number → 422 `字段格式错误或过长：fee` |
| 9. 代理 15 秒空闲超时 | 通过（本地大 payload 未触发；慢上游 15.02s 返回 502 空体） | 258506 B / 100 组 / 2127 条证据耗时 0.378549s；`backend/admin-proxy.mjs:45` |

## 卡点清单

### 阻塞

1. **升级文档漏掉 `backend/editor-ai-import.sql`，只执行 `editor-details.sql` 时 AI 导入 500**
   - 依据：`docs/ai-import-api.md:101` 只写“执行 `backend/editor-details.sql`，其中创建 `public.ai_import_keys`”；`README.md:176-183` 的四步升级清单也没有 `editor-ai-import.sql`。但 `race_import_identities`、`race_import_evidence` 和允许 `needs_review` 的约束在 `backend/editor-ai-import.sql:5-28`，全仓库没有任何文档引用该文件名。
   - 实际复现（临时库 `racepro_noai` 已执行 base + editor-up + editor-details + review-recommendation + review-auto-import，未执行 editor-ai-import）：
     - key 生成成功（长度 64）；
     - `POST /api/v1/admin/races/ai-import` 返回 `HTTP 500 {"error":"服务异常，请检查后端日志"}`，服务端日志 `42P01`（`race_import_identities` 不存在）；
     - 执行 `psql ... -f backend/editor-ai-import.sql` 后同一请求返回 `201`。
   - 注意顺序：必须先有 `editor-review-recommendation.sql` 的 `review_status` 列，再执行 `editor-ai-import.sql`（后者重建 `race_editor_review_status_check`，加入 `needs_review`）。

2. **`backend/editor-details.sql` / `ai_import_keys` 等结构必需，缺失时不是降级而是 500**
   - `backend/editor-details.sql:4-7` 补齐 `organizations`、`register_start_at`、`early_bird_fee`、`editor_options`；`:8-12` 创建单行 `ai_import_keys`（只存 SHA-256 `digest bytea`）。
   - 实测缺 `race_editor`：启动即退出 `PostgreSQL connection or schema check failed: 42P01`（`exit=1`），对应 `backend/server.mjs:20-23` 启动检查与 `README.md:89-90`“启动不建表”。
   - 实测只有 `editor-up.sql`：服务可启动，但 `GET /api/v1/races` 返回 500，日志 `42703`（缺 `race_editor`/`race_groups` 扩展列）。
   - 实测删除 `ai_import_keys` 后：`GET /api/v1/admin/ai-import-key` 与 `POST /api/v1/admin/ai-import-key` 均返回 500，日志 `42P01`（`backend/isolated-store.mjs:300-312` 未做缺表兜底）。执行 `editor-details.sql` 后恢复。
   - 基础表 `races/race_groups/users/registration_windows/status_history/subscriptions` 也不在 `editor-up.sql` 中；本地可参考 `backend/fixture.mjs:30-46` 的最小 DDL 初始化（生产库默认已有）。

3. **本地非测试库没有文档化的“创建首个管理员”通道**
   - 依据：`backend/store.mjs:12-18,24` 仅在 `RACEPRO_TEST_PGLITE=1` 或 `RACEPRO_TEST_SCHEMA` 时允许 `db.setup`；`backend/auth.mjs:61` 对非测试库的 `/api/v1/auth/setup` 返回 403“禁止在线创建账号。”；`backend/reset-admin.mjs:29-31` 只重置已存在且唯一的 admin，不能创建第一个管理员；`admin.mjs:5` 又拒绝 `RACEPRO_TEST_SCHEMA`。
   - 实际复现：非测试库 `POST /api/v1/auth/setup` → `403 {"error":"禁止在线创建账号。"}`；`POST /api/v1/auth/login` 无用户时 → 403“请联系本机管理员配置登录凭据。”。
   - 本地可行做法：用仓库自己的 `hash` + `encode` 手工插入唯一 admin（见下方最小步骤）；之后通过 `POST /api/v1/auth/login` 获取 session cookie 即可。

### 需注意

1. **`groups` 是全量覆盖，少传组别会直接删除旧组**
   - 依据：`backend/ai-import.mjs:22-29` 直接以传入 `groups` 映射替换；`backend/isolated-store.mjs:61-68` 只对 `registration_windows/status_history/subscriptions` 有引用的被删组抛 409，否则执行 `DELETE FROM race_groups ... NOT(code=ANY($2))`。
   - 实测：导入 `50K` + `100K` 两组后再只传 `50K`，返回 `201`、`auto_fetched`、只剩 `group-1:50K`，旧 `100K` 被删，不是 409。
   - 给其中一个旧组插入 `status_history` 后再只传 1 组：返回 `409 {"error":"组别已有报名窗口、历史或订阅，无法移除或更改编码。"}`，事务回滚，数据库仍保留 `group-1:A`、`group-2:B` 两组。调用方不能依赖每次全量重发时“旧组会保留”。

2. **代理 15 秒空闲超时是硬上限，慢请求会被截断为 502 空体**
   - 依据：`backend/admin-proxy.mjs:45` `upstream.setTimeout(15000, () => upstream.destroy())`，`:44` 错误时 `deny(502)`（空体）。
   - 本地实测大 payload 不触发：258506 字节、100 组、2127 条证据，经代理 `201`，`time_total=0.378549s`（详见第 9 项）。但用 16 秒才响应的慢上游复现，代理在 `15.018820s` 返回 `HTTP/1.1 502 Bad Gateway` 空体。若真实导入因远端数据库/锁等待超过 15 秒，调用方会看到 502 空体；后端事务可能已经提交，调用方重试前需按幂等语义处理。

3. **内网私有入口环境变量名称在文档与直接 Node 启动间不一致，且默认关闭**
   - `backend/server.mjs:412-423` 仅在 `RACEPRO_AI_IMPORT_PRIVATE_ENABLED=true` 时启用，并要求 `RACEPRO_AI_IMPORT_PRIVATE_PORT` 为合法端口；未设置或只设置 compose 风格的 `AI_IMPORT_PRIVATE_PORT` 会启动退出：`Error: Private AI import requires a valid local port`（实测 exit=1）。Compose 才把它映射为 `RACEPRO_AI_IMPORT_PRIVATE_PORT`（`compose.yaml:20-22`）。文档 `docs/ai-import-api.md:72-77` 的 dotenv 写法写的是 `AI_IMPORT_PRIVATE_PORT`，直接跑 `node admin.mjs`/`server.mjs` 时需注意前缀。
   - 默认关闭，不影响 Bearer key 主流程；启用时还需 `SERVER_BIND_IP`、`WEB_PORT`、`RACEPRO_AI_IMPORT_LAN_CLIENTS`（`admin.mjs:11-16`、`:18-26`），私网免 key 仅对精确 LAN peer + Host + 精确 POST 路径生效。

4. **重复导入会重复追加 evidence 行**
   - 依据：`backend/isolated-store.mjs:160-168` 每次导入对每个非空/空字段均 `INSERT INTO race_import_evidence`，无同源同值去重；`backend/ai-import.mjs:49-57` 的 `observedFields` 包含全部组别键。
   - 实测：同源 A 连续导入两次后 deadline 已有 2 条 A 证据；再用来源 B 改 deadline 后 deadline 共 3 条（A×2、B×1），`GET .../import-evidence` 可见重复项。大量导入后证据表和“来源 ⓘ”面板会膨胀/重复展示。

5. **本地启动/代理的固定端口与严格 Host/Origin 校验**
   - `backend/server.mjs:343-349` 只接受 Host `127.0.0.1:<PORT>` / `localhost:<PORT>`，且带 Origin 或非 GET 时要求 `Origin === http://<host>`；直接带 key 但不带 Origin 的 POST 实测返回 `403 {"error":"来源不匹配"}`（先于 key 校验）。
   - `backend/admin-proxy.mjs:18-21` 对 Host/Origin 不匹配直接 `403` 空体；`admin.mjs:4-10` 强制 `PUBLIC_HOST` 且禁止 `RACEPRO_TEST_SCHEMA`，`admin.mjs:22` 固定后端 `8787`、`:26` 监听 `8080`。自动化客户端经代理必须发送与 `PUBLIC_HOST` 完全一致的 `Origin`（`docs/ai-import-api.md:19`）。

6. **`sourceName` 只记录在证据中，赛事 `source` 字段固定为 `AI 抓取`**
   - `backend/server.mjs:243` 强制 `sourceType: 'AI 抓取'`，`backend/isolated-store.mjs:10-11` 的 `races.source_name` 取 `r.source`（即 `sourceType`）；`sourceName` 仅用于 `race_import_evidence.source_name`（`:164-167`）。按 `sourceName` 在赛事物料上筛选时需改为查证据接口，不能看赛事 `source`。

### 正常（已通过）

- 第 1～9 项核心功能均按文档预期工作，详细命令与输出见下文。
- 密钥只返回摘要、单次明文：`POST /api/v1/admin/ai-import-key` 返回 `{"key":"<64位hex>"}`，`GET` 只返回 `{"configured":true/false}`，数据库 `ai_import_keys.digest` 为 32 字节且等于 key 的 SHA-256，表内无明文（实测明文匹配行数 0）。
- deadline 仅日期时按北京时间当日 `00:00` 转换：`backend/isolated-store.mjs:11` `(deadline.length===10 ? deadline+'T00:00' : deadline)+'+08:00'`，实测 UTC `2027-05-31T16:00:00Z`、Asia/Shanghai `2027-06-01 00:00:00`。
- 冲突时最新观测值 `accepted=false` 但内容仍写入（符合 `docs/ai-import-api.md:35-54`），`review_status` 置 `needs_review`（`backend/isolated-store.mjs:122-130,169-170`）。
- 公开回读不返回审核状态/内部备注/版本/上下架（`backend/public-store.mjs:31-58,74-98`、`backend/server.mjs:188-203`）。

## 逐项验证记录（复现命令 + 实际输出）

### 1. 本地起服务与 schema 初始化

临时 PostgreSQL 集群（可复现）：

```sh
TMP_ROOT=<临时目录>
initdb -D "$TMP_ROOT/pgdata" -A trust -U torolleys --no-locale --encoding=UTF8
pg_ctl -D "$TMP_ROOT/pgdata" -o "-p 55432 -h 127.0.0.1 -k /tmp" -l "$TMP_ROOT/postgres.log" start
createdb -h 127.0.0.1 -p 55432 -U torolleys racepro_local
# 基础表参考 backend/fixture.mjs:30-46 的 races/race_groups/users/registration_windows/status_history/subscriptions DDL
psql -h 127.0.0.1 -p 55432 -U torolleys -d racepro_local -f base-schema.sql
for f in editor-up.sql editor-details.sql editor-review-recommendation.sql editor-review-auto-import.sql editor-ai-import.sql; do
  psql -h 127.0.0.1 -p 55432 -U torolleys -d racepro_local -f "backend/$f"
done
```

后端实际启动命令与输出：

```sh
cd backend
PORT=28787 RACEPRO_DB_HOST=127.0.0.1 RACEPRO_DB_PORT=55432 \
RACEPRO_DB_NAME=racepro_local RACEPRO_DB_USER=torolleys \
node server.mjs
# stdout:
# PostgreSQL source { db: 'racepro_local', schema: 'public', read_only: 'off', host: '127.0.0.1', port: 55432, ... }
# RacePro http://127.0.0.1:28787
```

- 环境变量结论：
  - 必需数据库：`RACEPRO_DB_HOST/PORT/NAME/USER`，`RACEPRO_DB_PASSWORD` 可选（无则依赖 pgpass/trust）；也可写在 `backend/.env.local`（`backend/postgres.mjs:4-27`，`.env.local` 已在 `.gitignore`）。
  - `PORT` 默认 `8787`（`backend/server.mjs:19`），只监听 `127.0.0.1`（`:408`）；静态页面可选 `RACEPRO_DIST_ROOT`（`:15-17`），AI 导入 API 不需要前端构建。
  - `admin.mjs` 必需 `PUBLIC_HOST` 且不得设置 `RACEPRO_TEST_SCHEMA`，否则 `throw Error('Expected production configuration')`（`admin.mjs:4-6`，实测无 env 运行报错退出）；内部固定后端 `8787`、代理监听 `0.0.0.0:8080`。
  - `RACEPRO_AI_IMPORT_PRIVATE_*` 默认关闭，不需要用于 Bearer key；启用细节见“需注意 3”。
- 缺迁移的实际输出：
  - 无 `race_editor`：启动 `PostgreSQL connection or schema check failed: 42P01`，`exit=1`。
  - 仅 `editor-up.sql`：启动成功，`GET /api/v1/races` 返回 500，日志 `42703`。
  - 全套迁移后：`GET /api/v1/races` 返回 `200 []`。
  - 无 `editor-ai-import.sql`：导入 500，日志 `42P01`；补执行后 201。
  - 无 `editor-details.sql` 的 `ai_import_keys`：key GET/POST 均 500，日志 `42P01`。

### 2. 管理员 session 与密钥生成

```sh
BASE=http://127.0.0.1:28787
# 非测试库在线 setup 不可用
curl -sS -i -X POST $BASE/api/v1/auth/setup -H "Origin: $BASE" \
  -H 'Content-Type: application/json' -d '{"username":"admin","password":"<local-password>"}'
# -> 403 {"error":"禁止在线创建账号。"}

# 本地种子管理员（使用仓库自己的 hash/encode，仅本地测试）
cd backend && node --input-type=module -e "
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { hash } from './auth.mjs'
import { encode } from './isolated-store.mjs'
const client = new pg.Client({host:'127.0.0.1',port:55432,database:'racepro_local',user:'torolleys'})
await client.connect()
const salt = randomBytes(16)
await client.query(\"INSERT INTO users(username,display_name,email,role,password_hash) VALUES('admin','admin','local-admin@example.invalid','admin',\$1)\", [encode(salt, await hash('<local-password>', salt))])
await client.end()
"

# 登录拿 session cookie
curl -sS -i -c cookies.txt -X POST $BASE/api/v1/auth/login -H "Origin: $BASE" \
  -H 'Content-Type: application/json' -d '{"username":"admin","password":"<local-password>"}'
# -> 200, Set-Cookie: racepro_session=...; Path=/api/v1; HttpOnly; SameSite=Strict; Max-Age=28800
# -> {"username":"admin","expires":...}
```

密钥接口：

```sh
# 无 session
curl -sS -i $BASE/api/v1/admin/ai-import-key
# -> 401 {"error":"登录已失效，请重新登录。"}
curl -sS -i -X POST $BASE/api/v1/admin/ai-import-key -H "Origin: $BASE" -H 'Content-Type: application/json' -d '{}'
# -> 401 {"error":"登录已失效，请重新登录。"}

# 有 session
curl -sS -b cookies.txt $BASE/api/v1/admin/ai-import-key
# -> {"configured":false}
curl -sS -b cookies.txt -X POST $BASE/api/v1/admin/ai-import-key -H "Origin: $BASE" -H 'Content-Type: application/json' -d '{}'
# -> {"key":"<64 hex，已脱敏>"}；长度=64
curl -sS -b cookies.txt $BASE/api/v1/admin/ai-import-key
# -> {"configured":true}

psql ... -Atc "SELECT id, length(digest), encode(digest,'hex')=encode(sha256(convert_to('<key>','UTF8')),'hex') FROM ai_import_keys"
# -> t|32|t
psql ... -Atc "SELECT count(*) FROM ai_import_keys WHERE position(convert_to('<key>','UTF8') in digest)>0"
# -> 0
```

结论：管理员 session 必须来自有效 `users` 行 + 登录（session 存进程内 Map，重启失效，`backend/auth.mjs:10,39-42,121-128`）；密钥明文只在 `POST /api/v1/admin/ai-import-key` 响应出现一次，`GET` 只返回是否已配置，库内仅 SHA-256 摘要（`backend/server.mjs:225-238`、`backend/isolated-store.mjs:300-310`）。

### 3. 最小合法 payload 与 deadline

payload（`minimal.json`）：

```json
{
  "name": "联调测试·青山越野",
  "location": "浙江·杭州",
  "type": "trail",
  "status": "open",
  "date": "2027-06-12",
  "deadline": "2027-06-01",
  "sourceName": "联调来源A",
  "sourceUrl": "https://example.org/a",
  "officialUrl": "https://example.org/signup",
  "description": "第一段：赛事概况。\n\n第二段：参赛须知。",
  "groups": [{"name": "50K", "distance": "50", "actualDistance": "48.5", "elevation": "+2000", "cutoff": "12", "fee": "399", "capacity": "500", "status": "open"}]
}
```

```sh
# 删除 deadline 后请求
curl -sS -i -X POST $BASE/api/v1/admin/races/ai-import \
  -H "Origin: $BASE" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  --data-binary @missing-deadline.json
# -> 422 Unprocessable Entity
# -> {"error":"请输入有效日期时间"}

# 带 YYYY-MM-DD deadline
curl -sS -i -X POST $BASE/api/v1/admin/races/ai-import \
  -H "Origin: $BASE" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  --data-binary @minimal.json
# -> 201 Created
# 响应顶层 keys:
# manual,demo,form,name,type,status,date,dateEnd,startTime,series,region,location,distance,
# distanceShort,elevation,scale,subtitle,description,deadline,deadlineText,source,sourceTime,
# tags,groups,id,hidden,version,updated,reviewStatus,created
# id=4a00c936-...；reviewStatus=auto_fetched；version=1；
# deadline=2027-06-01T00:00；form.deadline=2027-06-01T00:00；
# form.officialUrl=https://example.org/signup；
# form.groups[0]={code:'group-1',name:'50K',distance:'50',actualDistance:'48.5',fee:'399',capacity:'500',...}

psql ... -At -F ' | ' -c "SELECT to_char(deadline AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), to_char(deadline AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS'), deadline_text FROM races WHERE id='<id>'"
# -> 2027-05-31T16:00:00Z | 2027-06-01 00:00:00 | 2027-06-01
```

结论：最小合法 payload 需要 `name/location/type/status/date/deadline/groups`；缺 `deadline` 返回 422 `请输入有效日期时间`（`backend/server.mjs:52-55,73`）；只给日期按 `Asia/Shanghai` 当日 `00:00` 入库（`backend/isolated-store.mjs:11`），回读响应/公开接口中显示为 `YYYY-MM-DDT00:00`。

### 4. 幂等、同源更新与跨来源冲突

```sh
# 同一 payload、同 sourceName=联调来源A 再导入
curl -sS -o import2.json -w 'status=%{http_code}\n' -X POST $BASE/api/v1/admin/races/ai-import \
  -H "Origin: $BASE" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  --data-binary @minimal.json
# -> status=201
# id 相同、sameId=true、reviewStatus=auto_fetched、version=2、groups=['group-1:50K']
psql ... -Atc "SELECT (SELECT count(*) FROM races WHERE name='联调测试·青山越野'), (SELECT count(*) FROM race_groups ..., (SELECT review_status ...)"
# -> 1|1|auto_fetched|2（deadline 证据行 2）
```

```sh
# 换成 sourceName=联调来源B、sourceUrl=https://example.org/b、deadline=2027-05-25
curl -sS -o import3.json -w 'status=%{http_code}\n' -X POST $BASE/api/v1/admin/races/ai-import \
  -H "Origin: $BASE" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  --data-binary @sourceB.json
# -> status=201
# sameId=true、reviewStatus=needs_review、version=3、deadline=2027-05-25T00:00、form.sourceUrl=https://example.org/b

curl -sS -b cookies.txt "$BASE/api/v1/admin/races/<id>/import-evidence"
# deadline 证据（摘要）:
#   {field:"deadline", source:"联调来源B", url:"https://example.org/b", value:"2027-05-25", accepted:false, protected:false}
#   {field:"deadline", source:"联调来源A", url:"https://example.org/a", value:"2027-06-01", accepted:false, protected:false}
#   {field:"deadline", source:"联调来源A", url:"https://example.org/a", value:"2027-06-01", accepted:false, protected:false}
# sources=联调来源B,联调来源A；races WHERE name=... 仍为 1 条
```

依据：`backend/ai-import.mjs:6-12` 身份键为规范化名称+日期+地点；`backend/isolated-store.mjs:72-181` 按 `race_import_identities` 合并并写 `race_import_evidence`；`:169-170` 有冲突写 `needs_review`，否则 `auto_fetched`；`ai-import.mjs:59-66` 判定跨来源冲突。

### 5. groups 全量覆盖与 409

```sh
# 首次 2 组
curl -sS -X POST $BASE/api/v1/admin/races/ai-import ... --data-binary @groups2.json
# -> 201；DB race_groups: group-1:50K, group-2:100K

# 只传 1 组（同 sourceName=联调来源C）
curl -sS -X POST $BASE/api/v1/admin/races/ai-import ... --data-binary @groups1.json
# -> 201；reviewStatus=auto_fetched；version=2；groups=['group-1:50K']；category='50K'
# DB race_groups: group-1:50K（旧 100K 被删除，无 409）

# 409 场景：新赛事 A/B 两组，给 B 插入 status_history 后只传 A
psql ... -Atc "INSERT INTO status_history(group_id) SELECT id FROM race_groups WHERE race_id='<id409>' AND name='B'"
curl -sS -w '\nstatus=%{http_code}\n' -X POST $BASE/api/v1/admin/races/ai-import ... --data-binary @groups409_1.json
# -> {"error":"组别已有报名窗口、历史或订阅，无法移除或更改编码。"}
# -> status=409
# 回滚校验：DB 仍有 group-1:A、group-2:B（2 组），赛事名称未变
```

依据：`backend/ai-import.mjs:22-29`、`backend/isolated-store.mjs:61-68`。结论：旧组在无引用时被直接删除（不是 409）；有 `registration_windows/status_history/subscriptions` 引用才 409 且事务回滚。

### 6. 鉴权边界

```sh
# 6a. 只带 session cookie（带合法 Origin/Content-Type）调 ai-import
curl -sS -i -b cookies.txt -X POST $BASE/api/v1/admin/races/ai-import \
  -H "Origin: $BASE" -H 'Content-Type: application/json' --data-binary @minimal.json
# -> HTTP/1.1 401 Unauthorized
# -> {"error":"Invalid API key"}

# 6b. 经未修改 backend/admin-proxy.mjs（127.0.0.1:28080）发送不带 Origin 的非 GET
curl -sS -i -X POST http://127.0.0.1:28080/api/v1/admin/races/ai-import \
  -H 'Content-Type: application/json' --data-binary @minimal.json
# -> HTTP/1.1 403 Forbidden
# -> Transfer-Encoding: chunked（无 Content-Length/Content-Type）
# -> 响应体为空（blank line 后无内容）
```

依据：`backend/private-ai-import.mjs:5-10` 仅接受 `Bearer <64hex>`；`backend/admin-proxy.mjs:18-21` 无 Origin 的非 GET 直接 `deny(403)` 空体；`docs/ai-import-api.md:3,21` 明确 session 不可替代 key。

### 7. 公开回读

```sh
curl -sS "$BASE/api/v1/races/<id>" -o public.json
# 解析结果（摘要）:
# topKeys=[manual,demo,form,name,...,id,created]
# hasTopReviewStatus=false；hasFormReviewStatus=false
# rawContainsReviewStatus=false；rawContainsNote=false；formNote=false
# form.officialUrl="https://example.org/signup"
# form.description="第一段：赛事概况。\n\n第二段：参赛须知。"；descriptionHasTwoNewlines=true
# form.groups=[{code:"group-1",name:"50K",distance:"50",actualDistance:"48.5",status:"open"}]
# top-level groups=[{name:"50K",status:"报名中"}]
```

依据：`backend/public-store.mjs:31-40` 构造公开 `form`（含 `description`、`officialUrl`、`groups`、`sourceUrl` 等），`:74-75` 非 admin 查询不选 `e.note/e.hidden/e.version/e.review_status`，`:98` 过滤 hidden；`backend/server.mjs:188-203` 只对 admin 添加 `reviewStatus`，且 `record(row,false)` 不返回 `note`。结论：三项内容均可见，审核状态不可见。

### 8. 请求限制

```sh
# >256 KiB：262145 字节
curl -sS -i -X POST http://127.0.0.1:28080/api/v1/admin/races/ai-import \
  -H 'Origin: http://127.0.0.1:28080' -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' --data-binary @oversize.json
# -> HTTP/1.1 413 Payload Too Large
# -> {"error":"请求过大"}

# 数组请求体
curl -sS -i -X POST http://127.0.0.1:28080/api/v1/admin/races/ai-import \
  -H 'Origin: http://127.0.0.1:28080' -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '[{"name":"x"}]'
# -> HTTP/1.1 400 Bad Request
# -> {"error":"JSON 格式错误"}

# 顶层 fee 传 number
... --data-binary @fee-number.json
# -> HTTP/1.1 422 Unprocessable Entity
# -> {"error":"字段格式错误或过长：fee"}

# 组别 groups[0].fee 传 number
... --data-binary @group-fee-number.json
# -> HTTP/1.1 422 Unprocessable Entity
# -> {"error":"字段格式错误或过长：fee"}

# 被拒 payload 未落库
psql ... -Atc "SELECT count(*) FROM races WHERE name IN ('联调测试·fee数字','联调测试·fee数字组')"
# -> 0
```

依据：`backend/server.mjs:205-220`（Content-Type 必须 JSON、累计 `size > 262144` 抛 413、JSON 必须为非数组对象否则 400）；`:39-50` `fields` 要求字符串且长度 `<=4000`，数字 fee 走 422。

### 9. 代理 15 秒空闲超时与大 payload

构造合法大 payload：race `description` 4000 字符 + 100 组（每组 `description` 2250 字符、`qualifying` 200 字符、`fee`、`capacity` 等），JSON 大小 `258506` 字节（小于 262144 限制）。经 `admin-proxy`（临时副本仅把上游 origin 端口改为 publicPort，其余同原始模块）发送：

```sh
curl -sS -o large-response.json \
  -w 'http=%{http_code} time_total=%{time_total}s size_upload=%{size_upload} size_download=%{size_download}\n' \
  -X POST http://127.0.0.1:28080/api/v1/admin/races/ai-import \
  -H 'Origin: http://127.0.0.1:28080' -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' --data-binary @large.json
# -> http=201 time_total=0.378549s size_upload=258506 size_download=566898
# -> id=a2704d66-...；name=联调测试·大Payload导入；reviewStatus=auto_fetched；groups=100；version=1
# DB: groups=100, evidence_rows=2127
```

结论：在本机 PostgreSQL 上，实际最大量级 payload 导入仅约 0.38 秒，15 秒空闲超时不触发（`backend/admin-proxy.mjs:45`）。补充验证慢上游：16 秒后才响应的本地 stub 经同一代理在 `15.018820s` 返回 `HTTP/1.1 502 Bad Gateway` 空体，说明若线上数据库/锁等待超过 15 秒，超时会中断并给调用方 502 空体（见“需注意 2”）。

## 本地复现最小步骤

1. 安装后端依赖（不改仓库业务文件）：
   ```sh
   cd backend && npm ci
   ```
2. 准备一个本地 PostgreSQL（或用仓库 `backend/fixture.mjs` 的临时 PGlite 做最小验证）。用真实 PostgreSQL 时按顺序执行：
   - 基础表：对照 `backend/fixture.mjs:30-46` 建 `races/race_groups/users/registration_windows/status_history/subscriptions`；
   - `backend/editor-up.sql`
   - `backend/editor-details.sql`（必需，含 `ai_import_keys`）
   - `backend/editor-review-recommendation.sql`
   - `backend/editor-review-auto-import.sql`（AI 导入不依赖该触发器，但生产升级清单包含）
   - `backend/editor-ai-import.sql`（**文档漏写，必需**，创建 `race_import_identities` / `race_import_evidence` 并允许 `needs_review`）
3. 本地种子管理员（非测试库）：
   - 用 `backend/auth.mjs` 的 `hash()` + `backend/isolated-store.mjs` 的 `encode()` 生成 `racepro-scrypt-v1$...` 写入 `users`（唯一 `username='admin'`, `role='admin'`, 密码 >=12 字符）；
   - 启动后 `POST /api/v1/auth/login`（带 `Origin: http://127.0.0.1:<PORT>`）拿 `racepro_session` cookie。
4. 启动后端：
   ```sh
   cd backend
   RACEPRO_DB_HOST=127.0.0.1 RACEPRO_DB_PORT=<port> RACEPRO_DB_NAME=<db> \
   RACEPRO_DB_USER=<user> RACEPRO_DB_PASSWORD=<pass-if-needed> \
   PORT=8787 node server.mjs
   ```
   如需经公网入口形态走代理：另起 `PUBLIC_HOST=127.0.0.1:8080 ... node admin.mjs`（固定 8787/8080，需这两个端口空闲），或本地用 `createAdminProxy` 按 `admin.mjs:18-26` 参数起代理。
5. 生成密钥并导入：
   ```sh
   curl -sS -c cookies.txt -X POST http://127.0.0.1:8787/api/v1/auth/login \
     -H 'Origin: http://127.0.0.1:8787' -H 'Content-Type: application/json' \
     -d '{"username":"admin","password":"<local-password>"}'
   KEY=$(curl -sS -b cookies.txt -X POST http://127.0.0.1:8787/api/v1/admin/ai-import-key \
     -H 'Origin: http://127.0.0.1:8787' -H 'Content-Type: application/json' -d '{}' \
     | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).key))')
   curl -sS -X POST http://127.0.0.1:8787/api/v1/admin/races/ai-import \
     -H 'Origin: http://127.0.0.1:8787' -H "Authorization: Bearer $KEY" \
     -H 'Content-Type: application/json' \
     -d '{"name":"联调测试·青山越野","location":"浙江·杭州","type":"trail","status":"open","date":"2027-06-12","deadline":"2027-06-01","sourceName":"联调来源A","sourceUrl":"https://example.org/a","officialUrl":"https://example.org/signup","description":"第一段：赛事概况。\n\n第二段：参赛须知。","groups":[{"name":"50K","distance":"50","fee":"399","capacity":"500"}]}'
   ```

## 工作区状态

- 未修改任何已跟踪业务文件；未 commit、未 push。
- 仅留下本报告作为未跟踪文件：`scripts/ai-import-local-report.md`。
- `backend/node_modules` 为执行 `npm ci` 生成，已被 `.gitignore` 忽略。
- 本地验证使用临时目录/临时 PostgreSQL 集群，验证结束后已停止相关本地进程与临时集群；未连接生产。
