// 赛事照片前端预处理与批量上传（与 PC frontend/src/data/photoBatch.js 同口径）。
// 纯逻辑模块：可被 node --test 直接 import；压缩函数只在浏览器运行时访问 DOM/Canvas。
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024
export const MAX_PHOTOS_PER_RACE = 20
export const ALLOWED_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

const TYPES = new Set(ALLOWED_PHOTO_TYPES)

// 浏览器按 EXIF 方向解码 <img>；Canvas 写出像素时不带 EXIF，因此压缩后照片方向仍正确。
export async function compressPhoto(file) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  let canvas
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = () => reject(new Error('图片解码失败，请检查文件是否损坏。'))
      image.src = url
    })
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('图片解码失败，请检查文件是否损坏。')
    canvas = document.createElement('canvas')
    let scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight))
    for (let attempt = 0; attempt < 8; attempt += 1) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('浏览器无法压缩照片。')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
      if (!blob || blob.type !== 'image/jpeg') throw new Error('浏览器无法压缩照片。')
      if (blob.size <= MAX_PHOTO_BYTES) return new File([blob], `${file.name}.jpg`, { type: 'image/jpeg' })
      scale *= 0.75
    }
    throw new Error('压缩后仍超过 8 MB。')
  } finally {
    image.onload = null
    image.onerror = null
    image.src = ''
    URL.revokeObjectURL(url)
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}

export async function preparePhoto(file, compress = compressPhoto) {
  if (!TYPES.has(file?.type)) throw new Error('仅支持 PNG、JPG、WebP 或 GIF 照片。')
  if (file.size <= MAX_PHOTO_BYTES) return file
  if (file.type === 'image/gif') throw new Error('超过 8 MB 的 GIF 无法保留动画，请先压缩。')
  const result = await compress(file)
  if (!result || !TYPES.has(result.type) || result.size > MAX_PHOTO_BYTES) {
    throw new Error('压缩后仍超过 8 MB。')
  }
  return result
}

// 单场赛事上限 20 张：超过剩余额度直接抛错；其余逐张串行处理/上传，单项失败不阻断其它照片。
export async function runPhotoBatch(files, existingCount, { upload, prepare = preparePhoto, onProgress = () => {} }) {
  const remaining = Math.max(0, MAX_PHOTOS_PER_RACE - (Number(existingCount) || 0))
  if (files.length > remaining) {
    throw new Error(
      remaining
        ? `最多还可上传 ${remaining} 张照片（每人每场最多 20 张），请减少选择数量后重试。`
        : '你已为该赛事上传 20 张照片，请先删除部分照片再上传。',
    )
  }
  const failures = []
  let succeeded = 0
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i]
    try {
      onProgress({ current: i + 1, total: files.length, phase: '处理' })
      const prepared = await prepare(file)
      onProgress({ current: i + 1, total: files.length, phase: '上传' })
      await upload(prepared)
      succeeded += 1
    } catch (error) {
      failures.push({ name: file?.name || '未命名文件', reason: error?.message || '照片处理失败，请稍后重试。' })
    }
  }
  return { succeeded, failures }
}
