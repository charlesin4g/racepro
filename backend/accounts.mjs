import { randomInt } from 'node:crypto'

// 一次性临时密码：16 位，仅含大小写字母与数字，去掉易混字符 I/l/O/0/1；
// 至少包含一个字母与一个数字，且不等于用户名（不区分大小写）。
export const TEMPORARY_PASSWORD_LENGTH = 16
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = value => typeof value === 'string' && UUID_PATTERN.test(value)

export function generateTemporaryPassword(username = '') {
  const name = typeof username === 'string' ? username.trim().toLowerCase() : ''
  for (;;) {
    let value = ''
    for (let i = 0; i < TEMPORARY_PASSWORD_LENGTH; i += 1)
      value += ALPHABET[randomInt(ALPHABET.length)]
    if (/[A-Za-z]/.test(value) && /[0-9]/.test(value) && value.toLowerCase() !== name)
      return value
  }
}
