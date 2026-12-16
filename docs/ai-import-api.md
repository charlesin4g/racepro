# AI 抓取赛事导入 API

专用导入接口只接受管理员生成的 `Authorization: Bearer <API key>`。管理员 session cookie 不能替代 API key；其他后台接口继续使用原有管理员 session。

## 密钥管理

在管理平台登录后打开“AI 导入密钥”。生成/轮换会生成 256 位随机密钥，数据库只保存 SHA-256 摘要，密钥明文只在生成响应和管理页显示一次。复制到调用方的密钥管理设施；页面关闭或刷新后不能再次读取。生成新密钥会立即使旧密钥失效。“撤销密钥”立即使当前密钥失效。管理操作 API 为 `GET|POST|DELETE /api/v1/admin/ai-import-key`，全部要求有效管理员 session。

## 调用

```sh
curl --fail-with-body \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <API key>' \
  -d @race.json \
  https://<PUBLIC_HOST>/api/v1/admin/races/ai-import
```

从部署的公网入口调用时，`PUBLIC_HOST` 必须是管理平台配置的确切 Host；当前 `admin.mjs` 会校验 Host 和 Origin，并将 Authorization 原样转发到只监听 loopback 的应用服务。自动化客户端需发送与 `PUBLIC_HOST` 匹配的 `Origin`，例如 `https://<PUBLIC_HOST>`。不要把密钥放在 URL、命令历史、源码或日志中；通过环境变量/secret manager 注入，并确保调用方不输出请求头。

`POST /api/v1/admin/races/ai-import` 请求体与管理端新增赛事一致，最大 256 KiB。成功返回 `201`；缺少、无效或已撤销密钥返回 `401`。该路由不使用管理员 session 作为备用认证。

## 独立内网监听（默认关闭）

现有 `192.168.3.42:8787` 网关及域名路径保持不变。免 key 只对实际 socket peer 位于精确 LAN allowlist、Host 精确为配置的 `SERVER_BIND_IP:WEB_PORT`（默认 `192.168.3.42:8787`）且 method/path 恰为目标 POST 的请求分流到容器 loopback 私有上游；Host 只是缩窄入口的附加条件，单独伪造 Host 不能授权。session cookie 不替代域名路径上的 Bearer key，`Origin`、`X-Forwarded-*` 和 Cookie 不用于 peer 判断，其他所有请求继续走原有鉴权网关。分流默认关闭；打开时必须提供非空、精确 IP allowlist。

仓库没有 Caddyfile 或可查询的服务器网络配置。Compose 现有入口 `192.168.3.42:8787 -> admin.mjs:8080` 保持不变，所以首页、后台和其他 API 仍由原网关处理。网关只在启用后检查实际 TCP peer 地址；peer 在 `RACEPRO_AI_IMPORT_LAN_CLIENTS` 精确名单内、Host 等于配置的 `SERVER_BIND_IP:WEB_PORT` 且 method/path 恰为目标 POST 时，才把请求转到容器 loopback `127.0.0.1:8788` 的私有 handler。这个上游不发布到宿主端口。所有其他请求继续转到原应用 loopback `127.0.0.1:8787`，其域名路径仍要求 Bearer key。若现有 Caddy 已回源到 `192.168.3.42:8787`，无需改 upstream；仍须从只读 Caddy 配置核对其实际源 IP，并确保不在 LAN allowlist。

Caddy 若回源到原 `192.168.3.42:8787`，仍经过同一个网关，但 Caddy 的实际 TCP peer 必须不在 LAN allowlist；不要把 Caddy、Docker 网桥/共享 NAT 网关、`127.0.0.1` 或代理地址放入名单。Host/Origin 仅用于原有请求校验，不参与 LAN 信任判断。只有确认客户端经 LAN 直连、Docker 未把其来源改写成共享代理地址、服务器防火墙限制相关源并阻断 WAN 入站后，才可以显式设置：

```dotenv
RACEPRO_AI_IMPORT_PRIVATE_ENABLED=true
SERVER_BIND_IP=192.168.3.42
WEB_PORT=8787
AI_IMPORT_PRIVATE_PORT=8788
RACEPRO_AI_IMPORT_LAN_CLIENTS=<admin.mjs TCP socket 实际看到的调用机源IP，可逗号分隔>
```

`RACEPRO_AI_IMPORT_LAN_CLIENTS` 只能填通过抓包或受控连接确认的直接调用机 IP，不能填 `X-Forwarded-For`。若 Docker/服务器把 LAN 和 Caddy 请求都转换成相同网关 peer，就无法安全区分，不能把网关加入 allowlist；应改变网络路径以保留真实来源，或保持免 key 功能关闭。不要修改 Caddy 的公网回源到私有 `127.0.0.1:8788`；它仅供容器内原代理使用。

启用前还要确认宿主机绑定 IP 确属专用内网接口、调用机器经该接口直接连接、Caddy 实际 peer 不在 LAN allowlist、loopback 私有端口未发布到宿主网络、来源地址在容器中保持可区分，并执行本页接口测试。不要以公网代理转发头、Host、Origin 或代理连接本身判断客户端是否在内网。

### 不写入赛事数据的验收

先在服务器防火墙和 Docker 路径上核实 TCP peer 地址，再仅在临时/已批准配置下启用 allowlist。以下请求体故意无效：私有入口应返回 `422`（已到达字段校验），不会插入数据；公网域名和 allowlist 外来源应返回 `401`，说明仍走 key 鉴权。

```sh
curl -i -X POST http://192.168.3.42:8787/api/v1/admin/races/ai-import \
  -H 'Origin: http://192.168.3.42:8787' \
  -H 'Content-Type: application/json' -d '{"name":""}'

curl -i -X POST https://<PUBLIC_HOST>/api/v1/admin/races/ai-import \
  -H 'Origin: https://<PUBLIC_HOST>' \
  -H 'Content-Type: application/json' -d '{"name":""}' \
  -H 'X-Forwarded-For: <某个 allowlisted LAN IP>'
```

还需确认 `GET /`、`GET /api/v1/races` 及管理页面仍经 `8787` 正常提供，非目标写接口仍要求原管理员 session；不要用有效赛事请求做生产验收。仓库不包含服务器上的 Caddy 配置，实际 Caddy upstream 和防火墙规则必须只读核对后再启用。

要应用数据库结构，按现有管理端 schema 升级流程执行 `backend/editor-details.sql`，其中创建 `public.ai_import_keys`；该表只保存一个当前 key 的摘要。

旧调用脚本必须迁移为 Bearer key，session cookie 不再适用于此端点。其他管理 API 和浏览器管理平台保持原 session 鉴权。
