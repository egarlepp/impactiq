// Markdown / MDX to plain, heading-delimited sections: what the documentation
// search returns. No HTML parser and no AI: a line-by-line pass.

/** A heading-delimited part of a page. */
export interface DocSection {
  heading: string
  text: string
}

export interface ExtractedDoc {
  title: string
  sections: DocSection[]
}

/** Sections longer than this are split at paragraph boundaries. */
const MAX_SECTION_CHARS = 2400
/** Sections shorter than this are folded into the next one, so a search hit carries context. */
const MIN_SECTION_CHARS = 200
const TITLE_MAX = 500

function cleanInline(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links keep their text
    .replace(/<[^>]{0,2000}>/g, ' ') // stray HTML / JSX tags
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** "## Title ##" → { level 2, "Title" }; null for a line that is not a heading of level 1 to 3. */
function headingOf(line: string): { level: number; text: string } | null {
  let level = 0
  while (level < line.length && line[level] === '#') level += 1
  if (level < 1 || level > 3 || (line[level] !== ' ' && line[level] !== '\t')) return null
  let text = line.slice(level).trim()
  // A closing run of #s is decoration.
  let end = text.length
  while (end > 0 && text[end - 1] === '#') end -= 1
  if (end < text.length && (end === 0 || text[end - 1] === ' ')) text = text.slice(0, end).trim()
  return text ? { level, text } : null
}

/** Splits lines into sections at headings ("#", "##", "###"), then evens out their sizes. */
export function splitSections(lines: readonly string[], fallbackHeading: string): DocSection[] {
  const raw: DocSection[] = []
  let heading = fallbackHeading
  let buf: string[] = []
  const flush = () => {
    const text = buf.join('\n').replace(/\n{3,}/g, '\n\n').trim()
    if (text) raw.push({ heading, text })
    buf = []
  }
  for (const line of lines) {
    const h = headingOf(line)
    if (h) {
      flush()
      heading = cleanInline(h.text) || fallbackHeading
    } else {
      buf.push(line)
    }
  }
  flush()

  const merged: DocSection[] = []
  for (const s of raw) {
    const prev = merged.at(-1)
    if (prev && prev.text.length < MIN_SECTION_CHARS && prev.text.length + s.text.length < MAX_SECTION_CHARS) {
      prev.text = `${prev.text}\n\n${s.heading}\n${s.text}`
    } else {
      merged.push({ ...s })
    }
  }

  const out: DocSection[] = []
  for (const s of merged) {
    if (s.text.length <= MAX_SECTION_CHARS) { out.push(s); continue }
    let part = ''
    for (const para of s.text.split(/\n\n+/)) {
      if (part && part.length + para.length + 2 > MAX_SECTION_CHARS) {
        out.push({ heading: s.heading, text: part })
        part = ''
      }
      // A single paragraph over the limit is cut hard.
      for (let i = 0; i < para.length; i += MAX_SECTION_CHARS) {
        const piece = para.slice(i, i + MAX_SECTION_CHARS)
        part = part ? `${part}\n\n${piece}` : piece
        if (part.length >= MAX_SECTION_CHARS) {
          out.push({ heading: s.heading, text: part })
          part = ''
        }
      }
    }
    if (part) out.push({ heading: s.heading, text: part })
  }
  return out
}

function frontmatterValue(frontmatter: string, key: string): string {
  for (const line of frontmatter.split('\n')) {
    if (!line.startsWith(`${key}:`)) continue
    let v = line.slice(key.length + 1).trim()
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0]) v = v.slice(1, -1).trim()
    return v
  }
  return ''
}

const MDX_IMPORT = /^\s*(import|export)\s.{0,500}(from\s+['"][^'"]{0,500}['"]|=)/
const ONLY_A_TAG = /^\s*<\/?[A-Za-z][^>]{0,2000}>\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{3,}/
const FENCE = /^\s*(```|~~~)/
const BULLET = /^\s*[-*+]\s+/

/** Markdown / MDX to plain sections. Front matter, MDX imports and JSX tags are dropped; code blocks are kept as text. */
export function extractMarkdown(source: string, fileName: string): ExtractedDoc {
  let body = source.startsWith('﻿') ? source.slice(1) : source
  body = body.replace(/\r\n/g, '\n')
  let frontmatter = ''
  if (body.startsWith('---\n')) {
    const end = body.indexOf('\n---', 3)
    if (end >= 0) {
      frontmatter = body.slice(4, end)
      const after = body.indexOf('\n', end + 1)
      body = after < 0 ? '' : body.slice(after + 1)
    }
  }
  const lines: string[] = []
  let inFence = false
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trimEnd()
    if (FENCE.test(line)) { inFence = !inFence; continue }
    // A "# comment" inside a code block is code, not a heading: indented, it is never read as one.
    if (inFence) { lines.push(headingOf(line) ? ` ${line}` : line); continue }
    if (MDX_IMPORT.test(line)) continue
    if (line.trimStart().startsWith(':::')) continue // admonition fences, their content is kept
    if (ONLY_A_TAG.test(line)) continue
    if (TABLE_RULE.test(line)) continue
    lines.push(headingOf(line) ? line : cleanInline(line.replace(BULLET, '- ').replaceAll('|', ' ')))
  }
  const h1 = lines.map(headingOf).find((h) => h?.level === 1)
  const fromName = fileName.replace(/\.(mdx?|markdown)$/i, '').replace(/[-_]+/g, ' ').trim()
  const title = frontmatterValue(frontmatter, 'title')
    || (h1 ? cleanInline(h1.text) : '')
    || frontmatterValue(frontmatter, 'sidebar_label')
    || fromName
    || fileName
  return { title: title.slice(0, TITLE_MAX), sections: splitSections(lines, title.slice(0, TITLE_MAX)) }
}
