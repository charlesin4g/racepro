// 赛事卡片/列表只展示到「省·市」或直辖市，区县、场馆、街道等更细的地址
// 仍保留在 race.location 完整字段中，供赛事详情页与地图链接使用。

const MUNICIPALITIES = new Set(['北京', '上海', '天津', '重庆'])
const SPECIAL_REGIONS = new Set(['香港', '澳门'])

const PROVINCE_ALIASES = new Map([
  ['中国台湾', '台湾'],
  ['香港特别行政区', '香港'],
  ['澳门特别行政区', '澳门'],
  ['内蒙古自治区', '内蒙古'],
  ['广西壮族自治区', '广西'],
  ['西藏自治区', '西藏'],
  ['宁夏回族自治区', '宁夏'],
  ['新疆维吾尔自治区', '新疆'],
])

const REGION_NAMES = [
  ...MUNICIPALITIES,
  ...SPECIAL_REGIONS,
  '河北', '山西', '辽宁', '吉林', '黑龙江', '江苏', '浙江', '安徽', '福建', '江西',
  '山东', '河南', '湖北', '湖南', '广东', '海南', '四川', '贵州', '云南', '陕西',
  '甘肃', '青海', '台湾', '内蒙古', '广西', '西藏', '宁夏', '新疆',
]

const KNOWN_REGIONS = new Set(REGION_NAMES)
// 四个字的真实地级市/地区名，避免把「嘉兴桐乡」这类 glued 区县名误截时伤到它们。
const FOUR_CHAR_CITIES = new Set([
  '乌鲁木齐', '克拉玛依', '齐齐哈尔', '呼伦贝尔', '巴彦淖尔', '鄂尔多斯',
  '呼和浩特', '乌兰察布', '大兴安岭', '锡林郭勒', '博尔塔拉', '巴音郭楞',
  '克孜勒苏', '图木舒克', '可克达拉', '西双版纳', '吉木萨尔',
])
const REGION_PREFIX = new RegExp(
  `^(?:${[...PROVINCE_ALIASES.keys(), ...REGION_NAMES]
    .map((name) => `${name}(?:省|市|自治区|特别行政区)?`)
    .sort((a, b) => b.length - a.length)
    .join('|')})(?=[\\u4e00-\\u9fa5])`,
)
const SEPARATOR_SPLIT = /[·•|/｜\s]+/
const FIRST_SEPARATOR = /(\s*[·•|/｜]\s*)/
const SUFFIX = /(?:特别行政区|自治区|省|市)$/

function canonicalRegion(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (PROVINCE_ALIASES.has(text)) return PROVINCE_ALIASES.get(text)
  if (KNOWN_REGIONS.has(text)) return text
  const stripped = text.replace(SUFFIX, '')
  return KNOWN_REGIONS.has(stripped) ? stripped : ''
}

function cityFrom(part) {
  let text = String(part || '').trim().replace(/[（(].*$/, '')
  if (!text) return ''
  // 「阿克苏地区阿克苏市」「红河哈尼族彝族自治州弥勒市」：取州/地区之后的城市名。
  const prefecture = text.search(/地区|自治州|盟/)
  if (prefecture >= 0) text = text.slice(prefecture).replace(/^.*?(?:地区|自治州|盟)/, '')
  const cityAt = text.indexOf('市')
  if (cityAt >= 0) {
    const city = text.slice(0, cityAt).trim()
    if (city) return city
  }
  // 「信阳新县」「江苏·南京仙林」「江苏·盐城市东台市」等把区县直接拼在城市后面的写法。
  if (/(?:新区|示范区|开发区|街道|区|县|旗|镇|乡)/.test(text)) {
    if (/(?:示范区|开发区|新区)$/.test(text)) return ''
    const match = text.match(/^(.{2,}?)(?:[\u4e00-\u9fa5]{1,3})?(?:区|县|旗|镇|乡|街道)/)
    if (match) return match[1].trim()
  }
  if (text.length === 4 && !FOUR_CHAR_CITIES.has(text) && !KNOWN_REGIONS.has(text))
    return text.slice(0, 2)
  return text.length > 4 ? text.slice(0, 4) : text
}

// 返回卡片/列表用的简短地点；空值返回空串，由调用方决定是否显示占位文案。
export function shortRaceLocation(location, region) {
  const raw = String(location || '').trim()
  if (!raw) return canonicalRegion(region)
  const separator = raw.match(FIRST_SEPARATOR)?.[1] || ' · '
  const parts = raw.split(SEPARATOR_SPLIT).filter(Boolean)
  if (!parts.length) return canonicalRegion(region)

  let province = canonicalRegion(parts[0])
  let rest = parts.slice(1).join(' · ')
  if (!province) {
    // 兼容「浙江省台州市椒江区台州体育中心」这类未用中点分隔的地址。
    const prefix = raw.match(REGION_PREFIX)?.[0] || ''
    province = canonicalRegion(prefix)
    if (province) rest = prefix.length < raw.length ? raw.slice(prefix.length) : ''
  }
  if (!province) {
    // 境外赛事保留「国家·城市」，同样不展示场馆等更细的地址。
    return parts.slice(0, 2).map((part) => cityFrom(part)).filter(Boolean).join(separator) || parts[0]
  }
  if (MUNICIPALITIES.has(province) || SPECIAL_REGIONS.has(province)) return province

  const city = cityFrom(rest.split(SEPARATOR_SPLIT).find(Boolean) || '')
  return city ? `${province}${separator}${city}` : province
}

export function cardLocation(race) {
  return shortRaceLocation(race?.location, race?.region) || '地点待公布'
}

export default { shortRaceLocation, cardLocation }
