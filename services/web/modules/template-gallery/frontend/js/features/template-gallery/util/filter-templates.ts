import { deburr, unescape } from 'lodash'
import { Template } from '../../../../../types/template'

export type TemplateLink = {
  name?: string
  url?: string
  description?: string
}

// "resume" finds "Résumé", and the other way round
const simplify = (text: string) => deburr(text).toLowerCase()

export function filterTemplates(
  templates: Template[],
  searchText: string,
  templateLinks: TemplateLink[] = []
): Template[] {
  const query = simplify(searchText.trim())
  if (!query.length) {
    return templates
  }

  const categoryNames = new Map<string, string>()
  for (const link of templateLinks) {
    if (link?.url && link?.name) {
      categoryNames.set(link.url, simplify(link.name))
    }
  }

  return templates.filter(template => {
    const category = template.category ?? ''
    const categorySlug = category.replace(/\/+$/, '').split('/').pop() ?? ''
    const categoryName = categoryNames.get(category) ?? ''
    return (
      simplify(template.name ?? '').includes(query) ||
      // The description is HTML without tags: "R&amp;D" is R&D
      simplify(unescape(template.description ?? '')).includes(query) ||
      simplify(categorySlug).includes(query) ||
      categoryName.includes(query)
    )
  })
}
