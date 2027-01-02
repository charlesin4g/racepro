// 单格时间输入纯函数：解析规则、掩码、逐键编辑序列、边界与中文读数。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyResultTimeInputEdit,
  formatCanonicalResultTime,
  formatResultTimeReading,
  maskResultTimeDigits,
  parseResultTimeInput,
  resultTimeInputState,
} from '../src/data/resultTimeInput.js'

function typeDigits(text) {
  let state = { text: '', mode: 'digits' }
  const seen = []
  for (const ch of text) {
    const domValue = state.text + ch
    const next = applyResultTimeInputEdit(state, domValue, domValue.length)
    state = { text: next.text, mode: next.mode }
    seen.push({ text: state.text, caret: next.caret })
  }
  return { state, seen }
}

test('解析：分隔符 3 段/2 段/1 段分别对应 时:分:秒、分:秒、秒', () => {
  const full = parseResultTimeInput('3:45:12')
  assert.equal(full.status, 'valid')
  assert.deepEqual([full.hours, full.minutes, full.seconds], [3, 45, 12])
  assert.equal(full.canonical, '3:45:12')

  const two = parseResultTimeInput('45:12')
  assert.equal(two.status, 'valid')
  assert.deepEqual([two.hours, two.minutes, two.seconds], [0, 45, 12])
  assert.equal(two.canonical, '0:45:12')
  assert.equal(two.display, '45:12')

  const single = parseResultTimeInput('45')
  assert.equal(single.status, 'valid')
  assert.deepEqual([single.hours, single.minutes, single.seconds], [0, 0, 45])
  assert.equal(single.canonical, '0:00:45')
})

test('解析：全角冒号、引号、h/m/s、时/分/秒、中文全称与空格分隔', () => {
  for (const input of ['3：45：12', '3h45m12s', '3时45分12秒', '3 小时 45 分 12 秒', '3H45M12S', '3 45 12']) {
    const parsed = parseResultTimeInput(input)
    assert.equal(parsed.status, 'valid', input)
    assert.equal(parsed.canonical, '3:45:12', input)
  }
  const quoted = parseResultTimeInput('3\'45"12')
  assert.equal(quoted.status, 'valid')
  assert.equal(quoted.canonical, '3:45:12')
  assert.equal(parseResultTimeInput('3：45').canonical, '0:03:45')
  assert.equal(parseResultTimeInput('45m12s').canonical, '0:45:12')
  assert.equal(parseResultTimeInput('3h45m').canonical, '3:45:00')
  assert.equal(parseResultTimeInput('45 秒').canonical, '0:00:45')
})

test('解析：纯数字按末两位为秒推断（≤2 位秒，3–4 位分:秒，5–6 位时:分:秒）', () => {
  assert.equal(parseResultTimeInput('5').canonical, '0:00:05')
  assert.equal(parseResultTimeInput('45').canonical, '0:00:45')
  assert.equal(parseResultTimeInput('452').canonical, '0:04:52')
  assert.equal(parseResultTimeInput('1345').canonical, '0:13:45')
  assert.equal(parseResultTimeInput('34512').canonical, '3:45:12')
  assert.equal(parseResultTimeInput('345121').canonical, '34:51:21')
  assert.equal(parseResultTimeInput('452').display, '4:52')
  assert.equal(parseResultTimeInput('1345').display, '13:45')
  assert.equal(parseResultTimeInput('34512').display, '3:45:12')
})

test('解析：边界值与超 24 小时（99:59:59）合法', () => {
  assert.equal(parseResultTimeInput('0:00:00').status, 'valid')
  assert.equal(parseResultTimeInput('0:00:00').canonical, '0:00:00')
  assert.equal(parseResultTimeInput('99:59:59').status, 'valid')
  assert.equal(parseResultTimeInput('30:25:08').canonical, '30:25:08')
  assert.equal(formatCanonicalResultTime(30, 5, 8), '30:05:08')
})

