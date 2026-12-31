import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'

test('end-to-end build, partial rebuild, opt-in notes and removal of withdrawn work', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'workbook-test-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const path of [
    'scripts',
    'src',
    'astro.config.mjs',
    'package.json',
    'package-lock.json',
    'public',
  ]) {
    cpSync(path, join(cwd, path), { recursive: true })
  }
  symlinkSync(join(process.cwd(), 'node_modules'), join(cwd, 'node_modules'), 'junction')
  const course = join(cwd, 'student backup')
  const write = (file, body) => {
    mkdirSync(dirname(join(course, file)), { recursive: true })
    writeFileSync(join(course, file), body)
  }
  const html = (name) => readFileSync(join(cwd, 'dist', name + '.html'), 'utf8')
  const build = (notes = 'false') =>
    execFileSync(process.execPath, ['scripts/build.mjs'], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: '1',
        COURSE_DIR: course,
        INCLUDE_NOTES: notes,
        WORKBOOK_OWNER: 'Sam',
        WORKBOOK_REPOSITORY: 'student/course',
      },
    })
  write(
    'course.yaml',
    'schema: 1\ntitle: First steps\nsections:\n  - title: Basics\n    problems: [read, exercise, terminal, quiz, typing, next, secret]',
  )
  write('about.md', '# First steps\n\nAbout the course')
  write('assets/unused.png', 'unused')
  write('problems/read/meta.yaml', 'kind: theory\ntitle: Read')
  write('problems/read/theory.md', '# Read\n\n## Section\n\nHello')
  write('problems/exercise/meta.yaml', 'title: Exercise\nstarter: main.py')
  write('problems/exercise/main.py', '# author starter')
  write('problems/exercise/problem.md', '# Exercise\n\nWrite some code.')
  write('solutions/exercise/main.py', 'print("student-answer")')
  write('solutions/exercise/notes.md', 'optional-note')
  write('problems/terminal/meta.yaml', 'title: Terminal\nkind: terminal')
  write('problems/terminal/problem.md', '# Terminal\n\nType a command.')
  write('problems/quiz/meta.yaml', 'title: Questions\nkind: quiz')
  write(
    'problems/quiz/quiz.yaml',
    '- ask: Pick one\n  one_of: [red, blue]\n  answer: red\n  explanation: must-not-appear',
  )
  write('solutions/quiz/answers.json', '[["red"]]')
  write('problems/typing/meta.yaml', 'title: Typing\nkind: typing')
  write(
    'problems/typing/typing.yaml',
    '- filename: one.py\n  code: one\n  target: 120\n  output: never-printed\n- filename: two.py\n  code: two\n  target: 140',
  )
  write('problems/next/meta.yaml', 'title: Next\nkind: theory')
  write('problems/next/theory.md', 'unpublished-body')
  write('problems/secret/meta.yaml', 'title: Private draft\ndraft: true')
  const pass = (id) =>
    write(
      'solutions/' + id + '/progress.json',
      JSON.stringify({ id, attempts: [{ at: '2026-01-01', passed: true }] }),
    )
  for (const id of ['read', 'exercise', 'terminal', 'quiz', 'typing', 'secret']) pass(id)
  assert.match(build(), /6 rendered, 0 reused/)
  assert.match(html('index'), /5 of 6/)
  assert.match(html('index'), /red-ink/)
  assert.match(html('index'), /https:\/\/github.com\/student\/course/)
  assert.doesNotMatch(html('index'), /Private draft|unpublished-body|With notes/)
  assert.ok(!existsSync(join(cwd, 'dist/media/assets/unused.png')))
  assert.ok(!existsSync(join(cwd, 'dist/lesson-next.html')))
  for (const [i, id] of ['read', 'exercise', 'terminal', 'quiz', 'typing'].entries()) {
    const page = html('lesson-' + id)
    assert.ok(page.includes('1.' + (i + 1) + ' · '))
    assert.equal(page.match(/<h1\b/g)?.length, 1)
    assert.doesNotMatch(page, /optional-note|author starter|must-not-appear|never-printed/)
  }
  assert.match(html('lesson-exercise'), /student-answer/)
  assert.match(html('lesson-quiz'), /My answer/)
  assert.match(html('lesson-typing'), /140 characters per minute/)
  assert.match(build(), /0 rendered, 6 reused/)
  write('solutions/exercise/main.py', 'print("changed-answer")')
  assert.match(build(), /1 rendered, 5 reused/)
  assert.match(html('lesson-exercise'), /changed-answer/)
  pass('next')
  assert.match(build(), /2 rendered, 5 reused/)
  assert.match(html('lesson-next'), /unpublished-body/)
  assert.match(build('true'), /2 rendered, 5 reused/)
  assert.match(html('lesson-exercise'), /optional-note/)
  write('problems/next/meta.yaml', 'draft: true')
  assert.match(build('true'), /1 rendered, 5 reused/)
  assert.ok(!existsSync(join(cwd, 'dist/lesson-next.html')))
  assert.doesNotMatch(readFileSync(join(cwd, 'dist/assets/navigation.js'), 'utf8'), /lesson-next/)
})
