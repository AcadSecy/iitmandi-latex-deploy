import fs from 'node:fs'
import path from 'node:path'
import _ from 'lodash'
import { describe, expect, it } from 'vitest'

const template = _.template(
  fs.readFileSync(
    path.join(
      import.meta.dirname,
      '../../../../app/templates/project_files/mainbasic.tex'
    ),
    'utf-8'
  )
)
const render = (logo, hindi = false) =>
  template({
    logo,
    hindi,
    project_name: 'Notes',
    user: { first_name: 'A', last_name: 'Student' },
    month: 'December',
    year: '2026',
  })

describe('the blank project', () => {
  it('has nothing before \\maketitle, which would then begin a second page', () => {
    const body = render('logo.png').split('\\begin{document}')[1]
    expect(body.trim().startsWith('\\maketitle')).toBe(true)
    expect(body).toContain('\\includegraphics[width=3cm]{logo.png}')
  })

  it('has no logo where none is set', () => {
    expect(render(undefined)).not.toContain('includegraphics[')
  })

  it('loads the font for Hindi only where a name has Hindi letters', () => {
    expect(render(undefined)).toMatch(
      /^\\documentclass\{article\}\n\\usepackage\{graphicx\}/
    )
    expect(render(undefined, true)).toContain('\\newfontfamily\\devanagarifont')
  })
})