test('解析：空值、未完成与非法范围给出明确状态和行内说明', () => {
  assert.equal(parseResultTimeInput('').status, 'empty')
  assert.equal(parseResultTimeInput('   ').status, 'empty')

  const minutes = parseResultTimeInput('3:75:12')
  assert.equal(minutes.status, 'invalid')
  assert.equal(minutes.error, '分钟需为 00–59。')
  assert.equal(minutes.errorField, 'minutes')
  assert.equal(minutes.display, '3:75:12')

  const seconds = parseResultTimeInput('3:45:75')
  assert.equal(seconds.status, 'invalid')
  assert.equal(seconds.error, '秒需为 00–59。')
  assert.equal(seconds.errorField, 'seconds')

  const hours = parseResultTimeInput('100:00:00')
  assert.equal(hours.status, 'invalid')
  assert.equal(hours.error, '小时需为 0–99。')
  assert.equal(hours.errorField, 'hours')

  const pureSeconds = parseResultTimeInput('99')
  assert.equal(pureSeconds.status, 'invalid')
  assert.equal(pureSeconds.error, '秒需为 00–59。')

  const tooLong = parseResultTimeInput('1234567')
  assert.equal(tooLong.status, 'invalid')
  assert.equal(tooLong.errorField, 'format')

  const junk = parseResultTimeInput('乱码abc')
  assert.equal(junk.status, 'invalid')
  assert.equal(junk.errorField, 'format')
  assert.equal(junk.display, '乱码abc')

  for (const partial of ['3:', '3:45:', ':45:12', '3::12']) {
    const parsed = parseResultTimeInput(partial)
    assert.equal(parsed.status, 'incomplete', partial)
    assert.equal(parsed.canonical, '', partial)
    assert.equal(parsed.error, '请填写完整的时间，例如 3:45:12。')
  }
})

test('中文读数：省略为 0 的高位单位，0:00:00 读作 0 秒', () => {
  assert.equal(formatResultTimeReading(parseResultTimeInput('3:45:12')), '3 小时 45 分 12 秒')
  assert.equal(formatResultTimeReading(parseResultTimeInput('45:12')), '45 分 12 秒')
  assert.equal(formatResultTimeReading(parseResultTimeInput('45')), '45 秒')
  assert.equal(formatResultTimeReading(parseResultTimeInput('0:00:00')), '0 秒')
  assert.equal(formatResultTimeReading(parseResultTimeInput('3:00:00')), '3 小时 0 分 0 秒')
  assert.equal(formatResultTimeReading(null), '')
  assert.equal(formatResultTimeReading({ hours: null, minutes: null, seconds: null }), '')
})

test('数字掩码：≤2 位秒、3–4 位分:秒、5–6 位时:分:秒', () => {
  assert.equal(maskResultTimeDigits(''), '')
  assert.equal(maskResultTimeDigits('3'), '3')
  assert.equal(maskResultTimeDigits('45'), '45')
  assert.equal(maskResultTimeDigits('452'), '4:52')
  assert.equal(maskResultTimeDigits('1345'), '13:45')
  assert.equal(maskResultTimeDigits('34512'), '3:45:12')
  assert.equal(maskResultTimeDigits('345121'), '34:51:21')
  assert.equal(maskResultTimeDigits('a3b45c12d'), '3:45:12')
  assert.equal(maskResultTimeDigits('1234567'), '12:34:56')
})

test('逐键键入 34512：自动补冒号，光标始终落在末尾', () => {
  const { state, seen } = typeDigits('34512')
  assert.deepEqual(seen.map((entry) => entry.text), ['3', '34', '3:45', '34:51', '3:45:12'])
  assert.deepEqual(seen.map((entry) => entry.caret), [1, 2, 4, 5, 7])
  assert.equal(state.text, '3:45:12')
  assert.equal(parseResultTimeInput(state.text).canonical, '3:45:12')
})

test('逐键键入 6 位纯数字得到时:分:秒，第 7 位被拒绝且不吞位', () => {
  const { state } = typeDigits('345121')
  assert.equal(state.text, '34:51:21')
  assert.equal(parseResultTimeInput(state.text).canonical, '34:51:21')
  const overflow = applyResultTimeInputEdit(state, '34:51:211', 9)
  assert.equal(overflow.text, '34:51:21')
  assert.equal(overflow.caret, 8)
})

