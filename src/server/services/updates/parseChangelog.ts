// v1.332.0: safe, dependency-free parser for src/shared/changelog.ts's
// `CHANGELOG: ChangelogEntry[]` array literal (and, since v1.559.0, for one
// release file in src/shared/changelog/), used to read the array out of
// the raw file content fetched from GitHub (see checkForUpdates.ts) so the
// app can tell "what's new" without checking out or building the pinned
// branch's code. Deliberately NOT `eval`/`new Function` (never execute
// fetched source, even from a repo the admin themselves configured) and NOT
// a regex/line-scrape (too fragile against multi-line strings, escaped
// quotes, or a future reordering of object keys) — this is a small
// recursive-descent parser over a relaxed-JS-literal grammar: object/array
// literals, single/double-quoted strings with backslash escapes, comments,
// and trailing commas. It only needs to understand the exact shape
// `ChangelogEntry` already is (version/date/highlights), not general
// TypeScript.
// v1.445.0: a highlight is `{ category, text }`. A plain string (any changelog
// from before v1.445.0) still parses, as an Improvement.

import { isChangelogCategory, type ChangelogItem } from '../../../shared/changelogCategories.js'
import { compareVersions } from '../../../shared/changelogFiles.js'

export interface ParsedChangelogEntry {
  version: string
  date: string
  highlights: ChangelogItem[]
}

class ParseError extends Error {}

type JsonlikeValue = string | number | boolean | null | JsonlikeValue[] | { [key: string]: JsonlikeValue }

// Returns the literal that starts right after `anchor` (from its opening
// `open` character through the matching `close`), so the tokenizer below never
// has to understand the rest of the file (imports, types, comments, etc.).
function extractLiteralSource(fileSource: string, anchor: RegExp, open: '[' | '{', close: ']' | '}', what: string): string {
  const match = anchor.exec(fileSource)
  if (!match) {
    throw new ParseError(`Could not locate the ${what} declaration in the fetched file`)
  }
  const start = match.index + match[0].length
  if (fileSource[start] !== open) {
    throw new ParseError(`Expected "${open}" immediately after the ${what} declaration`)
  }
  let depth = 0
  let inString: '"' | "'" | '`' | null = null
  let i = start
  for (; i < fileSource.length; i++) {
    const ch = fileSource[i]
    if (inString) {
      if (ch === '\\') {
        i++ // skip the escaped character, whatever it is
        continue
      }
      if (ch === inString) inString = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inString = ch
      continue
    }
    if (ch === '/' && fileSource[i + 1] === '/') {
      const nl = fileSource.indexOf('\n', i)
      i = nl === -1 ? fileSource.length : nl
      continue
    }
    if (ch === '/' && fileSource[i + 1] === '*') {
      const commentEnd = fileSource.indexOf('*/', i + 2)
      i = commentEnd === -1 ? fileSource.length : commentEnd + 1
      continue
    }
    if (ch === open) depth++
    if (ch === close) {
      depth--
      if (depth === 0) return fileSource.slice(start, i + 1)
    }
  }
  throw new ParseError(`Unterminated ${what} literal (no matching "${close}" found)`)
}

// --- tokenizer -------------------------------------------------------------

type Token =
  | { kind: '[' | ']' | '{' | '}' | ':' | ',' }
  | { kind: 'string'; value: string }
  | { kind: 'ident'; value: string }

function tokenize(src: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    if (ch === undefined) break
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i)
      i = nl === -1 ? n : nl
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2)
      i = close === -1 ? n : close + 2
      continue
    }
    if (ch === '[' || ch === ']' || ch === '{' || ch === '}' || ch === ':' || ch === ',') {
      tokens.push({ kind: ch })
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      const quote = ch
      let out = ''
      i++
      while (i < n && src[i] !== quote) {
        if (src[i] === '\\') {
          const next = src[i + 1]
          // v1.445.0: `\uXXXX` (some older entries use it for curly quotes and
          // dashes) used to come out as a literal "uXXXX".
          const hex = next === 'u' ? src.slice(i + 2, i + 6) : ''
          if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16))
            i += 6
            continue
          }
          const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', '`': '`' }
          out += next !== undefined && next in map ? map[next] : (next ?? '')
          i += 2
        } else {
          out += src[i]
          i++
        }
      }
      if (i >= n) throw new ParseError('Unterminated string literal')
      i++ // closing quote
      tokens.push({ kind: 'string', value: out })
      continue
    }
    if (/[A-Za-z0-9_$.\-]/.test(ch)) {
      let out = ''
      while (i < n && /[A-Za-z0-9_$.\-]/.test(src[i] ?? '')) {
        out += src[i]
        i++
      }
      tokens.push({ kind: 'ident', value: out })
      continue
    }
    throw new ParseError(`Unexpected character "${ch}" at offset ${i}`)
  }
  return tokens
}

