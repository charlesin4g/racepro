import { S3Client, CreateBucketCommand, HeadBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { NodeHttpHandler } from '@smithy/node-http-handler'

export const DEFAULT_BUCKET = 'racepro'
export const MAX_AVATAR_BYTES = 1024 * 1024
// 与 backend/profile-up.sql 中 racepro_profiles.avatar 的 CHECK (char_length(avatar) <= 400000) 对齐。
export const MAX_AVATAR_STORED_LENGTH = 400000
export const AVATAR_DIMENSIONS = 256
export const AVATAR_CONTENT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

function stripTrailingSlash(value) {
  return String(value || '').trim().replace(/\/+$/, '')
}

export function normalizeBaseUrl(value) {
  const trimmed = stripTrailingSlash(value)
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      return ''
    return trimmed
  } catch {
    return ''
  }
}

function localEnv() {
  try {
    return parseEnv(readFileSync(new URL('./.env.local', import.meta.url), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

export function s3Config(env = process.env) {
  const source = env === process.env ? { ...localEnv(), ...process.env } : env
  return {
    apiUrl: normalizeBaseUrl(source.RUSTFS_API_URL),
    accessKey: String(source.RUSTFS_ACCESS_KEY || '').trim(),
    secretKey: String(source.RUSTFS_SECRET_KEY || '').trim(),
    bucket: String(source.RUSTFS_BUCKET || DEFAULT_BUCKET).trim(),
    region: String(source.RUSTFS_REGION || 'us-east-1').trim(),
  }
}

export function isRelativeKey(value) {
  return typeof value === 'string' && /^avatars\/[0-9a-f-]+\/[0-9a-f-]+\.(png|jpg|webp|gif)$/i.test(value)
}

// Extract the avatar object key from legacy absolute S3 URLs such as
// https://s3api.rustfs.charlesin4g.icu/avatars/<...>.png or
// http://192.168.3.42:9000/racepro/avatars/<...>.png so old values are served
// through the site proxy rather than making browsers contact S3 directly.
export function extractAvatarKeyFromUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return ''
  let url
  try {
    url = new URL(value)
  } catch {
    return ''
  }
  const path = url.pathname
  if (/%2f/i.test(path)) return ''
  const match = /(?:^|\/)(?:[^/]+\/)?avatars\/[0-9a-f-]+\/[0-9a-f-]+\.(png|jpg|webp|gif)$/i.exec(path)
  const key = match ? path.slice(path.toLowerCase().lastIndexOf('/avatars/') + 1) : ''
  return isRelativeKey(key) ? key : ''
}

function isLegacyImage(value) {
  return typeof value === 'string' && (
    /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value) ||
    /^https?:\/\/\S+$/i.test(value) ||
    /^\/(?:avatars|uploads|images|static|assets)\/[\w./-]+$/i.test(value)
  )
}

export function normalizeAvatarKey(value) {
  if (value === null || value === undefined) return ''
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (isRelativeKey(trimmed)) return trimmed
  const fromUrl = extractAvatarKeyFromUrl(trimmed)
  if (fromUrl) return fromUrl
  // Legacy data URL / unrelated full URL / local path is returned verbatim so
  // existing avatars keep displaying, but is never treated as a new S3 object key.
  if (isLegacyImage(trimmed) && trimmed.length <= MAX_AVATAR_STORED_LENGTH) return trimmed
  return ''
}

// Browser-facing avatar URLs always go through the application proxy route so
// immediate reads never depend on RustFS anonymous bucket policy propagation.
// Relative keys stay in the database; legacy data URLs and local paths are kept.
export function buildAvatarUrl(key, origin, config = s3Config()) {
  const normalized = normalizeAvatarKey(key)
  if (!normalized) return ''
  if (isRelativeKey(normalized)) return '/api/v1/avatars/' + normalized.slice('avatars/'.length)
  return normalized
}

export function createS3Client(config = s3Config()) {
  if (!config.apiUrl) throw Object.assign(Error('图片存储服务未配置，暂时无法上传。'), { status: 503 })
  if (!config.accessKey || !config.secretKey)
    throw Object.assign(Error('图片存储服务未配置，暂时无法上传。'), { status: 503 })
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(config.bucket))
    throw Object.assign(Error('图片存储服务配置有误，暂时无法上传。'), { status: 503 })
  return new S3Client({
    region: config.region,
    endpoint: config.apiUrl,
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
    maxAttempts: 1,
    requestHandler: new NodeHttpHandler({ connectionTimeout: 8000, socketTimeout: 15000 }),
  })
}

let bucketReady = null

export function resetBucketState() {
  bucketReady = null
}

export async function ensureBucket(client, config = s3Config()) {
  if (bucketReady === config.bucket) return
  const bucket = config.bucket
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }))
    bucketReady = bucket
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode
    if (![400, 403, 404].includes(status)) {
      throw Object.assign(Error('图片存储服务暂时不可用，请稍后重试。'), { status: 502, cause: error })
    }
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }))
      bucketReady = bucket
    } catch (createError) {
      const code = createError?.name || createError?.Code || ''
      if (Object.hasOwn({ BucketAlreadyOwnedByYou: 1, BucketAlreadyExists: 1 }, code)) {
        bucketReady = bucket
        return
      }
      if (createError?.$metadata?.httpStatusCode === 409) {
        bucketReady = bucket
        return
      }
      throw Object.assign(Error('图片存储服务暂时不可用，请稍后重试。'), { status: 502, cause: createError })
    }
  }
}

