import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { stringify } from 'yaml'
import { courseFiles, loadCourse, digest, quizQuestions } from '../src/lib/course.mjs'
import { markdown, mediaPath } from '../src/lib/markdown.mjs'

test('visible order follows the app, drafts and orphans stay out, an earlier pass counts', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'course-test-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  function write(path, text) {
    const f = join(root, path)
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(f, text)
  }
  write(
    'course.yaml',
    stringify({
      schema: 1,
      title: 'Example',
      sections: [
        {
          title: 'First',
          problems: ['draft', 'hello', 'todo'],
          sections: [{ title: 'Nested', problems: ['intro'] }],
        },
        { title: 'Second', problems: ['more'] },
      ],
    }),
  )
  write('problems/draft/meta.yaml', 'draft: true')
  write('problems/hello/meta.yaml', 'starter: src/app.py\ntext: read.md')
  write('problems/hello/read.md', '# Welcome\n\nDo the thing.')
  write('problems/hello/src/app.py', '# starter')
  write('problems/orphan/meta.yaml', 'title: Orphan')
  for (const name of ['todo', 'intro', 'more'])
    write('problems/' + name + '/meta.yaml', 'kind: theory\ntitle: Read')
  write(
    'solutions/hello/progress.json',
    JSON.stringify({
      id: 'hello',
      attempts: [
        { at: '2026-03-01', passed: true },
        { at: '2026-03-02', passed: false },
      ],
    }),
  )
  write('solutions/hello/app.py', 'print(1)')
  write('solutions/hello/notes.md', 'Personal')
  write('solutions/more/notes.md', 'Unfinished')
  const files = courseFiles(root)
  const { book, pages } = loadCourse(files)
  assert.deepEqual(
    book.map((l) => [l.id, l.num]),
    [
      ['hello', '1.1'],
      ['todo', '1.2'],
      ['intro', '1.3.1'],
      ['more', '2.1'],
    ],
  )
  assert.equal(pages.length, 2)
  assert.equal(pages[1].title, 'Welcome')
  assert.equal(pages[1].solution, 'print(1)')
  assert.doesNotMatch(JSON.stringify(pages), /Personal|Unfinished/)
  assert.equal(loadCourse(files, { notes: true }).pages[1].note, 'Personal')
  write('solutions/hello/progress.json', '{"id":"other","attempts":[]}')
  assert.throws(() => loadCourse(files), /Invalid progress/)
})

test('links and unsafe paths cannot select arbitrary files', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'course-paths-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const files = courseFiles(root)
  symlinkSync(tmpdir(), join(root, 'assets'), 'dir')
  assert.throws(() => files.resolve('assets/cat.png', true), /Unsafe/)
  for (const name of ['../test', 'foo/../../secret', '/etc/passwd', 'hidden\\name', '.env'])
    assert.throws(() => files.resolve(name), /Invalid/)
  assert.equal(mediaPath('../../assets/happy-cat.webp'), 'assets/happy-cat.webp')
  for (const url of [
    '../../solutions/a/notes.md',
    'downloads/../notes.md',
    'assets/do.html',
    'https://other.invalid/img.png',
    'assets/a.svg',
    'assets/%2e%2e.png',
  ])
    assert.equal(mediaPath(url, true), null)
})

test('only checked quiz answers are graded and the order of multiple selections is immaterial', () => {
  const raw = [
    { ask: 'Pick two', any_of: ['A', 'B', 'C'], answer: ['A', 'C'], explanation: 'author-only' },
  ]
  const normalized = {
    ask: 'Pick two',
    options: ['A', 'B', 'C'],
    many: true,
    answer: ['A', 'C'],
    explanation: 'author-only',
  }
  const record = {
    attempts: [{ passed: true }],
    quizChecks: [digest(JSON.stringify([normalized, ['A', 'C']]))],
  }
  const correct = quizQuestions(raw, [['C', 'A']], record)[0]
  assert.equal(correct.checked, true)
  assert.equal(correct.correct, true)
  assert.doesNotMatch(JSON.stringify(correct), /author-only/)
  assert.equal(quizQuestions(raw, [['A']], record)[0].checked, false)
  assert.equal(quizQuestions(raw, [], record)[0].checked, false)
  assert.equal(quizQuestions(raw, [['A', 'C']], { attempts: record.attempts })[0].checked, true)
  assert.equal(
    quizQuestions([{ ...raw[0], ask: 'New question' }], [['A', 'C']], record)[0].checked,
    false,
  )
})

test('safe author Markdown keeps image order, alerts, anchors, tables, diagrams and highlighted code', async () => {
  const source = [
    '# Title',
    '',
    'Before',
    '',
    '<p align="center"><img width="280" src="../../assets/snake.webp" onerror="bad()"></p>',
    '',
    '## First',
    '',
    '> [!TIP]',
    '> Read this',
    '',
    '## First',
    '',
    '| A | B |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '```mermaid',
    'graph LR',
    ' A --> B',
    '```',
    '',
    '```py',
    'print("hello")',
    '```',
    '',
    '<script>alert(1)</script><style>body{display:none}</style>',
    '',
    '[oops](javascript:bad)',
  ].join('\n')
  const result = await markdown(source, { stripTitle: true, media: (name) => 'media/' + name })
  const html = result.html
  assert.doesNotMatch(html, /<h1|<script|<style|onerror|javascript:|alert\(1\)/)
  assert.match(html, /Before[\s\S]+media\/assets\/snake.webp[\s\S]+<h2/)
  for (const marker of [
    'width="280"',
    'markdown-alert-tip',
    'table-scroll',
    'class="diagram"',
    '--shiki-dark',
  ])
    assert.ok(html.includes(marker), marker)
  assert.deepEqual(
    result.outline.map((h) => h.slug),
    ['lesson-first', 'lesson-first-1'],
  )
})
