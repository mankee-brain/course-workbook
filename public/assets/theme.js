try {
  const preferred = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  const value = localStorage.getItem('workbookTheme')
  document.documentElement.dataset.mode = ['dark', 'light'].includes(value) ? value : preferred
} catch {}
