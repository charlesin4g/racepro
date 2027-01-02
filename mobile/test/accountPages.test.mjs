// P0-1 账号页面契约测试：个人资料 / 设置 / 修改密码 / 强制改密（源码断言 + shared 校验接线）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ALLOWED_IMAGE_TYPES,
  MAX_AVATAR_BYTES,
  PROFILE_LIMITS,
  avatarKeyValue,
  avatarSrc,
  emptyProfileDetails,
  normalizeProfileDetails,
  validatePersonalInfo,
} from '../../shared/profile.js'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

test('shared/profile 校验口径（移动端直接复用）：必填、年龄身高、手机号、身份证、ITRA', () => {
  const empty = emptyProfileDetails('runner')
  assert.equal(empty.nickname, 'runner')
  assert.equal(MAX_AVATAR_BYTES, 1024 * 1024)
  assert.equal(ALLOWED_IMAGE_TYPES.has('image/png'), true)
  assert.equal(ALLOWED_IMAGE_TYPES.has('image/gif'), true)
  assert.equal(ALLOWED_IMAGE_TYPES.has('application/pdf'), false)

  const errors = validatePersonalInfo({ ...empty, idCardInput: '' }, { hasIdCard: false, editingIdCard: false })
  assert.equal(errors.nickname, undefined)
  assert.equal(errors.realName, '请填写姓名。')
  assert.equal(errors.phone, '请填写手机号。')
  assert.equal(errors.gender, '请选择性别。')
  assert.equal(errors.age, '请填写年龄。')
  assert.equal(errors.height, '请填写身高。')
  assert.equal(errors.idCard, '请填写身份证号。')
  assert.equal(errors.emergencyContactName, '请填写紧急联系人姓名。')
  assert.equal(errors.emergencyContactPhone, '请填写紧急联系人手机号。')

  const valid = {
    nickname: '山野跑者',
    realName: '张三',
    phone: '13800138000',
    gender: 'male',
    age: '32',
    height: '178',
    idCardInput: '',
    address: '',
    emergencyContactName: '李四',
    emergencyContactPhone: '13900139000',
    itraId: 'ITRA-123',
    itraIndex: '650',
    itraPerformanceScore: '720.5',
  }
  assert.deepEqual(validatePersonalInfo(valid, { hasIdCard: true, editingIdCard: false }), {})
  // 已登记身份证且未在更换时，不要求重新输入
  assert.deepEqual(validatePersonalInfo({ ...valid, idCardInput: '' }, { hasIdCard: true, editingIdCard: false }), {})
  assert.equal(validatePersonalInfo({ ...valid, idCardInput: '' }, { hasIdCard: true, editingIdCard: true }).idCard, '请填写身份证号。')
  assert.match(validatePersonalInfo({ ...valid, phone: '123' }).phone, /11 位手机号/)
  assert.match(validatePersonalInfo({ ...valid, age: '0' }).age, /年龄应在 1 到 120 岁之间/)
  assert.match(validatePersonalInfo({ ...valid, height: '999' }).height, /身高应在 100 到 250 厘米之间/)
  assert.match(validatePersonalInfo({ ...valid, itraIndex: 'abc' }).itraIndex, /整数/)
  assert.match(validatePersonalInfo({ ...valid, itraPerformanceScore: 'abc' }).itraPerformanceScore, /数字/)

  const normalized = normalizeProfileDetails({
    nickname: ' 跑者 ',
    avatar: 'https://cdn.example.com/avatars/aaaa/bbbb.png',
    hasIdCard: true,
    idCardMasked: '1101**********002X',
    age: 30,
    height: 175,
    itraIndex: 600,
    itraPerformanceScore: 700.555,
  }, 'runner')
  assert.equal(normalized.nickname, '跑者')
  assert.equal(normalized.avatar, '/api/v1/avatars/aaaa/bbbb.png')
  assert.equal(normalized.avatarKey, 'avatars/aaaa/bbbb.png')
  assert.equal(normalized.hasIdCard, true)
  assert.equal(normalized.idCardMasked, '1101**********002X')
  assert.equal(normalized.itraPerformanceScore, 700.56)
  assert.equal(PROFILE_LIMITS.nickname, 32)
  assert.equal(avatarSrc('/api/v1/avatars/avatars/aaaa/bbbb.png'), '/api/v1/avatars/avatars/aaaa/bbbb.png')
  assert.equal(avatarKeyValue('avatars/aaaa/bbbb.png'), 'avatars/aaaa/bbbb.png')
})

