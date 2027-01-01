// What belongs in the parts of a text. The words are strings of the site, the
// phrases below are English on purpose: they go into the document.
export type PartId =
  | 'abstract'
  | 'introduction'
  | 'literature'
  | 'method'
  | 'results'
  | 'discussion'
  | 'conclusion'

export type DocumentKind = 'lab' | 'project' | 'thesis' | 'paper'
export const KINDS: DocumentKind[] = ['lab', 'project', 'thesis', 'paper']

export type Part = {
  id: PartId
  name: string
  what: string
  /** What is different in each kind of text */
  about: Record<DocumentKind, string>
  ask: string[]
  mistakes: string[]
  /** The groups of phrases that fit, the most useful first */
  phrases: PhraseGroupId[]
}

export const PARTS: Part[] = [
  {
    id: 'abstract',
    name: 'writing_guide_abstract',
    what: 'writing_guide_abstract_what',
    about: {
      lab: 'writing_guide_abstract_lab',
      project: 'writing_guide_abstract_project',
      thesis: 'writing_guide_abstract_thesis',
      paper: 'writing_guide_abstract_paper',
    },
    ask: [
      'writing_guide_abstract_ask_1',
      'writing_guide_abstract_ask_2',
      'writing_guide_abstract_ask_3',
      'writing_guide_abstract_ask_4',
      'writing_guide_abstract_ask_5',
    ],
    mistakes: [
      'writing_guide_abstract_mistake_1',
      'writing_guide_abstract_mistake_2',
      'writing_guide_abstract_mistake_3',
    ],
    phrases: ['matter', 'gap', 'aim', 'report', 'conclude'],
  },
  {
    id: 'introduction',
    name: 'writing_guide_introduction',
    what: 'writing_guide_introduction_what',
    about: {
      lab: 'writing_guide_introduction_lab',
      project: 'writing_guide_introduction_project',
      thesis: 'writing_guide_introduction_thesis',
      paper: 'writing_guide_introduction_paper',
    },
    ask: [
      'writing_guide_introduction_ask_1',
      'writing_guide_introduction_ask_2',
      'writing_guide_introduction_ask_3',
      'writing_guide_introduction_ask_4',
      'writing_guide_introduction_ask_5',
      'writing_guide_introduction_ask_6',
    ],
    mistakes: [
      'writing_guide_introduction_mistake_1',
      'writing_guide_introduction_mistake_2',
      'writing_guide_introduction_mistake_3',
    ],
    phrases: ['matter', 'others', 'gap', 'aim', 'link'],
  },
  {
    id: 'literature',
    name: 'writing_guide_literature',
    what: 'writing_guide_literature_what',
    about: {
      lab: 'writing_guide_literature_lab',
      project: 'writing_guide_literature_project',
      thesis: 'writing_guide_literature_thesis',
      paper: 'writing_guide_literature_paper',
    },
    ask: [
      'writing_guide_literature_ask_1',
      'writing_guide_literature_ask_2',
      'writing_guide_literature_ask_3',
      'writing_guide_literature_ask_4',
      'writing_guide_literature_ask_5',
    ],
    mistakes: [
      'writing_guide_literature_mistake_1',
      'writing_guide_literature_mistake_2',
      'writing_guide_literature_mistake_3',
    ],
    phrases: ['others', 'compare', 'gap', 'link'],
  },
  {
    id: 'method',
    name: 'writing_guide_method',
    what: 'writing_guide_method_what',
    about: {
      lab: 'writing_guide_method_lab',
      project: 'writing_guide_method_project',
      thesis: 'writing_guide_method_thesis',
      paper: 'writing_guide_method_paper',
    },
    ask: [
      'writing_guide_method_ask_1',
      'writing_guide_method_ask_2',
      'writing_guide_method_ask_3',
      'writing_guide_method_ask_4',
      'writing_guide_method_ask_5',
    ],
    mistakes: [
      'writing_guide_method_mistake_1',
      'writing_guide_method_mistake_2',
      'writing_guide_method_mistake_3',
    ],
    phrases: ['method', 'choice', 'figure'],
  },
  {
    id: 'results',
    name: 'writing_guide_results',
    what: 'writing_guide_results_what',
    about: {
      lab: 'writing_guide_results_lab',
      project: 'writing_guide_results_project',
      thesis: 'writing_guide_results_thesis',
      paper: 'writing_guide_results_paper',
    },
    ask: [
      'writing_guide_results_ask_1',
      'writing_guide_results_ask_2',
      'writing_guide_results_ask_3',
      'writing_guide_results_ask_4',
      'writing_guide_results_ask_5',
    ],
    mistakes: [
      'writing_guide_results_mistake_1',
      'writing_guide_results_mistake_2',
      'writing_guide_results_mistake_3',
    ],
    phrases: ['figure', 'report', 'compare'],
  },
  {
    id: 'discussion',
    name: 'writing_guide_discussion',
    what: 'writing_guide_discussion_what',
    about: {
      lab: 'writing_guide_discussion_lab',
      project: 'writing_guide_discussion_project',
      thesis: 'writing_guide_discussion_thesis',
      paper: 'writing_guide_discussion_paper',
    },
    ask: [
      'writing_guide_discussion_ask_1',
      'writing_guide_discussion_ask_2',
      'writing_guide_discussion_ask_3',
      'writing_guide_discussion_ask_4',
      'writing_guide_discussion_ask_5',
    ],
    mistakes: [
      'writing_guide_discussion_mistake_1',
      'writing_guide_discussion_mistake_2',
      'writing_guide_discussion_mistake_3',
    ],
    phrases: ['explain', 'compare', 'careful', 'limit'],
  },
  {
    id: 'conclusion',
    name: 'writing_guide_conclusion',
    what: 'writing_guide_conclusion_what',
    about: {
      lab: 'writing_guide_conclusion_lab',
      project: 'writing_guide_conclusion_project',
      thesis: 'writing_guide_conclusion_thesis',
      paper: 'writing_guide_conclusion_paper',
    },
    ask: [
      'writing_guide_conclusion_ask_1',
      'writing_guide_conclusion_ask_2',
      'writing_guide_conclusion_ask_3',
      'writing_guide_conclusion_ask_4',
    ],
    mistakes: [
      'writing_guide_conclusion_mistake_1',
      'writing_guide_conclusion_mistake_2',
      'writing_guide_conclusion_mistake_3',
    ],
    phrases: ['conclude', 'limit', 'next'],
  },
]

