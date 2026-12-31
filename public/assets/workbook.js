;(() => {
  const $ = (s, root = document) => root.querySelector(s),
    $$ = (s, root = document) => [...root.querySelectorAll(s)]
  const theme = $('.theme'),
    root = document.documentElement
  function setMode(mode) {
    root.dataset.mode = mode
    theme.title = 'Switch to ' + (mode === 'dark' ? 'light' : 'dark') + ' theme'
    theme.setAttribute('aria-label', theme.title)
  }
  setMode(root.dataset.mode)
  theme.addEventListener('click', () => {
    const mode = root.dataset.mode === 'dark' ? 'light' : 'dark'
    setMode(mode)
    try {
      localStorage.setItem('workbookTheme', mode)
    } catch {}
  })
  // Keep progress-dependent navigation out of each cached lesson.
  const menu = $('.menu')
  if (menu) {
    const lessons = window.workbookLessons || []
    const pos = lessons.findIndex((l) => l.slug === menu.dataset.current)
    for (const lesson of lessons) {
      const a = document.createElement('a')
      a.href = lesson.slug
      const n = document.createElement('small')
      n.textContent = lesson.num
      const title = document.createElement('span')
      title.textContent = lesson.title
      a.append(n, title)
      if (lesson.slug === menu.dataset.current) a.setAttribute('aria-current', 'page')
      menu.append(a)
    }
    function adjacent(a, lesson, label) {
      if (!lesson) return
      a.href = lesson.slug
      const text = $('span', a)
      const small = document.createElement('small')
      small.textContent = label
      text.replaceChildren(small, lesson.num + ' ' + lesson.title)
    }
    const [prev, next] = $$('.siblings a')
    adjacent(prev, lessons[pos - 1], 'Previous')
    adjacent(next, lessons[pos + 1], 'Next')
    if (lessons.length === 1) next.remove()
  }
  const contents = $('.contents')
  document.addEventListener('click', (e) => {
    if (contents?.open && !contents.contains(e.target)) contents.open = false
  })
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && contents?.open) {
      contents.open = false
      $('summary', contents).focus()
    }
  })
  const filters = $$('[data-filter]')
  function filter(name) {
    for (const b of filters) b.setAttribute('aria-pressed', String(b.dataset.filter === name))
    let matches = 0
    for (const chapter of $$('.chapter')) {
      const list = $$('li[data-done]', chapter)
      for (const li of list)
        li.hidden =
          name === 'done'
            ? li.dataset.done === 'no'
            : name === 'noted'
              ? li.dataset.note === 'no'
              : false
      const visible = list.filter((li) => !li.hidden).length
      matches += visible
      $('.count', chapter).textContent =
        name === 'all'
          ? list.filter((li) => li.dataset.done === 'yes').length + ' of ' + visible + ' complete'
          : visible + (visible === 1 ? ' lesson' : ' lessons')
      chapter.open = true
      chapter.hidden = !visible
    }
    const empty = $('#no-matches')
    if (empty) {
      empty.hidden = matches !== 0
      empty.textContent = name === 'noted' ? 'No notes to show yet.' : 'No completed lessons yet.'
    }
  }
  filters.forEach((b) => (b.onclick = () => filter(b.dataset.filter)))
  function hashState() {
    if (location.hash.startsWith('#pending-')) {
      const target = document.getElementById(location.hash.slice(1))
      if (target) {
        filter('all')
        target.open = true
        requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }))
      }
    }
  }
  addEventListener('hashchange', hashState)
  hashState()
  const anchors = $$('.chaptermap a, .qindex a')
  if (anchors.length) {
    const locations = anchors.map((a) => [a, document.getElementById(a.getAttribute('href').slice(1))])
    function mark() {
      const current =
        locations.filter(([, h]) => h && h.getBoundingClientRect().top <= 135).pop() || locations[0]
      for (const a of anchors) {
        if (a === current[0]) a.setAttribute('aria-current', 'location')
        else a.removeAttribute('aria-current')
      }
    }
    mark()
    addEventListener('scroll', mark, { passive: true })
  }
  $$('.shortmap a').forEach(
    (a) =>
      (a.onclick = () => {
        a.closest('details').open = false
      }),
  )
  $$('.copy').forEach(
    (b) =>
      (b.onclick = async () => {
        const code = b.closest('.codebox').querySelector('pre').textContent
        const text = $('span', b)
        try {
          await navigator.clipboard.writeText(code)
          text.textContent = 'Copied'
        } catch {
          const area = document.createElement('textarea')
          area.value = code
          area.style.cssText = 'position:fixed;left:-1000px;top:0'
          document.body.appendChild(area)
          area.select()
          text.textContent = document.execCommand('copy') ? 'Copied' : 'Select code'
          area.remove()
          b.focus({ preventScroll: true })
        }
        b.classList.add('copied')
        clearTimeout(b.timer)
        b.timer = setTimeout(() => {
          b.classList.remove('copied')
          text.textContent = 'Copy'
        }, 1700)
      }),
  )
  const dialog = $('#enlarge')
  const figures = $$('.diagram')
  if (figures.length) {
    const script = document.createElement('script')
    script.src = 'assets/mermaid.min.js'
    script.onload = async () => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        theme: 'neutral',
        fontFamily: 'system-ui, sans-serif',
      })
      for (const [i, figure] of figures.entries()) {
        const source = figure.textContent
        try {
          const { svg } = await mermaid.render('chart-' + i, source)
          const pic = new Image()
          pic.alt = source.match(/^\s*accTitle:\s*(.+)$/m)?.[1] || 'Lesson diagram'
          pic.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
          // Mermaid uses percentage widths, which collapse inside a shrink-to-fit button.
          const box = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement.viewBox
            ?.baseVal
          if (box?.width) pic.width = Math.ceil(box.width)
          await pic.decode()
          const zoom = document.createElement('button')
          zoom.className = 'zoom'
          zoom.title = 'Enlarge diagram'
          zoom.setAttribute('aria-label', 'Enlarge diagram. ' + pic.alt)
          zoom.append(pic)
          zoom.onclick = () => {
            $('.bigart').replaceChildren(pic.cloneNode(true))
            dialog.showModal()
          }
          figure.replaceChildren(zoom)
        } catch {
          // Leave the original diagram text readable if Mermaid can't draw it.
          figure.classList.add('diagram-error')
        }
      }
    }
    document.head.append(script)
  }
  dialog.onclick = (e) => {
    if (e.target === dialog || e.target.closest('button')) dialog.close()
  }
})()

