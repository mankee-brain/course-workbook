import {
  existsSync,
  readFileSync,
  realpathSync,
  readdirSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  renameSync,
  copyFileSync,
} from 'node:fs'
import { join, resolve, dirname, sep } from 'node:path'
import { build } from 'astro'
import { courseFiles, loadCourse, digest } from '../src/lib/course.mjs'
import { renderPage } from '../src/lib/render.mjs'
import { mediaPath } from '../src/lib/markdown.mjs'

const env = process.env
const dir = env.COURSE_DIR || process.argv[2]
if (!dir) throw new Error('Set COURSE_DIR to the student folder containing course.yaml.')
const courseDir = realpathSync(resolve(dir))
for (const output of ['dist', '.workbook-cache', 'public']) {
  const path = resolve(output)
  if (courseDir === path || courseDir.startsWith(path + sep))
    throw new Error('Keep the course outside ' + output)
}
const files = courseFiles(courseDir)
const { site, book, pages } = loadCourse(files, {
  repository: env.WORKBOOK_REPOSITORY || env.GITHUB_REPOSITORY,
  owner: env.WORKBOOK_OWNER,
  notes: env.INCLUDE_NOTES === 'true',
})

// A cached document depends on the generator and its own inputs. The list
// of finished lessons is shared so a new pass doesn't invalidate every page.
const version = digest(
  [
    'package-lock.json',
    'astro.config.mjs',
    'scripts/build.mjs',
    ...readdirSync('src', { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .sort(),
  ]
    .map((f) => digest(readFileSync(f)))
    .join(''),
)
// Only the home page shows a notes filter. Each lesson already includes its own note input.
const { notes, ...identity } = site
const cache = '.workbook-cache'
const temp = mkdtempSync('.workbook-build-')
const out = join(temp, 'site')
const fresh = join(temp, 'cache')
const input = join(temp, 'pages.json')
mkdirSync(fresh)
const assets = new Set()
const changed = [],
  reused = []
try {
  for (const data of pages) {
    const key = digest(JSON.stringify([version, identity, data.kind === 'home' && notes, data]))
    const path = join(cache, key + '.json')
    let entry
    if (existsSync(path)) {
      try {
        entry = JSON.parse(readFileSync(path, 'utf8'))
      } catch {
        /* A partial cache is a miss. */
      }
    }
    if (entry?.slug === data.slug && typeof entry.html === 'string' && Array.isArray(entry.files)) {
      reused.push(entry)
      copyFileSync(path, join(fresh, key + '.json'))
    } else {
      entry = await renderPage(data)
      changed.push({ ...entry, key })
    }
    for (const name of entry.files) {
      if (typeof name !== 'string' || mediaPath(name, true) !== name)
        throw new Error('Invalid media path')
      assets.add(name)
    }
  }
  if (changed.length) {
    writeFileSync(input, JSON.stringify({ site, pages: changed.map((x) => x.page) }))
    process.env.WORKBOOK_INPUT = resolve(input)
    await build({ outDir: resolve(out), logLevel: 'warn' })
  } else cpSync('public', out, { recursive: true })
  for (const { slug, html } of reused) writeFileSync(join(out, slug), html)
  let hasDiagrams = reused.some((p) => p.html.includes('class="diagram"'))
  for (const {
    key,
    page: { slug },
    files: references,
  } of changed) {
    const html = readFileSync(join(out, slug), 'utf8')
    hasDiagrams ||= html.includes('class="diagram"')
    writeFileSync(join(fresh, key + '.json'), JSON.stringify({ slug, html, files: references }))
  }
  copyFileSync('node_modules/lucide/LICENSE', join(out, 'assets/lucide-license.txt'))
  if (hasDiagrams) {
    copyFileSync('node_modules/mermaid/dist/mermaid.min.js', join(out, 'assets/mermaid.min.js'))
    copyFileSync('node_modules/mermaid/THIRD_PARTY_NOTICES', join(out, 'assets/mermaid-notices.txt'))
    copyFileSync('node_modules/mermaid/LICENSE', join(out, 'assets/mermaid-license.txt'))
  }
  for (const name of assets) {
    const path = join(out, 'media', name)
    mkdirSync(dirname(path), { recursive: true })
    copyFileSync(files.resolve(name), path)
  }
  const navigation = book
    .filter((l) => l.done)
    .map(({ num, title, slug, kind }) => ({ num, title, slug, kind }))
  writeFileSync(
    join(out, 'assets/navigation.js'),
    'window.workbookLessons = ' + JSON.stringify(navigation).replaceAll('<', '\\u003c') + ';\n',
  )
  writeFileSync(join(out, '.nojekyll'), '')
  // Only replace the previous output after every page and linked asset succeeded.
  for (const [from, to] of [
    [out, 'dist'],
    [fresh, cache],
  ]) {
    rmSync(to, { recursive: true, force: true })
    renameSync(from, to)
  }
  console.log(
    'Workbook: ' +
      changed.length +
      ' rendered, ' +
      reused.length +
      ' reused, ' +
      navigation.length +
      ' of ' +
      book.length +
      ' lessons completed.',
  )
} finally {
  rmSync(temp, { recursive: true, force: true })
}
