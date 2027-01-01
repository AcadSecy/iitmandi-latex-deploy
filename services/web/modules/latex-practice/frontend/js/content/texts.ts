import type { TFunction } from 'i18next'
import type { Chapter, Formula, Level } from './formulas'
import { COMMANDS, CommandName } from './commands'

/**
 * The names and explanations of the game are in its own files, which load with
 * the dialog. In the translations they would load with every page. A
 * translation with the key wins where there is one.
 */
const text = (t: TFunction, key: string, english: string): string =>
  t(`latex_practice_${key.replaceAll('-', '_')}`, {
    defaultValue: english.replaceAll("'", '’'),
  })

export const formulaName = (t: TFunction, { id, name }: Formula) =>
  text(t, `formula_${id}`, name)
export const levelName = (t: TFunction, { id, name }: Level) =>
  text(t, `level_${id}`, name)
export const chapterName = (t: TFunction, { id, name }: Chapter) =>
  text(t, `chapter_${id}`, name)
export const commandNote = (t: TFunction, name: CommandName) =>
  text(t, `command_${name}`, COMMANDS[name].note)
