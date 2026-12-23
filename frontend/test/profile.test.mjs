import test from 'node:test'
import assert from 'node:assert/strict'
import {
  avatarInitial,
  avatarSrc,
  cropAvatarToCircle,
  MAX_AVATAR_BYTES,
  readAvatarSource,
  readCroppedAvatarFile,
  fetchProfile,
  saveServerProfile,
  uploadAvatarFile,
  defaultProfile,
  loadProfile,
  normalizeProfile,
  profileKey,
  readAvatarFile,
  saveProfile,
  validateNickname,
} from '../src/data/profile.js'

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  }
}

const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

test('profile storage is scoped by username and falls back to defaults', () => {
  const storage = memoryStorage()
  assert.equal(profileKey('alice'), 'race-assistant-profile-v1:alice')
  assert.deepEqual(loadProfile(storage, 'alice'), defaultProfile('alice'))
  assert.equal(saveProfile(storage, 'alice', { nickname: '小李', avatar: tinyPng }), true)
  assert.equal(saveProfile(storage, 'bob', { nickname: '阿博', avatar: '' }), true)
  assert.deepEqual(loadProfile(storage, 'alice'), { nickname: '小李', avatar: tinyPng })
  assert.deepEqual(loadProfile(storage, 'bob'), { nickname: '阿博', avatar: '' })
  assert.deepEqual(loadProfile(storage, ''), defaultProfile(''))
  assert.equal(saveProfile(storage, '', { nickname: 'x' }), false)
})

test('normalizeProfile rejects unsafe or oversized avatars and trims nickname', () => {
  assert.deepEqual(normalizeProfile({ nickname: '  跑者  ', avatar: tinyPng }, 'admin'), {
    nickname: '跑者', avatar: tinyPng,
  })
  assert.equal(normalizeProfile({ avatar: 'javascript:alert(1)' }, 'admin').avatar, '')
  assert.equal(normalizeProfile({ avatar: 'data:text/html;base64,PHNjcmlwdD4=' }, 'admin').avatar, '')
  assert.equal(normalizeProfile({ avatar: 'data:image/png;base64,AAAA' + 'A'.repeat(400000) }, 'admin').avatar, '')
  assert.equal(normalizeProfile({ nickname: '' }, 'admin').nickname, 'admin')
  assert.equal(normalizeProfile(null, 'admin').nickname, 'admin')
  assert.equal(normalizeProfile({ nickname: 'x'.repeat(100) }, 'admin').nickname.length, 32)
})

test('corrupted storage JSON does not break loading', () => {
  const storage = memoryStorage()
  storage.setItem(profileKey('admin'), '{bad json')
  assert.deepEqual(loadProfile(storage, 'admin'), defaultProfile('admin'))
})

test('validateNickname enforces non-empty and max length', () => {
  assert.equal(validateNickname('  越野跑者  '), '')
  assert.match(validateNickname('  '), /不能为空/)
  assert.match(validateNickname('x'.repeat(33)), /32/)
})

test('readAvatarFile validates image type and size', async (t) => {
  const OriginalFileReader = globalThis.FileReader
  globalThis.FileReader = class {
    readAsDataURL(file) {
      if (file.error) {
        this.onerror?.()
        return
      }
      this.result = tinyPng
      this.onload?.()
    }
  }
  t.after(() => { globalThis.FileReader = OriginalFileReader })
  await assert.rejects(() => readAvatarFile({ type: 'text/plain', size: 10 }), /PNG/)
  await assert.rejects(() => readAvatarFile({ type: 'image/png', size: 1024 * 1024 + 1 }), /1024 KB/)
  const resultAtLimit = await readAvatarFile({ type: 'image/png', size: 1024 * 1024 })
  assert.equal(resultAtLimit, tinyPng)
  const result = await readAvatarFile({ type: 'image/png', size: tinyPng.length })
  assert.equal(result, tinyPng)
  await assert.rejects(() => readAvatarFile({ type: 'image/png', size: 10, error: true }), /读取图片失败/)
})

test('avatarInitial uses the first character of nickname or username', () => {
  assert.equal(avatarInitial({ nickname: 'alice' }, 'admin'), 'A')
  assert.equal(avatarInitial({ nickname: '' }, 'bob'), 'B')
  assert.equal(avatarInitial({}, ''), '?')
})

test('avatarSrc filters unsafe values and preserves legacy URLs', () => {
  assert.equal(avatarSrc(tinyPng), tinyPng)
  assert.equal(avatarSrc('https://api.rustfs.charlesin4g.icu/avatars/a.png'), 'https://api.rustfs.charlesin4g.icu/avatars/a.png')
  assert.equal(avatarSrc('/uploads/old.png'), '/uploads/old.png')
  assert.equal(avatarSrc('javascript:alert(1)'), '')
  assert.equal(avatarSrc(null), '')
})

