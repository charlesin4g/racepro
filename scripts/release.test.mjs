import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const script = join(import.meta.dirname, 'release.mjs')
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'racepro-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const call = async (...args) => JSON.parse((await promisify(execFile)(process.execPath, [script, ...args], { cwd })).stdout)
  git('init', '-b', 'main')
  git('config', 'user.name', 'Testing')
  git('config', 'user.email', 'test@example.org')
  const develop = () => {
    git('commit', '--allow-empty', '-m', 'development')
    return git('rev-parse', 'HEAD')
  }
  return { cwd, git, call, develop, base: develop() }
}

test('first release, patch, durable retry, public status and ID conflict', async t => {
  const { git, call, base, develop } = fixture(t)
  const first = await call('prepare', 'one', base)
  assert.equal(first.version, '0.1.0')
  assert.equal(first.sha, git('rev-parse', 'HEAD'))
  assert.equal(git('status', '--porcelain'), '')
  await assert.rejects(call('prepare', 'loop', first.sha), /cannot trigger/)
  const second = develop()
  assert.equal((await call('prepare', 'two', second)).version, '0.1.1')
  for (const cmd of ['lookup', 'prepare']) assert.deepEqual(await call(cmd, 'one', base), first)
  assert.deepEqual(await call('status', 'one', base), { version: first.version, sha: first.sha })
  await assert.rejects(call('prepare', 'one', second), /another base/)
  assert.equal(git('rev-list', '--count', 'HEAD'), '4')
})

test('competing requests allocate once', async t => {
  const { git, call, base } = fixture(t)
  const results = await Promise.allSettled(['a', 'b'].map(id => call('prepare', id, base)))
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(git('rev-list', '--count', 'HEAD'), '2')
  assert.equal(git('diff', '--name-only', base, 'HEAD'), 'VERSION')
})

test('dirty index, wrong branch, stale base, malformed VERSION fail closed', async t => {
  const { cwd, git, call, base } = fixture(t)
  git('switch', '-q', '-c', 'dev')
  await assert.rejects(call('prepare', 'a', base), /main checkout/)
  git('switch', '-q', 'main')
  writeFileSync(join(cwd, 'VERSION'), 'broken')
  git('add', 'VERSION')
  await assert.rejects(call('prepare', 'a', base), /Dirty/)
  git('commit', '-m', 'invalid')
  const head = git('rev-parse', 'HEAD')
  await assert.rejects(call('prepare', 'a', base), /Stale/)
  await assert.rejects(call('prepare', 'a', head), /Invalid VERSION/)
  assert.equal(git('rev-parse', 'HEAD'), head)
})

test('use higher ledger or tag baseline', async t => {
  const { git, call, base } = fixture(t)
  git('tag', 'v1.9.1')
  assert.equal((await call('prepare', 'a', base, '1.10.0')).version, '1.10.1')
})
