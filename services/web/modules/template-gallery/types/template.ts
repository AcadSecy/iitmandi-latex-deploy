export type Template = {
  id: string
  version: number
  name: string
  lastUpdated: Date
  author: string
  authorMD: string
  description: string
  descriptionMD: string
  license: string
  category: string
  compiler?: string
  mainFile?: string
  imageName?: string
  brandVariationId?: string
  language?: string
  owner: string
}

