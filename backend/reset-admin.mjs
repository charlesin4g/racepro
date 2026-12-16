import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { randomBytes } from 'node:crypto'
import { Client } from 'pg'
import { target } from './postgres.mjs'
import { hash } from './auth.mjs'
import { encode } from './isolated-store.mjs'

async function reset() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 2 ||
      process.env.RACEPRO_TEST_SCHEMA || process.env.RACEPRO_TEST_PORT)
    throw Error()
  const config = target()
  const db = new Client(config)
  const terminal = createInterface({
    input: process.stdin, terminal: true, historySize: 0,
    output: new Writable({ write(chunk, enc, done) { done() } }),
  })
  terminal.on('SIGINT', () => process.exit(1))
  async function prompt(label) {
    process.stdout.write(label)
    const answer = await terminal.question('')
    console.log()
    return answer
  }
  try {
    console.log(`此操作将覆盖 ${config.database}.public.users 现有管理员的密码，可能影响其他服务。仅在取得授权后继续。所有输入均隐藏。`)
    await db.connect()
    const { rows } = await db.query("SELECT id, username, password_hash FROM public.users WHERE role='admin'")
    const [user] = rows
    if (rows.length !== 1 || await prompt('管理员用户名：') !== user.username) throw Error()
    const password = await prompt('新密码（12 至 256 个字符）：')
    if (password.trim().length < 12 || password.length > 256 ||
        await prompt('重复新密码：') !== password ||
        await prompt(`确认已获授权并覆盖现有密码，请输入 RESET ${config.database}：`) !== `RESET ${config.database}`)
      throw Error()
    const salt = randomBytes(16)
    const result = await db.query(`UPDATE public.users SET password_hash=$1, updated_at=now()
      WHERE id=$2 AND username=$3 AND role='admin' AND password_hash IS NOT DISTINCT FROM $4`,
      [encode(salt,await hash(password,salt)),user.id,user.username,user.password_hash])
    if (result.rowCount !== 1) throw Error()
    console.log('密码已更新，请通过本机管理后台登录。')
  } finally {
    terminal.close()
    await db.end()
  }
}
reset().catch(() => {
  console.error('重置未确认。请检查交互终端、数据库连接、管理员身份与输入。')
  process.exitCode = 1
})
