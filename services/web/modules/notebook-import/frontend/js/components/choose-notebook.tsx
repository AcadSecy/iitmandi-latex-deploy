import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { FilePy, Notebook as NotebookIcon } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import type { NotebookProblem } from '../notebook'

export type FileProblem = NotebookProblem | 'unreadable'

/** The place to choose or drop a notebook */
export default function ChooseNotebook({
  problem,
  inProject,
  isOver,
  onFile,
  onPath,
}: {
  problem: FileProblem | null
  /** Notebooks that are in the project already */
  inProject: string[]
  isOver: boolean
  onFile: (file: File) => void
  onPath: (path: string) => void
}) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const problems: Record<FileProblem, string> = {
    'too-large': t('notebook_import_problem_large'),
    'not-json': t('notebook_import_problem_file'),
    'not-notebook': t('notebook_import_problem_file'),
    old: t('notebook_import_problem_old'),
    empty: t('notebook_import_problem_empty'),
    unreadable: t('notebook_import_problem_unreadable'),
  }
  return (
    <div className="notebook-import-choose">
      {problem && <Notification type="error" content={problems[problem]} />}
      <div className="notebook-import-drop" data-over={isOver || undefined}>
        <NotebookIcon size={56} weight="duotone" aria-hidden />
        <p>{t('notebook_import_drop')}</p>
        <OLButton variant="primary" onClick={() => input.current?.click()}>
          {t('notebook_import_choose')}
        </OLButton>
        <input
          ref={input}
          type="file"
          accept=".ipynb,application/x-ipynb+json"
          hidden
          data-testid="notebook-import-file"
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) onFile(file)
          }}
        />
        <p className="notebook-import-hint">{t('notebook_import_private')}</p>
      </div>
      {inProject.length > 0 && (
        <section aria-labelledby="notebook-import-in-project">
          <h3 id="notebook-import-in-project">
            {t('notebook_import_in_project')}
          </h3>
          <ul>
            {inProject.slice(0, 20).map(path => (
              <li key={path}>
                <button type="button" onClick={() => onPath(path)}>
                  <FilePy size={20} aria-hidden />
                  <span>{path}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="notebook-import-hint">{t('notebook_import_colab')}</p>
    </div>
  )
}
