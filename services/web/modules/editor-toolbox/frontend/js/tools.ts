import type { TFunction } from 'i18next'
import type { RailTabKey } from '@/features/ide-react/context/rail-context'
import getMeta from '@/utils/meta'
import { hasFullProjectSearch } from '@/features/ide-react/components/rail/full-project-search-panel'
import { isToolOn, ToolName } from './tool-switch'

/** 'more' is not listed, and only shows in search results */
export type GroupId =
  | 'draw'
  | 'maths'
  | 'study'
  | 'check'
  | 'write'
  | 'share'
  | 'more'

export type Tool = {
  id: string
  group: GroupId
  name: string
  text: string
  /** Other words people search with, separated by commas */
  words: string
  /** The registered command that opens the tool */
  command?: string
  /** Or the tab of the rail that holds it */
  tab?: RailTabKey
  /** What has to be open before the command is registered or enabled */
  needs?: 'tex' | 'bib' | 'editor' | 'pdf'
  /** False when the server leaves the feature out */
  on?: boolean
  isNew?: boolean
  /** False for what makes no sense on a phone */
  phone?: boolean
}

export function getGroups(t: TFunction): { id: GroupId; name: string }[] {
  return [
    { id: 'draw', name: t('toolbox_group_draw') },
    { id: 'maths', name: t('toolbox_group_maths') },
    { id: 'study', name: t('toolbox_group_study') },
    { id: 'check', name: t('toolbox_group_check') },
    { id: 'write', name: t('toolbox_group_write') },
    { id: 'share', name: t('toolbox_group_share') },
  ]
}

