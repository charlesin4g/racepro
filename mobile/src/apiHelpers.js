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

// 非 JSON 响应（如网关/后端空体拒绝）不能一律提示网络错误：403 来自网关对设备/来源的限制，
// 需要给出可执行的下一步；其它状态码（如网关 502 页面）提示服务暂时不可用。
export function nonJsonErrorMessage(status) {
  if (status === 403) return '当前设备无法访问赛事服务，请确认使用的是官方地址后重试。'
  return '服务暂时不可用，请稍后重试。'
}

// ---- multipart/form-data 纯逻辑（Web 的 FormData / 原生 CapacitorHttp 的 dataType:'formData' 共用）----

// 生成 multipart boundary；后端与 Capacitor 原生两端都按 Content-Type 里的 boundary 解析/组装请求体。
export function createMultipartBoundary(randomValues) {
  let bytes
  if (randomValues instanceof Uint8Array && randomValues.length > 0) {
    bytes = randomValues
  } else {
    bytes = new Uint8Array(8)
    const cryptoApi = globalThis.crypto
    if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') cryptoApi.getRandomValues(bytes)
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  return 'racepro-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// Web 分支只带 Accept（浏览器会自动生成带 boundary 的 Content-Type，绝不能手动设置）；
// 原生分支需自带 boundary 的 Content-Type，并保留 X-RacePro-Client: native 标识。
export function buildMultipartHeaders({ file, fields, native = false, boundary } = {}) {
  if (!native) return { Accept: 'application/json' }
  const resolved = boundary || createMultipartBoundary()
  return {
    Accept: 'application/json',
    [NATIVE_CLIENT_HEADER]: NATIVE_CLIENT_VALUE,
    'Content-Type': `multipart/form-data; boundary=${resolved}`,
  }
}

// 从 data URL（FileReader.readAsDataURL 结果）提取 base64 负载；不是 base64 data URL 时返回空字符串。
export function dataUrlToBase64(dataUrl) {
  if (typeof dataUrl !== 'string') return ''
  const match = /^data:[^,]*;base64,(.*)$/s.exec(dataUrl)
  return match ? match[1] : ''
}

// CapacitorHttp dataType:'formData' 的 data 数组：普通字段为 string 项，文件为 base64File 项。
// 后端 multipart 字段名以 backend/server.mjs 为准（头像 avatar、照片 photo、GPX track）。
export function buildNativeFormData({ fields, file, field = 'file' } = {}) {
  const entries = []
  if (fields && typeof fields === 'object') {
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue
      entries.push({ key, type: 'string', value: typeof value === 'string' ? value : String(value) })
    }
  }
  if (file && typeof file.base64 === 'string') {
    entries.push({
      key: file.field || field,
      type: 'base64File',
      value: file.base64,
      fileName: file.fileName || 'file',
      contentType: file.contentType || 'application/octet-stream',
    })
  }
  return entries
}
