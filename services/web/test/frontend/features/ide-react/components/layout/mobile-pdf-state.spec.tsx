// Real pages of a test copy, saved after their scripts ran, laid out by a real browser at five widths
import allPages from '../../../../pages-layout/pages.json'
const WIDTHS: [string, number, number][] = [['zoomed 320', 320, 640], ['phone 360', 360, 780], ['phone 412', 412, 915], ['small 767', 767, 1024], ['tablet 768', 768, 1024], ['tablet 1024', 1024, 768], ['laptop 1366', 1366, 768], ['desktop 1920', 1920, 1080]]
type Page = { phoneOnly?: boolean;  name: string; html: string; phone: string; bodyClass: string; attrs: Record<string, string>; bodyAttrs: Record<string, string> }
const pages = (allPages as unknown[]).filter((_, i) => i % 3 === 1)
const only = (globalThis as any).Cypress.env('PAGES') as string | undefined
const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=menuitem],[tabindex="0"]'
const label = (e: Element) => (e.tagName.toLowerCase() + ' "' + (e.getAttribute('aria-label') || e.textContent || (e as HTMLInputElement).name || e.className || '').toString().replace(/\s+/g, ' ').trim().slice(0, 40) + '"')
const shown = (w: Window, e: Element) => { const r = e.getBoundingClientRect(); const s = w.getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0 && !(w.innerWidth < 768 && e.closest('.visually-hidden-max-md')) && !e.closest('.visually-hidden,.visually-hidden-focusable,.sr-only,[aria-hidden=true]') }
const scroller = (w: Window, e: Element | null): boolean => { for (let p = e?.parentElement; p && p !== w.document.body; p = p.parentElement) if (/auto|scroll/.test(w.getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth) return true; return false }
const THEMED = /^(Project list|Trash|Archived|Dialog|Admin projects|Admin Dialog|Menu|Long names in the list|Editor)/
describe('pages', function () {
  for (const page of pages as Page[]) {
    if (only && !page.name.includes(only)) continue
    for (const [size, width, height] of WIDTHS) {
      if (page.phoneOnly && width > 767) continue
      describe(`${page.name} @ ${size}`, function () {
        let w: Window, d: Document
        before(function () {
          cy.viewport(width, height)
          cy.window().then(async win => {
            w = win; d = win.document
            for (const [k, v] of Object.entries(page.attrs)) d.documentElement.setAttribute(k, v)
            for (const k of d.body.getAttributeNames()) d.body.removeAttribute(k)
            for (const [k, v] of Object.entries(page.bodyAttrs)) if (k !== 'style') d.body.setAttribute(k, v)
            if (!d.getElementById('still')) { const st = d.createElement('style'); st.id = 'still'; st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'; d.head.append(st) }
            d.body.className = page.bodyClass
            d.body.innerHTML = width < 768 ? page.phone : page.html
            await d.fonts.ready
          })
          cy.wait(400)
        })
        beforeEach(function () { cy.viewport(width, height) })
        const root = () => d.querySelector('[role=dialog]') || d.body
        it('the page is drawn', function () {
          const words = [...d.body.querySelectorAll('*')].filter(e => shown(w, e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())).length
          expect(words, 'pieces of text to see').to.be.at.least(3)
          expect([...d.styleSheets].reduce((n, x) => n + x.cssRules.length, 0), 'style rules').to.be.greaterThan(2000)
          expect(w.innerWidth, 'width of the window').to.equal(width)
          const side = d.querySelector('.project-list-sidebar-wrapper-react')
          if (side) expect(w.getComputedStyle(side).display !== 'none', 'sidebar to see').to.equal(width >= 768)
        })
        if (/^Dialog|Dialog/.test(page.name)) it('the dialog fits and its buttons can be reached', function () {
          const g = d.querySelector('[role=dialog] .modal-content, .modal-content')!; const r = g.getBoundingClientRect()
          expect(r.left, 'left').to.be.at.least(0); expect(r.right, 'right').to.be.at.most(width)
          const sc = g.closest('.modal')!; const last = [...g.querySelectorAll('button')].pop()!.getBoundingClientRect()
          expect(last.bottom <= height || sc.scrollHeight > sc.clientHeight || /auto|scroll/.test(w.getComputedStyle(g.querySelector('.modal-body')!).overflowY), 'last button at ' + Math.round(last.bottom) + ' of ' + height).to.equal(true)
        })
        it('no sideways scrolling', function () {
          const wide = [...d.body.querySelectorAll('*')].filter(e => shown(w, e) && e.getBoundingClientRect().right > width + 1 && !scroller(w, e)).slice(0, 4).map(e => label(e) + ' to ' + Math.round(e.getBoundingClientRect().right))
          expect(d.documentElement.scrollWidth, 'page width; past the edge: ' + wide.join('; ')).to.be.at.most(width)
        })
        it('every control is inside the page', function () {
          const bad = [...root().querySelectorAll(INTERACTIVE)].filter(e => shown(w, e)).filter(e => { const r = e.getBoundingClientRect(); return (r.right > width + 1 || r.left < -1) && !scroller(w, e) }).map(label)
          expect(bad.slice(0, 5), bad.length + ' outside').to.deep.equal([])
        })
        it('no control covers another', function () {
          const list = [...root().querySelectorAll('button,a[href],input:not([type=hidden]),select')].filter(e => shown(w, e)); const bad: string[] = []
          for (let i = 0; i < list.length && bad.length < 5; i++) for (let j = i + 1; j < Math.min(list.length, i + 40); j++) { const a = list[i], b = list[j]; if (a.contains(b) || b.contains(a)) continue; if (a.closest('.dropdown-menu.show') || b.closest('.dropdown-menu.show')) continue; const over = [...a.getClientRects()].some(p => [...b.getClientRects()].some(q => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 4 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 4)); if (over && !(w.getComputedStyle(a).position === 'fixed' || w.getComputedStyle(b).position === 'fixed' || a.closest('[style*=fixed],.sticky-top,nav,header') || b.closest('nav,header'))) { bad.push(label(a) + ' and ' + label(b)); break } }
          expect(bad).to.deep.equal([])
        })
        if (width < 800) it('controls are large enough for a finger (24 px)', function () {
          const bad = [...root().querySelectorAll(INTERACTIVE)].filter(e => shown(w, e)).filter(e => { if (e.tagName === 'A' && w.getComputedStyle(e).display === 'inline') return false; const lab = (e as HTMLInputElement).labels?.[0]; const r = (lab && /checkbox|radio/.test((e as HTMLInputElement).type) ? lab : e).getBoundingClientRect(); return r.width < 23.5 || r.height < 23.5 }).map(e => label(e) + ' ' + Math.round(e.getBoundingClientRect().width) + '×' + Math.round(e.getBoundingClientRect().height))
          expect([...new Set(bad)].slice(0, 6), bad.length + ' too small').to.deep.equal([])
        })
        it('no text is cut off', function () {
          const bad = [...root().querySelectorAll('h1,h2,h3,h4,p,button,a,label,th,td,span,li')].filter(e => shown(w, e) && e.childElementCount === 0 && (e.textContent || '').trim().length > 2).filter(e => { const s = w.getComputedStyle(e); return /hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2 && s.textOverflow !== 'ellipsis' && s.clip === 'auto' && s.clipPath === 'none' }).map(label)
          expect(bad.slice(0, 5)).to.deep.equal([])
        })
        it('text can be read: 11 px or more', function () {
          const bad = [...d.body.querySelectorAll('*')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim().length > 1) && shown(w, e) && parseFloat(w.getComputedStyle(e).fontSize) < 11).map(e => label(e) + ' ' + w.getComputedStyle(e).fontSize)
          expect([...new Set(bad)].slice(0, 5)).to.deep.equal([])
        })
        if (width === 1366 || width === 360) for (const theme of THEMED.test(page.name) ? ['light', 'default'] : ['light']) it(`text stands out from its background, ${theme === 'light' ? 'light' : 'dark'} colours`, function () {
          d.body.setAttribute('data-theme', theme)
          cy.wait(300)
          cy.readFile('test/frontend/pages-layout/axe.txt').then(src => { (w as any).eval(src); if (page.bodyAttrs['data-theme']) d.body.setAttribute('data-theme', theme); return (w as any).axe.run(root(), { runOnly: ['color-contrast', 'link-in-text-block', 'scrollable-region-focusable'] }) }).then((r: any) => {
            expect(r.violations.map((v: any) => v.id + ': ' + v.nodes.length + ' e.g. ' + v.nodes[0].target.join(' ') + ' ' + (v.nodes[0].any[0]?.message || ''))).to.deep.equal([])
          })
        })
      })
    }
  }
  it('self-check: planted faults are seen', function () {
    cy.viewport(390, 844)
    cy.window().then(win => {
      const d = win.document
      d.body.innerHTML = '<div style="width:900px;height:20px">x</div><button style="position:absolute;top:50px;left:10px;width:80px;height:10px;padding:0">one two</button><h2 style="width:40px;overflow:hidden;white-space:nowrap">a long heading</h2>'
      expect(d.documentElement.scrollWidth).to.be.greaterThan(390)
      expect(d.querySelector('button')!.getBoundingClientRect().height).to.be.lessThan(23.5)
      const h = d.querySelector('h2')!; expect(h.scrollWidth).to.be.greaterThan(h.clientWidth + 2)
    })
  })
})
