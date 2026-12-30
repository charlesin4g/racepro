import test from 'node:test'
import assert from 'node:assert/strict'
import { gpxStats, parseGpx, roundDistanceKm, roundElevation } from './gpx-stats.mjs'

const p = (lon, ele = '<ele>0</ele>') => `<trkpt lat="0" lon="${lon}">${ele}</trkpt>`
const gpx = (...segments) => `<gpx>${segments.map(s => `<trk><trkseg>${s}</trkseg></trk>`).join('')}</gpx>`

test('rounding boundaries and elevation hysteresis', () => {
  assert.equal(roundDistanceKm(1234.5), 1.23)
  assert.equal(roundDistanceKm(1235), 1.24)
  assert.equal(roundElevation(12.5), 13)
  const stats = gpxStats(gpx([p(0), p(.001, '<ele>2</ele>'), p(.002, '<ele>3</ele>'), p(.003, '<ele>1</ele>'), p(.004, '<ele>0</ele>')].join('')))
  assert.equal(stats.elevationGainM.value, 3)
  assert.equal(stats.elevationLossM.value, 3)
})

test('segments and tracks do not connect; single point and route ignored', () => {
  const xml = `<gpx><wpt lat="0" lon="0"/><rte><rtept lat="0" lon="1"/></rte><trk><trkseg>${p(0)}${p(.001, '<ele>4</ele>')}</trkseg><trkseg>${p(30, '<ele>100</ele>')}</trkseg></trk><trk><trkseg>${p(60, '<ele>100</ele>')}${p(60.001, '<ele>104</ele>')}</trkseg></trk></gpx>`
  const stats = gpxStats(xml)
  assert.equal(stats.netDistanceKm.value, .22)
  assert.equal(stats.elevationGainM.value, 8)
  assert.equal(gpxStats('<gpx><rte><rtept lat="0" lon="1"/></rte></gpx>').netDistanceKm.reason, 'no_track_points')
})

test('missing elevation, zero distance and independent limits', () => {
  for (const ele of ['', '<ele>oops</ele>']) {
    const stats = gpxStats(gpx(p(0) + p(.001, ele)))
    assert.equal(stats.netDistanceKm.reason, null)
    assert.equal(stats.elevationGainM.reason, 'missing_elevation')
    assert.equal(stats.elevationLossM.reason, 'missing_elevation')
  }
  for (const lon of [0, .000001]) assert.equal(gpxStats(gpx(p(0) + p(lon))).elevationGainM.reason, 'zero_distance')
  const stats = gpxStats(gpx(p(0) + p(20, '<ele>50001</ele>') + p(21, '<ele>50000</ele>')))
  assert.equal(stats.netDistanceKm.reason, 'distance_out_of_range')
  assert.equal(stats.elevationGainM.reason, 'elevation_out_of_range')
  assert.equal(stats.elevationLossM.reason, null)
})

test('namespaces, CDATA, entities and malformed XML', () => {
  const xml = '<g:gpx xmlns:g="urn:gpx"><g:trk><g:trkseg><g:trkpt lon="0" lat="0"><g:ele><![CDATA[0]]></g:ele></g:trkpt><!-- x --><g:trkpt lon="0.01" lat="&#48;" /></g:trkseg></g:trk></g:gpx>'
  assert.equal(gpxStats(xml).elevationGainM.reason, 'missing_elevation')
  for (const bad of ['<gpx><trk></gpx>', '<notgpx/>', gpx(p(181) + p(0)), gpx('<trkpt lat="x" lon="0"/>')]) assert.throws(() => parseGpx(bad), { status: 422 })
})
