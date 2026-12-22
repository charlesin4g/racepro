import { Client } from 'pg'
import { target, databaseError } from './postgres.mjs'
import {
  AI_IMPORT_SCOPE,
  generateAiImportKey,
  hashAiImportKey,
  normalizeAiImportKeyLabel,
  validAiImportKeyLabel,
} from './ai-import-keys.mjs'

function usage() {
  return '用法: node backend/ai-import-key-cli.mjs --label <标签> [--scope ai-import]'
}

function parseArgs(argv) {
  const options = { label: '', scope: AI_IMPORT_SCOPE }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') return { help: true }
    const [name, inline] = arg.split('=', 2)
    if (name !== '--label' && name !== '--scope') throw Error('未知参数: ' + arg + '\n' + usage())
    const value = inline ?? argv[++i]
    if (value === undefined || value.startsWith('--')) throw Error('缺少参数值: ' + name + '\n' + usage())
    if (name === '--label') options.label = value
    else options.scope = value
  }
  options.label = normalizeAiImportKeyLabel(options.label)
  if (!validAiImportKeyLabel(options.label))
    throw Error('标签不能为空、超过 64 个字符或包含控制字符\n' + usage())
  if (options.scope !== AI_IMPORT_SCOPE)
    throw Error('当前仅支持 --scope ' + AI_IMPORT_SCOPE + '\n' + usage())
  return options
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(usage())
    return
  }
  let config
  try {
    config = target()
  } catch (error) {
    throw Error('无法读取数据库连接配置: ' + error.message)
  }
  const db = new Client(config)
  try {
    await db.connect()
  } catch (error) {
    await db.end().catch(() => {})
    throw Error(databaseError(error))
  }
  try {
    const key = generateAiImportKey()
    let rows
    try {
      ({ rows } = await db.query(
        `INSERT INTO public.ai_import_keys_v2(key_hash,label,scope,created_by)
         VALUES($1,$2,$3,$4)
         RETURNING id,label,scope,created_at`,
        [hashAiImportKey(key), options.label, options.scope, 'local-cli'],
      ))
    } catch (error) {
      if (error.code === '23505')
        throw Error('同名标签的有效密钥已存在；请换一个标签，或先吊销旧密钥')
      if (error.code === '42P01' || error.code === '42703')
        throw Error('ai_import_keys_v2 表结构未升级，请先执行 backend/editor-details.sql')
      throw Error(databaseError(error))
    }
    const row = rows[0]
    console.log('已创建 AI 导入密钥，明文仅本次输出，请立即妥善保存：')
    console.log('id: ' + row.id)
    console.log('label: ' + row.label)
    console.log('scope: ' + row.scope)
    console.log('key: ' + key)
  } finally {
    await db.end().catch(() => {})
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
