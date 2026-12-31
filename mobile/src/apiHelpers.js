// 移动端请求相关的纯逻辑（不依赖 React / Vite，可被 node --test 直接测试）。

export const NATIVE_CLIENT_HEADER = 'X-RacePro-Client'
export const NATIVE_CLIENT_VALUE = 'native'

// 原生平台（iOS URLSession / Android HttpURLConnection）不会像浏览器那样自动附带
// Origin，也不应伪造 Origin；写请求通过自定义头向后端与网关表明原生客户端身份。
export function buildRequestHeaders({ data, native = false } = {}) {
  const headers = { Accept: 'application/json' }
  if (data) headers['Content-Type'] = 'application/json'
  if (native) headers[NATIVE_CLIENT_HEADER] = NATIVE_CLIENT_VALUE
  return headers
}

// 非 JSON 响应（如网关/后端空体拒绝）不能一律提示网络错误：403 单独给出可区分文案。
export function nonJsonErrorMessage(status) {
  if (status === 403) return '请求被拒绝（403），请稍后重试。'
  return '无法连接赛事服务，请稍后重试。'
}
