import test from 'node:test'
import assert from 'node:assert/strict'
import { rememberLoginReturn, takeLoginReturn, LOGIN_RETURN_KEY } from '../src/data/loginReturn.js'

function storage(initial = {}) {
  const map = new Map(Object.entries(initial))
  globalThis.window = {
    sessionStorage: {
      getItem: (key) => map.has(key) ? map.get(key) : null,
      setItem: (key, value) => map.set(key, String(value)),
      removeItem: (key) => map.delete(key),
    },
  }
  return map
}

test('login return preserves current path, query and hash', () => {
  const map = storage()
  assert.equal(rememberLoginReturn({ pathname: '/', search: '?q=foo', hash: '#my-races' }), '/?q=foo#my-races')
  assert.equal(map.get(LOGIN_RETURN_KEY), '/?q=foo#my-races')
  assert.equal(takeLoginReturn(), '/?q=foo#my-races')
  assert.equal(map.has(LOGIN_RETURN_KEY), false)
})

test('login return falls back to home for register or unsafe targets', () => {
  storage()
  assert.equal(rememberLoginReturn({ pathname: '/', search: '', hash: '#register' }), '/')
  assert.equal(takeLoginReturn(), '/')
  storage({ [LOGIN_RETURN_KEY]: '//evil.example' })
  assert.equal(takeLoginReturn(), '/')
  storage({ [LOGIN_RETURN_KEY]: '/#register' })
  assert.equal(takeLoginReturn(), '/')
})
