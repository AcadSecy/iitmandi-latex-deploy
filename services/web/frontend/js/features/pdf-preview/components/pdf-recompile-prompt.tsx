import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'

// Shown in the empty PDF pane when the project opened without compiling,
// because the user turned off "Compile when I open a project"
function PdfRecompilePrompt() {
  const { t } = useTranslation()
  const { awaitingFirstCompile } = useCompileContext()

  if (!awaitingFirstCompile) {
    return null
  }

  return (
    <p className="pdf-recompile-prompt">
      {t('press_recompile_to_see_the_pdf')}
    </p>
  )
}

export default memo(PdfRecompilePrompt)
