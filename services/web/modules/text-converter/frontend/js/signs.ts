const pairs = (text: string) =>
  Object.fromEntries(
    text
      .trim()
      .split(/\s+/)
      .map(entry => {
        const sign = String.fromCodePoint(entry.codePointAt(0)!)
        return [sign, entry.slice(sign.length + 1)]
      })
  ) as Record<string, string>

/** Signs and Greek letters as commands of math */
export const MATH_SIGNS = pairs(String.raw`
−=- ×=\times ÷=\div ±=\pm ∓=\mp ·=\cdot ⋅=\cdot ∙=\cdot ∗=* ∘=\circ ≤=\leq ≥=\geq ⩽=\leq ⩾=\geq ≪=\ll ≫=\gg ≠=\neq ≈=\approx
≃=\simeq ≅=\cong ≡=\equiv ∼=\sim ∝=\propto ∞=\infty √=\surd ∑=\sum ∏=\prod ∐=\coprod ∫=\int ∬=\iint ∭=\iiint ∮=\oint ∂=\partial
∇=\nabla ∆=\Delta ∈=\in ∉=\notin ∋=\ni ⊂=\subset ⊃=\supset ⊆=\subseteq ⊇=\supseteq ⊄=\not\subset ∪=\cup ∩=\cap ∅=\emptyset
⌀=\emptyset ∖=\setminus ∀=\forall ∃=\exists ∄=\nexists ¬=\lnot ∧=\land ∨=\lor ⊕=\oplus ⊗=\otimes ⊖=\ominus ⊙=\odot ⊥=\perp ∥=\parallel ∦=\nparallel
∠=\angle ∡=\measuredangle △=\triangle ▽=\bigtriangledown ◁=\triangleleft ▷=\triangleright □=\square ■=\blacksquare ◇=\diamond ◆=\blacklozenge ○=\circ ●=\bullet
→=\to ←=\leftarrow ↔=\leftrightarrow ⇒=\Rightarrow ⇐=\Leftarrow ⇔=\Leftrightarrow ⟹=\Longrightarrow ⟸=\Longleftarrow ⟺=\iff ⟶=\longrightarrow
⟵=\longleftarrow ↑=\uparrow ↓=\downarrow ↕=\updownarrow ⇑=\Uparrow ⇓=\Downarrow ↦=\mapsto ⟼=\longmapsto ↗=\nearrow ↘=\searrow ↙=\swarrow ↖=\nwarrow
⇌=\rightleftharpoons ⇋=\leftrightharpoons ⇄=\rightleftarrows ➜=\to ➔=\to ➡=\to ⬅=\leftarrow ⬆=\uparrow ⬇=\downarrow ↪=\hookrightarrow ⊢=\vdash ⊨=\models ⊤=\top
∴=\therefore ∵=\because ⟨=\langle ⟩=\rangle 〈=\langle 〉=\rangle ⌈=\lceil ⌉=\rceil ⌊=\lfloor ⌋=\rfloor ‖=\| ∣=\mid ∤=\nmid ′=' ″='' ‴=''' ℓ=\ell ℏ=\hbar ℎ=h
ℜ=\Re ℑ=\Im ℘=\wp ℵ=\aleph ℝ=\mathbb{R} ℕ=\mathbb{N} ℤ=\mathbb{Z} ℚ=\mathbb{Q} ℂ=\mathbb{C} ℙ=\mathbb{P} ℍ=\mathbb{H} ℒ=\mathcal{L} ℋ=\mathcal{H} ℱ=\mathcal{F} ℰ=\mathcal{E}
ℳ=\mathcal{M} ℛ=\mathcal{R} ℬ=\mathcal{B} ∎=\blacksquare ✓=\checkmark ✔=\checkmark ✅=\checkmark ☑=\checkmark ✗=\times ✘=\times ✕=\times ✖=\times ❌=\times ★=\bigstar
⭐=\bigstar ☆=\star ☐=\square ⋯=\cdots ⋮=\vdots ⋱=\ddots ≜=\triangleq ≔=:= ≐=\doteq ≺=\prec ≻=\succ ⪯=\preceq ⪰=\succeq ⋆=\star †=\dagger ♠=\spadesuit ♥=\heartsuit ♦=\diamondsuit ♣=\clubsuit
♯=\sharp ♭=\flat ♮=\natural ⅓=\frac{1}{3} ⅔=\frac{2}{3} ⅕=\frac{1}{5} ⅛=\frac{1}{8} ⅜=\frac{3}{8} ⅝=\frac{5}{8} ⅞=\frac{7}{8} ⅙=\frac{1}{6} ⅚=\frac{5}{6} ⅖=\frac{2}{5} ⅗=\frac{3}{5} ⅘=\frac{4}{5}
α=\alpha β=\beta γ=\gamma δ=\delta ε=\varepsilon ϵ=\epsilon ζ=\zeta η=\eta θ=\theta ϑ=\vartheta ι=\iota κ=\kappa λ=\lambda μ=\mu µ=\mu ν=\nu ξ=\xi ο=o π=\pi ϖ=\varpi ρ=\rho ϱ=\varrho
σ=\sigma ς=\varsigma τ=\tau υ=\upsilon φ=\varphi ϕ=\phi χ=\chi ψ=\psi ω=\omega Γ=\Gamma Δ=\Delta Θ=\Theta Λ=\Lambda Ξ=\Xi Π=\Pi Σ=\Sigma Υ=\Upsilon Φ=\Phi Ψ=\Psi Ω=\Omega Ω=\Omega
Α=A Β=B Ε=E Ζ=Z Η=H Ι=I Κ=K Μ=M Ν=N Ο=O Ρ=P Τ=T Χ=X ½=\frac{1}{2} ¼=\frac{1}{4} ¾=\frac{3}{4} °=^\circ …=\ldots –=- —=- ‐=- ‑=-
`)

