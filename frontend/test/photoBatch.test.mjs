import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { preparePhoto, runPhotoBatch } from '../src/data/photoBatch.js'
import { MAX_PHOTO_BYTES } from '../src/data/photos.js'

const file = (name, type = 'image/jpeg', size = 1) => ({ name, type, size })

test('capacity rejects the entire batch', async () => {
  let calls = 0
  await assert.rejects(runPhotoBatch([file('a'), file('b')], 19, { upload: () => { calls++ } }), /还可上传 1 张/)
  assert.equal(calls, 0)
})

test('only oversized supported still images are compressed', async () => {
  const small = file('small')
  let calls = 0
  const compress = async () => { calls++; return small }
  assert.equal(await preparePhoto(small, compress), small)
  assert.equal(await preparePhoto(file('large', 'image/png', MAX_PHOTO_BYTES + 1), compress), small)
  await assert.rejects(preparePhoto(file('animation', 'image/gif', MAX_PHOTO_BYTES + 1), compress), /动画/)
  await assert.rejects(preparePhoto(file('bad', 'text/plain'), compress), /仅支持/)
  await assert.rejects(preparePhoto(file('large', 'image/jpeg', MAX_PHOTO_BYTES + 1), async () => { throw Error('解码失败') }), /解码失败/)
  assert.equal(calls, 1)
})

test('serial batch continues after preparation and upload failures and reports progress', async () => {
  const events = []
  const result = await runPhotoBatch([file('bad', 'text/plain'), file('fail'), file('ok')], 0, {
    onProgress: ({ current, phase }) => events.push(`${current}:${phase}`),
    upload: async (f) => { events.push(f.name); if (f.name === 'fail') throw Error('network') },
  })
  assert.equal(result.succeeded, 1)
  assert.deepEqual(result.failures.map((f) => f.name), ['bad', 'fail'])
  assert.deepEqual(events, ['1:处理', '2:处理', '2:上传', 'fail', '3:处理', '3:上传', 'ok'])
})

test('photo panel shares selection and drag pipeline and disables destructive actions', async () => {
  const source = await readFile(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
  const panel = source.slice(source.indexOf('function RacePhotos'))
  assert.match(panel, /multiple/)
  assert.match(panel, /uploadBatch\(files\)/)
  assert.match(panel, /uploadBatch\(Array\.from\(event\.dataTransfer\.files/)
  assert.match(panel, /onDragEnter=\{handleDrag\}.*onDragOver=\{handleDrag\}.*onDragLeave=\{handleDrag\}.*onDrop=\{handleDrag\}/)
  assert.match(panel, /role="status"/)
  assert.match(panel, /disabled=\{uploading \|\| deleting\}/)
  assert.match(panel, /role="alert"/)
})
