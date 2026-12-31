import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ROLES,
  ROUTES,
  canAccess,
  resolveHashRoute,
  validateRegistration,
} from '../src/data/roles.js'

const valid = {
  username: 'TrailRunner',
  password: 'LongEnoughPassword-2026!',
  confirmPassword: 'LongEnoughPassword-2026!',
  nickname: '山野跑者',
  consent: true,
}

test('registration validation mirrors backend field rules', () => {
  assert.deepEqual(validateRegistration(valid), {})
  assert.match(validateRegistration({ ...valid, username: 'ab' }).username, /3 至 64/)
  assert.match(validateRegistration({ ...valid, username: 'bad user' }).username, /字母/)
  assert.match(validateRegistration({ ...valid, password: 'short' }).password, /12 至 256/)
  assert.match(validateRegistration({ ...valid, username: 'samepass-and-longer', password: 'samepass-and-longer' }).password, /不能与账号相同/)
  assert.match(validateRegistration({ ...valid, confirmPassword: 'other' }).confirmPassword, /不一致/)
  assert.match(validateRegistration({ ...valid, nickname: 'x'.repeat(33) }).nickname, /32/)
  assert.match(validateRegistration({ ...valid, consent: false }).consent, /同意/)
  assert.deepEqual(validateRegistration({ ...valid, nickname: '' }), {})
})

test('centralized role matrix matches phase 00 RBAC', () => {
  assert.equal(canAccess(ROUTES.REGISTER, null), true)
  assert.equal(canAccess(ROUTES.REGISTER, ROLES.RUNNER), false)
  assert.equal(canAccess(ROUTES.REGISTER, ROLES.ADMIN), false)
  assert.equal(canAccess(ROUTES.MY_RACES, ROLES.RUNNER), true)
  assert.equal(canAccess(ROUTES.MY_RACES, ROLES.ADMIN), true)
  assert.equal(canAccess(ROUTES.MY_RACES, null), false)
  assert.equal(canAccess(ROUTES.PROFILE, ROLES.RUNNER), true)
  assert.equal(canAccess(ROUTES.PROFILE, ROLES.ADMIN), true)
  assert.equal(canAccess(ROUTES.PROFILE, null), false)
  assert.equal(canAccess(ROUTES.ADMIN, ROLES.ADMIN), true)
  assert.equal(canAccess('/admin/races', ROLES.ADMIN), true)
  assert.equal(canAccess('/admin/races', ROLES.RUNNER), false)
  assert.equal(canAccess(ROUTES.ADMIN, ROLES.RUNNER), false)
  assert.equal(canAccess(ROUTES.HOME, null), true)
})

test('hash route parser preserves existing bookmarks and new register route', () => {
  assert.deepEqual(resolveHashRoute(''), { name: 'home', guard: null, params: {} })
  assert.deepEqual(resolveHashRoute('#register'), { name: 'register', guard: 'guest', params: {} })
  assert.deepEqual(resolveHashRoute('#my-races'), { name: 'my-races', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} })
  assert.deepEqual(resolveHashRoute('#my-race/abc%20def'), {
    name: 'my-race-detail', guard: [ROLES.RUNNER, ROLES.ADMIN], params: { raceId: 'abc def' },
  })
  assert.equal(resolveHashRoute('#unknown').name, 'unknown')
})

test('#releases hash route is public and has no role guard', () => {
  assert.equal(ROUTES.RELEASES, '/#releases')
  assert.deepEqual(resolveHashRoute('#releases'), { name: 'releases', guard: null, params: {} })
  assert.deepEqual(resolveHashRoute('releases'), { name: 'releases', guard: null, params: {} })
  assert.equal(canAccess(ROUTES.RELEASES, null), true)
  assert.equal(canAccess(ROUTES.RELEASES, ROLES.RUNNER), true)
  assert.equal(canAccess(ROUTES.RELEASES, ROLES.ADMIN), true)
})
