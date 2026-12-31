import { readFileSync, readdirSync, lstatSync, realpathSync } from 'node:fs'
import { join, basename } from 'node:path'
import { parse } from 'yaml'
import { createHash } from 'node:crypto'

export const digest = (value) => createHash('sha256').update(value).digest('hex')

const kinds = {
  theory: ['Theory', 'BookOpen', 'theory.md'],
  terminal: ['Terminal', 'SquareTerminal', 'problem.md'],
  programming: ['Programming', 'CodeXml', 'problem.md'],
  quiz: ['Quiz', 'CircleHelp', 'intro.md'],
  typing: ['Typing', 'Keyboard', 'intro.md'],
}

// All paths, including names supplied by a course, pass through this boundary.
// A git checkout can contain symlinks even when the path looks entirely local.
export function courseFiles(dir) {
  const root = realpathSync(dir)
  function resolve(name, optional = false, directory = false) {
    const parts = name.split('/')
    if (parts.some((part) => !part || part.startsWith('.') || /[\\:\x00-\x1f]/.test(part)))
      throw new Error('Invalid course path: ' + name)
    let path = root
    for (const [i, part] of parts.entries()) {
      path = join(path, part)
      const st = lstatSync(path, { throwIfNoEntry: false })
      if (!st && optional) return null
      if (!st) throw new Error('Missing course file: ' + name)
      if (st.isSymbolicLink() || !(i < parts.length - 1 || directory ? st.isDirectory() : st.isFile()))
        throw new Error('Unsafe course path: ' + name)
    }
    return path
  }
  function text(name, optional = false) {
    const path = resolve(name, optional)
    return path
      ? readFileSync(path, 'utf8')
          .replace(/^\uFEFF/, '')
          .replace(/\r\n?/g, '\n')
      : null
  }
  function read(name, optional = false) {
    const input = text(name, optional)
    if (input === null) return null
    try {
      return name.endsWith('.json') ? JSON.parse(input) : parse(input, { maxAliasCount: 0 })
    } catch (e) {
      throw new Error('Invalid ' + name, { cause: e })
    }
  }
  function starter(folder, meta) {
    if (meta.starter) {
      resolve(folder + '/' + meta.starter)
      return basename(meta.starter)
    }
    const candidates = readdirSync(resolve(folder, false, true), { withFileTypes: true })
      .filter(
        (f) =>
          f.isFile() &&
          !f.name.startsWith('.') &&
          /\./.test(f.name) &&
          !/test|spec|\.(md|json|mod|sum|lock|toml|cfg|ini|txt|ya?ml)$/i.test(f.name),
      )
      .map((f) => f.name)
      .sort()
    return candidates.find((n) => /^(problem|main)\./.test(n)) ?? candidates[0]
  }
  return { resolve, text, read, starter }
}

export function github(value) {
  if (!value) return null
  const path = value
    .replace(/^(?:https:\/\/github\.com\/|git@github\.com:)/i, '')
    .replace(/\/?$/, '')
    .replace(/\.git$/i, '')
  if (!/^[a-zA-Z0-9-]+\/[\w-][\w.-]*$/.test(path)) return null
  return { owner: path.split('/')[0], url: 'https://github.com/' + path }
}

