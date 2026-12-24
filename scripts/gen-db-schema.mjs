#!/usr/bin/env node
// Writes the enum and table reference in docs/db-schema.md from
// drizzle/schema.ts. It loads the schema and asks Drizzle for each table's
// columns and keys, so a new way of writing a table can't drop columns.
//
// Print it:                 npx tsx scripts/gen-db-schema.mjs
// Update docs/db-schema.md: npx tsx scripts/gen-db-schema.mjs --write

import fs from 'node:fs'
import { is } from 'drizzle-orm'
import { PgTable, getTableConfig, isPgEnum } from 'drizzle-orm/pg-core'
import * as schema from '../drizzle/schema.ts'

const DOC = 'docs/db-schema.md'
const BEGIN = '<!-- BEGIN AUTOGEN -->'
const END = '<!-- END AUTOGEN -->'

const enums = Object.values(schema).filter((v) => isPgEnum(v))
const tables = Object.values(schema).filter((v) => is(v, PgTable)).map((t) => getTableConfig(t))

const code = (s) => `\`${s}\``
const list = (cols) => cols.map((c) => code(c.name)).join(', ')
const same = (a, b) => a.length === b.length && a.every((c, i) => c.name === b[i].name)

function renderTable(t) {
  const fks = t.foreignKeys.map((fk) => {
    const ref = fk.reference()
    return { columns: ref.columns, table: getTableConfig(ref.foreignTable).name, foreign: ref.foreignColumns, onDelete: fk.onDelete }
  })
  const out = [`### ${code(t.name)}`, '', '| Column | Type | Nullable | Default | FK | Notes |', '|--------|------|----------|---------|----|----|']
  for (const c of t.columns) {
    const fk = fks.find((f) => f.columns.length === 1 && f.columns[0].name === c.name)
    const onDelete = fk?.onDelete && fk.onDelete !== 'no action' ? ` (on delete: ${fk.onDelete})` : ''
    const notes = [c.primary && 'PK', c.isUnique && 'unique'].filter(Boolean).join(', ')
    out.push(`| ${code(c.name)} | ${code(c.getSQLType())} | ${c.notNull ? '—' : '✓'} | ${c.hasDefault ? '✓' : '—'} | ${fk ? code(`${fk.table}.${fk.foreign[0].name}`) + onDelete : ''} | ${notes} |`)
  }
  const keys = []
  for (const pk of t.primaryKeys) keys.push(`**Composite PK:** ${list(pk.columns)}`)
  for (const u of t.uniqueConstraints) keys.push(`**Unique:** ${list(u.columns)}`)
  for (const i of t.indexes) {
    const cols = i.config.columns
    if (!i.config.unique || !cols.every((c) => c.name) || t.uniqueConstraints.some((u) => same(u.columns, cols))) continue
    keys.push(`**Unique${i.config.where ? ' (some rows only)' : ''}:** ${list(cols)}`)
  }
  for (const k of keys) out.push('', k)
  return [...out, ''].join('\n')
}

const body = [
  `Tables: **${tables.length}** · Enums: **${enums.length}**.`,
  '',
  '## Enums',
  '',
  ...enums.map((e) => `### ${code(e.enumName)}\n\nValues: ${e.enumValues.map(code).join(', ')}\n`),
  '## Tables',
  '',
  ...tables.map(renderTable),
].join('\n')

if (process.argv.includes('--write')) {
  const doc = fs.readFileSync(DOC, 'utf8')
  const from = doc.indexOf(BEGIN)
  const to = doc.indexOf(END)
  if (from < 0 || to < from) throw new Error(`${DOC}: AUTOGEN markers not found`)
  fs.writeFileSync(DOC, `${doc.slice(0, from + BEGIN.length)}\n\n${body}\n${doc.slice(to)}`)
  console.log(`${DOC}: ${tables.length} tables, ${enums.length} enums`)
} else {
  console.log(body)
}