test('MobileProfile 复用 shared/profile 校验并完整覆盖字段', () => {
  const source = readSource('pages/MobileProfile.jsx')
  assert.match(source, /from '\.\.\/\.\.\/\.\.\/shared\/profile\.js'/)
  for (const name of [
    'validatePersonalInfo',
    'normalizeProfileDetails',
    'emptyProfileDetails',
    'MAX_AVATAR_BYTES',
    'ALLOWED_IMAGE_TYPES',
    'GENDER_OPTIONS',
    'PROFILE_LIMITS',
    'avatarInitial',
    'avatarSrc',
    'avatarKeyValue',
  ]) {
    assert.ok(source.includes(name), `MobileProfile 缺少 ${name}`)
  }
  for (const field of [
    'm-profile-nickname',
    'm-profile-real-name',
    'm-profile-gender',
    'm-profile-age',
    'm-profile-height',
    'm-profile-itra-id',
    'm-profile-itra-index',
    'm-profile-itra-score',
    'm-profile-id-card',
    'm-profile-phone',
    'm-profile-address',
    'm-profile-emergency-name',
    'm-profile-emergency-phone',
  ]) {
    assert.ok(source.includes(`id="${field}"`) || source.includes(`'${field}'`), `缺少字段 ${field}`)
  }
  assert.match(source, /idCardMasked/)
  assert.match(source, /hasIdCard/)
  assert.match(source, /更换身份证号/)
  assert.match(source, /昵称 \*/)
  assert.match(source, /ITRA 编号/)
  assert.match(source, /ITRA 历史最高表现分/)
  assert.match(source, /紧急联系人手机号 \*/)
})

