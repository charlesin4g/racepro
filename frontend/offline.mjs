import { readFileSync, writeFileSync } from 'node:fs'

// Package the same React production build for local, offline review.
const read = (path) =>
  readFileSync(new URL('./dist/' + path, import.meta.url), 'utf8')
const page = read('index.html')
  .replace(
    /<script[^>]+src="\/([^"]+)"[^>]*><\/script>/,
    (_, js) =>
      '<script type="module">' +
      read(js).replaceAll(/<\/script/gi, '<\\/script') +
      '</script>',
  )
  .replace(
    /<link[^>]+href="\/([^"]+\.css)"[^>]*>/,
    (_, css) => '<style>' + read(css) + '</style>',
  )
writeFileSync(new URL('./dist/RacePro.html', import.meta.url), page)
