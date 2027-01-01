import i18n from 'i18next'
import { addSlashActions } from '../../../slash-insert/frontend/completions/slash-insert'

type SlashTool = { label: string; open: () => void }

const tools = new Map<string, SlashTool>()
// Every tool that was ever offered: a tool leaves and comes back whenever
// another file opens, and keeps its place in the menu
const order = new Set<string>()

/** Lists a tool under "/" on an empty line until the returned function runs */
export function offerInSlashMenu(id: string, tool: SlashTool) {
  order.add(id)
  tools.set(id, tool)
  return () => {
    if (tools.get(id) === tool) tools.delete(id)
  }
}

addSlashActions(() =>
  [...order].flatMap(id => {
    const tool = tools.get(id)
    return tool
      ? [{ ...tool, section: i18n.t('toolbox_draw_and_calculate') }]
      : []
  })
)
