#!/usr/bin/env node
// 幂等历史组别字段迁移检查（只读 dry-run）：requirements.itra → editor_options.itraPoints（仅当 itraPoints 为空），
// 并清理组别说明中与独立字段重复的数值/积分表述。面向 admin 端 payload（groups[].requirements / editor_options）。
import { readFileSync } from 'node:fs'
import { planLegacyGroupMigration } from '../backend/ai-import.mjs'

export function buildMigrationPlan(groups) {
  return (Array.isArray(groups) ? groups : []).map((group, index) => {
    const legacyItra = String(group.requirements?.itra ?? group.itra ?? '')
    const description = String(group.requirements?.description ?? group.description ?? '')
    const itraPoints = String(group.itraPoints ?? group.options?.itraPoints ?? '')
    const plan = planLegacyGroupMigration({
      ...group,
      options: {
        ...(group.options || {}),
        ...(itraPoints ? { itraPoints } : {}),
      },
      requirements: { ...(group.requirements || {}), itra: legacyItra, description },
    })
    return {
      index, name: group.name, code: group.code || '',
      current: { itraPoints, legacyItra, description },
      changes: plan.changes,
      itraPoints: String(plan.options.itraPoints ?? ''),
      legacyItra: String(plan.requirements.itra ?? ''),
      description: String(plan.requirements.description ?? ''),
    }
  })
}

export function optionValue(args, name) {
  const index = args.indexOf(name)
  if (index === -1) return undefined
  const value = args[index + 1]
  return value !== undefined && !value.startsWith('--') ? value : undefined
}

function loadDotEnv(path) {
  try {
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (match && !Object.hasOwn(process.env, match[1]))
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '')
    }
  } catch {}
}

async function main() {
  const args = process.argv.slice(2)
  const raceId = optionValue(args, '--race-id') ||
    '607ca073-ed5b-49d4-8f0f-f6d638bbe173'
  loadDotEnv(optionValue(args, '--env-file') || new URL('../backend/.env.local', import.meta.url))

  const { readFileSync: read } = await import('node:fs')
  const { postgresPool } = await import('../backend/postgres.mjs')
  const statusMap = JSON.parse(read(new URL('../backend/status.json', import.meta.url), 'utf8'))
  const { publicStore } = await import('../backend/public-store.mjs')
  const pool = postgresPool()
  try {
    // 先用公开接口映射读取当前实际库值（含 requirements.itra 与 editor_options.itraPoints），只生成报告。
    const store = await publicStore(pool, statusMap)
    const race = await store.find(raceId, true)
    if (!race) throw Error(`Race ${raceId} not found`)
    console.log(JSON.stringify({
      raceId, dryRun: true,
      groups: buildMigrationPlan(race.groups),
      pendingManualVerification: [
        '20K 关门时间：说明文案写 6 小时但 groups[2].cutoff 为空，须核实官方公告后再补录',
        '42K/35K/20K 的官方来源与 ITRA 积分出处',
      ],
    }, null, 2))
  } finally {
    await pool.end()
  }
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
