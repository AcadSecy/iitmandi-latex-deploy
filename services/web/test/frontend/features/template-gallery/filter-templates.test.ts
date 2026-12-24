import { expect } from 'chai'
import { filterTemplates } from '../../../../modules/template-gallery/frontend/js/features/template-gallery/util/filter-templates'
import { Template } from '../../../../modules/template-gallery/types/template'

const templates: Template[] = [
  {
    id: '1',
    version: 1,
    name: 'IIT Mandi Resume',
    author: 'IIT Mandi LaTeX',
    authorMD: 'IIT Mandi LaTeX',
    description: 'One-page resume for placements and internships.',
    descriptionMD: 'One-page resume for placements and internships.',
    license: 'cc_by_4.0',
    category: '/templates/cv',
    owner: 'owner-1',
    lastUpdated: new Date('2026-01-01T00:00:00.000Z'),
  },
  {
    id: '2',
    version: 1,
    name: 'Lab Report',
    author: 'IIT Mandi LaTeX',
    authorMD: 'IIT Mandi LaTeX',
    description: 'Structured report for undergraduate labs.',
    descriptionMD: 'Structured report for undergraduate labs.',
    license: 'cc_by_4.0',
    category: '/templates/reports',
    owner: 'owner-1',
    lastUpdated: new Date('2026-01-02T00:00:00.000Z'),
  },
]

const templateLinks = [
  { name: 'CV / Résumé', url: '/templates/cv', description: '' },
  { name: 'Reports', url: '/templates/reports', description: '' },
]

describe('filterTemplates', function () {
  it('matches the template category slug regardless of case or outer spaces', function () {
    expect(filterTemplates(templates, 'CV', templateLinks)).to.deep.equal([
      templates[0],
    ])
    expect(filterTemplates(templates, '  cv  ', templateLinks)).to.deep.equal([
      templates[0],
    ])
  })

  it('matches the displayed category name from templateLinks', function () {
    expect(filterTemplates(templates, 'résumé', templateLinks)).to.deep.equal([
      templates[0],
    ])
  })

  it('does not match the /templates/ URL prefix', function () {
    expect(
      filterTemplates(templates, 'templates', templateLinks)
    ).to.deep.equal([])
  })

  it('trims leading and trailing spaces for name search and returns all for whitespace-only input', function () {
    expect(
      filterTemplates(templates, '  Lab Report  ', templateLinks)
    ).to.deep.equal([templates[1]])
    expect(filterTemplates(templates, '   ', templateLinks)).to.deep.equal(
      templates
    )
  })

  it('matches decoded HTML entities in description without matching entity names', function () {
    const htmlTemplates: Template[] = [
      { ...templates[0], description: 'For R&amp;D projects' },
      { ...templates[1], description: undefined as unknown as string },
    ]
    expect(
      filterTemplates(htmlTemplates, 'r&d', templateLinks).map(t => t.id)
    ).to.deep.equal(['1'])
    expect(filterTemplates(htmlTemplates, 'amp', templateLinks)).to.deep.equal(
      []
    )
    expect(
      filterTemplates(htmlTemplates, 'résumé', templateLinks).map(t => t.id)
    ).to.deep.equal(['1'])
  })
})