export async function uploadAvatar(buffer, contentType, userId, config = s3Config()) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw Object.assign(Error('头像文件不能为空。'), { status: 422 })
  if (buffer.length > MAX_AVATAR_BYTES) throw Object.assign(Error('头像图片不能超过 1024 KB。'), { status: 413 })
  const type = String(contentType || '').split(';')[0].trim().toLowerCase()
  if (!AVATAR_CONTENT_TYPES.has(type)) throw Object.assign(Error('仅支持 PNG、JPG、WebP 或 GIF 图片。'), { status: 422 })
  const ext = EXTENSIONS[type]
  const header = {
    'image/png': '89504e470d0a1a0a',
    'image/jpeg': 'ffd8ff',
    'image/gif': '474946',
    'image/webp': '52494646',
  }[type]
  if (buffer.subarray(0, header.length / 2).toString('hex') !== header)
    throw Object.assign(Error('图片内容与声明的类型不符，请更换文件。'), { status: 422 })
  // Circular avatars produced by the frontend are 256x256 transparent PNGs.
  if (type === 'image/png' && buffer.length >= 24 && buffer.toString('ascii', 12, 16) === 'IHDR') {
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    if (width === AVATAR_DIMENSIONS && height === AVATAR_DIMENSIONS && buffer[25] !== 6)
      throw Object.assign(Error('圆形头像需要透明背景 PNG，请重新选择图片。'), { status: 422 })
  }
  const key = `avatars/${userId}/${randomUUID()}.${ext}`
  const client = createS3Client(config)
  await ensureBucket(client, config)
  try {
    await client.send(new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: buffer,
      ContentType: type,
    }))
  } catch (error) {
    bucketReady = null
    throw Object.assign(Error('头像上传失败，请稍后重试。'), { status: 502, cause: error })
  }
  return key
}

export async function readAvatar(key, config = s3Config()) {
  if (!isRelativeKey(key)) throw Object.assign(Error('头像路径无效。'), { status: 400 })
  const client = createS3Client(config)
  try {
    const reply = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }))
    const chunks = []
    for await (const chunk of reply.Body) chunks.push(Buffer.from(chunk))
    return {
      body: Buffer.concat(chunks),
      contentType: reply.ContentType || 'application/octet-stream',
    }
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode
    if (status === 404 || error?.name === 'NoSuchKey')
      throw Object.assign(Error('头像不存在。'), { status: 404 })
    throw Object.assign(Error('读取头像失败。'), { status: 502, cause: error })
  }
}

// 赛事照片与头像共用对象存储桶，但使用独立的 photos/<userId>/<uuid>.<ext> 键空间
// 与独立的键校验，避免复用头像的 avatars/ 键规则。
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024
export const PHOTO_CONTENT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export function isPhotoKey(value) {
  return typeof value === 'string' && /^photos\/[0-9a-f-]+\/[0-9a-f-]+\.(png|jpg|webp|gif)$/i.test(value)
}

const PHOTO_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

export async function uploadPhoto(buffer, contentType, userId, config = s3Config()) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw Object.assign(Error('照片文件不能为空。'), { status: 422 })
  if (buffer.length > MAX_PHOTO_BYTES) throw Object.assign(Error('单张照片不能超过 8 MB。'), { status: 413 })
  const type = String(contentType || '').split(';')[0].trim().toLowerCase()
  if (!PHOTO_CONTENT_TYPES.has(type)) throw Object.assign(Error('仅支持 PNG、JPG、WebP 或 GIF 照片。'), { status: 422 })
  const ext = PHOTO_EXTENSIONS[type]
  const header = {
    'image/png': '89504e470d0a1a0a',
    'image/jpeg': 'ffd8ff',
    'image/gif': '474946',
    'image/webp': '52494646',
  }[type]
  if (buffer.subarray(0, header.length / 2).toString('hex') !== header)
    throw Object.assign(Error('照片内容与声明的类型不符，请更换文件。'), { status: 422 })
  const key = `photos/${userId}/${randomUUID()}.${ext}`
  const client = createS3Client(config)
  await ensureBucket(client, config)
  try {
    await client.send(new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: buffer,
      ContentType: type,
    }))
  } catch (error) {
    bucketReady = null
    throw Object.assign(Error('照片上传失败，请稍后重试。'), { status: 502, cause: error })
  }
  return key
}