test('MobileProfile 接口与提示：GET/PUT profile、头像 multipart 字段 avatar、错误与成功反馈', () => {
  const source = readSource('pages/MobileProfile.jsx')
  assert.match(source, /const AVATAR_FIELD = 'avatar'/)
  assert.match(source, /request\('profile'\)/)
  assert.match(source, /request\('profile', \{\s*method: 'PUT'/)
  assert.match(source, /requestMultipart\('profile\/avatar', \{\s*method: 'POST',\s*file,\s*field: AVATAR_FIELD/)
  assert.match(source, /请选择 PNG、JPG、WebP 或 GIF 图片。/)
  assert.match(source, /头像图片不能超过 1024 KB。/)
  assert.match(source, /头像已更新。/)
  assert.match(source, /个人信息已保存。/)
  assert.match(source, /保存失败，请重试。/)
  assert.match(source, /加载个人信息失败。/)
  assert.match(source, /role="alert"/)
  assert.match(source, /role="status"/)
  assert.match(source, /<Navigate to="\/login" replace \/>/)
  assert.match(source, /avatarKeyValue\(form\.avatarKey !== undefined \? form\.avatarKey : \(form\.avatar \|\| ''\)\)/)
  assert.match(source, /if \(idCard\) payload\.idCard = idCard/)
  assert.match(source, /validatePersonalInfo\(\s*\{ \.\.\.form, idCardInput \},\s*\{ hasIdCard: details\.hasIdCard, editingIdCard \}/)
})

test('MobileChangePasswordForm 复用 validatePasswordChange 与 auth.changePassword', () => {
  const form = readSource('components/MobileChangePasswordForm.jsx')
  assert.match(form, /import \{ PASSWORD_MIN, validatePasswordChange \} from '\.\.\/roles'/)
  assert.match(form, /const \{ changePassword \} = useMobileAuth\(\)/)
  assert.match(form, /validatePasswordChange\(\{ currentPassword, newPassword, confirmPassword \}\)/)
  assert.match(form, /await changePassword\(currentPassword, newPassword\)/)
  assert.match(form, /当前密码/)
  assert.match(form, /确认新密码/)
  assert.match(form, /role="alert"/)
  assert.match(form, /aria-invalid/)
  assert.match(form, /修改成功后所有设备上的登录会话都会失效，需要使用新密码重新登录。/)
})

test('MobileSettings：仅修改密码、内嵌表单、无主题切换、未登录跳登录', () => {
  const source = readSource('pages/MobileSettings.jsx')
  assert.match(source, /useDocumentTitle\('设置'\)/)
  assert.match(source, /MobileChangePasswordForm/)
  assert.match(source, /修改密码/)
  assert.match(source, /修改成功后所有设备上的登录会话都会失效/)
  assert.match(source, /<Navigate to="\/login" replace \/>/)
  assert.doesNotMatch(source, /setTheme|data-theme=|<select/)
  assert.doesNotMatch(source, /MobileBottomBar/)
})

test('MobileChangePassword：强制改密文案、退出登录与非强制入口复用同一表单', () => {
  const source = readSource('pages/MobileChangePassword.jsx')
  assert.match(source, /session\.mustChangePassword === true/)
  assert.match(source, /请先修改初始密码/)
  assert.match(source, /你正在使用管理员发放的临时密码。修改为新密码后，该临时密码立即失效；完成修改前无法使用其他功能。/)
  assert.match(source, /idPrefix="forced-password"/)
  assert.match(source, /submitLabel="修改密码并继续"/)
  assert.match(source, /退出登录，换一个账号/)
  assert.match(source, /MobileChangePasswordForm/)
  assert.match(source, /idPrefix="standalone-password"/)
  assert.match(source, /navigate\('\/login'/)
  assert.match(source, /if \(reloggedIn\)/)
  assert.match(source, /<Navigate to="\/login" replace \/>/)
  assert.doesNotMatch(source, /MobileBottomBar/)
})

test('auth.changePassword：POST auth/password 后用新密码自动重新登录，失败清回未登录', () => {
  const source = readSource('auth.jsx')
  assert.match(source, /request\('auth\/password', \{\s*method: 'POST',\s*data: \{ currentPassword, newPassword \}/)
  assert.match(source, /await login\(username, newPassword\)/)
  assert.match(source, /reloggedIn: true/)
  assert.match(source, /reloggedIn: false/)
  assert.match(source, /logout, changePassword/)
  assert.match(source, /finally \{\s*\/\/ 即使网络失败也清理本地登录态/)
})

test('mobile.css 提供账号页面样式：触控目标 ≥44px、focus-visible、角色样式', () => {
  const css = readSource('mobile.css')
  for (const selector of [
    '.mobile-auth-forgot',
    '.mobile-profile-page',
    '.mobile-profile-card',
    '.mobile-profile-avatar',
    '.mobile-gender-option',
    '.mobile-profile-idcard',
    '.mobile-password-form',
    '.mobile-profile-actions',
  ]) {
    assert.ok(css.includes(selector), `缺少样式 ${selector}`)
  }
  assert.match(css, /\.mobile-field label\.mobile-gender-option \{[\s\S]*?min-height: 44px/)
  assert.match(css, /\.mobile-profile-avatar-actions \.mobile-btn \{[\s\S]*?min-height: 44px/)
  assert.match(css, /\.mobile-profile-avatar-actions input:focus-visible \+ \.mobile-btn/)
  assert.match(css, /\.mobile-field label\.mobile-gender-option:has\(input:focus-visible\)/)
})