test('在规范值上逐位删除/追加：不跳位、不吞位、不把 3:45:12 变成 34:51', () => {
  // 键入得到 3:45:12 后继续退格，应按字段删除而不是退回纯数字重排。
  const typed = typeDigits('34512').state
  let next = applyResultTimeInputEdit(typed, '3:45:1', 6)
  assert.equal(next.text, '3:45:1')
  assert.equal(next.mode, 'structured')
  assert.equal(next.caret, 6)
  assert.equal(parseResultTimeInput(next.text).canonical, '3:45:01')

  next = applyResultTimeInputEdit({ text: next.text, mode: next.mode }, '3:45:13', 7)
  assert.equal(next.text, '3:45:13')
  assert.equal(parseResultTimeInput(next.text).canonical, '3:45:13')

  // 规范值（外部回填）上的逐位退格：3:45:12 → 3:45:1 → 3:45:，顺序字符不重排。
  let state = resultTimeInputState('3:45:12')
  assert.deepEqual(state, { text: '3:45:12', mode: 'structured' })
  let edited = applyResultTimeInputEdit(state, '3:45:1', 6)
  state = { text: edited.text, mode: edited.mode }
  assert.equal(state.text, '3:45:1')
  edited = applyResultTimeInputEdit(state, '3:45:', 5)
  state = { text: edited.text, mode: edited.mode }
  assert.equal(state.text, '3:45:')
  // 光标停在分隔符后退格：不吞数字、文本不变，只把光标移到冒号前。
  edited = applyResultTimeInputEdit(state, '3:45', 4)
  assert.equal(edited.text, '3:45:')
  assert.equal(edited.caret, 4)
  // 随后退格删除 45 秒的 5：3:4:，不会变成 34。
  edited = applyResultTimeInputEdit({ text: '3:45:', mode: 'structured' }, '3:4:', 3)
  assert.equal(edited.text, '3:4:')
  assert.equal(edited.caret, 3)

  // 删除中间的 5：3:45:12 → 3:4:12，其余位不动。
  const mid = applyResultTimeInputEdit({ text: '3:45:12', mode: 'structured' }, '3:4:12', 3)
  assert.equal(mid.text, '3:4:12')
  assert.equal(parseResultTimeInput(mid.text).canonical, '3:04:12')
})

test('规范值上追加溢出的位被拒绝；删除分隔符只移动光标不吞数字', () => {
  const rejected = applyResultTimeInputEdit({ text: '3:45:12', mode: 'structured' }, '3:45:123', 8)
  assert.equal(rejected.text, '3:45:12')
  assert.equal(rejected.caret, 7)

  // 退格删掉冒号（DOM 给出 345:12）：恢复原值并把光标移到冒号前。
  const separator = applyResultTimeInputEdit({ text: '3:45:12', mode: 'structured' }, '345:12', 5)
  assert.equal(separator.text, '3:45:12')
  assert.equal(separator.caret, 1)

  // 选中秒数替换为一位数字。
  const replaced = applyResultTimeInputEdit({ text: '3:45:12', mode: 'structured' }, '3:45:9', 6)
  assert.equal(replaced.text, '3:45:9')
  assert.equal(parseResultTimeInput(replaced.text).canonical, '3:45:09')
})

test('粘贴：成绩单原文与带单位写法直接解析成规范输入，非法时保留原文待修正', () => {
  const cases = [
    ['3 小时 45 分 12 秒', '3:45:12'],
    ['3h45m12s', '3:45:12'],
    ['3\'45"12', '3:45:12'],
    ['3：45：12', '3:45:12'],
    ['45:12', '45:12'],
    ['23000', '2:30:00'],
  ]
  for (const [raw, expected] of cases) {
    const next = applyResultTimeInputEdit({ text: '', mode: 'digits' }, raw, raw.length)
    assert.equal(next.text, expected, raw)
    assert.equal(next.mode, 'structured', raw)
    assert.equal(next.caret, expected.length, raw)
  }
  const invalid = applyResultTimeInputEdit({ text: '', mode: 'digits' }, '3:75:12', 7)
  assert.equal(invalid.text, '3:75:12')
  assert.equal(parseResultTimeInput(invalid.text).status, 'invalid')
  assert.equal(parseResultTimeInput(invalid.text).error, '分钟需为 00–59。')

  const junkPaste = applyResultTimeInputEdit({ text: '', mode: 'digits' }, '3小时45分', 6)
  assert.equal(junkPaste.text, '3:45:00')
  assert.equal(junkPaste.mode, 'structured')
})

test('外部值同步状态：历史 03:30:00 显示规范值 3:30:00，空值从纯数字键入开始', () => {
  assert.deepEqual(resultTimeInputState(''), { text: '', mode: 'digits' })
  assert.deepEqual(resultTimeInputState('03:30:00'), { text: '3:30:00', mode: 'structured' })
  assert.deepEqual(resultTimeInputState('3:45:12'), { text: '3:45:12', mode: 'structured' })
  assert.deepEqual(resultTimeInputState('3:75:12'), { text: '3:75:12', mode: 'structured' })
})