/** Signs of ordinary text that have a command, or a plain way to write them */
export const TEXT_SIGNS: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
  '\u2013': '--',
  '\u2014': '---',
  '\u2015': '---',
  '\u2012': '--',
  '\u2010': '-',
  '\u2011': '-',
  '\u2026': '\\ldots{}',
  '\u201c': '``',
  '\u201d': "''",
  '\u201e': ',,',
  '\u201f': '``',
  '\u00ab': '``',
  '\u00bb': "''",
  '\u2018': '`',
  '\u2019': "'",
  '\u201a': ',',
  '\u201b': '`',
  '\u2039': '`',
  '\u203a': "'",
  '\u2032': "'",
  '\u2033': "''",
  '\u02bc': "'",
  '\u00a0': '~',
  '\u202f': '~',
  '\u2007': '~',
  '\u2009': '\\,',
  '\u200a': '\\,',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u3000': ' ',
  '°': '\\textdegree{}',
  '℃': '\\textdegree{}C',
  '℉': '\\textdegree{}F',
  '€': '\\texteuro{}',
  '£': '\\pounds{}',
  '¥': '\\textyen{}',
  '¢': '\\textcent{}',
  '₹': 'Rs.~',
  '©': '\\textcopyright{}',
  '®': '\\textregistered{}',
  '™': '\\texttrademark{}',
  '§': '\\S{}',
  '¶': '\\P{}',
  '†': '\\dag{}',
  '‡': '\\ddag{}',
  '•': '\\textbullet{}',
  '▪': '\\textbullet{}',
  '◦': '$\\circ$',
  '·': '\\textperiodcentered{}',
  '½': '\\textonehalf{}',
  '¼': '\\textonequarter{}',
  '¾': '\\textthreequarters{}',
  '№': 'No.',
  '‰': '\\textperthousand{}',
  '\ufb00': 'ff',
  '\ufb01': 'fi',
  '\ufb02': 'fl',
  '\ufb03': 'ffi',
  '\ufb04': 'ffl',
  '\ufb05': 'st',
  '\ufb06': 'st',
}

export const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ'
export const SUPERSCRIPT_LETTERS = '0123456789+-=()ni'
export const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₖₗₘₙₚₛₜᵢⱼ'
export const SUBSCRIPT_LETTERS = '0123456789+-=()aeoxklmnpstij'

/** Invisible characters that copied text brings along */
export const INVISIBLE =
  /[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe00-\ufe0f]/g
