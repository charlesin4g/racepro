// 个人成绩查看卡片按编辑表单分组展示的设计反馈回归测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { hasResultValue } from '../src/data/resultPresentation.js'

const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const resultsSection = source.slice(source.indexOf('function RaceResults'), source.indexOf('function RacePhotos'))
const formSection = source.slice(source.indexOf('function ResultForm'), source.indexOf('function RaceResults'))
const viewCard = resultsSection.slice(resultsSection.indexOf('<li key={record.id} className="personal-result-card">'))
const viewSections = [...viewCard.matchAll(/<section className="personal-result-section[^"]*" aria-label="([^"]+)">\s*<h4 className="personal-result-section-title">([^<]+)<\/h4>/g)]
  .map((match) => ({ ariaLabel: match[1], title: match[2] }))
const formTitles = [...formSection.matchAll(/className="personal-result-section-title">([^<]+)</g)].map((match) => match[1])

test('查看卡片与编辑表单使用一致的分组标题和顺序', () => {
  assert.deepEqual(formTitles, ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.deepEqual(viewSections.map((section) => section.title), ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.deepEqual(viewSections.map((section) => section.ariaLabel), ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.match(viewCard, /<section className="personal-result-section personal-result-section-actions" aria-label="备注与操作">/)
  assert.equal((viewCard.match(/<section className="personal-result-section/g) || []).length, 5)
})

test('查看卡片保留赛事标题、日期、状态、组别与号码', () => {
  assert.match(viewCard, /<div className="personal-result-card-head">[\s\S]*?<h3>\{record\.raceName \|\| '未命名赛事'\}<\/h3>/)
  assert.match(viewCard, /<span><IconCalendar size=\{14\} \/> \{record\.eventDate\}<\/span>/)
  assert.match(viewCard, /<span className=\{`pill \$\{status\.tone\}`\}>\{status\.label\}<\/span>/)
  const basicSection = viewCard.match(/<section className="personal-result-section" aria-label="完赛信息与参赛组别">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(viewCard, /\{\(hasGroupName \|\| hasBibNo\) && \(\s*<section className="personal-result-section" aria-label="完赛信息与参赛组别">/)
  assert.match(basicSection, /\{hasGroupName && \(\s*<div className="personal-result-group">\s*<span className="personal-result-group-label">参赛组别<\/span>\s*<span className="personal-result-group-name">\{record\.groupName\}<\/span>/)
  assert.match(basicSection, /\{hasBibNo && \(\s*<div className="personal-result-metric">\s*<span className="personal-result-metric-label">参赛号码<\/span>\s*<strong className="personal-result-metric-value">\{record\.bibNo\}<\/strong>/)
  assert.doesNotMatch(viewCard, /未填写/)
  assert.doesNotMatch(viewCard, /号码 \{record\.bibNo\}/)
})

test('参赛组别与号码均为空时隐藏整个完赛信息分组，单项有值时仍展示该项', () => {
  const basicSection = viewCard.match(/<section className="personal-result-section" aria-label="完赛信息与参赛组别">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(resultsSection, /const hasGroupName = hasResultValue\(record\.groupName\)/)
  assert.match(resultsSection, /const hasBibNo = hasResultValue\(record\.bibNo\)/)
  assert.doesNotMatch(basicSection, /'未填写'/)
})

test('成绩与时间独立分组，仅在有值时展示，不出现「—」占位', () => {
  const timeSection = viewCard.match(/<section className="personal-result-section" aria-label="成绩与时间">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(viewCard, /\{\(hasGunTime \|\| hasNetTime\) && \(\s*<section className="personal-result-section" aria-label="成绩与时间">/)
  assert.match(timeSection, /<IconClock size=\{14\} \/> 枪声成绩/)
  assert.match(timeSection, /\{record\.gunTime\}/)
  assert.match(timeSection, /<IconClock size=\{14\} \/> 净成绩/)
  assert.match(timeSection, /\{record\.netTime \|\| record\.finishTime\}/)
  assert.doesNotMatch(viewCard, /\|\| '—'/)
  assert.match(resultsSection, /const hasGunTime = hasResultValue\(record\.gunTime\)/)
  assert.match(resultsSection, /const hasNetTime = hasResultValue\(record\.netTime \|\| record\.finishTime\)/)
})

test('越野数据分组保留净距离/净爬升/净下降/ITRA/GPX 状态、上传与地图', () => {
  const trailSection = viewCard.match(/<section className="personal-result-section" aria-label="越野数据">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(resultsSection, /const isTrailRecord = isTrail \|\| record\.raceType === 'trail'/)
  assert.match(viewCard, /\{isTrailRecord && \(\s*<section className="personal-result-section" aria-label="越野数据">/)
  assert.match(trailSection, /<IconRoute size=\{14\} \/> 净距离/)
  assert.match(trailSection, /\{Number\(record\.netDistanceKm\)\} km/)
  assert.match(trailSection, /<IconMountain size=\{14\} \/> 净爬升/)
  assert.match(trailSection, /\{Number\(record\.elevationGainM\)\} m/)
  assert.match(trailSection, /<IconMountain size=\{14\} \/> 净下降/)
  assert.match(trailSection, /\{Number\(record\.elevationLossM\)\} m/)
  assert.match(trailSection, /ITRA 表现分/)
  assert.match(trailSection, /\{Number\(record\.itraScore\)\}/)
  assert.match(trailSection, /\{trackUrl && \(\s*<div className="personal-result-track-status">[\s\S]*?<IconRoute size=\{14\} \/> GPX 轨迹/)
  assert.match(trailSection, /<a className="btn" href=\{trackUrl\} download=\{record\.trackName \|\| 'track\.gpx'\}>/)
  assert.match(trailSection, /aria-label="删除轨迹文件"/)
  assert.doesNotMatch(trailSection, /未上传/)
  assert.match(trailSection, /上传 \/ 替换 GPX 轨迹/)
  assert.match(trailSection, /onChange=\{\(event\) => pickTrack\(record\.id, event\)\}/)
  assert.match(trailSection, /<TrackMap trackUrl=\{trackMapUrl\(record\)\} trackName=\{record\.trackName\} defaultOpen \/>/)
  assert.equal((source.match(/ITRA 表现分/g) || []).length, 3)
  assert.match(trailSection, /\)\}\s*<div className="personal-result-track-upload">/)
})

test('GPX 未上传时隐藏状态行与地图，仍保留可用的上传按钮', () => {
  const trailSection = viewCard.match(/<section className="personal-result-section" aria-label="越野数据">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(trailSection, /\{trackUrl && \(/)
  assert.doesNotMatch(trailSection, /未上传/)
  assert.match(trailSection, /<div className="personal-result-track-upload">/)
  assert.doesNotMatch(trailSection, /\{trackUrl \? \(/)
})

test('名次独立分组，备注与编辑/删除操作保留', () => {
  assert.match(viewCard, /\{hasRank && \(\s*<section className="personal-result-section" aria-label="名次">/)
  const rankSection = viewCard.match(/<section className="personal-result-section" aria-label="名次">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(rankSection, /总名次[\s\S]*?\{formatRank\(record\.rankOverall\)\}/)
  assert.match(rankSection, /性别名次[\s\S]*?\{formatRank\(record\.rankGender\)\}/)
  assert.match(rankSection, /组别名次[\s\S]*?\{formatRank\(record\.rankGroup\)\}/)
  assert.match(viewCard, /\{record\.notes && <p className="personal-result-notes-text">备注：\{record\.notes\}<\/p>\}/)
  assert.match(viewCard, /<button type="button" className="btn" onClick=\{\(\) => openEdit\(record\)\}>/)
  assert.match(viewCard, /<button type="button" className="btn danger" onClick=\{\(\) => remove\(record\)\}>/)
})

test('空值判定避免空字段渲染「—」占位，语义与数值 0 保持一致', () => {
  assert.equal(hasResultValue(null), false)
  assert.equal(hasResultValue(undefined), false)
  assert.equal(hasResultValue(''), false)
  assert.equal(hasResultValue('   '), false)
  assert.equal(hasResultValue(0), true)
  assert.equal(hasResultValue('0'), true)
  assert.equal(hasResultValue('B0325'), true)
  assert.match(resultsSection, /const hasRank = hasResultValue\(record\.rankOverall\) \|\| hasResultValue\(record\.rankGender\) \|\| hasResultValue\(record\.rankGroup\)/)
  assert.match(resultsSection, /const hasTrailData = hasResultValue\(record\.netDistanceKm\)/)
})

test('查看卡片复用分组分隔样式并适配窄屏', () => {
  assert.match(css, /\.personal-result-card > \.personal-result-card-head \+ \.personal-result-section \{ padding-top: 0; border-top: none \}/)
  assert.match(css, /\.personal-result-card \.personal-result-group \{ grid-column: 1 \/ -1; min-height: 52px \}/)
  assert.match(css, /\.personal-result-card \.personal-result-metrics,\s*\.personal-result-card \.personal-result-trail-metrics,\s*\.personal-result-card \.personal-result-trail-metrics-five \{ grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 210px\), 1fr\)\) \}/)
  assert.match(css, /@media \(max-width: 680px\) \{[\s\S]*?\.personal-result-metrics, \.personal-result-trail-metrics, \.personal-result-trail-metrics-five,\s*\.personal-result-card \.personal-result-metrics, \.personal-result-card \.personal-result-trail-metrics,\s*\.personal-result-card \.personal-result-trail-metrics-five \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) \}/)
})

test('MyRaceDetail.jsx 通过 JSX 语法校验', () => {
  assert.doesNotThrow(() => transformSync(source, { loader: 'jsx', jsx: 'automatic' }))
})
