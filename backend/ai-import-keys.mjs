import { createHash, randomBytes } from 'node:crypto'

export const AI_IMPORT_SCOPE = 'ai-import'
export const AI_IMPORT_KEY_PATTERN = /^[a-f0-9]{64}$/
export const AI_IMPORT_LABEL_MAX_LENGTH = 64

export function generateAiImportKey() {
  return randomBytes(32).toString('hex')
}

export function hashAiImportKey(key) {
  return createHash('sha256').update(key).digest()
}

export function normalizeAiImportKeyLabel(value) {
  return typeof value === 'string' ? value.trim() : ''
}

export function validAiImportKeyLabel(label) {
  return (
    typeof label === 'string' &&
    label.length > 0 &&
    label.length <= AI_IMPORT_LABEL_MAX_LENGTH &&
    !/[\u0000-\u001f\u007f]/.test(label)
  )
}
