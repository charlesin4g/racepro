import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cardLocation, shortRaceLocation } from '../src/data/raceLocation.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('普通省份+城市只保留省·市，保留原有中点分隔格式', () => {
  assert.equal(shortRaceLocation('江苏 · 无锡'), '江苏 · 无锡')
  assert.equal(shortRaceLocation('江苏·无锡'), '江苏·无锡')
  assert.equal(shortRaceLocation('浙江·杭州', '浙江'), '浙江·杭州')
  assert.equal(shortRaceLocation('浙江省·丽江市'), '浙江·丽江')
  assert.equal(shortRaceLocation('江苏 · 无锡市锡山区'), '江苏 · 无锡')
  assert.equal(shortRaceLocation('山东 · 青岛市胶州市 · 上合示范区长江路1216号'), '山东 · 青岛')
  assert.equal(shortRaceLocation('广西 · 防城港市港口区 · 北部湾海洋文化公园'), '广西 · 防城港')
})

test('直辖市与特别行政区只保留直辖市本身，不展示区县', () => {
  assert.equal(shortRaceLocation('北京 · 东城区 · 天安门广场'), '北京')
  assert.equal(shortRaceLocation('北京·海淀区·北京大觉寺'), '北京')
  assert.equal(shortRaceLocation('北京市 · 北京经济技术开发区（亦庄）'), '北京')
  assert.equal(shortRaceLocation('上海市 · 浦东新区 · 世纪公园'), '上海')
  assert.equal(shortRaceLocation('天津 · 西青区'), '天津')
  assert.equal(shortRaceLocation('重庆 · 奉节县'), '重庆')
  assert.equal(shortRaceLocation('香港特别行政区'), '香港')
  assert.equal(shortRaceLocation('香港·大屿山东涌'), '香港')
})

test('仅省份、别名省份与空值按占位/回退规则处理', () => {
  assert.equal(shortRaceLocation('浙江'), '浙江')
  assert.equal(shortRaceLocation('浙江省'), '浙江')
  assert.equal(shortRaceLocation('广西壮族自治区'), '广西')
  assert.equal(shortRaceLocation('中国台湾'), '台湾')
  assert.equal(shortRaceLocation('', '江苏'), '江苏')
  assert.equal(shortRaceLocation('   ', '浙江省'), '浙江')
  assert.equal(shortRaceLocation(null, null), '')
  assert.equal(shortRaceLocation(undefined), '')
  assert.equal(cardLocation({ location: '', region: '' }), '地点待公布')
  assert.equal(cardLocation({}), '地点待公布')
})

test('已是省·市格式保持不变，带区县/场馆/街道的长地址收敛到省·市', () => {
  assert.equal(shortRaceLocation('四川 · 眉山'), '四川 · 眉山')
  assert.equal(shortRaceLocation('四川 · 眉山市仁寿县 · 仁寿大道仁寿体育场'), '四川 · 眉山')
  assert.equal(shortRaceLocation('江苏 · 盐城市 · 盐城奥体中心体育场北门'), '江苏 · 盐城')
  assert.equal(shortRaceLocation('浙江省台州市椒江区台州体育中心'), '浙江 · 台州')
  assert.equal(shortRaceLocation('河南 · 信阳新县'), '河南 · 信阳')
  assert.equal(shortRaceLocation('江苏 · 南京 · 鼓楼区 · 玄武湖'), '江苏 · 南京')
  assert.equal(shortRaceLocation('广东·广州增城'), '广东·广州')
  assert.equal(shortRaceLocation('浙江·嘉兴桐乡'), '浙江·嘉兴')
  assert.equal(shortRaceLocation('新疆 · 阿克苏地区阿克苏市 · 龙潭湖公园南门'), '新疆 · 阿克苏')
  assert.equal(shortRaceLocation('云南 · 红河哈尼族彝族自治州弥勒市 · 髯翁路文体中心（海拔1428米）'), '云南 · 弥勒')
  assert.equal(shortRaceLocation('台湾省·新北市·万里区'), '台湾·新北')
  assert.equal(shortRaceLocation('中国台湾·台北猫空'), '台湾·台北')
  assert.equal(shortRaceLocation('新疆 · 吉木萨尔'), '新疆 · 吉木萨尔')
  assert.equal(shortRaceLocation('河北 · 雄安新区 · 雄安超算中心'), '河北')
  assert.equal(shortRaceLocation('陕西 · 杨凌农业高新技术产业示范区'), '陕西')
  assert.equal(shortRaceLocation('法国 · 霞慕尼'), '法国 · 霞慕尼')
})

test('所有卡片/列表共用同一格式化工具，详情页保留完整地点', () => {
  for (const path of [
    '../src/components/RaceCard.jsx',
    '../src/pages/MyRaces.jsx',
    '../src/pages/RaceOverview.jsx',
    '../../mobile/src/components/MobileRaceCard.jsx',
  ]) {
    assert.match(read(path), /cardLocation/, `${path} 应使用统一的 cardLocation`)
  }
  const raceCard = read('../src/components/RaceCard.jsx')
  assert.doesNotMatch(raceCard, /\{race\.location\}/)
  const myRaces = read('../src/pages/MyRaces.jsx')
  assert.doesNotMatch(myRaces, /\{item\.location \|\| '地点待公布'\}/)
  const mobileCard = read('../../mobile/src/components/MobileRaceCard.jsx')
  assert.doesNotMatch(mobileCard, /\{race\.location\}/)
  const raceDetail = read('../src/pages/RaceDetail.jsx')
  assert.match(raceDetail, /\{race\.location\}/)
  const myRaceDetail = read('../src/pages/MyRaceDetail.jsx')
  assert.match(myRaceDetail, /liveRace\?\.location \|\| item\.location/)
})
