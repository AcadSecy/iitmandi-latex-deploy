// Imported only by load-mathlive.ts, so that everything here is loaded on
// demand, in its own chunk.
import { MathfieldElement } from 'mathlive'
// @font-face rules for the KaTeX fonts MathLive draws with. css-loader turns
// each url(fonts/KaTeX_*.woff2) into an import of the font file inside the
// mathlive package, which webpack emits as public/fonts/KaTeX_*-[hash].woff2
// (the woff2 asset rule), so the fonts come from this server and not a CDN.
// The stylesheet also sets --ML__static-fonts, which tells MathLive that the
// fonts are declared already.
import 'mathlive/fonts.css'
import '../styles/equation-editor.css'

// MathLive would otherwise look for ./fonts and ./sounds next to its script,
// which is a bundle chunk here. With no directory it never fetches fonts
// itself, and plays no keyboard sounds.
MathfieldElement.fontsDirectory = null
MathfieldElement.soundsDirectory = null

// What a screen reader gets as the name of the box is made with marks for a
// speech engine in it, and MathLive takes them out only when a kind of markup
// is set
MathfieldElement.textToSpeechMarkup = 'ssml_step'

export { MathfieldElement }