;(() => {
  const $ = (s) => document.querySelector(s)
  const bar = $('.mast'),
    title = $('.opening h1, #prompt-heading')
  function sticky() {
    bar.classList.toggle('scrolled', scrollY > 3)
    bar.classList.toggle(
      'reading',
      !!title && title.getBoundingClientRect().bottom <= bar.offsetHeight + 1,
    )
  }
  sticky()
  addEventListener('scroll', sticky, { passive: true })
  addEventListener('resize', sticky)
  const dlg = $('#notebook')
  if (!dlg) return
  const pages = $('.pages'),
    sections = Array.from(pages.querySelectorAll('h2[id]'))
  const select = $('.paperjump select')
  let active = 0,
    offset = 0,
    requested = null
  const topOf = (s) => s.getBoundingClientRect().top - pages.getBoundingClientRect().top
  function refresh() {
    if (!select || !pages.clientHeight) return
    active = 0
    sections.forEach((s, i) => {
      if (topOf(s) <= 52) active = i
    })
    if (pages.scrollTop > 0 && pages.scrollHeight - pages.clientHeight - pages.scrollTop <= 2)
      active = sections.length - 1
    // More than one heading can fit at the bottom of the note. Keep the
    // explicit selection until the reader actually scrolls away.
    if (requested?.scroll === pages.scrollTop) active = requested.index
    else requested = null
    select.selectedIndex = active
    $('.which').textContent = active + 1 + ' of ' + sections.length
    $('.earlier').disabled = active === 0
    $('.later').disabled = active === sections.length - 1
  }
  function jump(idx) {
    if (!sections[idx]) return
    pages.scrollTop = idx === 0 ? 0 : Math.ceil(pages.scrollTop + topOf(sections[idx]) - 22)
    requested = { scroll: pages.scrollTop, index: idx }
    refresh()
  }
  if (select) {
    select.onchange = () => jump(select.selectedIndex)
    $('.earlier').onclick = () => jump(active - 1)
    $('.later').onclick = () => jump(active + 1)
  }
  let answerOffset = 0
  const pane = $('#full-answer'),
    toggle = Array.from(dlg.querySelectorAll('.flip button'))
  const small = matchMedia('(max-width:57rem)')
  function switchPane(answer) {
    if (!pane) return
    if (pages.clientHeight) offset = pages.scrollTop
    if (pane.clientHeight) answerOffset = pane.scrollTop
    dlg.classList.toggle('view-answer', answer)
    toggle.forEach((b) =>
      b.setAttribute('aria-pressed', String((b.dataset.view === 'answer') === answer)),
    )
    if (pages.clientHeight) pages.scrollTop = offset
    if (pane.clientHeight) pane.scrollTop = answerOffset
    refresh()
  }
  toggle.forEach((b) => (b.onclick = () => switchPane(b.dataset.view === 'answer')))
  if (pane) {
    pane.addEventListener(
      'scroll',
      () => {
        if (dlg.open && pane.clientHeight) answerOffset = pane.scrollTop
      },
      { passive: true },
    )
    small.addEventListener('change', () => {
      if (dlg.open) {
        switchPane(false)
        pages.scrollTop = offset
      }
    })
  }
  function show(index) {
    if (dlg.open) return
    if (pane) switchPane(false)
    dlg.showModal()
    if (pane) pane.scrollTop = answerOffset
    pages.scrollTop = offset
    if (index !== '') jump(Number(index))
    refresh()
  }
  document
    .querySelectorAll('[data-open-note]')
    .forEach((btn) => (btn.onclick = () => show(btn.dataset.openNote)))
  pages.addEventListener(
    'scroll',
    () => {
      if (dlg.open && pages.clientHeight) {
        offset = pages.scrollTop
        refresh()
      }
    },
    { passive: true },
  )
  dlg.querySelectorAll('.return,.close-book').forEach((b) => (b.onclick = () => dlg.close()))
  dlg.addEventListener('click', (e) => {
    const r = dlg.getBoundingClientRect()
    if (
      e.target === dlg &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      dlg.close()
  })
  addEventListener('resize', () => {
    if (dlg.open) refresh()
  })
  function syncLink() {
    if (location.hash === '#my-note' && $('.note-excerpt')) requestAnimationFrame(() => show('0'))
  }
  addEventListener('hashchange', syncLink)
  syncLink()
})()
