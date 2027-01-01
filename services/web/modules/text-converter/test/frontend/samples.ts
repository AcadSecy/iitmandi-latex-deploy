/** Long and untidy texts of the kind that people really paste */

export const CHAT_ANSWER = String.raw`Sure! Here's a **complete derivation** of the *damped* harmonic oscillator 🚀

---

## 1. Equation of motion

Newton's second law gives — for mass $m$, damping $b$ and stiffness $k$ —

$$
m\ddot{x} + b\dot{x} + kx = 0
$$

Dividing by $m$ and writing \( \omega_0^2 = k/m \) and \( 2\gamma = b/m \):

\[
\ddot{x} + 2\gamma\dot{x} + \omega_0^2 x = 0 \tag{1}
\]

### 1.1 Trial solution

Let $x(t) = e^{\lambda t}$. Then **$\lambda^2 + 2\gamma\lambda + \omega_0^2 = 0$**, so

$$\lambda_{\pm} = -\gamma \pm \sqrt{\gamma^2 - \omega_0^2}$$

| Case | Condition | Solution | Example |
|------|:---------:|----------|--------:|
| Under-damped | $\gamma < \omega_0$ | $x(t) = A e^{-\gamma t}\cos(\omega_d t + \phi)$ | a pendulum in air, which goes on for a long time & slows down by 5% |
| Critical | $\gamma = \omega_0$ | $x(t) = (A + Bt)e^{-\gamma t}$ | door closer |
| Over-damped | $\gamma > \omega_0$ | $x(t) = Ae^{\lambda_+ t} + Be^{\lambda_- t}$ | $|x| \to 0$ slowly |

> **Note:** the "quality factor" is $Q = \omega_0/2\gamma$. It's ≈ 10³ for a tuning fork.

## 2. Python check

1. Install the packages:
   ${'```'}bash
   pip install numpy scipy --upgrade   # 100% needed
   ${'```'}
2. Run this:

   ${'```'}python
   import numpy as np
   def f(t, y, *, g=0.1, w0=1.0):
       """Damped oscillator → returns dy/dt"""
       return [y[1], -2*g*y[1] - w0**2 * y[0]]  # x_dot & v_dot
   ${'```'}

   It prints ${'`'}y[0]_max = 5%${'`'} at the end.
3. Look at the plot
   - **Amplitude** falls as $e^{-\gamma t}$
     - after $1/\gamma$ it is 37%
       - which is *about* a third
         - and so on
           - and deeper
   - Energy: $E \propto A^2$

## 3. Matrix form

$$
\frac{d}{dt}\begin{pmatrix} x \\ v \end{pmatrix} =
\begin{pmatrix} 0 & 1 \\ -\omega_0^2 & -2\gamma \end{pmatrix}
\begin{pmatrix} x \\ v \end{pmatrix}
$$

$$
\begin{align}
E &= \tfrac12 m v^2 + \tfrac12 k x^2 \\
\frac{dE}{dt} &= -b v^2 \le 0 \quad \text{(energy is lost, 100\% of the time)}
\end{align}
$$

$$f(x) = \begin{cases} x^2 & \text{if } x \geq 0 \\ -x & \text{otherwise} \end{cases}$$

- [x] Derived the equation
- [ ] Measure $b$ in the lab (cost: $5 to $10 each)
- [ ] Compare with [the article](https://en.wikipedia.org/wiki/Damping#Q_factor_(physics)) and https://example.org/a_b?x=1&y=2%20z

Let me know if you'd like the **forced** case too! 😊[^1]

[^1]: See Taylor, *Classical Mechanics*, ch. 5, and ${'`'}scipy.integrate${'`'}.
`

export const LOST_BACKSLASHES = String.raw`The Gaussian integral is

[
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
]

where ( x \in \mathbb{R} ) and the variance is ( \sigma^2 ).

[ \nabla \cdot \mathbf{E} = \frac{\rho}{\varepsilon_0} ]

• First point with α = 0.05
• Second point: ΔE ≥ ħ/2, H₂O and 10⁻³ m²
1) numbered
2) again

Here (see below) nothing is a formula [or here].`

export const HARD_MATH = String.raw`$a^2^3$ and $x^2'$ and $x'^2$ and $\frac12$ and $x^\frac{1}{2}$ and $\sqrt[3]{x}$ and $x_\text{max}$.

