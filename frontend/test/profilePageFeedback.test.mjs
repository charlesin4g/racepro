// 个人信息页设计反馈回归测试：9 项基础反馈 + 性别 radio 样式/仅男女性别、ITRA 连字符与选填标记清理。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  emptyProfileDetails,
  GENDER_OPTIONS,
  normalizeProfileDetails,
  saveProfileDetails,
  validatePersonalInfo,
} from '../src/data/profile.js'

const source = readFileSync(new URL('../src/pages/Profile.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const genderSection = source.slice(
  source.indexOf('<span className="field-label" id="profile-gender-label">'),
  source.indexOf('htmlFor="profile-age"'),
)
const validForm = {
  nickname: '跑者',
  realName: '张三',
  phone: '13800138000',
  gender: 'male',
  age: '30',
  height: '175',
  idCardInput: '11010519491231002X',
  address: '杭州',
  emergencyContactName: '李四',
  emergencyContactPhone: '13900139000',
}

test('反馈 1：性别改用样式一致的 radio button 组，保留空值语义与保存逻辑', () => {
  assert.doesNotMatch(source, /<select[\s\S]*?id="profile-gender"/)
  assert.doesNotMatch(source, /请选择性别/)
  assert.match(genderSection, /<span className="field-label" id="profile-gender-label">性别<span className="required">\*<\/span><\/span>/)
  assert.match(genderSection, /role="radiogroup"/)
  assert.match(genderSection, /aria-invalid=\{Boolean\(errors\.gender\)\}/)
  assert.match(genderSection, /aria-describedby=\{errors\.gender \? 'profile-gender-error' : undefined\}/)
  assert.match(genderSection, /GENDER_OPTIONS\.map\(\(option, index\) => \(/)
  assert.match(genderSection, /type="radio"/)
  assert.match(genderSection, /name="gender"/)
  assert.match(genderSection, /checked=\{form\.gender === option\.value\}/)
  assert.match(genderSection, /onChange=\{\(event\) => updateField\('gender', event\.target\.value\)\}/)
  assert.match(genderSection, /<span>\{option\.label\}<\/span>/)
  assert.match(genderSection, /id=\{index === 0 \? 'profile-gender' : `profile-gender-\$\{option\.value\}`\}/)
  assert.match(source, /gender: 'profile-gender'/)
  assert.equal(emptyProfileDetails('admin').gender, '')
  assert.deepEqual(validatePersonalInfo({ ...validForm, gender: '' }), { gender: '请选择性别。' })
  for (const option of GENDER_OPTIONS) {
    assert.deepEqual(validatePersonalInfo({ ...validForm, gender: option.value }), {})
  }
})

test('性别 radio 样式覆盖全局 input/glass 规则，选中与未选中清晰可辨', () => {
  const radioInput = css.match(/\.profile-page \.field-block \.profile-radio-option input\[type="radio"\] \{([\s\S]*?)\}/)?.[1] || ''
  assert.match(radioInput, /appearance: none/)
  assert.match(radioInput, /width: 18px; height: 18px/)
  assert.match(radioInput, /padding: 0/)
  assert.match(radioInput, /border: 2px solid var\(--control-border\); border-radius: 50%; background: var\(--surface\)/)
  assert.match(radioInput, /box-shadow: none/)
  assert.match(radioInput, /-webkit-backdrop-filter: none; backdrop-filter: none/)
  assert.match(css, /\.profile-page \.field-block \.profile-radio-group \{\s*display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(css, /\.profile-page \.field-block \.profile-radio-option\.on/)
  assert.match(css, /input\[type="radio"\]:checked::before \{ transform: scale\(1\) \}/)
  assert.match(css, /\.profile-radio-group\[aria-invalid="true"\] \.profile-radio-option/)
})

test('性别仅保留男/女，移除「其他」', () => {
  assert.deepEqual(GENDER_OPTIONS, [
    { value: 'male', label: '男' },
    { value: 'female', label: '女' },
  ])
  assert.doesNotMatch(genderSection, /其他/)
  assert.deepEqual(validatePersonalInfo({ ...validForm, gender: 'other' }), { gender: '请选择性别。' })
  assert.equal(normalizeProfileDetails({ gender: 'other' }, 'admin').gender, '')
  assert.equal(normalizeProfileDetails({ gender: 'female' }, 'admin').gender, 'female')
})

test('ITRA 编号允许字母、数字与连字符（含 itra-8100087），大小写兼容', () => {
  assert.match(source, /<label htmlFor="profile-itra-id">ITRA 编号<\/label>/)
  assert.match(source, /pattern="\[A-Za-z0-9-\]\+"/)
  for (const itraId of ['itra-8100087', 'ITRA-8100087', 'itra-8100087-A1', 'abc123', '']) {
    assert.deepEqual(validatePersonalInfo({ ...validForm, itraId }), {}, itraId)
  }
  for (const itraId of ['itra 8100087', 'itra_8100087', 'itra.8100087']) {
    assert.match(validatePersonalInfo({ ...validForm, itraId }).itraId, /字母、数字和连字符/, itraId)
  }
  assert.equal(normalizeProfileDetails({ itraId: ' itra-8100087 ' }, 'admin').itraId, 'itra-8100087')
})

test('ITRA 编号含连字符的值随保存请求提交', async (t) => {
  const originalFetch = globalThis.fetch
  let submitted = null
  globalThis.fetch = async (url, options = {}) => {
    submitted = { url, body: JSON.parse(options.body) }
    return { ok: true, json: async () => ({ ...submitted.body, hasIdCard: true, idCardMasked: '1101**********002X' }) }
  }
  t.after(() => { globalThis.fetch = originalFetch })
  await saveProfileDetails({ ...validForm, itraId: 'itra-8100087' })
  assert.equal(submitted.url, '/api/v1/profile')
  assert.equal(submitted.body.itraId, 'itra-8100087')
})

test('反馈 2、3：ITRA 标签去掉选填标记，去掉单场表现分提示', () => {
  assert.match(source, /<label htmlFor="profile-itra-index">ITRA 分数<\/label>/)
  assert.match(source, /<label htmlFor="profile-itra-score">ITRA 历史最高表现分<\/label>/)
  assert.doesNotMatch(source, /ITRA 指数/)
  assert.doesNotMatch(source, /单场比赛的表现分请在对应的越野赛事成绩中填写/)
  assert.doesNotMatch(source, /（选填）|\(选填\)/)
  assert.doesNotMatch(source, /选填/)
})

test('反馈 4–9：移除各区块描述性文案，保留表单标题与身份证脱敏编辑能力', () => {
  for (const removed of [
    '完善真实身份、联系方式与紧急联系人信息，用于赛事报名与安全联络。',
    '头像与昵称展示在账号菜单，姓名、性别、年龄与身高用于赛事服务与物资准备；ITRA 编号、指数与历史最高表现分为选填，用于越野赛事分组参考。',
    '身份证号仅用于赛事报名身份核验；保存后服务端与页面只展示脱敏号码，不写入浏览器本地缓存。',
    '为保护隐私仅展示脱敏号码；如需修改，请重新输入完整 18 位号码。',
    '用于接收赛事通知与邮寄参赛物资，请确保手机号准确有效。',
    '紧急联系人仅在赛事期间发生紧急情况时联络使用，建议填写不同住址的亲友。',
  ]) {
    assert.doesNotMatch(source, new RegExp(removed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
  assert.doesNotMatch(source, /form-section-desc/)
  assert.match(source, /<h1>个人信息维护<\/h1>/)
  assert.match(source, /<h2><span className="step">1<\/span> 基本资料<\/h2>/)
  assert.match(source, /<h2><span className="step">2<\/span> 身份证件<\/h2>/)
  assert.match(source, /<h2><span className="step">3<\/span> 联系方式与地址<\/h2>/)
  assert.match(source, /<h2><span className="step">4<\/span> 紧急联系人<\/h2>/)

  assert.match(source, /details\.hasIdCard && !editingIdCard/)
  assert.match(source, /details\.idCardMasked \|\| '已填写'/)
  assert.match(source, /onClick=\{startEditIdCard\}/)
  assert.match(source, /更换身份证号/)
  assert.match(source, /id="profile-id-card"/)
  assert.match(source, /placeholder="请输入 18 位居民身份证号"/)
  assert.match(source, /const needsIdCard = !details\.hasIdCard \|\| editingIdCard/)
  assert.match(source, /if \(needsIdCard\) payload\.idCard = idCardInput\.trim\(\)\.toUpperCase\(\)/)
  assert.match(source, /function startEditIdCard\(\)/)
  assert.match(source, /function cancelEditIdCard\(\)/)

  const masked = normalizeProfileDetails({
    hasIdCard: true,
    idCardMasked: '1101**********002X',
    idCard: validForm.idCardInput,
  }, 'admin')
  assert.equal(masked.hasIdCard, true)
  assert.equal(masked.idCardMasked, '1101**********002X')
  assert.equal(masked.idCard, undefined)
})
