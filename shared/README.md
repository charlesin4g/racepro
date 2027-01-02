# shared/

PC 端（`frontend/`）与移动端（`mobile/`）共用的纯 ESM 规则模块，单一来源。

## 约束

- 仅放纯函数与纯常量：不得引用 DOM（`window` / `document` / `localStorage`）、React、`fetch`、`import.meta.env` 或 `apiClient`。
- 依赖浏览器 API 或网络请求的函数留在各自包中（例如 `frontend/src/data/results.js` 的 `fetchResults`、`frontend/src/data/gpx.js` 的 `fetchGpxTrack`）。
- `frontend/src/data/*.js` 多为薄 re-export（兼容既有 import 与测试），实现只在本目录；`mobile/` 直接 import 本目录。
- 修改规则后请同步运行 `npm --prefix frontend test` 与 `cd mobile && npm test`。

## 模块

| 模块 | 用途 |
| --- | --- |
| `race-id.mjs` | 赛事 8 位短码生成（字符集/长度/安全随机）与旧 UUID 判定 |
| `raceOfficialStats.js` | 官方距离/爬升解析与组别官方数据 |
| `raceTime.js` | 上海时区日期时间解析、关门时长与倒计时 |
| `raceDetailUtils.js` | 组别积分/距离与参赛要求文案清洗 |
| `trailProfile.js` | 越野组别指标、关门估算与 GPX 海拔剖面 |
| `raceFit.js` | 适配度「按我的水平」计算与排序 |
| `resultPresentation.js` | 成绩状态标签、名次校验与展示 |
| `resultTime.js` | 成绩用时解析/格式化 |
| `resultDraft.js` | 成绩编辑草稿、冲突合并与回填提示 |
| `resultSource.js` | 成绩来源链接校验与导入候选映射 |
| `resultSplits.js` | 每公里分段格式化 |
| `resultStats.js` | 成绩分布/百分位归一化 |
| `results.js` | 标准距离组别、成绩表单/载荷与汇总展示 |
| `gpx.js` / `gpxWorker.js` | GPX 解析、抽稀与 SVG 投影 |
| `trainings.js` | 训练表单校验、载荷与统计格式化 |
| `trainingCalendar.js` | 月历网格、自然周分组与范围筛选 |
| `trainingStats.js` | 周跑量趋势与训练负荷 |
| `racePrep.js` | 赛前 4 周训练摘要 |
| `gear.js` | 装备常量、表单校验与展示 |
| `profile.js` | 个人资料常量、头像地址归一与校验 |
| `review.js` / `reviews.js` | 审核状态与跑者评分纯规则 |
| `roles.js` | 角色常量、注册/改密校验 |
| `status.js` | 赛事状态文案映射 |
| `raceLocation.js` | 赛事卡片地点格式化 |
| `raceSources.js` | 赛事来源与审计动作文案 |
| `myRaces.js` | 我的赛事组别归一化与比较 |