$\text{v_max = 50% & more}$, $\mathbb{1}$, $\R^n$, $\argmax_x f(x)$, $\softmax(z)$, $\bm{x}$, $\ket{\psi}$, $\ce{H2O + CO2 -> H2CO3}$.

$$a &= b \\ c &= d$$

$$\begin{aligned} x &= 1 \\ y &= 2 \end{aligned}$$

$$\begin{equation} E = mc^2 \end{equation}$$

$$\begin{gather*} a = b \\ c = d \end{gather*}$$

$$\begin{eqnarray} a &=& b \\ c &=& d \end{eqnarray}$$

$$\begin{array}{c|cc} & A & B \\ \hline A & 0 & 1 \\ B & 1 & 0 \end{array}$$

$$\begin{bmatrix} 1 & 2 & 3 & 4 & 5 & 6 & 7 & 8 & 9 & 10 & 11 \end{bmatrix}$$

$$\left\{ \frac{a}{b} \middle| c \right\} \underbrace{x + y}_{=z} \overset{!}{=} \lim_{n\to\infty} \sum\limits_{i=1}^n x_i$$

$$\begin{cases} a & b & c \\ d & e & f \end{cases}$$

$$P(A|B) = \frac{P(B|A)\,P(A)}{P(B)} \qquad \boxed{x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}}$$

$$∑_{i=1}^{n} x² ≤ ∞, \quad ∂f/∂x → 0, \quad α + β ∈ ℝ, 𝑥 ≠ 𝐲$$

$$\color{red}{x} + \textcolor{blue}{y} + \cancel{z} + {\rm const} + \bf{v}$$

$$\begin{aligned} a \\

b \end{aligned}$$

$$\oint_C \vec{B}\cdot d\vec{l} = \mu_0 I_{enc} + \mu_0\varepsilon_0 \dv{\Phi_E}{t} + \pdv{f}{x} + \abs{x} + \norm{\vb{v}}$$

$$\xrightarrow[\Delta]{\text{heat}} \quad \binom{n}{k} \quad \iint_S \quad \big( x \big) \quad \Bigl[ y \Bigr] \quad \not= \quad \overline{AB} \perp \hat{n}$$

