import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

import { cpSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { buildStagedPayload } from './scripts/stage-manifest.mjs'
import {
  applyFrontendMapEnv,
  formatFrontendMapEnvSummary,
  loadFrontendMapEnv,
  stripFrontendMapEnv,
  verifyFrontendMapBuild,
} from './scripts/deploy-env.mjs'

const [id, base, mode, expected] = process.argv.slice(2)
if (!['admin','readonly'].includes(mode) || process.argv.length > 6 ||
    (expected !== undefined && !/^[a-f0-9]{64}$/.test(expected)))
  throw Error('Usage: node stage.mjs ID BASE_SHA admin|readonly [EXPECTED_SHA256]')
// Only the Vite frontend builds receive the mapped VITE_AMAP_* values (Vite
// inlines them into browser assets by design); git/npm/mobile commands run
// without them and no env file is written to disk.
const mapEnv = loadFrontendMapEnv({ env: process.env })
const viteEnv = applyFrontendMapEnv(process.env, mapEnv.values)
const baseEnv = stripFrontendMapEnv(process.env)
console.error(`Frontend map build env: ${formatFrontendMapEnvSummary(mapEnv)}`)
const git = (...args) => execFileSync('git', args, { encoding:'utf8', env: baseEnv }).trim()
const release = action => execFileSync(process.execPath, ['scripts/release.mjs', action, id, base], { env: baseEnv })
assert.equal(git('status','--porcelain','--untracked-files=all'), '', 'Dirty main')
const { version, sha } = JSON.parse(release('lookup'))
const root = mkdtempSync(join(tmpdir(), 'racepro-'))
const source = join(root, 'src')
const archive = join(root, 'source.tar')
mkdirSync(source)
git('-c','core.autocrlf=false','archive','--format=tar','--output='+archive,sha)
execFileSync('tar',['-xf',archive,'-C',source],{env:baseEnv})
assert.equal(readFileSync(join(source,'VERSION'),'utf8').trim(),version)
const ui = join(source,'frontend')
const deps = join(ui,'node_modules')
if (process.env.RACEPRO_STAGE_CACHE) {
  // For offline rehearsals only, use a trusted install with the same lockfile.
  const cache = resolve(process.env.RACEPRO_STAGE_CACHE)
  const lock = dir => JSON.parse(readFileSync(join(dir,'package-lock.json')))
  assert.deepEqual(lock(cache),lock(ui))
  cpSync(join(cache,'node_modules'),deps,{recursive:true})
} else {
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['ci','--no-audit','--no-fund'], {cwd:ui,stdio:'inherit',shell:process.platform === 'win32',env:baseEnv})
}
assert.ok(existsSync(join(deps,'vite/bin/vite.js')))
const mobile = join(source,'mobile')
const mobileDeps = join(mobile,'node_modules')
if (process.env.RACEPRO_STAGE_MOBILE_CACHE) {
  // For offline rehearsals only, use a trusted install with the same lockfile.
  const cache = resolve(process.env.RACEPRO_STAGE_MOBILE_CACHE)
  const lock = dir => JSON.parse(readFileSync(join(dir,'package-lock.json')))
  assert.deepEqual(lock(cache),lock(mobile))
  cpSync(join(cache,'node_modules'),mobileDeps,{recursive:true})
} else {
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['ci','--no-audit','--no-fund'], {cwd:mobile,stdio:'inherit',shell:process.platform === 'win32',env:baseEnv})
}
assert.ok(existsSync(join(mobileDeps,'vite/bin/vite.js')))
// Validate imports (static and dynamic) and .dockerignore consistency, and
// prepare the exact backend file contents before building.
const { files, config, backendContents } = buildStagedPayload({ sourceDir: source, mode })
function digest() {
  const hash = createHash('sha256')
  const paths = ['VERSION',...config,...files.map(f => 'backend/'+f),
    ...['src','admin'].flatMap(dir => readdirSync(join(ui,dir), {recursive:true})
      .filter(f=>statSync(join(ui,dir,f)).isFile()).map(f=>'frontend/'+dir+'/'+f.replaceAll('\\','/'))),
    ...['package.json','package-lock.json','index.html','vite.config.js','offline.mjs'].map(f=>'frontend/'+f),
    ...readdirSync(join(mobile,'src'), {recursive:true})
      .filter(f=>statSync(join(mobile,'src',f)).isFile()).map(f=>'mobile/src/'+f.replaceAll('\\','/')),
    ...['package.json','package-lock.json','index.html','vite.config.js','capacitor.config.json','.env.production']
      .map(f=>'mobile/'+f)]
  for (const path of paths.sort())
    hash.update(createHash('sha256').update(readFileSync(join(source,path))).digest('hex')+'  '+path+'\n')
  return hash.digest('hex')
}
const sourceDigest = digest()
if (expected && expected !== sourceDigest) throw Error('Unexpected source digest')
const out = join(root,'app')
mkdirSync(out)
mkdirSync(join(out,'backend'))
for (const f of config) writeFileSync(join(out,f),readFileSync(join(source,f)))
for (const f of files) writeFileSync(join(out,'backend',f),backendContents.get(f))
for (const mode of ['production','admin'])
  execFileSync(process.execPath,[join(ui,'node_modules/vite/bin/vite.js'),'build','--mode',mode,
    '--configLoader','runner','--outDir',join(out,'frontend/dist',mode==='admin'?'admin':'')],{cwd:ui,stdio:'inherit',env:viteEnv})
execFileSync(process.execPath,[join(mobileDeps,'vite/bin/vite.js'),'build','--mode','web',
  '--configLoader','runner','--outDir',join(out,'frontend/dist/m'),'--emptyOutDir'],{cwd:mobile,stdio:'inherit',env:baseEnv})
const mapVerification = verifyFrontendMapBuild({ dir: out, values: mapEnv.values })
if (!mapVerification.ok) throw Error(`Frontend map build verification failed: ${mapVerification.summary}`)
console.error(`Frontend map build verification: ${mapVerification.summary}`)
if (digest() !== sourceDigest) throw Error('Source changed during build. Discard this staging directory.')

const raw = release('status')
assert.deepEqual(JSON.parse(raw), { version, sha })
writeFileSync(join(out,'frontend/dist/status.json'),raw)
console.log(JSON.stringify({id,base,version,sha,mode,sourceDigest,out}))
