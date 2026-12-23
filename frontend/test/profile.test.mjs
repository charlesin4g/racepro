import test from 'node:test'
import assert from 'node:assert/strict'
import {
  avatarInitial,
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
  await assert.rejects(() => readAvatarFile({ type: 'image/png', size: 300 * 1024 }), /256 KB/)
  const result = await readAvatarFile({ type: 'image/png', size: tinyPng.length })
  assert.equal(result, tinyPng)
  await assert.rejects(() => readAvatarFile({ type: 'image/png', size: 10, error: true }), /读取图片失败/)
})

test('avatarInitial uses the first character of nickname or username', () => {
  assert.equal(avatarInitial({ nickname: 'alice' }, 'admin'), 'A')
  assert.equal(avatarInitial({ nickname: '' }, 'bob'), 'B')
  assert.equal(avatarInitial({}, ''), '?')
})
