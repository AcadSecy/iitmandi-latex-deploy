import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import {
  FigureModalProvider,
  FigureModalSource,
  useFigureModalContext,
  useFigureModalExistingFigureContext,
} from './figure-modal-context'
import { FigureModalFooter } from './figure-modal-footer'
import { lazy, memo, Suspense, useCallback, useEffect, useRef } from 'react'
import type {
  ModalInsertion,
  InsertionTarget,
} from '@modules/slash-insert/frontend/completions/transactions'
import { getUserFacingMessage } from '@/infrastructure/fetch-json'
import { focusAfterDialog } from '../../utils/focus-after-dialog'
import {
  neededPackageChanges,
  withNeededPackages,
} from '../../utils/needed-packages'
import { useCodeMirrorViewContext } from '../codemirror-context'
import { ChangeSpec } from '@codemirror/state'
import { snippet } from '@codemirror/autocomplete'
import {
  FigureData,
  editFigureData,
  editFigureDataEffect,
} from '../../extensions/figure-modal'
import { ensureEmptyLine } from '../../extensions/toolbar/commands'
import { useTranslation } from 'react-i18next'
import useEventListener from '../../../../shared/hooks/use-event-listener'
import { prepareLines } from '../../utils/prepare-lines'
import { FullSizeLoadingSpinner } from '@/shared/components/loading-spinner'
import { GenericErrorBoundaryFallback } from '@/shared/components/generic-error-boundary-fallback'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { isSvgFile } from '../../utils/file'
import { PastedImageData } from '../../utils/paste-image'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import {
  normalizeAltText,
  withAltOption,
} from '../../utils/figure-modal-alt-text'
import { useAltTextError } from './use-alt-text-error'
import { retryImport } from '@/utils/retry-import'

const FigureModalBody = lazy(() =>
  retryImport(() => import('./figure-modal-body'))
)

const FigureModalBodyWithErrorBoundary = withErrorBoundary(
  () => (
    <Suspense fallback={<FullSizeLoadingSpinner minHeight="15rem" />}>
      <FigureModalBody />
    </Suspense>
  ),
  () => <GenericErrorBoundaryFallback />
)

export const FigureModal = memo(function FigureModal() {
  return (
    <FigureModalProvider>
      <FigureModalContent />
    </FigureModalProvider>
  )
})