export type PhraseGroupId =
  | 'matter'
  | 'others'
  | 'gap'
  | 'aim'
  | 'method'
  | 'choice'
  | 'figure'
  | 'report'
  | 'compare'
  | 'explain'
  | 'careful'
  | 'limit'
  | 'conclude'
  | 'next'
  | 'link'

/** The cursor goes to the sign |, or else behind the words */
export const PHRASES: { id: PhraseGroupId; name: string; phrases: string[] }[] =
  [
    {
      id: 'matter',
      name: 'writing_guide_say_matter',
      phrases: [
        'It plays an important role in ',
        'In recent years, interest has grown in ',
        'A reliable way to measure this is needed because ',
        'One of the main problems in this field is ',
        'This matters for ',
      ],
    },
    {
      id: 'others',
      name: 'writing_guide_say_others',
      phrases: [
        'Earlier work~\\cite{|} has shown that ',
        'Several studies have examined ',
        'A widely used approach is ',
        'The first to report this were ',
        'In contrast to earlier work, ',
        'There is general agreement that ',
      ],
    },
    {
      id: 'gap',
      name: 'writing_guide_say_gap',
      phrases: [
        'However, little is known about ',
        'So far, no study has looked at ',
        'It is still not clear whether ',
        'Existing methods work well for small cases, but ',
        'Most studies have been limited to ',
        'What is missing is ',
      ],
    },
    {
      id: 'aim',
      name: 'writing_guide_say_aim',
      phrases: [
        'The aim of this work is to ',
        'This report describes ',
        'We ask whether ',
        'To answer this question, we ',
        'The main contribution of this work is ',
        'Our goals were to ',
      ],
    },
    {
      id: 'method',
      name: 'writing_guide_say_method',
      phrases: [
        'The measurements were carried out with ',
        'First, ',
        'Each measurement was repeated ',
        'The data were analysed with ',
        'We assume that ',
        'The sample was prepared by ',
      ],
    },
    {
      id: 'choice',
      name: 'writing_guide_say_choice',
      phrases: [
        'This method was chosen because ',
        'We preferred this approach to ',
        'The main advantage of this method is that ',
        'To keep the error small, ',
        'To allow a fair comparison, ',
      ],
    },
    {
      id: 'figure',
      name: 'writing_guide_say_figure',
      phrases: [
        'Figure~\\ref{fig:|} shows ',
        'As can be seen in Figure~\\ref{fig:|}, ',
        'Table~\\ref{tab:|} lists ',
        'Table~\\ref{tab:|} compares ',
        'From Equation~\\eqref{eq:|} it follows that ',
        'The dashed line in Figure~\\ref{fig:|} marks ',
      ],
    },
    {
      id: 'report',
      name: 'writing_guide_say_report',
      phrases: [
        'We found that ',
        'The most important result is that ',
        'On average, ',
        'The value rises with ',
        'No difference was found between ',
        'Above this temperature, ',
      ],
    },
    {
      id: 'compare',
      name: 'writing_guide_say_compare',
      phrases: [
        'Compared with the earlier method, ',
        'This is in good agreement with ',
        'This value is about twice as large as ',
        'In contrast, ',
        'Both methods give similar results for ',
        'The difference is largest for ',
      ],
    },
    {
      id: 'explain',
      name: 'writing_guide_say_explain',
      phrases: [
        'A possible reason is that ',
        'This can be explained by ',
        'This is probably due to ',
        'One might expect that ',
        'The results suggest that ',
        'This means that ',
      ],
    },
    {
      id: 'careful',
      name: 'writing_guide_say_careful',
      phrases: [
        'The results indicate that ',
        'It seems likely that ',
        'This may be caused by ',
        'Under these conditions, ',
        'For the samples studied here, ',
        'As far as we know, ',
      ],
    },
    {
      id: 'limit',
      name: 'writing_guide_say_limit',
      phrases: [
        'This method has two limits. First, ',
        'The results hold only for ',
        'We did not study ',
        'A weakness of this work is that ',
        'Because the sample was small, ',
        'The error could not be measured for ',
      ],
    },
    {
      id: 'conclude',
      name: 'writing_guide_say_conclude',
      phrases: [
        'In summary, ',
        'This work has shown that ',
        'The goal was reached: ',
        'Taken together, the results show that ',
        'For practical use, this means that ',
      ],
    },
    {
      id: 'next',
      name: 'writing_guide_say_next',
      phrases: [
        'The next step is to ',
        'Future work should test ',
        'It would be useful to know whether ',
        'With more data, one could ',
        'The same method could be used for ',
      ],
    },
    {
      id: 'link',
      name: 'writing_guide_say_link',
      phrases: [
        'However, ',
        'As a result, ',
        'For this reason, ',
        'For example, ',
        'In addition, ',
        'On the other hand, ',
        'In other words, ',
        'Despite this, ',
      ],
    },
  ]
