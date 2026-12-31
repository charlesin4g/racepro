import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { assetUrl, fetchProtectedImage } from '../protectedAssets'

// 受保护的赛事照片：Web 直接同源 <img src>（带 Cookie）；
// 原生用 CapacitorHttp 取回 base64 后转 data URL（原生分支未在真机验证）。
export default function ProtectedImage({ fileUrl, alt, className, ...rest }) {
  const native = Capacitor.isNativePlatform()
  const src = assetUrl(fileUrl)
  const [state, setState] = useState({ key: '', dataUrl: '', error: false })

  useEffect(() => {
    if (!native || !src) return undefined
    let active = true
    setState({ key: src, dataUrl: '', error: false })
    fetchProtectedImage(src).then(
      (dataUrl) => {
        if (active) setState({ key: src, dataUrl, error: false })
      },
      () => {
        if (active) setState({ key: src, dataUrl: '', error: true })
      },
    )
    return () => {
      active = false
    }
  }, [native, src])

  if (!native) return <img src={src} alt={alt} className={className} {...rest} />
  if (state.key !== src || (!state.dataUrl && !state.error)) {
    return <span className={`mobile-photo-placeholder${className ? ` ${className}` : ''}`} role="status">正在加载图片…</span>
  }
  if (state.error || !state.dataUrl) {
    return <span className={`mobile-photo-placeholder${className ? ` ${className}` : ''}`} role="alert">图片加载失败</span>
  }
  return <img src={state.dataUrl} alt={alt} className={className} {...rest} />
}
