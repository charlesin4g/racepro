// 原生 Capacitor 客户端（CapacitorHttp）不受浏览器同源/Origin 约束；通过显式客户端请求头
// 识别，server.mjs 与 admin-proxy.mjs 共用同一判定：仅当请求头为 native 且 Origin 缺失
// 或为本地壳来源时豁免 Origin 校验。独立模块以便 readonly 与 admin 两种打包模式都包含。
export const NATIVE_CLIENT_HEADER = 'x-racepro-client'
export const NATIVE_CLIENT_VALUE = 'native'
export const NATIVE_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost'])

export function isNativeClientRequest(headers) {
  return headers?.[NATIVE_CLIENT_HEADER] === NATIVE_CLIENT_VALUE
}
