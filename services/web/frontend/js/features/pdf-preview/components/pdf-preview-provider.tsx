import {
  createContext,
  createRef,
  FC,
  RefObject,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { PdfToolbarMode } from '../util/pdf-toolbar-layout'

export type PdfViewerControlsOverflowState = {
  hasBookmarks: boolean
  bookmarksOpen: boolean
  bookmarksPanelId: string
  toggleBookmarks: () => void
  searchBarId?: string
  searchOpen?: boolean
  /** Left out when the search is switched off */
  toggleSearch?: () => void
  canInvertColors: boolean
  darkModePdf: boolean
  toggleDarkMode: () => void
  requestPresentationMode: () => void
  setZoom: (zoom: string) => void
  rawScale: number
  setPage: (page: number) => void
  page: number
  totalPages: number
  savePageImage?: (dpi: number) => void
}

type PdfToolbarContextValue = {
  toolbarMode: PdfToolbarMode
  setToolbarMode: (mode: PdfToolbarMode) => void
  useSmallControls: boolean
  setUseSmallControls: (value: boolean) => void
  controlsContainer: HTMLElement | null
  setControlsContainer: (element: HTMLElement | null) => void
  overflowTriggerRef: RefObject<HTMLButtonElement>
  viewerControls: PdfViewerControlsOverflowState | null
  setViewerControls: (controls: PdfViewerControlsOverflowState | null) => void
}

const DEFAULT_TOOLBAR_CONTEXT: PdfToolbarContextValue = {
  toolbarMode: 'narrow',
  setToolbarMode: () => {},
  useSmallControls: true,
  setUseSmallControls: () => {},
  controlsContainer: null,
  setControlsContainer: () => {},
  overflowTriggerRef: createRef<HTMLButtonElement>(),
  viewerControls: null,
  setViewerControls: () => {},
}

const PdfPreviewContext = createContext<
  | ({
      loadingError: boolean
      setLoadingError: (value: boolean) => void
    } & PdfToolbarContextValue)
  | undefined
>(undefined)

export const usePdfPreviewContext = () => {
  const context = useContext(PdfPreviewContext)
  if (!context) {
    throw new Error(
      'usePdfPreviewContext is only available inside PdfPreviewProvider'
    )
  }
  return context
}

export const usePdfToolbarContext = (): PdfToolbarContextValue => {
  return useContext(PdfPreviewContext) ?? DEFAULT_TOOLBAR_CONTEXT
}

export const PdfPreviewProvider: FC<React.PropsWithChildren> = ({
  children,
}) => {
  const [loadingError, setLoadingError] = useState(false)
  const [toolbarMode, setToolbarMode] = useState<PdfToolbarMode>('narrow')
  const [useSmallControls, setUseSmallControls] = useState(true)
  const [controlsContainer, setControlsContainer] =
    useState<HTMLElement | null>(null)
  const overflowTriggerRef = useRef<HTMLButtonElement>(null)
  const [viewerControls, setViewerControls] =
    useState<PdfViewerControlsOverflowState | null>(null)

  const value = useMemo(
    () => ({
      loadingError,
      setLoadingError,
      toolbarMode,
      setToolbarMode,
      useSmallControls,
      setUseSmallControls,
      controlsContainer,
      setControlsContainer,
      overflowTriggerRef,
      viewerControls,
      setViewerControls,
    }),
    [
      loadingError,
      toolbarMode,
      useSmallControls,
      controlsContainer,
      viewerControls,
    ]
  )

  return (
    <PdfPreviewContext.Provider value={value}>
      {children}
    </PdfPreviewContext.Provider>
  )
}
