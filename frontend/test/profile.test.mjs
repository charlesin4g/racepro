import test from 'node:test'
import assert from 'node:assert/strict'
import {
  avatarInitial,
  avatarCropPreviewStyle,
  avatarKeyValue,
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
  emptyProfileDetails,
  normalizeProfileDetails,
  validatePersonalInfo,
  validatePhone,
  validateIdCard,
  isValidIdCard,
  fetchProfileDetails,
  saveProfileDetails,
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

test('avatarSrc normalizes legacy S3 URLs to the site proxy and preserves other legacy values', () => {
  const key = 'avatars/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png'
  const proxy = '/api/v1/avatars/' + key.slice('avatars/'.length)
  assert.equal(avatarSrc(tinyPng), tinyPng)
  assert.equal(avatarSrc('/api/v1/avatars/a.png'), '/api/v1/avatars/a.png')
  assert.equal(avatarSrc('/uploads/old.png'), '/uploads/old.png')
  assert.equal(avatarSrc('https://cdn.example.com/old.png'), 'https://cdn.example.com/old.png')
  for (const legacy of [
    'https://s3api.rustfs.charlesin4g.icu/' + key,
    'https://s3api.rustfs.charlesin4g.icu/racepro/' + key + '?X-Amz-Signature=example',
    'http://192.168.3.42:9000/racepro/' + key + '#frag',
  ]) {
    assert.equal(avatarSrc(legacy), proxy)
    assert.equal(avatarKeyValue(legacy), key)
    assert.deepEqual(normalizeProfile({ nickname: '跑者', avatar: legacy }, 'admin'), { nickname: '跑者', avatar: proxy })
  }
  const storage = memoryStorage()
  storage.setItem(profileKey('admin'), JSON.stringify({ nickname: '老用户', avatar: 'https://s3api.rustfs.charlesin4g.icu/racepro/' + key }))
  assert.deepEqual(loadProfile(storage, 'admin'), { nickname: '老用户', avatar: proxy })
  assert.equal(avatarSrc('https://s3api.rustfs.charlesin4g.icu/racepro/avatars/%2E%2E%2Fother.png'), 'https://s3api.rustfs.charlesin4g.icu/racepro/avatars/%2E%2E%2Fother.png')
  assert.equal(avatarSrc('javascript:alert(1)'), '')
  assert.equal(avatarSrc(null), '')
})

test('profile API uses proxy avatar URL and uploads multipart image', async (t) => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options })
    if (url === '/api/v1/profile' && !options.method)
      return { ok: true, json: async () => ({ nickname: '越野跑者', avatar: '/api/v1/avatars/a/b.png', avatarKey: 'avatars/a/b.png' }) }
    if (url === '/api/v1/profile' && options.method === 'PUT') {
      assert.equal(JSON.parse(options.body).avatar, 'avatars/a/b.png')
      return { ok: true, json: async () => ({ nickname: '越野跑者', avatar: '/api/v1/avatars/a/b.png', avatarKey: 'avatars/a/b.png' }) }
    }
    if (url === '/api/v1/profile/avatar')
      return { ok: true, json: async () => ({ avatar: 'avatars/a/b.png', avatarUrl: '/api/v1/avatars/a/b.png' }) }
    return { ok: false, status: 500, json: async () => ({ error: '服务异常' }) }
  }
  t.after(() => { globalThis.fetch = originalFetch })
  assert.deepEqual(await fetchProfile(), { nickname: '越野跑者', avatar: '/api/v1/avatars/a/b.png', avatarKey: 'avatars/a/b.png' })
  const result = await uploadAvatarFile({ type: 'image/png', size: 1 })
  assert.equal(result.avatar, '/api/v1/avatars/a/b.png')
  assert.equal(result.key, 'avatars/a/b.png')
  assert.equal(calls[1].options.method, 'POST')
  assert.ok(calls[1].options.body instanceof FormData)
  assert.ok(calls[1].options.body.has('avatar'))
  assert.deepEqual(await saveServerProfile({ nickname: '越野跑者', avatarKey: result.key }),
    { nickname: '越野跑者', avatar: '/api/v1/avatars/a/b.png', avatarKey: 'avatars/a/b.png' })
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

test('crop preview matches export geometry for landscape, portrait, square and rotation', async (t) => {
  const originalDocument = globalThis.document
  let drawn, center, angle
  const ctx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, clip() {}, arc() {},
    translate(x, y) { center = [x, y] }, rotate(value) { angle = value },
    drawImage(_image, ...args) { drawn = args },
  }
  globalThis.document = { createElement: () => ({ getContext: () => ctx, toBlob: cb => cb(new Blob(['png'], { type: 'image/png' })) }) }
  t.after(() => { globalThis.document = originalDocument })
  for (const [width, height] of [[400, 200], [200, 400], [300, 300]]) {
    for (const rotation of [0, 45, -90]) {
      const image = { naturalWidth: width, naturalHeight: height }
      const transform = { scale: 1.5, offsetX: 24, offsetY: -16, rotation }
      const preview = avatarCropPreviewStyle(image, transform)
      await cropAvatarToCircle(image, 256, transform)
      assert.equal(drawn[2] / drawn[3], width / height)
      assert.equal(parseFloat(preview.width) / parseFloat(preview.height), width / height)
      assert.equal(parseFloat(preview.width) / 100 * 256 * transform.scale, drawn[2])
      assert.equal(parseFloat(preview.height) / 100 * 256 * transform.scale, drawn[3])
      assert.deepEqual([parseFloat(preview.left) / 100 * 256, parseFloat(preview.top) / 100 * 256], center)
      assert.equal(angle, rotation * Math.PI / 180)
      assert.match(preview.transform, new RegExp(`rotate\\(${rotation}deg\\)`))
    }
  }
})