// --- parser ------------------------------------------------------------

class TokenStream {
  private pos = 0
  constructor(private tokens: Token[]) {}
  peek(): Token | undefined {
    return this.tokens[this.pos]
  }
  next(): Token {
    const t = this.tokens[this.pos]
    if (!t) throw new ParseError('Unexpected end of input')
    this.pos++
    return t
  }
  expect<K extends Token['kind']>(kind: K): Extract<Token, { kind: K }> {
    const t = this.next()
    if (t.kind !== kind) throw new ParseError(`Expected "${kind}" but got "${t.kind}"`)
    return t as Extract<Token, { kind: K }>
  }
}

function parseValue(ts: TokenStream): JsonlikeValue {
  const t = ts.peek()
  if (!t) throw new ParseError('Unexpected end of input while parsing a value')
  if (t.kind === '[') return parseArray(ts)
  if (t.kind === '{') return parseObject(ts)
  if (t.kind === 'string') {
    ts.next()
    return t.value
  }
  if (t.kind === 'ident') {
    ts.next()
    if (t.value === 'true') return true
    if (t.value === 'false') return false
    if (t.value === 'null' || t.value === 'undefined') return null
    const num = Number(t.value)
    if (!Number.isNaN(num)) return num
    throw new ParseError(`Unexpected identifier "${t.value}" in value position`)
  }
  throw new ParseError(`Unexpected token "${t.kind}" in value position`)
}

function parseArray(ts: TokenStream): JsonlikeValue[] {
  ts.expect('[')
  const out: JsonlikeValue[] = []
  while (ts.peek() && ts.peek()!.kind !== ']') {
    out.push(parseValue(ts))
    if (ts.peek()?.kind === ',') {
      ts.next()
    } else {
      break
    }
  }
  ts.expect(']')
  return out
}

function parseObject(ts: TokenStream): { [key: string]: JsonlikeValue } {
  ts.expect('{')
  const out: { [key: string]: JsonlikeValue } = {}
  while (ts.peek() && ts.peek()!.kind !== '}') {
    const keyTok = ts.next()
    if (keyTok.kind !== 'ident' && keyTok.kind !== 'string') {
      throw new ParseError(`Expected an object key but got "${keyTok.kind}"`)
    }
    ts.expect(':')
    const value = parseValue(ts)
    out[keyTok.value] = value
    if (ts.peek()?.kind === ',') {
      ts.next()
    } else {
      break
    }
  }
  ts.expect('}')
  return out
}

// One highlight: a `{ category, text }` object, or a legacy plain string. An
// unknown category reads as an Improvement rather than dropping the bullet;
// anything without text is dropped.
function toChangelogItem(raw: JsonlikeValue): ChangelogItem | null {
  if (typeof raw === 'string') return { category: 'improvement', text: raw }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const text = raw['text']
  if (typeof text !== 'string') return null
  const category = raw['category']
  return { category: isChangelogCategory(category) ? category : 'improvement', text }
}

function toEntry(item: JsonlikeValue): ParsedChangelogEntry | null {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return null
  const version = item['version']
  const date = item['date']
  const highlightsRaw = item['highlights']
  if (typeof version !== 'string' || typeof date !== 'string' || !Array.isArray(highlightsRaw)) return null
  const highlights = highlightsRaw.flatMap((h) => toChangelogItem(h) ?? [])
  return { version, date, highlights }
}

// Parses the full CHANGELOG file source (the frozen archive, src/shared/
// changelog.ts) and returns validated entries, newest-first. Throws ParseError
// on malformed input; silently drops (does not throw for) any array element
// that isn't a well-formed {version, date, highlights[]} object.
export function parseChangelogSource(fileSource: string): ParsedChangelogEntry[] {
  const arraySource = extractLiteralSource(fileSource, /CHANGELOG\s*:\s*ChangelogEntry\s*\[\s*\]\s*=\s*/, '[', ']', 'CHANGELOG array')
  const raw = parseArray(new TokenStream(tokenize(arraySource)))
  return raw.flatMap((item) => toEntry(item) ?? [])
}

// v1.559.0: parses one release file (src/shared/changelog/<version>.ts,
// `const entry: ChangelogEntry = { ... }`). Throws ParseError when the file
// isn't in that shape.
export function parseChangelogEntrySource(fileSource: string): ParsedChangelogEntry {
  const objectSource = extractLiteralSource(fileSource, /:\s*ChangelogEntry\s*=\s*/, '{', '}', 'ChangelogEntry')
  const entry = toEntry(parseObject(new TokenStream(tokenize(objectSource))))
  if (!entry) throw new ParseError('The release file has no version, date or highlights')
  return entry
}

// Moved to src/shared/changelogFiles.ts in v1.559.0 (the client needs it too).
export { compareVersions }
