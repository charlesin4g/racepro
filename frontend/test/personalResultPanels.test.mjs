// 个人中心「我的成绩」与「赛事照片」面板的 8 项设计反馈回归测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseResultTime, formatResultTime, RESULT_TIME_PATTERN } from '../src/data/resultTime.js'

const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const resultsSection = source.slice(source.indexOf('function RaceResults'), source.indexOf('function RacePhotos'))
const formSection = source.slice(source.indexOf('function ResultForm'), source.indexOf('function RaceResults'))

test('反馈 1：无成绩显示「记录成绩」，已有成绩显示「修正成绩」，不再出现「添加成绩」', () => {
  assert.doesNotMatch(resultsSection, /添加成绩/)
  assert.match(resultsSection, /<IconPlus size=\{16\} \/> 记录成绩/)
  assert.match(resultsSection, /<IconEdit size=\{16\} \/> 修正成绩/)
  assert.match(resultsSection, /results\.length > 0 \? \(\s*<button[^>]*onClick=\{\(\) => openEdit\(results\[0\]\)\}/)
  assert.match(resultsSection, /onClick=\{openCreate\}/)
  assert.match(resultsSection, /暂无成绩记录，可点击上方「记录成绩」录入一条。/)
})

test('反馈 2：点击编辑原地替换该卡片，保存或取消后回到查看状态，不追加卡片', () => {
  assert.match(resultsSection, /function openEdit\(record\) \{\s*setFormOpen\(false\)\s*setEditingId\(record\.id\)/)
  assert.match(resultsSection, /\{formOpen && !editingId && <ResultForm \{\.\.\.formProps\} \/>\}/)
  assert.match(resultsSection, /results\.map\(\(record\) => \{\s*if \(editingId === record\.id\) \{\s*return \(\s*<li key=\{record\.id\} className="personal-result-card personal-result-card-editing">\s*<ResultForm \{\.\.\.formProps\} \/>\s*<\/li>/)
  assert.match(resultsSection, /<li key=\{record\.id\} className="personal-result-card">/)
  assert.match(resultsSection, /function closeForm\(\) \{\s*setFormOpen\(false\)\s*setEditingId\(null\)\s*setFormError\(''\)\s*\}/)
  assert.match(resultsSection, /closeForm\(\)\s*load\(\)/)
  assert.equal((resultsSection.match(/<ResultForm /g) || []).length, 2)
})

test('反馈 3：编辑时参赛组别为整行大组件下拉选择，选项来自赛事组别数据；查看状态仍按原样显示', () => {
  assert.match(resultsSection, /const groupOptions = \[\.\.\.new Set\(\[\s*\.\.\.\(Array\.isArray\(liveRace\?\.groups\)/)
  assert.match(resultsSection, /\.\.\.groups,/)
  assert.match(formSection, /<div className="personal-result-group personal-result-group-field">/)
  assert.match(formSection, /<label htmlFor="result-group" className="personal-result-group-label">参赛组别（可选）<\/label>/)
  assert.match(formSection, /<select\s+id="result-group"\s+className="personal-result-group-name personal-result-group-dropdown"/)
  assert.match(formSection, /<option value="">请选择组别（可选）<\/option>/)
  assert.match(formSection, /groupOptions\.map\(\(name\) => <option key=\{name\} value=\{name\}>\{name\}<\/option>\)/)
  assert.match(resultsSection, /<div className="personal-result-group">\s*<span className="personal-result-group-label">参赛组别<\/span>\s*<span className="personal-result-group-name">\{record\.groupName \|\| '未填写'\}<\/span>/)
})

test('反馈 4：枪声/净成绩使用时间选择器，兼容超过 24 小时的 H:MM:SS 格式', () => {
  assert.match(formSection, /<ResultTimePicker\s+id="result-gun-time"/)
  assert.match(formSection, /<ResultTimePicker\s+id="result-net-time"/)
  const picker = readFileSync(new URL('../src/components/ResultTimePicker.jsx', import.meta.url), 'utf8')
  assert.match(picker, /inputMode="numeric"/)
  assert.match(picker, /key: 'hours', label: '小时', max: 99/)
  assert.match(picker, /key: 'minutes', label: '分钟', max: 59/)
  assert.match(picker, /key: 'seconds', label: '秒', max: 59/)
  assert.doesNotMatch(picker, /<select|result-time-popover|result-time-toggle/)
  assert.match(resultsSection, /incompleteTimes\.gunTime \|\| incompleteTimes\.netTime/)
  assert.doesNotMatch(css, /result-time-popover|result-time-toggle/)
  assert.equal(RESULT_TIME_PATTERN, '\\d{1,2}:[0-5]\\d:[0-5]\\d')
  assert.deepEqual(parseResultTime('30:25:08'), { hours: 30, minutes: 25, seconds: 8 })
  assert.deepEqual(parseResultTime('4:30:00'), { hours: 4, minutes: 30, seconds: 0 })
  assert.deepEqual(parseResultTime(''), { hours: 0, minutes: 0, seconds: 0 })
  assert.equal(formatResultTime(30, 25, 8), '30:25:08')
  assert.equal(formatResultTime(4, 30, 0), '04:30:00')
})

test('反馈 5：带图标/单位的 label 图标与文字保持同一行且不换行', () => {
  const iconLabels = formSection.match(/<label htmlFor="result-[^"]+"><span className="personal-result-label-icon">[\s\S]*?<\/span><\/label>/g) || []
  assert.equal(iconLabels.length, 3)
  assert.match(formSection, /<IconRoute size=\{13\} \/> 净距离 km（可选）/)
  assert.match(formSection, /<IconMountain size=\{13\} \/> 净爬升 m（可选）/)
  assert.match(formSection, /<IconMountain size=\{13\} \/> 净下降 m（可选）/)
  assert.doesNotMatch(formSection, /<label htmlFor="result-[^"]+">\s*<Icon/)
  assert.match(css, /\.personal-result-label-icon \{ display: inline-flex; align-items: center; gap: 4px; white-space: nowrap \}/)
  assert.match(css, /\.personal-result-label-icon svg \{ flex-shrink: 0 \}/)
})

test('反馈 6：完赛状态置顶，仅完赛时展示成绩/名次字段，非完赛清空并保存', () => {
  const basicSection = formSection.match(/<section className="personal-result-section" aria-labelledby="result-section-basic">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(basicSection, /<label htmlFor="result-status">完赛状态<\/label>/)
  assert.match(basicSection, /id="result-status"/)
  assert.match(formSection, /RESULT_STATUSES\.map\(\(status\) => <option key=\{status\.value\} value=\{status\.value\}>\{status\.label\}<\/option>\)/)
  assert.match(formSection, /const finished = form\.status === 'finished'/)
  assert.match(formSection, /\{finished && \(\s*<section className="personal-result-section" aria-labelledby="result-section-time">[\s\S]*?<ResultTimePicker\s+id="result-gun-time"/)
  assert.match(formSection, /<ResultTimePicker\s+id="result-net-time"/)
  assert.match(formSection, /\{finished && \(\s*<section className="personal-result-section" aria-labelledby="result-section-rank">[\s\S]*?<label htmlFor="result-rank-overall">/)
  assert.match(source, /const FINISHED_ONLY_FIELDS = \['gunTime', 'netTime', 'rankOverall', 'rankGender', 'rankGroup', 'itraScore'\]/)
  assert.match(resultsSection, /if \(field === 'status' && value !== 'finished'\) \{\s*for \(const key of FINISHED_ONLY_FIELDS\) next\[key\] = ''\s*\}/)
  assert.match(resultsSection, /const submittedForm = form\.status === 'finished'\s*\? form\s*: \{ \.\.\.form, \.\.\.Object\.fromEntries\(FINISHED_ONLY_FIELDS\.map\(\(key\) => \[key, ''\]\)\) \}/)
  assert.match(resultsSection, /await updateResult\(editingId, submittedForm, isTrail, raceTypeFallback\)/)
  assert.match(resultsSection, /await createResult\(submittedForm, isTrail, raceTypeFallback\)/)
})

test('反馈 7、8：移除成绩和照片面板的隐私说明文字', () => {
  assert.doesNotMatch(source, /成绩仅自己可见/)
  assert.doesNotMatch(source, /不做姓名或身份证号匹配/)
  assert.doesNotMatch(source, /照片仅自己可见/)
  assert.doesNotMatch(source, /单张不超过 8 MB，每场赛事最多/)
  assert.match(resultsSection, /<h2>我的成绩<\/h2>/)
  assert.match(source, /<h2><IconImage size=\{16\} \/> 赛事照片<\/h2>/)
})
