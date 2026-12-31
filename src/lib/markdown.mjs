import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import { toHtml } from 'hast-util-to-html'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import Slugger from 'github-slugger'
import { bundledLanguages, codeToHtml } from 'shiki'
import { extname } from 'node:path'
import { I } from './icons.mjs'

// Course HTML is input, never a template. Sanitize before adding our own
// markup, including code colours, heading IDs and the diagram controls.
const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeSanitize, {
    tagNames:
      'a b blockquote br code del details div em h1 h2 h3 h4 h5 h6 hr i img kbd li mark ol p pre s samp small span strong sub summary sup table tbody td th thead tr ul'.split(
        ' ',
      ),
    attributes: {
      a: ['href', 'title'],
      img: ['src', 'alt', 'width', 'title'],
      p: ['align'],
      th: ['align'],
      td: ['align'],
      ol: ['start'],
      code: [['className', /^language-[\w+-]+$/]],
    },
    protocols: { href: ['https', 'http', 'mailto'], src: [] },
    strip: ['script', 'style', 'iframe', 'object', 'svg', 'template'],
  })
const escape = (s) => toHtml({ type: 'text', value: s })
const alerts = {
  NOTE: 'Info',
  TIP: 'Lightbulb',
  WARNING: 'TriangleAlert',
  CAUTION: 'OctagonAlert',
  IMPORTANT: 'MessageSquareWarning',
}
const copy =
  '<button type="button" class="copy" aria-label="Copy code" title="Copy code">' +
  I.Copy +
  '<span>Copy</span></button>'
function raw(node, html) {
  Object.assign(node, { type: 'raw', value: html })
  delete node.children
}

export async function codeBlock(code, language, filename) {
  const aliases = {
    postgresql: 'sql',
    pgsql: 'sql',
    psql: 'sql',
    shellscript: 'bash',
    shell: 'bash',
    zsh: 'bash',
    rs: 'rust',
    golang: 'go',
    cs: 'csharp',
  }
  const name = language.toLowerCase()
  const lang = Object.hasOwn(aliases, name)
    ? aliases[name]
    : Object.hasOwn(bundledLanguages, name)
      ? name
      : 'text'
  const html = await codeToHtml(code, { lang, themes: { light: 'github-light', dark: 'github-dark' } })
  if (filename)
    return (
      '<div class="codebox codefile lines"><div class="filename">' +
      I.FileCode +
      escape(filename) +
      copy +
      '</div>' +
      html +
      '</div>'
    )
  return '<div class="codebox">' + html + copy + '</div>'
}

export function codeFile(filename, code) {
  return codeBlock(code.replace(/\n$/, ''), extname(filename).slice(1), filename)
}

// Only explicitly linked media can be copied into the published tree.
export function mediaPath(url, download = false) {
  if (typeof url !== 'string') return null
  const path = url.replace(/^(?:\.\/|\.\.\/\.\.\/)/, '')
  const image = /^assets\/[\w-][\w.-]*\.(?:png|webp|gif|jpe?g|avif)$/i
  const attachment = /^downloads\/[\w-][\w.-]*\.(?:pdf|zip|csv|tsv|xls|xlsx|txt|json|ods|sql)$/i
  return image.test(path) || (download && attachment.test(path)) ? path : null
}

export async function markdown(
  source,
  { prefix = 'lesson', stripTitle = false, overview = false, media } = {},
) {
  const tree = parser.runSync(parser.parse(source))
  const outline = [],
    slugger = new Slugger()
  if (stripTitle && tree.children[0]?.tagName === 'h1') tree.children.shift()
  const first = tree.children.find((n) => n.type === 'element')
  let cover = null
  const content = first?.children?.filter((n) => n.type !== 'text' || n.value.trim())
  if (overview && first?.tagName === 'p' && content.length === 1 && content[0].tagName === 'img') {
    const img = content[0].properties
    const path = mediaPath(img.src)
    if (path) {
      cover = { src: media(path), alt: img.alt ?? '' }
      tree.children.splice(tree.children.indexOf(first), 1)
    }
  }
  const preview = toString(tree.children.find((n) => n.tagName === 'p') ?? tree)
    .replace(/\s+/g, ' ')
    .trim()
  const blocks = []
  visit(tree, 'element', (node) => {
    const props = node.properties
    if (node.tagName === 'img') {
      const path = mediaPath(props.src)
      if (!path) {
        raw(node, escape(props.alt || ''))
        return
      }
      props.src = media(path)
      props.loading = 'lazy'
      if (!/^\d{1,4}$/.test(props.width)) delete props.width
    }
    if (node.tagName === 'a') {
      const url = props.href ?? ''
      const path = mediaPath(url, true)
      if (path) props.href = media(path)
      else if (url.startsWith('#')) props.href = '#' + prefix + '-' + url.slice(1)
      else if (!/^(?:https?:\/\/|mailto:)/i.test(url)) delete props.href
    }
    if (node.tagName === 'p' && node.children.length === 1 && node.children[0].tagName === 'img')
      props.className = ['sticker']
    if (node.tagName === 'h1') node.tagName = 'h2'
    if (/^h[2-6]$/.test(node.tagName)) {
      const title = toString(node)
      props.id = prefix + '-' + slugger.slug(title)
      if (node.tagName === 'h2') outline.push({ title, slug: props.id })
    }
    if (node.tagName === 'blockquote') {
      const text = node.children.find((c) => c.tagName === 'p')?.children[0]
      const key =
        text?.type === 'text' && text.value.match(/^\[!(NOTE|TIP|WARNING|CAUTION|IMPORTANT)\]\s*/)?.[1]
      if (key) {
        text.value = text.value.replace(/^\[!\w+\]\s*/, '')
        const label = key[0] + key.slice(1).toLowerCase()
        node.tagName = 'div'
        props.className = ['markdown-alert', 'markdown-alert-' + key.toLowerCase()]
        node.children.unshift({
          type: 'raw',
          value: '<div class="markdown-alert-title">' + I[alerts[key]] + label + '</div>',
        })
      }
    }
    if (node.tagName === 'pre' && node.children[0]?.tagName === 'code') blocks.push(node)
  })
  for (const node of blocks) {
    const code = node.children[0],
      value = toString(code).replace(/\n$/, '')
    const lang = code.properties.className?.[0]?.replace(/^language-/, '') ?? 'text'
    if (lang === 'mermaid') {
      raw(node, '<figure class="diagram"><pre>' + escape(value) + '</pre></figure>')
    } else raw(node, await codeBlock(value, lang))
  }
  visit(tree, 'element', (node) => {
    if (node.tagName === 'table')
      raw(node, '<div class="table-scroll">' + toHtml(node, { allowDangerousHtml: true }) + '</div>')
  })
  const html = toHtml(tree, { allowDangerousHtml: true }).trim()
  return { html, cover, outline, preview }
}