test('profile API uses host-resolved URL and uploads multipart image', async (t) => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options })
    if (url === '/api/v1/profile' && !options.method)
      return { ok: true, json: async () => ({ nickname: '越野跑者', avatar: 'https://api.rustfs.charlesin4g.icu/avatars/a/b.png', avatarKey: 'avatars/a/b.png' }) }
    if (url === '/api/v1/profile' && options.method === 'PUT') {
      assert.equal(JSON.parse(options.body).avatar, 'avatars/a/b.png')
      return { ok: true, json: async () => ({ nickname: '越野跑者', avatar: 'https://api.rustfs.charlesin4g.icu/avatars/a/b.png', avatarKey: 'avatars/a/b.png' }) }
    }
    if (url === '/api/v1/profile/avatar')
      return { ok: true, json: async () => ({ avatar: 'avatars/a/b.png', avatarUrl: 'https://api.rustfs.charlesin4g.icu/avatars/a/b.png' }) }
    return { ok: false, status: 500, json: async () => ({ error: '服务异常' }) }
  }
  t.after(() => { globalThis.fetch = originalFetch })
  assert.deepEqual(await fetchProfile(), { nickname: '越野跑者', avatar: 'https://api.rustfs.charlesin4g.icu/avatars/a/b.png', avatarKey: 'avatars/a/b.png' })
  const result = await uploadAvatarFile({ type: 'image/png', size: 1 })
  assert.equal(result.avatar, 'https://api.rustfs.charlesin4g.icu/avatars/a/b.png')
  assert.equal(result.key, 'avatars/a/b.png')
  assert.equal(calls[1].options.method, 'POST')
  assert.ok(calls[1].options.body instanceof FormData)
  assert.ok(calls[1].options.body.has('avatar'))
  assert.deepEqual(await saveServerProfile({ nickname: '越野跑者', avatarKey: result.key }),
    { nickname: '越野跑者', avatar: 'https://api.rustfs.charlesin4g.icu/avatars/a/b.png', avatarKey: 'avatars/a/b.png' })
  await assert.rejects(() => uploadAvatarFile({ type: 'text/plain', size: 10 }), /PNG/)
  await assert.rejects(() => uploadAvatarFile({ type: 'image/png', size: 1024 * 1024 + 1 }), /1024 KB/)
})

test('cropAvatarToCircle applies manual scale, offset and rotation to a transparent PNG', async (t) => {
  const OriginalImage = globalThis.Image
  const OriginalBlob = globalThis.Blob
  const OriginalFileReader = globalThis.FileReader
  globalThis.Image = class { constructor() { this.naturalWidth = 400; this.naturalHeight = 200 } set src(v) { this.onload?.() } }
  globalThis.Blob = class { constructor(parts, options = {}) { this.parts = parts; this.type = options.type } }
  const drawn = []
  const ops = []
  const ctx = {
    save() { ops.push('save') }, restore() { ops.push('restore') },
    beginPath() {}, closePath() {}, clip() { ops.push('clip') },
    arc(...args) { drawn.push(args) },
    translate(...args) { ops.push(['translate', ...args]) },
    rotate(...args) { ops.push(['rotate', ...args]) },
    drawImage(...args) { drawn.push(args.slice(1)); ops.push('drawImage') },
  }
  const originalDocument = globalThis.document
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, toBlob: (cb) => cb(new OriginalBlob(['png'], { type: 'image/png' })) }) }
  const originalUrl = globalThis.URL
  globalThis.URL = class extends originalUrl { static createObjectURL() { return 'blob:circle-preview' } }
  t.after(() => {
    globalThis.Image = OriginalImage
    globalThis.Blob = OriginalBlob
    globalThis.document = originalDocument
    globalThis.URL = originalUrl
    globalThis.FileReader = OriginalFileReader
  })
  const blob = await cropAvatarToCircle({ naturalWidth: 400, naturalHeight: 200 }, 256, {
    scale: 1.5, offsetX: 12, offsetY: -8, rotation: 30,
  })
  assert.equal(blob.type, 'image/png')
  assert.deepEqual(drawn[0], [128, 128, 128, 0, Math.PI * 2])
  assert.deepEqual(drawn[1], [-384, -192, 768, 384])
  assert.deepEqual(ops, [
    'save', 'clip', ['translate', 140, 120], ['rotate', Math.PI / 6], 'drawImage', 'restore',
  ])
  // Default transform keeps the centered cover crop used as the starting point.
  await cropAvatarToCircle({ naturalWidth: 400, naturalHeight: 200 })
  assert.deepEqual(drawn[3], [-256, -128, 512, 256])
  globalThis.FileReader = class { readAsDataURL() { this.result = tinyPng; this.onload?.() } }
  const source = await readAvatarSource({ type: 'image/png', size: 10 })
  assert.equal(source.dataUrl, tinyPng)
  assert.equal(source.image.naturalWidth, 400)
  const cropped = await readCroppedAvatarFile({ type: 'image/png', size: 10 })
  assert.equal(cropped.dataUrl, 'blob:circle-preview')
  assert.equal(cropped.blob.type, 'image/png')
  assert.equal(MAX_AVATAR_BYTES, 1024 * 1024)
})
