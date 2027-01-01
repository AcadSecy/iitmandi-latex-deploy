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
      id: 'excel-table',
      group: 'draw',
      name: t('toolbox_excel_table'),
      text: t('toolbox_excel_table_text'),
      words:
        'xlsx, spreadsheet, import table, excel, google sheets, upload excel, observation table',
      command: 'insert-excel-table',
      needs: 'tex',
      ...isNew('excel-table'),
    },
    {
      id: 'table-looks',
      group: 'draw',
      name: t('toolbox_table_looks'),
      text: t('toolbox_table_looks_text'),
      words:
        'table style, table design, borders, zebra, row colour, booktabs, lines in a table',
      command: 'table-looks',
      needs: 'tex',
      ...isNew('table-looks'),
    },
    {
      id: 'figure-grid',
      group: 'draw',
      name: t('toolbox_figure_grid'),
      text: t('toolbox_figure_grid_text'),
      words:
        'subfigure, subcaption, two images, photo grid, collage, (a) (b), next to each other',
      command: 'insert-figure-grid',
      needs: 'tex',
      ...isNew('figure-grid'),
    },
    {
      id: 'picture-editor',
      group: 'draw',
      name: t('toolbox_picture_editor'),
      text: t('toolbox_picture_editor_text'),
      words:
        'crop, rotate, brightness, photo, arrows on a picture, annotate, label parts, straighten, make smaller, compress image',
      command: 'edit-picture',
      needs: 'tex',
      ...isNew('picture-editor'),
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
      id: 'force-diagram',
      group: 'draw',
      name: t('toolbox_force_diagram'),
      text: t('toolbox_force_diagram_text'),
      words:
        'free body diagram, fbd, mechanics, physics, inclined plane, pulley, spring, tension, friction, arrows',
      command: 'insert-force-diagram',
      needs: 'tex',
      ...isNew('force-diagram'),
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
      id: 'chart',
      group: 'draw',
      name: t('toolbox_chart'),
      text: t('toolbox_chart_text'),
      words:
        'bar chart, pie chart, histogram, box plot, column chart, graph, statistics, several curves, compare functions, survey',
      command: 'insert-chart',
      needs: 'tex',
      ...isNew('chart-maker'),
    },
    {
      id: 'line-fit',
      group: 'draw',
      name: t('toolbox_line_fit'),
      text: t('toolbox_line_fit_text'),
      words:
        'linear regression, best fit, least squares, slope, intercept, error bars, lab data, r squared, trendline, excel, csv',
      command: 'insert-line-fit',
      needs: 'tex',
      ...isNew('line-fit'),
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
      id: 'equation-tools',
      group: 'maths',
      name: t('toolbox_equation_tools'),
      text: t('toolbox_equation_tools_text'),
      words:
        'align, equals signs, too wide, break equation, numbered, multiline, derivation, common mistakes',
      command: 'tidy-equation',
      needs: 'tex',
      ...isNew('equation-tools'),
    },
    {
      id: 'formula-library',
      group: 'maths',
      name: t('toolbox_formula_library'),
      text: t('toolbox_formula_library_text'),
      words:
        'physics formulas, maths formulas, maxwell, fourier, laplace, trigonometry, integrals, list of formulas, famous equations',
      command: 'insert-formula',
      needs: 'tex',
      ...isNew('formula-library'),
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
      id: 'reaction',
      group: 'maths',
      name: t('toolbox_reaction'),
      text: t('toolbox_reaction_text'),
      words:
        'chemistry, reaction, balance, mhchem, molecule, compound, ions, h2o, arrow',
      command: 'insert-reaction',
      needs: 'tex',
      ...isNew('chemistry-tools'),
    },
    {
      id: 'quantity',
      group: 'maths',
      name: t('toolbox_quantity'),
      text: t('toolbox_quantity_text'),
      words:
        'si units, siunitx, scientific notation, physical constants, speed of light, planck, kilogram, metre, power of ten',
      command: 'insert-quantity',
      needs: 'tex',
      ...isNew('units-tools'),
    },
    {
      id: 'uncertainty',
      group: 'maths',
      name: t('toolbox_uncertainty'),
      text: t('toolbox_uncertainty_text'),
      words:
        'error propagation, error analysis, lab, plus minus, percentage error, significant figures, least count',
      command: 'insert-uncertainty',
      needs: 'tex',
      ...isNew('units-tools'),
    },
    {
      id: 'equation-picture',
      group: 'maths',
      name: t('toolbox_equation_picture'),
      text: t('toolbox_equation_picture_text'),
      words:
        'png, svg, image of equation, copy equation, powerpoint, whatsapp, export formula, word',
      command: 'equation-picture',
      needs: 'tex',
      ...isNew('equation-picture'),
    },

    {
      id: 'first-steps',
      group: 'study',
      name: t('toolbox_first_steps'),
      text: t('toolbox_first_steps_text'),
      words:
        'tour, beginner, start, tutorial, learn latex, introduction, getting started, new here',
      command: 'first-steps',
      ...isNew('first-steps'),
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
      id: 'study-notes',
      group: 'study',
      name: t('toolbox_study_notes'),
      text: t('toolbox_study_notes_text'),
      words:
        'lecture, class notes, fill in the blanks, cram sheet, exam, one page summary, semester',
      command: 'study-notes',
      ...isNew('study-notes'),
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
      id: 'explain-latex',
      group: 'study',
      name: t('toolbox_explain_latex'),
      text: t('toolbox_explain_latex_text'),
      words:
        'meaning of a command, what does this do, preamble, packages, usepackage, documentation, beginner',
      command: 'explain-latex',
      needs: 'tex',
      ...isNew('explain-latex'),
    },
    {
      id: 'help-search',
      group: 'study',
      name: t('toolbox_help_search'),
      text: t('toolbox_help_search_text'),
      words:
        'help, documentation, how to, manual, question, learn, tutorial, faq',
      command: 'search-help',
      ...isNew('help-search'),
    },

    {
      id: 'submit-check',
      group: 'check',
      name: t('toolbox_submit_check'),
      text: t('toolbox_submit_check_text'),
      words:
        'deadline, final check, checklist, leftover text, to do, todo, question marks, submission, before submitting, proofread',
      command: 'submit-check',
      ...isNew('submit-check'),
    },
    {
      id: 'todo-list',
      group: 'check',
      name: t('toolbox_todo_list'),
      text: t('toolbox_todo_list_text'),
      words: 'todo, fixme, tasks, reminders, open points, left to write',
      command: 'todo-list',
      ...isNew('todo-list'),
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
      id: 'section-words',
      group: 'check',
      name: t('toolbox_section_words'),
      text: t('toolbox_section_words_text'),
      words:
        'word limit, abstract 250 words, chapter length, daily goal, progress, target, count words, statistics',
      command: 'section-words',
      ...isNew('section-words'),
    },
    {
      id: 'writing-hints',
      group: 'check',
      name: t('toolbox_writing_hints'),
      text: t('toolbox_writing_hints_text'),
      words:
        'grammar, style, proofread, filler words, british american spelling, repeated words, passive, readability',
      command: 'writing-hints',
      ...isNew('writing-hints'),
    },
    {
      id: 'abbreviation-helper',
      group: 'check',
      name: t('toolbox_abbreviation_helper'),
      text: t('toolbox_abbreviation_helper_text'),
      words:
        'acronym, glossary, nomenclature, notation, list of symbols, short forms',
      command: 'abbreviations',
      ...isNew('abbreviation-helper'),
    },
    {
      id: 'picture-descriptions',
      group: 'check',
      name: t('toolbox_picture_descriptions'),
      text: t('toolbox_picture_descriptions_text'),
      words: 'alt text, accessibility, screen reader, blind, image description',
      command: 'picture-descriptions',
      ...isNew('picture-descriptions'),
    },
    {
      id: 'compare-files',
      group: 'check',
      name: t('toolbox_compare_files'),
      text: t('toolbox_compare_files_text'),
      words:
        'diff, difference, versions, side by side, changes between two chapters',
      command: 'compare-files',
      ...isNew('compare-files'),
    },
    {
      id: 'read-aloud',
      group: 'check',
      name: t('toolbox_read_aloud'),
      text: t('toolbox_read_aloud_text'),
      words:
        'listen, speak, voice, text to speech, audio, proofread, accessibility',
      command: 'read-aloud',
      needs: 'tex',
      ...isNew('read-aloud'),
    },
    {
      id: 'pdf-search',
      group: 'check',
      name: t('toolbox_pdf_search'),
      text: t('toolbox_pdf_search_text'),
      words: 'ctrl f, search pdf, find a word, look for text, pages',
      command: 'find-in-pdf',
      needs: 'pdf',
      ...isNew('pdf-search'),
    },
    {
      id: 'reference-check',
      group: 'check',
      name: t('toolbox_reference_check'),
      text: t('toolbox_reference_check_text'),
      words:
        'bibliography, missing doi, missing pages, bib file, ris, endnote, unused references, where cited',
      command: 'reference-check',
      ...isNew('reference-check'),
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
      id: 'table-fit',
      group: 'write',
      name: t('toolbox_table_fit'),
      text: t('toolbox_table_fit_text'),
      words:
        'wide table, table off the page, overfull, turned page, long table, several pages, small table, wrap text in cells',
      command: 'fit-table',
      needs: 'tex',
      ...isNew('table-fit'),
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
      id: 'box-maker',
      group: 'write',
      name: t('toolbox_box_maker'),
      text: t('toolbox_box_maker_text'),
      words:
        'theorem, lemma, proof, definition, colored box, coloured box, tcolorbox, note box, example',
      command: 'insert-box',
      needs: 'tex',
      ...isNew('box-maker'),
    },
    {
      id: 'question-paper',
      group: 'write',
      name: t('toolbox_question_paper'),
      text: t('toolbox_question_paper_text'),
      words:
        'exam, quiz, tutorial sheet, answer key, marks, teacher, assignment, mcq, multiple choice',
      command: 'question-paper',
      needs: 'tex',
      ...isNew('question-paper'),
    },
    {
      id: 'text-converter',
      group: 'write',
      name: t('toolbox_text_converter'),
      text: t('toolbox_text_converter_text'),
      words:
        'markdown, chatgpt, notion, broken lines, copied from pdf, hyphens, clean text, convert text, obsidian',
      command: 'paste-as-latex',
      needs: 'tex',
      ...isNew('text-converter'),
    },
    {
      id: 'hindi-typing',
      group: 'write',
      name: t('toolbox_hindi_typing'),
      text: t('toolbox_hindi_typing_text'),
      words:
        'hindi, devanagari, transliteration, sanskrit, hindi keyboard, hinglish, marathi',
      command: 'hindi-typing',
      needs: 'tex',
      ...isNew('hindi-typing'),
    },
    {
      id: 'language-setup',
      group: 'write',
      name: t('toolbox_language_setup'),
      text: t('toolbox_language_setup_text'),
      words:
        'font, unicode, polyglossia, babel, tamil, telugu, bengali, sanskrit, arabic, french, german, chinese',
      command: 'language-setup',
      needs: 'tex',
      ...isNew('language-setup'),
    },
    {
      id: 'my-details',
      group: 'write',
      name: t('toolbox_my_details'),
      text: t('toolbox_my_details_text'),
      words:
        'roll number, student name, supervisor, programme, author, auto fill, placeholder',
      command: 'my-details',
      needs: 'tex',
      ...isNew('my-details'),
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
      id: 'writing-guide',
      group: 'write',
      name: t('toolbox_writing_guide'),
      text: t('toolbox_writing_guide_text'),
      words:
        'how to write a report, introduction, abstract, discussion, conclusion, academic phrases, sentence starters, method, results',
      command: 'writing-guide',
      ...isNew('writing-guide'),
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
      id: 'slides-maker',
      group: 'share',
      name: t('toolbox_slides_maker'),
      text: t('toolbox_slides_maker_text'),
      words:
        'beamer, presentation, ppt, powerpoint, convert to slides, viva, seminar, talk, defence',
      command: 'slides-from-report',
      ...isNew('slides-maker'),
    },
    {
      id: 'slide-layout',
      group: 'share',
      name: t('toolbox_slide_layout'),
      text: t('toolbox_slide_layout_text'),
      words:
        'beamer, new slide, frame, columns, slide design, too much text, crowded slides',
      command: 'insert-slide',
      needs: 'tex',
      ...isNew('slide-helper'),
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
      id: 'slides-handout',
      group: 'share',
      name: t('toolbox_slides_handout'),
      text: t('toolbox_slides_handout_text'),
      words:
        'print slides, notes page, several slides on one page, paper saving, lecture handout, n-up',
      command: 'slides-handout',
      needs: 'pdf',
      ...isNew('slides-handout'),
    },
    {
      id: 'mail-merge',
      group: 'share',
      name: t('toolbox_mail_merge'),
      text: t('toolbox_mail_merge_text'),
      words:
        'certificate, mail merge, names, csv, letters, name tags, bulk, participants, event',
      command: 'mail-merge',
      ...isNew('mail-merge'),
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
      id: 'notebook-import',
      group: 'share',
      name: t('toolbox_notebook_import'),
      text: t('toolbox_notebook_import_text'),
      words:
        'ipynb, python notebook, colab, import notebook, data science, code output',
      command: 'notebook-import',
      ...isNew('notebook-import'),
    },
    {
      id: 'print-setup',
      group: 'share',
      name: t('toolbox_print_setup'),
      text: t('toolbox_print_setup_text'),
      words:
        'hard copy, two sided, double sided, spiral, proof reading, line numbers, wide margin, hardbound',
      command: 'print-setup',
      needs: 'tex',
      ...isNew('print-setup'),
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
