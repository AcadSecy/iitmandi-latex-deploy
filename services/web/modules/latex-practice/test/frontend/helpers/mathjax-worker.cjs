// MathJax with the settings of features/mathjax/load-mathjax.ts, in a thread of
// its own: it runs in Node only without the window that the other tests have.
const { createRequire } = require('node:module')
const path = require('node:path')
const { parentPort } = require('node:worker_threads')

const web = path.resolve(__dirname, '../../../../..')
const fromWeb = createRequire(path.join(web, 'package.json'))
const fromMathJax = createRequire(fromWeb.resolve('mathjax/package.json'))
const load = name => {
  const file = name.replace('[mathjax-newcm]', '@mathjax/mathjax-newcm-font')
  return file.startsWith('@mathjax/') ? fromMathJax(file) : fromWeb(file)
}

const ready = fromWeb('mathjax')
  .init({
    loader: {
      require: load,
      load: [
        'input/tex',
        'output/svg',
        'adaptors/liteDOM',
        'ui/safe',
        '[tex]/braket',
      ],
      paths: {
        fonts: path.join(web, 'frontend/js/vendor/libs/mathjax-font-extensions'),
      },
    },
    tex: {
      macros: { bm: ['\\boldsymbol{#1}', 1] },
      packages: {
        '[+]': ['braket'],
        '[-]': ['html', 'require', 'textmacros'],
      },
    },
    output: { displayOverflow: 'linebreak' },
    startup: { typeset: false },
  })
  .then(() => {
    global.MathJax._.mathjax.mathjax.asyncLoad = load
    return global.MathJax
  })

parentPort.on('message', async ({ id, tex, options }) => {
  try {
    const MathJax = await ready
    const math = await MathJax.tex2svgPromise(tex, options)
    parentPort.postMessage({
      id,
      html: MathJax.startup.adaptor.outerHTML(math),
    })
  } catch (error) {
    parentPort.postMessage({ id, error: String(error) })
  }
})
