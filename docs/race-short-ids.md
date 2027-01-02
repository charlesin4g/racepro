# 赛事 ID 短位化

赛事主键 `races.id` 由 UUID 改为 8 位随机短码（小写字母 + 数字，字符集 `abcdefghjkmnpqrstuvwxyz23456789`，剔除易混淆的 `0`/`o`/`1`/`l`/`i`，无连字符）。

## 组成

- `shared/race-id.mjs`：`generateRaceShortId()`（`crypto.getRandomValues` 拒绝采样，均匀分布）与 `isLegacyUuidId(id)`（仅识别小写标准 UUID）。`stage.mjs` / `stage-manifest.mjs` 负责把 `shared/race-id.mjs` 随 `backend/` 一起注入镜像。
- `backend/race-short-ids-up.sql`：幂等迁移。为存量 UUID 赛事生成不冲突的 8 位短码并写入 `public.race_id_redirects(old_id PRIMARY KEY, new_id UNIQUE, created_at)`；先在 `pg_constraint` 捕获 5 张外键表（`race_editor`、`race_import_identities`、`race_import_evidence`、`race_reviews`、`race_groups`）的 `REFERENCES races(id)` 约束定义，再按映射替换 `races.id` 与 9 处引用列（上述 5 表 + `race_results`、`race_photos`、`race_my_races`、`race_gear_checklist`）并重建原外键。已存在映射的旧 UUID 直接跳过，可重复执行。
- `backend/race-short-ids-down.sql`：幂等回滚，按 `race_id_redirects` 恢复旧 UUID、重建外键并删除映射表。
- `backend/schema-checks.mjs`：`short-ids` 检查项校验映射表结构、主键/唯一约束及 `races.id` 无 UUID 残留；`store.mjs` 启动时执行，`schema-probe` 与部署前置探测同步覆盖。
- `backend/public-store.mjs`：`resolveRaceId(id)` 查询映射（未命中返回原值）；`readonly.mjs` 只读网关构建同样具备。
- `backend/isolated-store.mjs`：管理端新建（`createRace`）与 AI 导入各自生成短码，主键冲突（`races_pkey`）时最多重试 4 次。
- `backend/server.mjs`：
  - 页面 `GET/HEAD /races/<old>` 与 `/m/races/<old>` 命中映射时 `301` 到新短码路径并保留原始 query；未命中照常返回 SPA。
  - API 读请求（`GET/HEAD /api/v1/races/<old>` 及其 `/review`、`/reviews`、`/result-stats` 子路径，`/api/v1/admin/races/<old>` 及其 `/import-evidence`；管理端先校验管理员身份）命中映射时 `301` 到新 id 路径并保留原始 query。
  - API 写请求（POST/PUT/PATCH/DELETE）命中旧 id 路径时直接按映射改写为新 id 后正常处理，不返回 `301`；query 与 body 中的 `raceId`（成绩、装备清单、个人赛事、赛事照片、管理端评价筛选、个人赛事迁移 items）按映射替换为新 id。
  - `/api/v1/me/races/<old>` 读请求不重定向，写请求按映射处理。

## 约束

- 短码唯一性由 `races.id` 主键最终保证；生成冲突只重试 `races_pkey`（`code=23505`），其它唯一冲突（如 `race_import_identities`）语义不变。
- 旧 UUID 链接仅在 `race_id_redirects` 中存在映射时重定向；未知 id 或已是短码的请求直接走原逻辑。映射表查询异常时记录日志并按原 id 放行，不影响页面与接口可用性。
