import { unescape } from 'lodash'
import { Template } from '../../../../../types/template'

export type TemplateLink = {
  name?: string
  url?: string
  description?: string
}

export function filterTemplates(
  templates: Template[],
  searchText: string,
  templateLinks: TemplateLink[] = []
): Template[] {
  const query = searchText.trim().toLowerCase()
  if (!query.length) {
    return templates
  }

  const categoryNames = new Map<string, string>()
  for (const link of templateLinks) {
    if (link?.url && link?.name) {
      categoryNames.set(link.url, link.name.toLowerCase())
    }
  }

  return templates.filter(template => {
    const category = template.category ?? ''
    const categorySlug = category.replace(/\/+$/, '').split('/').pop() ?? ''
    const categoryName = categoryNames.get(category) ?? ''
    return (
      (template.name ?? '').toLowerCase().includes(query) ||
      // The description is HTML without tags: "R&amp;D" is R&D
      unescape(template.description ?? '')
        .toLowerCase()
        .includes(query) ||
      categorySlug.toLowerCase().includes(query) ||
      categoryName.includes(query)
    )
  })
}
