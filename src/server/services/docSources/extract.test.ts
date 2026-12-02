import { describe, it, expect } from 'vitest'
import { extractMarkdown, splitSections } from './extract.js'

describe('extractMarkdown', () => {
  it('takes the title from front matter, then the first heading, then the file name', () => {
    expect(extractMarkdown('---\ntitle: "Install guide"\n---\n# Something else\n\nText', 'install.md').title).toBe('Install guide')
    expect(extractMarkdown('# Single sign-on ##\n\nText', 'sso.md').title).toBe('Single sign-on')
    expect(extractMarkdown('---\nsidebar_label: Quick start\n---\nText only', 'quick.md').title).toBe('Quick start')
    expect(extractMarkdown('Text only', 'release_notes-v2.mdx').title).toBe('release notes v2')
  })

  it('drops front matter, MDX imports, tags, images and table rules, and keeps the words', () => {
    const doc = extractMarkdown([
      '---', 'title: Connectors', 'draft: false', '---',
      "import Tabs from '@theme/Tabs'",
      '<Tabs>',
      '## Supported systems',
      'See the [connector list](https://example.com/list) ![logo](logo.png) for <b>every</b> system.',
      '| Name | Kind |',
      '| --- | --- |',
      '| Warehouse | Database |',
      ':::note',
      '* Uses OAuth where it can',
      ':::',
      '```bash',
      'acme connect --all',
      '```',
      '</Tabs>',
    ].join('\r\n'), 'connectors.mdx')
    expect(doc.sections).toHaveLength(1)
    const [section] = doc.sections
    expect(section!.heading).toBe('Supported systems')
    expect(section!.text).toBe('See the connector list for every system.\nName Kind\nWarehouse Database\n- Uses OAuth where it can\nacme connect --all')
  })
})

describe('splitSections', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')

  it('cuts at headings of level one to three and uses the fallback before the first one', () => {
    const out = splitSections(['intro ' + words(40), '# One', words(40), '#### Not a heading', '### Two', words(40)], 'Page')
    expect(out.map((s) => s.heading)).toEqual(['Page', 'One', 'Two'])
    expect(out[1]!.text).toContain('#### Not a heading')
  })

  it('folds a short section into the next and splits a long one at paragraphs', () => {
    const folded = splitSections(['# Short', 'Tiny.', '## Next', words(40)], 'Page')
    expect(folded).toHaveLength(1)
    expect(folded[0]!.heading).toBe('Short')
    expect(folded[0]!.text).toContain('Next')

    const long = splitSections(['# Long', words(250), '', words(250), '', words(250)], 'Page')
    expect(long.length).toBeGreaterThan(1)
    expect(long.every((s) => s.heading === 'Long' && s.text.length <= 2400)).toBe(true)
  })
})