export function getTools(t: TFunction): Tool[] {
  const {
    handwritingEnabled,
    enableProjectInspection,
    enablePandocConversions,
    askAiUrl,
    askAiManaged,
  } = getMeta('ol-ExposedSettings') ?? {}
  const isNew = (name: ToolName) => ({ isNew: true, on: isToolOn(name) })

  return [
    {
      id: 'picture',
      group: 'draw',
      name: t('toolbox_picture'),
      text: t('toolbox_picture_text'),
      words: 'image, figure, photo, insert picture, jpg, png, diagram',
      command: 'insert-figure-from-computer',
      needs: 'tex',
    },
    {
      id: 'table',
      group: 'draw',
      name: t('toolbox_table'),
      text: t('toolbox_table_text'),
      words: 'grid, rows, columns, cells, insert table, marks table',
      command: 'insert-table',
      needs: 'tex',
    },
    {
      id: 'flowchart',
      group: 'draw',
      name: t('toolbox_flowchart'),
      text: t('toolbox_flowchart_text'),
      words: 'flow chart, block diagram, process, boxes and arrows, smartart',
      command: 'insert-flowchart',
      needs: 'tex',
      ...isNew('flowchart-maker'),
    },
    {
      id: 'circuit',
      group: 'draw',
      name: t('toolbox_circuit'),
      text: t('toolbox_circuit_text'),
      words:
        'resistor, capacitor, battery, electrical, electronics, circuit diagram, op amp',
      command: 'insert-circuit',
      needs: 'tex',
      ...isNew('circuit-maker'),
    },
    {
      id: 'plot',
      group: 'draw',
      name: t('toolbox_plot'),
      text: t('toolbox_plot_text'),
      words: 'graph, chart, curve, function, bar chart, data, csv, axis',
      command: 'insert-plot',
      needs: 'tex',
    },
    {
      id: 'gantt',
      group: 'draw',
      name: t('toolbox_gantt'),
      text: t('toolbox_gantt_text'),
      words: 'timeline, schedule, project plan, work plan, months, gantt',
      command: 'insert-gantt-chart',
      needs: 'tex',
      ...isNew('gantt-chart'),
    },
    {
      id: 'commutative-diagram',
      group: 'draw',
      name: t('toolbox_commutative_diagram'),
      text: t('toolbox_commutative_diagram_text'),
      words: 'arrows, category theory, algebra, tikzcd, mapping',
      command: 'insert-commutative-diagram',
      needs: 'tex',
    },
    {
      id: 'qr-code',
      group: 'draw',
      name: t('toolbox_qr_code'),
      text: t('toolbox_qr_code_text'),
      words: 'qr, barcode, scan, link code, upi',
      command: 'insert-qr-code',
      needs: 'tex',
      ...isNew('qr-code'),
    },
    {
      id: 'logo',
      group: 'draw',
      name: t('toolbox_logo'),
      text: t('toolbox_logo_text'),
      words: 'emblem, institute logo, iit logo, letterhead',
      command: 'insert-iitmandi-logo',
      needs: 'tex',
    },

    {
      id: 'equation-editor',
      group: 'maths',
      name: t('toolbox_equation_editor'),
      text: t('toolbox_equation_editor_text'),
      words: 'formula, equation, mathtype, math, insert equation, maths',
      command: 'insert-equation-editor',
      needs: 'tex',
    },
    {
      id: 'handwriting',
      group: 'maths',
      name: t('toolbox_handwriting'),
      text: t('toolbox_handwriting_text'),
      words:
        'photo of notes, picture of a formula, scan notes, pen, tablet, handwritten, ocr, image to latex, write by hand',
      command: 'toolbox-handwriting',
      needs: 'tex',
      on: Boolean(handwritingEnabled),
    },
    {
      id: 'symbol',
      group: 'maths',
      name: t('toolbox_symbol'),
      text: t('toolbox_symbol_text'),
      words:
        'greek letters, alpha, beta, arrow, insert symbol, special symbol, draw a symbol, not equal, infinity',
      command: 'insert-symbol',
      needs: 'tex',
    },
    {
      id: 'matrix',
      group: 'maths',
      name: t('toolbox_matrix'),
      text: t('toolbox_matrix_text'),
      words: 'determinant, linear algebra, array, rows and columns, vector',
      command: 'insert-matrix',
      needs: 'tex',
      ...isNew('matrix-tools'),
    },
    {
      id: 'truth-table',
      group: 'maths',
      name: t('toolbox_truth_table'),
      text: t('toolbox_truth_table_text'),
      words: 'logic, boolean, and or not, digital, propositional, gates',
      command: 'insert-truth-table',
      needs: 'tex',
      ...isNew('matrix-tools'),
    },

    {
      id: 'revision-cards',
      group: 'study',
      name: t('toolbox_revision_cards'),
      text: t('toolbox_revision_cards_text'),
      words:
        'flash cards, flashcards, exam, revise, quiz, learn, anki, memorise',
      command: 'revision-cards',
      ...isNew('revision-cards'),
    },
    {
      id: 'formula-sheet',
      group: 'study',
      name: t('toolbox_formula_sheet'),
      text: t('toolbox_formula_sheet_text'),
      words: 'cheat sheet, all formulas, equations list, exam sheet, revise',
      command: 'formula-sheet',
      ...isNew('revision-cards'),
    },
    {
      id: 'project-map',
      group: 'study',
      name: t('toolbox_project_map'),
      text: t('toolbox_project_map_text'),
      words: 'mind map, overview, structure, graph of files, outline',
      command: 'project-map',
      ...isNew('project-map'),
    },
    {
      id: 'latex-practice',
      group: 'study',
      name: t('toolbox_latex_practice'),
      text: t('toolbox_latex_practice_text'),
      words: 'learn latex, tutorial, exercises, lessons, game, beginner, help',
      command: 'latex-practice',
      ...isNew('latex-practice'),
    },

    {
      id: 'project-health',
      group: 'check',
      name: t('toolbox_project_health'),
      text: t('toolbox_project_health_text'),
      words:
        'errors, missing references, question marks, broken citation, problems, check',
      tab: 'project-health',
    },
    {
      id: 'project-inspection',
      group: 'check',
      name: t('toolbox_project_inspection'),
      text: t('toolbox_project_inspection_text'),
      words: 'unused files, clean up, inspect, structure, labels',
      tab: 'project-inspection' as RailTabKey,
      on: Boolean(enableProjectInspection),
    },
    {
      id: 'word-count',
      group: 'check',
      name: t('toolbox_word_count'),
      text: t('toolbox_word_count_text'),
      words: 'count words, number of words, characters, length, word limit',
      command: 'word_count',
      needs: 'pdf',
    },
    {
      id: 'tidy-bib',
      group: 'check',
      name: t('toolbox_tidy_bib'),
      text: t('toolbox_tidy_bib_text'),
      words: 'sort references, duplicates, bib file, clean bibliography',
      command: 'tidy-bib-file',
      needs: 'bib',
    },
    {
      id: 'accessible-pdf',
      group: 'check',
      name: t('toolbox_accessible_pdf'),
      text: t('toolbox_accessible_pdf_text'),
      words: 'accessibility, screen reader, tagged pdf, blind, alt text',
      command: 'insert-accessible-pdf',
      needs: 'tex',
    },
    {
      id: 'history',
      group: 'check',
      name: t('toolbox_history'),
      text: t('toolbox_history_text'),
      words:
        'version history, old version, restore, undo everything, recover, deleted text, who changed',
      command: 'show_version_history',
    },

    {
      id: 'page-setup',
      group: 'write',
      name: t('toolbox_page_setup'),
      text: t('toolbox_page_setup_text'),
      words:
        'margin, margins, line spacing, double spacing, 1.5 spacing, font size, font, times new roman, arial, paper size, a4, page layout, page setup, size 12',
      command: 'page-setup',
      needs: 'tex',
    },
    {
      id: 'snippets',
      group: 'write',
      name: t('toolbox_snippets'),
      text: t('toolbox_snippets_text'),
      words: 'shortcut, template, reuse, macro, autotext, save text, my code',
      command: 'my-snippets',
      needs: 'editor',
    },
    {
      id: 'citation',
      group: 'write',
      name: t('toolbox_citation'),
      text: t('toolbox_citation_text'),
      words: 'cite, in text reference, source, insert citation, paper, zotero',
      command: 'insert-citation',
      needs: 'tex',
    },
    {
      id: 'tidy-indentation',
      group: 'write',
      name: t('toolbox_tidy_indentation'),
      text: t('toolbox_tidy_indentation_text'),
      words: 'format code, clean up, pretty, beautify, line up, neat',
      command: 'tidy-indentation',
      needs: 'tex',
    },
    {
      id: 'ask-ai',
      group: 'write',
      name: t('toolbox_ask_ai'),
      text: t('toolbox_ask_ai_text'),
      words: 'help, explain, chatgpt, assistant, improve text, rewrite, ai',
      command: 'toolbox-ask-ai',
      needs: 'editor',
      on: Boolean(askAiUrl || askAiManaged),
    },
    {
      id: 'focus-mode',
      group: 'write',
      name: t('toolbox_focus_mode'),
      text: t('toolbox_focus_mode_text'),
      words: 'distraction free, zen, full screen, hide panels, concentrate',
      command: 'change-layout-focus-mode',
      phone: false,
    },
    {
      id: 'project-search',
      group: 'write',
      name: t('toolbox_project_search'),
      text: t('toolbox_project_search_text'),
      words: 'find in all files, search everywhere, look for a word',
      tab: 'full-project-search',
      on: hasFullProjectSearch,
    },

    {
      id: 'presentation',
      group: 'share',
      name: t('toolbox_presentation'),
      text: t('toolbox_presentation_text'),
      words: 'slideshow, slide show, full screen pdf, present, powerpoint, ppt',
      command: 'view-pdf-presentation-mode',
      needs: 'pdf',
    },
    {
      id: 'presenter-view',
      group: 'share',
      name: t('toolbox_presenter_view'),
      text: t('toolbox_presenter_view_text'),
      words: 'next slide, timer, clock, second screen, projector, speaker',
      command: 'toolbox-presenter-view',
      needs: 'pdf',
      on: Boolean(document.fullscreenEnabled),
    },
    {
      id: 'word-export',
      group: 'share',
      name: t('toolbox_word_export'),
      text: t('toolbox_word_export_text'),
      words: 'docx, microsoft word, ms word, doc, convert to word, export',
      command: 'export-as-docx',
      on: Boolean(enablePandocConversions),
    },
    {
      id: 'arxiv',
      group: 'share',
      name: t('toolbox_arxiv'),
      text: t('toolbox_arxiv_text'),
      words: 'submit paper, journal, preprint, publish, upload source, zip',
      command: 'download-for-arxiv',
    },

    {
      id: 'find',
      group: 'more',
      name: t('toolbox_find'),
      text: t('toolbox_find_text'),
      words: 'replace, search in file, ctrl f, ctrl h, find a word',
      command: 'find',
      needs: 'editor',
    },
    {
      id: 'cross-reference',
      group: 'more',
      name: t('toolbox_cross_reference'),
      text: t('toolbox_cross_reference_text'),
      words: 'refer to figure, refer to equation, label, figure number, ref',
      command: 'insert-cross-reference',
      needs: 'tex',
    },
    {
      id: 'comment',
      group: 'more',
      name: t('toolbox_comment'),
      text: t('toolbox_comment_text'),
      words: 'review, note for a friend, feedback, supervisor, discuss',
      command: 'comment',
      needs: 'tex',
    },
    {
      id: 'settings',
      group: 'more',
      name: t('toolbox_settings'),
      text: t('toolbox_settings_text'),
      words:
        'dark mode, night mode, theme, editor font size, spell check, spelling, language, keyboard, vim, compile by itself',
      command: 'open-settings',
    },
  ]
}

