// 版本说明纯逻辑统一在仓库根 shared/releases.js（PC 与移动端单一来源）；
// 构建期数据打包由 shared/releasesData.js 读取 shared/releases.json 完成
// （发布时由 deploy.sh 在构建前注入 shared/releases.json）。
export * from '../../../shared/releases.js'
export { loadReleases } from '../../../shared/releasesData.js'