Broken: $\frac{a}{$ and $\left( x$ and $x^$ and $\begin{foo} x \end{foo}$ and $\input{x}$ and $}{$ and $$\right)$$.

Hindi in math: $v_{\text{गति}} = 5$ and $गति = 3$.
`

export const UNTIDY_MARKDOWN = String.raw`---
title: My notes
tags: [a, b]
---

Title of the notes
==================

Text with __bold__, _italic_, ***both***, ~~struck~~, ==marked==, snake_case_name and 2*3*4. "Quoted 'inside' text", it's 5'10" tall… <b>html</b> x<sup>2</sup>, H<sub>2</sub>O, a<br>break &amp; &lt;tag&gt; &copy; 2026.

Sub heading
-----------

Specials: 50% of #1 & a_b {braces} ~tilde ^hat \backslash $100 <x> |pipe|, C:\Users\me, 3 < 4 > 2, a -- b --- c, --help, ?${'`'}, naïve café Ångström ß ø œ ł Ð þ ą ę ṭ ṣ ī ū, 20 °C, €5, £3, ₹100, ½, ±3 µm, × ÷ ≈ ≠ → ⇒ ✓ ✗ ★ «quote» „low” 100 ‰ № 5 ™ ® § ¶ † ‡ •

Ελλάδα and Δx, русский текст, 日本語, emoji 👍🏽 🇮🇳 1️⃣ and हिंदी में।

* [a link](http://x.org/a%20b#c_d "title") and [ref][id] and <https://auto.link/x> and me@example.org
* [relative](./file.md) and [jump](#top)
+ ![A picture of a cat](https://x.org/cat.png)
* [brackets] first
1. one
1. two

   second paragraph of two

   > quote in a list
   > goes on
3. three

    indented = code();

| a | b |
|---|---|
| [x] | 1 |
| *c* | ${'`'}x|y${'`'} |
| \| | a<br>b |
| only one |

| No header row text | that is so long that it needs more than one line to be printed in the table of a page | and a third column that is also long enough |
|:-|:-:|-:|
| A | B | C |

> [!warning] Careful
> - list in quote
>
> ${'```'}
> code in quote
> ${'```'}

${'```'}
plain code with \end{verbatim} inside
	tab and – dash → arrow ├── tree ñ हिंदी
${'```'}

${'```'}math
\int_0^1 x\,dx
${'```'}

## Heading with $x^2$, ${'`'}code_1${'`'}, a [link](https://x.org) and a note[^n]

###### Very deep

[id]: https://ref.example.org/page
[^n]: A note with ${'`'}code${'`'}, $y$ and a [link](https://y.org).
[^unused]: nothing

Text【12†source】 with a mark of a chat. \\( z \\) done. Missing note[^zz].

\begin{align}
a &= b \label{eq:one} \\
c &= d
\end{align}

E = \frac{1}{2} m v^2
`

export const PDF_TEXT = `Journal of Applied Testing, Vol. 12, 2026
1 Introduction
The efﬁciency of solar cells has in-
creased rapidly in the last decade [1]. In this paper, we pre-
sent a self-
consistent model that is based on well-known equations and com-
pare it with the experi-
mental data. The ﬁrst part of the work describes
the set-up.
A new paragraph starts here because the line before was short. It goes on
for two lines, and then the page ends in the middle of a sen-
117
Journal of Applied Testing, Vol. 12, 2026
tence that goes on here. The values  of  the   current were meas-
ured at 25 °C , with an error of 5 % .
2 Methods
2.1 Sample preparation
The samples were cleaned with
• acetone for ten minutes, which takes away the grease
and the dust
• ethanol
• water
and dried. Then we did the following:
(1) heat the sample
(2) cool it down
M¨uller and Garc´ıa found the same E = mc2 and β ≈ 0.5 , α = 1.
118
Journal of Applied Testing, Vol. 12, 2026
REFERENCES
[1] A. Author, “A title,” Journal, 2020.
[2] B. Author, “Another title,” Journal, 2021.
119
`

export const WEB_PAGE = `<html><head><style>p{color:red}</style></head><body><!--StartFragment-->
<h1>The <b>Title</b></h1><p>Some <b>bold </b>and <i>italic</i> and <span style="font-weight:700">style bold</span>, x<sup>2</sup>, <a href="https://x.org/?a=1&amp;b=2">a link</a>
over two lines.<br>After a break.</p>
<ul><li>One<ul><li>Inner</li></ul></li><li><p>Two</p></li></ul><ol start="3"><li>Three</li><li>Four</li></ol>
<table><thead><tr><th>Name</th><th>Value</th></tr></thead><tbody><tr><td>a_b</td><td align="right">5%</td></tr><tr><td colspan="2">wide</td></tr></tbody></table>
<pre><code class="language-python">def f(x):
    return x &lt; 3
</code></pre><p>Inline <code>a_b</code> and <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>E</mi></mrow><annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">E=mc2</span></span> here.</p>
<p><math display="block"><mfrac><mi>a</mi><msup><mi>b</mi><mn>2</mn></msup></mfrac><mo>=</mo><msqrt><mi>x</mi></msqrt></math></p>
<blockquote>Quoted</blockquote><script>alert(1)</script><img src="x.png" alt="Plot" onerror="alert(1)"><p style="display:none">hidden</p><hr><!--EndFragment--></body></html>`

export const WORD_TEXT = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body lang=EN-IN>
<p class=MsoTitle>Report on “Testing”</p><h2>Aim<o:p></o:p></h2>
<p class=MsoNormal>To find <b style='mso-bidi-font-weight:normal'>g</b>&nbsp;– the value<a style='mso-footnote-id:ftn1' href="#_ftn1" name="_ftnref1"><span class=MsoFootnoteReference>[1]</span></a>.<o:p></o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>1.<span>&nbsp;&nbsp; </span></span>First step</p>
<p class=MsoListParagraphCxSpMiddle style='mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp; </span></span>inner point</p>
<p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>2.<span>&nbsp;&nbsp; </span></span>Second step</p>
<table class=MsoTableGrid><tr><td><p class=MsoNormal><b>t</b></p></td><td><p class=MsoNormal><b>T²</b></p></td></tr><tr><td><p class=MsoNormal>1</p></td><td><p class=MsoNormal>4</p></td></tr></table>
<div style='mso-element:footnote-list'><div style='mso-element:footnote' id=ftn1><p class=MsoFootnoteText><a href="#_ftnref1"><span>[1]</span></a> In m/s².</p></div></div>
</body></html>`