test('personal profile validators cover phone, id card, age, height and required fields', () => {
  const validId = '11010519491231002X'
  assert.equal(isValidIdCard(validId), true)
  assert.equal(isValidIdCard(validId.toLowerCase()), true)
  assert.equal(isValidIdCard('110105194912310021'), false)
  assert.equal(validateIdCard(validId), '')
  assert.match(validateIdCard('abc'), /18 位/)
  assert.equal(validatePhone('13800138000'), '')
  assert.match(validatePhone('12345'), /11 位/)
  const form = {
    nickname: '跑者',
    realName: '张三',
    phone: '13800138000',
    gender: 'male',
    age: '30',
    height: '175',
    idCardInput: validId,
    address: '杭州',
    emergencyContactName: '李四',
    emergencyContactPhone: '13900139000',
  }
  assert.deepEqual(validatePersonalInfo(form), {})
  assert.deepEqual(validatePersonalInfo(form, { hasIdCard: true, editingIdCard: false }), {})
  const empty = validatePersonalInfo({ ...form, nickname: ' ', realName: '', phone: '', gender: '', age: '', height: '', idCardInput: '', emergencyContactName: '', emergencyContactPhone: '' })
  for (const key of ['nickname', 'realName', 'phone', 'gender', 'age', 'height', 'idCard', 'emergencyContactName', 'emergencyContactPhone'])
    assert.ok(empty[key], key)
  assert.match(validatePersonalInfo({ ...form, age: '121' }).age, /1 到 120/)
  assert.match(validatePersonalInfo({ ...form, age: '30.5' }).age, /整数/)
  assert.match(validatePersonalInfo({ ...form, height: '99' }).height, /100 到 250/)
  assert.match(validatePersonalInfo({ ...form, idCardInput: 'bad' }).idCard, /18 位/)
  assert.match(validatePersonalInfo({ ...form, emergencyContactPhone: '123' }).emergencyContactPhone, /11 位/)
  const fresh = emptyProfileDetails('admin')
  assert.equal(fresh.hasIdCard, false)
  assert.equal(fresh.idCardMasked, '')
  const parsed = normalizeProfileDetails({
    nickname: '跑者', avatar: '/api/v1/avatars/a/b.png', avatarKey: 'avatars/a/b.png',
    realName: '张三', phone: '13800138000', gender: 'female', age: 28, height: 168,
    address: '杭州', emergencyContactName: '李四', emergencyContactPhone: '13900139000',
    hasIdCard: true, idCardMasked: '1101**********002X', idCard: validId,
  }, 'admin')
  assert.equal(parsed.gender, 'female')
  assert.equal(parsed.age, 28)
  assert.equal(parsed.hasIdCard, true)
  assert.equal(parsed.idCard, undefined)
  assert.equal(normalizeProfileDetails({ gender: 'bad', age: 999, height: 20 }, 'admin').age, null)
})

test('profile detail API fetches masked fields and only submits new id card', async (t) => {
  const originalFetch = globalThis.fetch
  const calls = []
  const validId = '11010519491231002X'
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options, body: options.body ? JSON.parse(options.body) : null })
    return {
      ok: true,
      json: async () => ({
        nickname: '跑者', avatar: '', avatarKey: '',
        realName: '张三', phone: '13800138000', gender: 'male', age: 30, height: 175,
        address: '杭州', emergencyContactName: '李四', emergencyContactPhone: '13900139000',
        hasIdCard: true, idCardMasked: '1101**********002X',
      }),
    }
  }
  t.after(() => { globalThis.fetch = originalFetch })
  const fetched = await fetchProfileDetails('admin')
  assert.equal(fetched.hasIdCard, true)
  assert.equal(fetched.idCardMasked, '1101**********002X')
  const base = {
    nickname: '跑者', avatar: '', avatarKey: '',
    realName: '张三', phone: '13800138000', gender: 'male', age: '30', height: '175',
    address: '杭州', emergencyContactName: '李四', emergencyContactPhone: '13900139000',
  }
  await saveProfileDetails(base)
  assert.equal(calls.at(-1).body.idCard, undefined)
  assert.equal(calls.at(-1).body.age, 30)
  await saveProfileDetails({ ...base, idCard: validId.toLowerCase() })
  assert.equal(calls.at(-1).body.idCard, validId)
  assert.equal(calls.at(-1).options.method, 'PUT')
})