const FigureModalContent = () => {
  const insertFromCompletion = useRef<ModalInsertion>()
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')

  const getTitle = useCallback(
    (state: FigureModalSource) => {
      switch (state) {
        case FigureModalSource.FILE_UPLOAD:
          return t('upload_from_computer')
        case FigureModalSource.FILE_TREE:
          return t('insert_from_project_files')
        case FigureModalSource.FROM_URL:
          return t('insert_from_url')
        case FigureModalSource.OTHER_PROJECT:
          return t('insert_from_another_project')
        case FigureModalSource.EDIT_FIGURE:
          return t('edit_figure')
        default:
          return t('insert_image')
      }
    },
    [t]
  )

  const {
    source,
    dispatch,
    helpShown,
    getPath,
    width,
    includeCaption,
    includeLabel,
    sourcePickerShown,
    altText,
  } = useFigureModalContext()
  const altTextError = useAltTextError(altText)

  const listener = useCallback(
    (event: Event) => {
      const { detail } = event as CustomEvent<{
        source: FigureModalSource
        fileId?: string
        filePath?: string
        insert?: ModalInsertion
      }>
      insertFromCompletion.current?.cancel()
      insertFromCompletion.current = detail.insert
      dispatch({
        source: detail.source,
        selectedItemId: detail.fileId,
        getPath: detail.filePath ? async () => detail.filePath! : undefined,
      })
    },
    [dispatch]
  )

  useEffect(() => {
    window.addEventListener('figure-modal:open', listener)

    return () => {
      window.removeEventListener('figure-modal:open', listener)
    }
  }, [listener])

  const { dispatch: updateExistingFigure } =
    useFigureModalExistingFigureContext()

  const view = useCodeMirrorViewContext()

  const hide = useCallback(() => {
    insertFromCompletion.current?.cancel()
    insertFromCompletion.current = undefined
    dispatch({ source: FigureModalSource.NONE })
    view.requestMeasure()
    focusAfterDialog(view)
  }, [dispatch, view])

  useEventListener(
    'figure-modal:open-modal',
    useCallback(() => {
      const figure = view.state.field<FigureData>(editFigureData, false)
      if (!figure) {
        return
      }
      updateExistingFigure({
        name: figure.file.path,
        // The empty string should *not* be a complex argument
        hasComplexGraphicsArgument: Boolean(figure.unknownGraphicsArguments),
      })
      dispatch({
        source: FigureModalSource.EDIT_FIGURE,
        width: figure.width,
        includeCaption: figure.caption !== null,
        includeLabel: figure.label !== null,
        altText: figure.altText ?? '',
      })
    }, [view, dispatch, updateExistingFigure])
  )

  useEventListener(
    'figure-modal:paste-image',
    useCallback(
      (image: CustomEvent<PastedImageData>) => {
        dispatch({
          source: FigureModalSource.FILE_UPLOAD,
          pastedImageData: image.detail,
        })
      },
      [dispatch]
    )
  )

  const insert = useCallback(async () => {
    if (altTextError) {
      // checked before getPath, which may upload the file
      dispatch({ error: altTextError })
      return
    }
    const completionInsertion = insertFromCompletion.current
    const replaceGraphicsCommand = (
      figure: FigureData,
      changes: ChangeSpec[],
      isSvg: boolean,
      insertPath: string
    ) => {
      // Replace the entire graphics command when switching between SVG and non-SVG
      const graphicsCommandName = isSvg ? 'includesvg' : 'includegraphics'
      let widthArgument = ''
      if (figure.unknownGraphicsArguments) {
        widthArgument = figure.unknownGraphicsArguments
      } else if (width) {
        widthArgument = `width=${width}\\linewidth`
      }
      const options = withAltOption(widthArgument, altText)
      changes.push({
        from: figure.graphicsCommand.from,
        to: figure.graphicsCommand.to,
        insert: `\\${graphicsCommandName}${options ? `[${options}]` : ''}{${insertPath}}`,
      })
    }

    const updateGraphicsArgs = (
      figure: FigureData,
      changes: ChangeSpec[],
      insertPath?: string
    ) => {
      const updateWidth = !figure.unknownGraphicsArguments && width
      const altTextChanged =
        normalizeAltText(figure.altText ?? '') !== normalizeAltText(altText)
      if (updateWidth || altTextChanged) {
        // We understood the arguments, and should update the width, or the
        // alt text has changed. Other arguments are kept as they are.
        const options = withAltOption(
          updateWidth
            ? `width=${width}\\linewidth`
            : (figure.unknownGraphicsArguments ?? ''),
          altText
        )
        const args = figure.graphicsCommandArguments
        if (args !== null && options) {
          changes.push({ from: args.from, to: args.to, insert: options })
        } else if (args !== null) {
          // Nothing left: remove the brackets too
          const bracketed =
            view.state.sliceDoc(args.from - 1, args.from) === '[' &&
            view.state.sliceDoc(args.to, args.to + 1) === ']'
          changes.push(
            bracketed
              ? { from: args.from - 1, to: args.to + 1, insert: '' }
              : { from: args.from, to: args.to, insert: '' }
          )
        } else if (options) {
          // Insert new args
          changes.push({
            from: figure.file.from - 1,
            insert: `[${options}]`,
          })
        }
      }
      changes.push({
        from: figure.file.from,
        to: figure.file.to,
        insert: insertPath,
      })
    }

    const updateCaptionAndLabel = (
      figure: FigureData,
      changes: ChangeSpec[]
    ) => {
      const labelCommand = includeLabel ? '\\label{fig:placeholder}' : ''
      const captionCommand = includeCaption ? '\\caption{Enter Caption}' : ''
      const hadCaptionBefore = figure.caption !== null
      const hadLabelBefore = figure.label !== null
      if (!hadCaptionBefore && includeCaption) {
        // We should insert a caption
        changes.push({
          from: figure.graphicsCommand.to,
          insert: prepareLines(
            ['', captionCommand],
            view.state,
            figure.graphicsCommand.to
          ),
        })
      }
      if (!hadLabelBefore && includeLabel) {
        const from = figure.caption?.to ?? figure.graphicsCommand.to
        // We should insert a label
        changes.push({
          from,
          insert: prepareLines(['', labelCommand], view.state, from),
        })
      }
      if (hadCaptionBefore && !includeCaption) {
        // We should remove the caption
        changes.push({
          from: figure.caption!.from,
          to: figure.caption!.to,
          insert: '',
        })
      }
      if (hadLabelBefore && !includeLabel) {
        // We should remove th label
        changes.push({
          from: figure.label!.from,
          to: figure.label!.to,
          insert: '',
        })
      }
    }

    const insertNewFigure = (insertPath: string, isSvg: boolean) => {
      const apply = ({ state, dispatch }: InsertionTarget) => {
        if (state.readOnly) return
        const { pos, suffix } = ensureEmptyLine(state, state.selection.main)

        const options = withAltOption(
          width !== undefined ? `width=${width}\\linewidth` : '',
          altText
        )
        // Braces are escaped for the snippet template, so that the alt text
        // can't make snippet fields
        const widthArgument = options
          ? `[${options.replace(/[{}]/g, '\\$&')}]`
          : ''
        const caption = includeCaption ? `\n\t\\caption{\${Enter Caption}}` : ''
        const label = includeLabel ? `\n\t\\label{\${fig:placeholder}}` : ''
        const graphicsCommand = isSvg ? 'includesvg' : 'includegraphics'

        snippet(
          `\\begin{figure}
\t\\centering
\t\\${graphicsCommand}${widthArgument}{${insertPath}}${caption}${label}
\\end{figure}${suffix}\${}`
        )(
          {
            state,
            dispatch: withNeededPackages(
              state,
              `\\${graphicsCommand}`,
              dispatch,
              view.state
            ),
          },
          { label: 'figure' },
          pos,
          pos
        )
      }
      if (completionInsertion) {
        completionInsertion(apply)
      } else {
        apply(view)
      }
    }

    const figure = completionInsertion
      ? null
      : view.state.field<FigureData>(editFigureData, false)

    if (!getPath) {
      throw new Error('Cannot insert figure without a file path')
    }
    let path: string
    try {
      path = await getPath()
    } catch (error) {
      if (completionInsertion === insertFromCompletion.current) {
        dispatch({
          error:
            error instanceof Error
              ? getUserFacingMessage(error)
              : String(error),
        })
      }
      return
    }
    if (completionInsertion !== insertFromCompletion.current) return

    const isSvg = isSvgFile(path)
    // For SVG files, strip the .svg extension as \includesvg expects it without
    const insertPath = isSvg ? path.replace(/\.svg$/i, '') : path

    if (figure) {
      // Updating existing figure
      const changes: ChangeSpec[] = []

      // Update caption and label as needed
      updateCaptionAndLabel(figure, changes)

      // Check if we're switching to/from SVG, which requires changing the command
      const wasSvgBefore = isSvgFile(figure.file.path)
      const needsCommandChange = isSvg !== wasSvgBefore

      if (needsCommandChange) {
        // Replace the entire graphics command when switching between SVG and non-SVG
        replaceGraphicsCommand(figure, changes, isSvg, insertPath)
      } else {
        // No command change needed, do surgical edits
        updateGraphicsArgs(figure, changes, insertPath)
      }

      const packages = needsCommandChange
        ? neededPackageChanges(
            view.state.doc.toString(),
            `\\${isSvg ? 'includesvg' : 'includegraphics'}`
          )
        : []
      view.dispatch(
        {
          changes: view.state.changes(changes),
          effects: editFigureDataEffect.of(null),
        },
        { changes: packages }
      )
    } else {
      // Inserting new figure
      insertNewFigure(insertPath, isSvg)
    }

    hide()
  }, [
    getPath,
    view,
    hide,
    includeCaption,
    includeLabel,
    width,
    altText,
    altTextError,
    dispatch,
  ])

  const onDelete = useCallback(() => {
    const figure = view.state.field<FigureData>(editFigureData, false)
    if (!figure) {
      dispatch({ error: "Couldn't remove figure" })
      return
    }
    view.dispatch({
      effects: editFigureDataEffect.of(null),
      changes: view.state.changes({
        from: figure.from,
        to: figure.to,
        insert: '',
      }),
    })
    dispatch({ sourcePickerShown: false })
    hide()
  }, [view, hide, dispatch])

  const onCancel = useCallback(() => {
    dispatch({ sourcePickerShown: false })
    view.dispatch({ effects: editFigureDataEffect.of(null) })
    hide()
  }, [hide, view, dispatch])

  if (source === FigureModalSource.NONE) {
    return null
  }
  return (
    <OLModal
      onHide={hide}
      className="figure-modal"
      show
      returnFocusOnDeactivate={false}
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle>
          {helpShown
            ? t('help')
            : sourcePickerShown
              ? t('replace_figure')
              : getTitle(source)}{' '}
        </OLModalTitle>
      </OLModalHeader>

      <OLModalBody>
        <FigureModalBodyWithErrorBoundary />
      </OLModalBody>

      <OLModalFooter>
        <FigureModalFooter
          onInsert={insert}
          onCancel={onCancel}
          onDelete={onDelete}
        />
      </OLModalFooter>
    </OLModal>
  )
}
