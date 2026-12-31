// 个人赛事表（public.race_my_races）与迁移完成标记表（public.race_user_migrations）的结构核对
// 实现位于 schema-checks.mjs，与服务启动及部署探测共用；保留本模块以兼容既有导入路径。
export { assertMyRacesSchema } from './schema-checks.mjs'