export function loadCourse(files, settings = {}) {
  const manifest = files.read('course.yaml')
  if (manifest?.schema !== 1 || !manifest.title || !Array.isArray(manifest.sections))
    throw new Error('Expected a schema 1 course.yaml with title and sections')
  const repo = github(settings.repository)
  if (settings.repository && !repo) throw new Error('Expected owner/repository for WORKBOOK_REPOSITORY')
  const site = {
    title: manifest.title,
    owner: settings.owner || repo?.owner,
    repo: repo?.url,
    author: github(manifest.upstream),
    notes: settings.notes === true,
  }
  const book = [],
    sections = [],
    seen = new Set(),
    pages = []
  function visit(sectionsIn, prefix = '', offset = 0) {
    for (const [index, s] of sectionsIn.entries()) {
      const number = prefix + (offset + index + 1)
      const chapter = { number, title: s.title, anchor: 'section-' + number.replaceAll('.', '-') }
      const lessons = []
      for (const id of s.problems ?? []) {
        if (typeof id !== 'string' || !/^[\w-][\w.-]*$/.test(id) || seen.has(id.toLowerCase()))
          throw new Error('Invalid or duplicate lesson ID: ' + id)
        seen.add(id.toLowerCase())
        const folder = 'problems/' + id
        files.resolve(folder, false, true)
        const work = 'solutions/' + id
        const meta = files.read(folder + '/meta.yaml', true) ?? {}
        if (meta.draft === true) continue
        const kind = meta.kind ?? 'programming'
        if (!Object.hasOwn(kinds, kind)) throw new Error('Invalid lesson kind for ' + id)
        const [type, ico, defaultFile] = kinds[kind]
        const statementPath = folder + '/' + (meta.text || defaultFile)
        const record = files.read(work + '/progress.json', true)
        if (
          record &&
          (record.id !== id ||
            !Array.isArray(record.attempts) ||
            record.attempts.some((a) => typeof a?.passed !== 'boolean' || typeof a.at !== 'string'))
        )
          throw new Error('Invalid progress record for ' + id)
        const passed =
          record?.attempts.filter((a) => a.passed === true && typeof a.at === 'string') ?? []
        const done = passed.length > 0
        const statement = done || !meta.title ? files.text(statementPath, true) : null
        const title = meta.title || statement?.match(/^#\s+([^\n]+)/m)?.[1].trim() || id
        const note = done && site.notes ? files.text(work + '/notes.md', true)?.trim() : ''
        const lesson = {
          id,
          num: number + '.' + (lessons.length + 1),
          title,
          kind,
          type,
          ico,
          done,
          hasNote: !!note,
          slug: 'lesson-' + id + '.html',
        }
        lessons.push(lesson)
        book.push(lesson)
        if (!done) continue
        const page = { ...lesson, chapter, statement: statement ?? '', note: note || '' }
        if (kind === 'programming') {
          page.filename = files.starter(folder, meta)
          if (page.filename) {
            if (['answers.json', 'notes.md', 'progress.json'].includes(page.filename.toLowerCase()))
              throw new Error('Reserved starter filename in ' + id)
            page.solution = files.text(work + '/' + page.filename, true)
          }
        }
        if (kind === 'quiz') {
          const answers = files.read(work + '/answers.json', true)
          page.questions = quizQuestions(files.read(folder + '/quiz.yaml'), answers, record)
        }
        if (kind === 'typing') {
          const snippets = files.read(folder + '/typing.yaml')
          if (!Array.isArray(snippets) || !snippets.length)
            throw new Error('Expected typing snippets for ' + id)
          page.snippets = snippets.map(({ filename, target, code }) => {
            if (
              !Number.isSafeInteger(target) ||
              target < 1 ||
              typeof code !== 'string' ||
              typeof filename !== 'string'
            )
              throw new Error('Invalid typing snippet for ' + id)
            return {
              filename,
              target,
              code: code
                .replace(/\r\n?/g, '\n')
                .replaceAll('\t', '    ')
                .replace(/\n+$/, '')
                .normalize(),
            }
          })
        }
        pages.push(page)
        lesson.at = passed.at(-1).at
      }
      if (lessons.length) sections.push({ ...chapter, lessons })
      visit(s.sections ?? [], number + '.', lessons.length)
    }
  }
  visit(manifest.sections)
  const last = book.filter((x) => x.done).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  const home = {
    kind: 'home',
    slug: 'index.html',
    sections,
    about: files.text('about.md', true) ?? '',
    last,
  }
  return { site, book, pages: [home, ...pages] }
}

// The desktop app saves selections before Check. Only a matching check (or a
// fully correct legacy pass) gives us a score we can attribute to the student.
export function quizQuestions(raw, answers, progress) {
  if (!Array.isArray(raw) || !raw.length) throw new Error('Expected questions in quiz.yaml')
  const questions = raw.map((q, i) => {
    const many = Array.isArray(q.any_of),
      options = many ? q.any_of : q.one_of
    const answer = Array.isArray(q.answer) ? q.answer : [q.answer]
    if (
      typeof q.ask !== 'string' ||
      !Array.isArray(options) ||
      !options.every((o) => typeof o === 'string') ||
      !answer.length ||
      !answer.every((a) => options.includes(a))
    )
      throw new Error('Invalid quiz question ' + (i + 1))
    const normalized = { ask: q.ask, options, many, answer }
    if (q.explanation?.trim()) normalized.explanation = q.explanation.trim()
    const saved = Array.isArray(answers?.[i]) ? answers[i] : []
    const selected = options.filter((o) => saved.includes(o)).slice(0, many ? options.length : 1)
    const check = digest(JSON.stringify([normalized, [...selected].sort()]))
    const correct = answer.length === selected.length && answer.every((a) => selected.includes(a))
    const checked = progress.quizChecks?.[i] === check
    return {
      ask: q.ask,
      many,
      correct,
      checked,
      options: options.map((label) => ({
        label,
        picked: selected.includes(label),
        right: answer.includes(label),
      })),
    }
  })
  if (!progress.quizChecks && progress.attempts.at(-1)?.passed && questions.every((q) => q.correct))
    for (const q of questions) q.checked = true
  return questions
}
