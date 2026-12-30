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
const trackCardSection = source.slice(source.indexOf('function TrackCard'), source.indexOf('function RaceResults'))
const viewCard = resultsSection.slice(resultsSection.indexOf('<li key={record.id} className="personal-result-card">'))
const viewSections = [...viewCard.matchAll(/<section className="personal-result-section[^"]*" aria-label="([^"]+)">\s*<h4 className="personal-result-section-title">([^<]+)<\/h4>/g)]
  .map((match) => ({ ariaLabel: match[1], title: match[2] }))
const formTitles = [...formSection.matchAll(/className="personal-result-section-title">([^<]+)</g)].map((match) => match[1])

test('查看卡片与编辑表单使用一致的分组标题和顺序', () => {
  assert.deepEqual(formTitles, ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.deepEqual(viewSections.map((section) => section.title), ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.deepEqual(viewSections.map((section) => section.ariaLabel), ['完赛信息与参赛组别', '成绩与时间', '越野数据', '名次'])
  assert.match(viewCard, /<section className="personal-result-section personal-result-section-actions" aria-label="操作">/)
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

test('越野数据分组保留净距离/净爬升/净下降/ITRA，并以合并轨迹卡片承载 GPX 状态、地图与分段', () => {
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
  assert.match(trailSection, /\{trackUrl && \(\s*<TrackCard\s+mode="view"\s+trackUrl=\{trackMapUrl\(record\)\}/)
  assert.match(trailSection, /downloadUrl=\{trackUrl\}/)
  assert.match(trailSection, /downloadName=\{record\.trackName \|\| 'track\.gpx'\}/)
  assert.match(trailSection, /splits=\{splitsByResult\[record\.id\]\}/)
  // 查看态不提供删除或上传入口
  assert.doesNotMatch(trailSection, /aria-label="删除轨迹文件"|onDeleteTrack|onTrackFile|type="file"/)
  assert.doesNotMatch(trailSection, /<TrackMap|<TrackSplits/)
  // 合并轨迹卡片只保留一个标题、一个边框容器，包含文件名、provider 徽标、下载与展开入口
  assert.equal((trackCardSection.match(/GPX 轨迹<\/span>/g) || []).length, 1)
  assert.doesNotMatch(trackCardSection, /GPX 轨迹地图/)
  assert.match(trackCardSection, /<span className="track-card-title"><IconRoute size=\{15\} aria-hidden="true" \/> GPX 轨迹<\/span>/)
  assert.match(trackCardSection, /<a\s+className="track-card-download"\s+href=\{downloadUrl\}\s+download=\{downloadName \|\| 'track\.gpx'\}/)
  assert.match(trackCardSection, /\{edit && hasTrack && onDeleteTrack && \(/)
  assert.match(trackCardSection, /\{!edit && downloadUrl && \(/)
  assert.match(trackCardSection, /aria-label="展开地图"/)
  assert.match(trackCardSection, /<TrackMap\s+trackUrl=\{trackUrl\}\s+trackName=\{trackName\}/)
  assert.match(trackCardSection, /<TrackSplits state=\{splits\} onRetry=\{onSplitsRetry\} \/>/)
  assert.equal((source.match(/ITRA 表现分/g) || []).length, 3)
})

test('GPX 未上传时查看卡片隐藏轨迹卡片，不提供上传入口', () => {
  const trailSection = viewCard.match(/<section className="personal-result-section" aria-label="越野数据">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(trailSection, /\{trackUrl && \(\s*<TrackCard/)
  assert.doesNotMatch(trailSection, /未上传/)
  assert.doesNotMatch(trailSection, /type="file"/)
  assert.doesNotMatch(trailSection, /\{trackUrl \? \(/)
})

test('名次独立分组，备注不展示并保留编辑/删除操作', () => {
  assert.match(viewCard, /\{ranks\.length > 0 && \(\s*<section className="personal-result-section" aria-label="名次">/)
  const rankSection = viewCard.match(/<section className="personal-result-section" aria-label="名次">([\s\S]*?)<\/section>/)?.[1] || ''
  assert.match(rankSection, /ranks\.map/)
  assert.doesNotMatch(viewCard, /record\.notes|personal-result-notes-text|备注/)
  assert.match(viewCard, /<button type="button" className="btn" onClick=\{\(\) => openEdit\(record\)\}[^>]*>/)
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
  assert.match(resultsSection, /const ranks = rankMetrics\(record, isTrailRecord\)/)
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
