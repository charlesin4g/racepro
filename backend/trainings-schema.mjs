// 训练打卡表（public.race_trainings）的结构核对实现位于 schema-checks.mjs，
// 与服务启动及部署探测共用；保留本模块以兼容既有导入路径。
export { assertTrainingsSchema } from './schema-checks.mjs'
