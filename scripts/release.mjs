import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const [action, id, base, published = 'none'] = process.argv.slice(2)
const main = 'refs/heads/main'
const prefix = 'chore(release): '
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
function check(condition, message) {
  if (!condition) throw Error(message)
}
function git(args, input, env = process.env) {
  return execFileSync('git', ['--no-replace-objects', ...args], {
    encoding: 'utf8', input, env, stdio: ['pipe', 'pipe', 'pipe']
  }).replace(/\r?\n$/, '')
}
function version(sha) {
  check(git(['ls-tree', sha, '--', 'VERSION']).startsWith('100644 blob '), 'Invalid VERSION mode')
  const value = git(['show', sha + ':VERSION'])
  check(semver.test(value), 'Invalid VERSION')
  return value
}
function next(head) {
  const tags = git(['tag', '--list']).split('\n').map(t => t.replace(/^v/, '')).filter(t => semver.test(t))
  if (published !== 'none') tags.push(published)
  function compareVersions(a, b) {
    const parts = b.split('.')
    for (const [i, n] of a.split('.').entries()) {
      const delta = BigInt(n) - BigInt(parts[i])
      if (delta) return delta > 0 ? 1 : -1
    }
    return 0
  }
  const highest = tags.sort(compareVersions).at(-1)
  let current = highest
  if (git(['ls-tree', head, '--', 'VERSION'])) {
    current = version(head)
    check(!highest || compareVersions(current, highest) >= 0, 'VERSION behind published releases')
  } else {
    check(!git(['log', '-1', '--format=%H', head, '--', 'VERSION']), 'VERSION deleted')
  }
  if (!current) return '0.1.0'
  const [major, minor, patch] = current.split('.')
  return [major, minor, BigInt(patch) + 1n].join('.')
}

function run(lock) {
  const head = git(['rev-parse', main])
  const key = prefix + id
  const matches = git(['log', '--first-parent', '--format=%H %s', '--fixed-strings',
    '--grep=' + key, head]).split('\n').filter(line => line.slice(41) === key)
  check(matches.length <= 1, 'Duplicate release ID')
  if (matches.length) {
    const sha = matches[0].split(' ')[0]
    check(git(['show', '-s', '--format=%P', sha]) === base, 'ID bound to another base')
    check(git(['diff', '--name-only', base, sha]) === 'VERSION', 'Unexpected release changes')
    return { id, base, version: version(sha), sha }
  }
  check(lock, 'Unknown release ID')
  check(base === head, 'Stale main')
  check(!git(['show', '-s', '--format=%s', head]).startsWith(prefix), 'Release cannot trigger release')
  check(!git(['status', '--porcelain', '--untracked-files=all']), 'Dirty main')
  const value = next(head)
  // Build from the reviewed tree without staging any working files.
  const env = { ...process.env, GIT_INDEX_FILE: resolve(lock, 'index') }
  git(['read-tree', head], undefined, env)
  const blob = git(['hash-object', '-w', '--stdin'], value + '\n')
  git(['update-index', '--add', '--cacheinfo', '100644,' + blob + ',VERSION'], undefined, env)
  const tree = git(['write-tree'], undefined, env)
  const sha = git(['commit-tree', tree, '-p', head, '-m', key])
  check(!git(['status', '--porcelain', '--untracked-files=all']), 'Working tree changed')
  check(git(['symbolic-ref', 'HEAD']) === main, 'Branch changed')
  git(['update-ref', main, sha, head])
  check(git(['symbolic-ref', 'HEAD']) === main && git(['rev-parse', main]) === sha,
    'Release recorded but checkout changed, inspect VERSION')
  git(['restore', '--source=' + sha, '--staged', '--worktree', '--', 'VERSION'])
  return { id, base, version: value, sha }
}

try {
  check(['prepare', 'lookup', 'status'].includes(action) && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)
    && /^[a-f0-9]{40}$/.test(base) && (process.argv.length === 5 ||
      (action === 'prepare' && process.argv.length === 6 && semver.test(published))),
    'Usage: node scripts/release.mjs prepare|lookup|status ID BASE_SHA [PUBLISHED_VERSION]')
  check(git(['symbolic-ref', 'HEAD']) === main && !git(['rev-parse', '--show-prefix'])
    && git(['rev-parse', '--is-shallow-repository']) === 'false', 'Require full main checkout at root')
  const lock = action === 'prepare' && resolve(git(['rev-parse', '--git-common-dir']), 'racepro-release.lock')
  if (lock) mkdirSync(lock)
  try {
    const result = run(lock)
    console.log(JSON.stringify(action === 'status' ? { version: result.version, sha: result.sha } : result))
  } finally {
    if (lock) rmSync(lock, { recursive: true })
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
