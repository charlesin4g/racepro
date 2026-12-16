# RacePro

在 Windows 上双击 start-racepro.cmd，保持窗口打开。默认服务只监听本机 127.0.0.1:8787。

- [赛事广场](http://127.0.0.1:8787/) 可公开浏览，无管理入口。
- [独立管理后台](http://127.0.0.1:8787/admin/) 提供登录、录入、编辑、上下架及修改密码。现有管理员须先确认密码协议或经授权重置。
- 原 /data 和 /races/new 不再提供管理功能。建议收藏后台网址。

## 目录及开发

- frontend/src 存放用户端和共享组件，frontend/admin 使用独立 HTML、路由和登录界面。frontend/dist 为构建结果，其中 admin 子目录只供后台使用。直接打开 frontend/dist/RacePro.html 会提示通过本地服务访问。生产服务只读取 PostgreSQL，不使用静态赛事回退。
- 设置以下环境变量，或将以下示例替换为实际值后保存到仅本人可读的 backend/.env.local（已忽略）。同名环境变量优先。测试使用独立的本地数据库。

~~~dotenv
RACEPRO_DB_HOST=db.example.invalid
RACEPRO_DB_PORT=5433
RACEPRO_DB_NAME=example_db
RACEPRO_DB_USER=example_user
RACEPRO_DB_PASSWORD=replace_with_local_password
~~~

- backend 通过 pg 访问环境变量或 backend/.env.local 指定的数据库的 public.races、race_groups 和 race_editor。环境变量优先于本地文件；密码可通过 RACEPRO_DB_PASSWORD 配置，也可由 %APPDATA%\postgresql\pgpass.conf 或 PGPASSFILE 指定的受限文件提供。backend/.env.local 已忽略，禁止提交密码。连接失败时停止启动。旧 backend/data/races.sqlite 原样留存，不导入、不回退。启动不建表、不写示例数据。
- 已在目标库执行 editor-up.sql 创建一对一扩展表 public.race_editor。启动需要此表，可在 backend 执行 node check-postgres.mjs 只读核对版本和字段。没有扩展行时沿用原赛事信息。hidden 为 true 时公开列表不显示，详情返回 404。公开扩展信息包含主办方、报名开始日期、方式、费用、推荐星级及有效的 HTTP 或 HTTPS 官网与来源链接；审核状态仅管理端可见，公开接口不返回内部备注、版本或上下架字段。
- 实库禁止在线开户，只接受唯一 admin 的 racepro-scrypt-v1 格式。未知密码格式时拒绝登录。editor-down.sql 拒绝删除非空扩展表。回滚前须先停用依赖此表的服务。
- 在新环境使用 Node.js 22.16 或更新的兼容版本。先在 frontend 执行 npm ci 和 npm run build，再在 backend 执行 npm ci 和 npm start。开发时可在 frontend 分别执行 npm run dev 和 npm run dev:admin，两个开发服务器都代理 API 到本机 8787。后台开发入口为 http://localhost:5174/admin/ 。
- 测试仅连接 127.0.0.1，准备本机独立 PostgreSQL 数据库 racepro_test 和可创建 schema 的角色 race_test，在 PowerShell 设置 $env:RACEPRO_TEST_PORT 为该实例端口。在 backend 运行 npm test 验证账号初始化、登录、注销、接口权限、记录校验、上下架、版本冲突和重启恢复。安装 Edge 和 playwright-core 后可用 node browser.cjs 验证打包后的双端交互。测试使用独立数据库。

## 维护和权限

通过后台手动录入赛事，支持多组别、编辑、下架和恢复。保存立即生效，草稿仅在当前标签页临时保存。公开详情隐藏内部备注，下架记录只在后台可见。报名状态由管理员更新。注册、订阅、采集、邮件和多人权限暂未启用。

- GET /api/v1/races 和 /api/v1/races/{id} 为公开只读接口。
- GET /api/v1/auth/session 查询登录状态。POST /api/v1/auth/login 和 logout 用于登录及注销。setup 仅用于隔离测试。所有写请求须提供同源 Origin 和 JSON。登录后使用 HttpOnly 会话 Cookie，有效期 8 小时。退出、超时或服务重启后需要重新登录。
- /api/v1/admin/races 下所有接口均要求有效会话。GET 查询、POST 新增、PUT 按 ID 更新、PATCH 按 ID 设置 hidden。修改时传入 version 防止覆盖其他窗口的修改。AI 新建接口会自动设置审核状态；兼容导入程序使用旧 POST 接口时，来源类型为 `AI 抓取` 或 `每日赛事检索(补录)` 也会自动设为 `auto_fetched`。
- AI 抓取导入接口文档：[`docs/ai-import-api.md`](docs/ai-import-api.md)。

当前为单机 HTTP 服务，不要将服务或开发代理直接转发到公网。只有明确授权覆盖现有管理员凭据后，可信操作者才可在项目根目录交互运行 ` .runtime\node.exe backend\reset-admin.mjs`。工具要求现有用户名、两次新密码和确认短语，隐藏输入，更新 public.users 的密码可能影响共用此账号的其他服务。不要通过聊天、命令参数或日志传递密码。



## 赛事录入字段升级

新库先执行 `backend/editor-up.sql`。所有环境在升级应用前执行或重跑 `backend/editor-details.sql`，补齐 race_editor 的 organizations、register_start_at 和 race_groups 的 early_bird_fee、editor_options；再执行 `backend/editor-review-recommendation.sql`，增加审核状态和推荐星级；最后执行 `backend/editor-review-auto-import.sql`，将每日赛事检索补录记录标记为自动抓取，并为后续同来源的直接写入设置审核状态。审核状态默认为未审核，推荐星级可空且仅允许 1 至 5 星。回退应用时保留新增列和触发器。报名开放保留原日期，另存可选的北京时间，报名截止按北京时间转换为带时区时间戳，起跑时间按北京时间录入。

按顺序汇总组别名称和距离，爬升取首组，名额合计已填组别。公开报名费取早鸟价和正常价中的最低值。ITRA 积分由管理员维护并向用户公开展示。团报价、特殊价格、UTMB 和自定义完赛积分仅供管理端维护，允许 0，清空后保存可移除。资格积分仍表示报名条件。