/** What decides whether a tool can be used now */
export type ToolSurroundings = {
  commands: Map<string, { disabled?: boolean }>
  /** A phone has no rail: only the files and the chat can be opened there */
  isPhone: boolean
  /** Whether the person can change the text */
  canEdit: boolean
  /** Whether an editor with a file in it is on the screen */
  editorOpen: boolean
}

export type ToolState =
  | 'ready'
  | 'hidden'
  | 'needs-tex'
  | 'needs-bib'
  | 'needs-pdf'

/** The command that the editor itself registers for every open .tex file */
const TEX_FILE_COMMAND = 'insert-inline-math'

export function toolState(
  { command, tab, needs, on = true, phone = !tab }: Tool,
  { commands, isPhone, canEdit, editorOpen }: ToolSurroundings
): ToolState {
  if (!on || (isPhone && !phone)) return 'hidden'
  if (tab) return 'ready'
  const registered = command ? commands.get(command) : undefined
  if (registered && !registered.disabled) return 'ready'
  switch (needs) {
    case 'pdf':
      return 'needs-pdf'
    case 'bib':
      return registered && canEdit ? 'needs-bib' : 'hidden'
    case 'tex':
      // with a .tex file open, a command that is not there is not coming
      return canEdit && !commands.has(TEX_FILE_COMMAND) ? 'needs-tex' : 'hidden'
    case 'editor':
      return editorOpen ? 'hidden' : 'needs-tex'
    default:
      return 'hidden'
  }
}
