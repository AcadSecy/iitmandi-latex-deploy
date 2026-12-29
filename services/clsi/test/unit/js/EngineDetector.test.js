import { expect, describe, it, beforeEach, afterEach } from 'vitest'
import Path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { detectEngine, chooseCompiler } from '../../../app/js/EngineDetector.js'

const doc = (preamble, body = 'Hello') => `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`

describe('EngineDetector', () => {
  describe('detectEngine', () => {
    it('leaves a plain pdfLaTeX document alone', () => {
      expect(detectEngine(doc('\\usepackage{graphicx}\n\\usepackage[T1]{fontenc}'))).toBe(null)
    })

    it('picks XeLaTeX for fontspec, polyglossia and unicode-math, and names the package', () => {
      expect(detectEngine(doc('\\usepackage{fontspec}'))).toEqual({
        engine: 'xelatex',
        reason: 'fontspec',
      })
      expect(detectEngine(doc('\\usepackage[english]{polyglossia}'))).toEqual({
        engine: 'xelatex',
        reason: 'polyglossia',
      })
      expect(detectEngine(doc('\\usepackage{amsmath,unicode-math}'))).toEqual({
        engine: 'xelatex',
        reason: 'unicode-math',
      })
      expect(detectEngine(doc('\\RequirePackage { fontspec }'))).toEqual({
        engine: 'xelatex',
        reason: 'fontspec',
      })
    })

    it('picks LuaLaTeX for Lua code', () => {
      expect(detectEngine(doc('\\usepackage{luacode}'))).toEqual({
        engine: 'lualatex',
        reason: 'luacode',
      })
      expect(detectEngine(doc('\\directlua{tex.print("x")}'))).toEqual({
        engine: 'lualatex',
        reason: '\\directlua',
      })
    })

    it('ignores packages that are commented out', () => {
      expect(detectEngine(doc('% \\usepackage{fontspec}'))).toBe(null)
      expect(detectEngine(doc('\\usepackage{graphicx} % \\usepackage{fontspec}'))).toBe(null)
    })

    it('ignores the word fontspec after the preamble', () => {
      expect(detectEngine(doc('', 'We do not \\usepackage{fontspec} here.'))).toBe(null)
    })

    it('follows a magic comment', () => {
      expect(detectEngine(`% !TEX program = lualatex\n${doc('')}`)).toEqual({
        engine: 'lualatex',
        reason: 'magic-comment',
      })
      expect(detectEngine(`%!TEX TS-program = XeLaTeX\n${doc('')}`)).toEqual({
        engine: 'xelatex',
        reason: 'magic-comment',
      })
      expect(detectEngine(`% !TEX program = pdflatex\n${doc('\\usepackage{fontspec}')}`)).toEqual({
        engine: 'pdflatex',
        reason: 'magic-comment',
      })
      expect(detectEngine(`% !TEX program = word\n${doc('')}`)).toBe(null)
    })
  })

  describe('a preamble that knows about several engines', () => {
    const staysWithPdfLatex = preamble => expect(detectEngine(doc(preamble))).toBe(null)

    it('is read as pdfLaTeX reads it', () => {
      staysWithPdfLatex('\\ifxetex\n\\usepackage{fontspec}\n\\else\n\\usepackage[T1]{fontenc}\n\\fi')
      // the preamble that pandoc writes
      staysWithPdfLatex('\\ifPDFTeX\n\\usepackage[T1]{fontenc}\n\\else\n\\usepackage{unicode-math}\n\\fi')
      staysWithPdfLatex('\\ifluatex\\usepackage{fontspec}\\else\\ifxetex\\usepackage{fontspec}\\fi\\fi')
      staysWithPdfLatex('\\unless\\ifxetex\\else\\usepackage{fontspec}\\fi')
      staysWithPdfLatex('\\ifdefined\\directlua\\usepackage{fontspec}\\fi')
      staysWithPdfLatex('\\ifx\\XeTeXversion\\undefined\\else\\usepackage{fontspec}\\fi')
      staysWithPdfLatex('\\ifthenelse{\\boolean{xetex}}{\\usepackage{fontspec}}{\\usepackage[T1]{fontenc}}')
      staysWithPdfLatex('\\ifpdf\\usepackage[T1]{fontenc}\\else\\usepackage{fontspec}\\fi')
      staysWithPdfLatex('\\ifdefined\\pdftexversion\\usepackage[T1]{fontenc}\\else\\usepackage{fontspec}\\fi')
      staysWithPdfLatex('\\ifx\\pdftexversion\\undefined\\usepackage{fontspec}\\else\\usepackage[T1]{fontenc}\\fi')
      staysWithPdfLatex('\\ifdef{\\Umathcode}{\\usepackage{unicode-math}}{\\usepackage{amsmath}}')
    })

    it('keeps skipping engine branches when the preamble uses other \\if commands', () => {
      staysWithPdfLatex(
        '\\ifPDFTeX\\usepackage[T1]{fontenc}\\else\\usepackage{unicode-math}\\fi\n' +
          '\\ifdefequal{\\a}{\\b}{}{}\n\\ifclassloaded{book}{}{}\n\\newcommand{\\myiff}{\\iff}'
      )
      staysWithPdfLatex('\\let\\myif\\ifxetex\n\\ifPDFTeX\\usepackage[T1]{fontenc}\\else\\usepackage{fontspec}\\fi')
    })

    it('leaves out what LaTeX does not run', () => {
      staysWithPdfLatex('\\iffalse\n\\usepackage{fontspec}\n\\fi')
      staysWithPdfLatex('\\begin{comment}\n\\usepackage{fontspec}\n\\end{comment}')
      staysWithPdfLatex('\\begin{filecontents}[overwrite]{a.sty}\n\\usepackage{fontspec}\n\\end{filecontents}')
      staysWithPdfLatex('\\newcommand{\\x}{a\\\\% \\usepackage{fontspec}\n}')
      staysWithPdfLatex('\\DeclareOption{xetex}{\\RequirePackage{fontspec}}')
      staysWithPdfLatex('\\providecommand{\\directlua}[1]{}')
      staysWithPdfLatex('\\newcommand{\\myfont}{\\babelfont{rm}{Noto Serif}}')
      staysWithPdfLatex('\\DeclareOption{xetex}{\\RequireXeTeX}')
    })

    it('still finds a package that every engine reads', () => {
      const needsXeLatex = preamble => expect(detectEngine(doc(preamble))?.engine).toBe('xelatex')
      needsXeLatex('\\ifxetex\\else\\typeout{x}\\fi\\usepackage{fontspec}')
      needsXeLatex('\\newif\\ifdraft\\draftfalse\\ifdraft\\usepackage{showkeys}\\fi\\usepackage{fontspec}')
      needsXeLatex('\\ifdraft\\usepackage{showkeys}\\else\\usepackage{fontspec}\\fi')
      needsXeLatex('\\newcommand\\pc{\\%}\\usepackage{fontspec}')
      // the \\fi is missing
      needsXeLatex('\\ifxetex\\usepackage{fontspec}')
    })

    it('finishes quickly with many unclosed \\if tokens', () => {
      const start = performance.now()
      expect(detectEngine('\\if '.repeat(65536))).toBe(null)
      expect(performance.now() - start).toBeLessThan(500)
    })
  })

  it('knows more packages, classes and commands that need another engine', () => {
    const engine = preamble => detectEngine(doc(preamble))?.engine
    expect(engine('\\usepackage{xeCJK}')).toBe('xelatex')
    expect(engine('\\usepackage{mathspec}')).toBe('xelatex')
    expect(engine('\\usepackage[hindi]{babel}\\babelfont{rm}{Baloo 2}')).toBe('xelatex')
    expect(engine('\\usepackage{emoji}')).toBe('lualatex')
    expect(engine('\\usepackage{luatexja}')).toBe('lualatex')
    expect(engine('\\usepackage{tikz}\\usegdlibrary{trees}')).toBe('lualatex')
    expect(detectEngine('\\documentclass{ctexart}\\begin{document}')).toEqual({
      engine: 'xelatex',
      reason: 'ctexart',
    })
    expect(engine('\\usepackage{graphicx,amsmath,hyperref,babel,fontawesome5}')).toBe(undefined)
  })

  describe('Arabic and Urdu', () => {
    const lua = { engine: 'lualatex', reason: 'right-to-left' }
    const babel = options => `\\usepackage{fontspec}\n\\usepackage[${options}]{babel}\n`

    it('picks LuaLaTeX when babel sets them', () => {
      // the lines of the help page
      expect(
        detectEngine(
          doc(
            babel('english,bidi=basic') +
              '\\babelprovide[import,onchar=ids fonts]{arabic}\n\\babelprovide[import]{urdu}\n' +
              '\\babelfont[urdu]{rm}[Renderer=HarfBuzz]{Noto Nastaliq Urdu}'
          )
        )
      ).toEqual(lua)
      expect(detectEngine(doc(babel('english') + '\\babelprovide[import, main]{arabic}'))).toEqual(lua)
      expect(detectEngine(doc(babel('english') + '\\babelprovide{urdu}'))).toEqual(lua)
      expect(detectEngine(doc(babel('english, main=arabic')))).toEqual(lua)
      expect(detectEngine(doc('\\usepackage{babel}\\babelfont[*arabic]{rm}{Amiri}'))).toEqual(lua)
      expect(detectEngine(doc('\\usepackage{fontspec,babel}\\babelprovide{arabic-egypt}'))).toEqual(lua)
    })

    it('picks LuaLaTeX for bidi=basic, which stops the other engines', () => {
      expect(detectEngine(doc('\\usepackage[bidi=basic]{babel}'))).toEqual(lua)
      expect(detectEngine(doc('\\usepackage[hebrew, bidi = basic-r]{babel}'))).toEqual(lua)
    })

    it('stays with XeLaTeX where LuaLaTeX fails or reverses numbers', () => {
      const engine = preamble => detectEngine(doc(preamble))?.engine
      expect(engine('\\usepackage{polyglossia}\\setotherlanguage{arabic}')).toBe('xelatex')
      expect(engine(babel('bidi=default') + '\\babelprovide[import]{arabic}')).toBe('xelatex')
      expect(engine(babel('arabic,bidi=bidi-r'))).toBe('xelatex')
      expect(engine('\\usepackage{arabxetex}')).toBe('xelatex')
      expect(engine('\\usepackage{xepersian}')).toBe('xelatex')
      expect(engine('\\usepackage{babel}\\usepackage{bidi}\\babelprovide{arabic}')).toBe('xelatex')
    })

    it('does not change Hindi, arabic page numbers or pdfLaTeX documents', () => {
      const engine = preamble => detectEngine(doc(preamble))?.engine
      expect(
        engine(
          babel('english') + '\\babelprovide[import,onchar=ids fonts]{hindi}\\babelfont[hindi]{rm}{Noto Sans Devanagari}'
        )
      ).toBe('xelatex')
      expect(engine('\\usepackage{polyglossia}\\setotherlanguage{hindi}')).toBe('xelatex')
      expect(engine(babel('english') + '\\pagenumbering{arabic}')).toBe('xelatex')
      expect(engine(babel('english') + '% \\babelprovide{arabic}')).toBe('xelatex')
      expect(engine('\\usepackage[LAE,T1]{fontenc}\\usepackage[arabic,english]{babel}')).toBe(undefined)
    })
  })

  describe('chooseCompiler', () => {
    beforeEach(ctx => {
      ctx.dir = fs.mkdtempSync(Path.join(os.tmpdir(), 'engine-detector-'))
      ctx.main = Path.join(ctx.dir, 'main.tex')
      fs.writeFileSync(ctx.main, doc('\\usepackage{fontspec}'))
    })

    afterEach(ctx => {
      fs.rmSync(ctx.dir, { recursive: true, force: true })
    })

    it('switches the default pdfLaTeX to the engine the document needs', async ctx => {
      expect(await chooseCompiler(ctx.main, 'pdflatex')).toEqual({
        compiler: 'xelatex',
        reason: 'fontspec',
      })
    })

    describe('with the files that the preamble loads', () => {
      const choose = async (ctx, files, main = 'main.tex') => {
        for (const [name, text] of Object.entries(files)) {
          const path = Path.join(ctx.dir, 'project', name)
          fs.mkdirSync(Path.dirname(path), { recursive: true })
          fs.writeFileSync(path, text)
        }
        const project = Path.join(ctx.dir, 'project')
        return await chooseCompiler(Path.join(project, main), 'pdflatex', project)
      }
      const fontspec = { compiler: 'xelatex', reason: 'fontspec' }
      const none = { compiler: 'pdflatex' }

      it('reads \\input files, packages and classes of the project', async ctx => {
        expect(
          await choose(ctx, {
            'main.tex': doc('\\input{setup/fonts}'),
            'setup/fonts.tex': '\\input{setup/more.tex}',
            'setup/more.tex': '\\usepackage{fontspec}',
          })
        ).toEqual(fontspec)
        expect(
          await choose(ctx, {
            'main.tex': doc('\\usepackage{style/thesis}'),
            'style/thesis.sty': '\\RequirePackage{fontspec}',
          })
        ).toEqual(fontspec)
        expect(
          await choose(ctx, {
            'main.tex': '\\documentclass{iitm}\\begin{document}',
            'iitm.cls': '\\LoadClass{article}\\RequirePackage{fontspec}',
          })
        ).toEqual(fontspec)
        expect(
          await choose(ctx, {
            'main.tex': doc('\\import{setup/}{fonts2}'),
            'setup/fonts2.tex': '\\usepackage{fontspec}',
          })
        ).toEqual(fontspec)
        expect(
          await choose(
            ctx,
            {
              'thesis/main.tex': doc('\\input{../shared}'),
              'shared.tex': '\\usepackage{fontspec}',
            },
            'thesis/main.tex'
          )
        ).toEqual(fontspec)
      })

      it('picks LuaLaTeX when a loaded file sets up Urdu', async ctx => {
        expect(
          await choose(ctx, {
            'main.tex': doc('\\usepackage{fontspec}\n\\input{setup/urdu}'),
            'setup/urdu.tex': '\\usepackage[bidi=basic]{babel}\n\\babelprovide[import]{urdu}',
          })
        ).toEqual({ compiler: 'lualatex', reason: 'right-to-left' })
      })

      it('leaves alone files that are not loaded in the preamble', async ctx => {
        expect(
          await choose(ctx, {
            'main.tex': doc('', '\\input{chapter}'),
            'chapter.tex': '\\usepackage{fontspec}',
            'other.sty': '\\RequirePackage{fontspec}',
          })
        ).toEqual(none)
        expect(
          await choose(ctx, {
            'main.tex': doc('\\DeclareOption{xetex}{\\input{xe-fonts}}\n\\inputencoding{utf8}'),
            'xe-fonts.tex': '\\usepackage{fontspec}',
            'encoding.tex': '\\usepackage{fontspec}',
          })
        ).toEqual(none)
      })

      it('ends when files load each other', async ctx => {
        expect(
          await choose(ctx, {
            'main.tex': doc('\\input{a}'),
            'a.tex': '\\input{b}',
            'b.tex': '\\input{a}',
          })
        ).toEqual(none)
      })

      it('reads nothing outside the project', async ctx => {
        fs.writeFileSync(Path.join(ctx.dir, 'outside.tex'), '\\usepackage{fontspec}')
        expect(await choose(ctx, { 'main.tex': doc('\\input{../outside}') })).toEqual(none)
        fs.symlinkSync(Path.join(ctx.dir, 'outside.tex'), Path.join(ctx.dir, 'project', 'link.tex'))
        expect(await choose(ctx, { 'main.tex': doc('\\input{link}') })).toEqual(none)
      })
    })

    it('keeps a compiler the owner chose', async ctx => {
      expect(await chooseCompiler(ctx.main, 'lualatex')).toEqual({
        compiler: 'lualatex',
      })
      expect(await chooseCompiler(ctx.main, 'latex')).toEqual({
        compiler: 'latex',
      })
    })

    it('keeps pdfLaTeX when the root file cannot be read or is not TeX', async ctx => {
      expect(await chooseCompiler(Path.join(ctx.dir, 'missing.tex'), 'pdflatex')).toEqual({
        compiler: 'pdflatex',
      })
      expect(await chooseCompiler(Path.join(ctx.dir, 'main.Rtex'), 'pdflatex')).toEqual({
        compiler: 'pdflatex',
      })
    })
  })
})