export async function readPhoto(key, config = s3Config()) {
  if (!isPhotoKey(key)) throw Object.assign(Error('照片路径无效。'), { status: 400 })
  const client = createS3Client(config)
  try {
    const reply = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }))
    const chunks = []
    for await (const chunk of reply.Body) chunks.push(Buffer.from(chunk))
    return {
      body: Buffer.concat(chunks),
      contentType: reply.ContentType || 'application/octet-stream',
    }
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode
    if (status === 404 || error?.name === 'NoSuchKey')
      throw Object.assign(Error('照片不存在。'), { status: 404 })
    throw Object.assign(Error('读取照片失败。'), { status: 502, cause: error })
  }
}

// 删除对象失败不抛错：数据库行已删除，残留对象只是无害的孤儿文件。
export async function deletePhoto(key, config = s3Config()) {
  if (!isPhotoKey(key)) return
  try {
    const client = createS3Client(config)
    await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }))
  } catch (error) {
    console.error('Failed to delete photo object from S3:', error?.message || error)
  }
}

// 越野赛成绩 GPX 轨迹：独立 tracks/<userId>/<uuid>.gpx 键空间，与头像/照片隔离。
export const MAX_TRACK_BYTES = 8 * 1024 * 1024
export const TRACK_CONTENT_TYPES = new Set(['application/gpx+xml', 'application/xml', 'text/xml'])
export const GENERIC_TRACK_CONTENT_TYPES = new Set(['', 'application/octet-stream'])

export function isTrackKey(value) {
  return typeof value === 'string' && /^tracks\/[0-9a-f-]+\/[0-9a-f-]+\.gpx$/i.test(value)
}

export function normalizeTrackContentType(value) {
  return String(value || '').split(';')[0].trim().toLowerCase()
}

// 浏览器对 .gpx 的空 MIME 在 multipart 中会变成 application/octet-stream；
// 通用二进制类型只作为候选，必须再通过 GPX 内容嗅探才允许进入对象存储。
export function isGpxContent(buffer) {
  if (!Buffer.isBuffer(buffer)) return false
  let head = buffer.subarray(0, 4096).toString('utf8').replace(/^\uFEFF/, '').trimStart()
  while (head.startsWith('<?') || head.startsWith('<!--')) {
    const closing = head.startsWith('<!--') ? '-->' : '?>'
    const end = head.indexOf(closing)
    if (end < 0) return false
    head = head.slice(end + closing.length).trimStart()
  }
  return /^<(?:[A-Za-z_][\w.-]*:)?gpx(?=[\s/>])/i.test(head)
}

export async function uploadTrack(buffer, contentType, userId, config = s3Config()) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw Object.assign(Error('轨迹文件不能为空。'), { status: 422 })
  if (buffer.length > MAX_TRACK_BYTES) throw Object.assign(Error('轨迹文件不能超过 8 MB。'), { status: 413 })
  const type = normalizeTrackContentType(contentType)
  if (!TRACK_CONTENT_TYPES.has(type) &&
      !(GENERIC_TRACK_CONTENT_TYPES.has(type) && isGpxContent(buffer)))
    throw Object.assign(Error('仅支持 GPX 轨迹文件。'), { status: 422 })
  const key = `tracks/${userId}/${randomUUID()}.gpx`
  const client = createS3Client(config)
  await ensureBucket(client, config)
  try {
    await client.send(new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: buffer,
      ContentType: 'application/gpx+xml',
    }))
  } catch (error) {
    bucketReady = null
    throw Object.assign(Error('轨迹上传失败，请稍后重试。'), { status: 502, cause: error })
  }
  return key
}

export async function readTrack(key, config = s3Config()) {
  if (!isTrackKey(key)) throw Object.assign(Error('轨迹路径无效。'), { status: 400 })
  const client = createS3Client(config)
  try {
    const reply = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }))
    const chunks = []
    for await (const chunk of reply.Body) chunks.push(Buffer.from(chunk))
    return {
      body: Buffer.concat(chunks),
      contentType: reply.ContentType || 'application/gpx+xml',
    }
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode
    if (status === 404 || error?.name === 'NoSuchKey')
      throw Object.assign(Error('轨迹文件不存在。'), { status: 404 })
    throw Object.assign(Error('读取轨迹文件失败。'), { status: 502, cause: error })
  }
}

export async function deleteTrack(key, config = s3Config()) {
  if (!isTrackKey(key)) return
  try {
    const client = createS3Client(config)
    await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }))
  } catch (error) {
    console.error('Failed to delete track object from S3:', error?.message || error)
  }
}
