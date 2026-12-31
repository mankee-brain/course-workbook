import { markdown, codeFile } from './markdown.mjs'

export async function renderPage(input) {
  const files = new Set()
  const media = (path) => {
    files.add(path)
    return 'media/' + path
  }
  const render = (source, options) => markdown(source, { media, ...options })
  const page = { ...input }
  if (page.kind === 'home') {
    const { html, cover } = await render(page.about, {
      stripTitle: true,
      overview: true,
      prefix: 'about',
    })
    page.cover = cover
    page.about = html
  } else {
    const statement = await render(page.statement, { stripTitle: true })
    page.html = statement.html
    page.outline = statement.outline
    if (page.kind === 'programming' && typeof page.solution === 'string') {
      page.file = await codeFile(page.filename, page.solution)
    }
    if (page.kind === 'typing') {
      for (const snippet of page.snippets) snippet.file = await codeFile(snippet.filename, snippet.code)
    }
    if (page.kind === 'quiz') {
      for (const [i, q] of page.questions.entries()) {
        q.index = i + 1
        q.html = (await render(q.ask, { prefix: 'ask-' + q.index })).html
        for (const [j, choice] of q.options.entries()) {
          choice.html = (await render(choice.label, { prefix: 'option-' + q.index + '-' + j })).html
        }
      }
    }
    if (page.note) {
      const { html, outline, preview } = await render(page.note, { prefix: 'note' })
      const long =
        page.note.length > 320 ||
        outline.length > 0 ||
        /<(pre|img|table|ul|ol|blockquote)\b/.test(html) ||
        page.note.split('\n').length > 5
      page.note = { html, outline, long, preview: preview.slice(0, 170) }
    }
  }
  return { page, files: [...files] }
}
