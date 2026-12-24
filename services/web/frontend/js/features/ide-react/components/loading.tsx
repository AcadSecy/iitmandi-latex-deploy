import { FC, useEffect, useState } from 'react'
import LoadingBranded from '@/shared/components/loading-branded'
import useWaitForI18n from '@/shared/hooks/use-wait-for-i18n'
import getMeta from '@/utils/meta'
import { useConnectionContext } from '../context/connection-context'
import { useIdeReactContext } from '@/features/ide-react/context/ide-react-context'
import {
  isHandledLoadingError,
  LoadingError,
  LoadingErrorProps,
} from './loading-error'
import useThemedPage from '@/shared/hooks/use-themed-page'

type Part = 'initial' | 'render' | 'connection' | 'translations' | 'project'

const STILL_CONNECTING_DELAY_MS = 15_000

const initialParts = new Set<Part>(['initial'])

const totalParts = new Set<Part>([
  'initial',
  'render',
  'connection',
  'translations',
  'project',
])

export const Loading: FC<{
  setLoaded: (value: boolean) => void
}> = ({ setLoaded }) => {
  const [loadedParts, setLoadedParts] = useState(initialParts)
  const [isSlowConnecting, setIsSlowConnecting] = useState(false)
  useThemedPage()
  const progress = (loadedParts.size / totalParts.size) * 100

  useEffect(() => {
    setLoaded(progress === 100)
  }, [progress, setLoaded])

  const { connectionState, isConnected, tryReconnectNow } =
    useConnectionContext()
  const i18n = useWaitForI18n()
  const { projectJoined } = useIdeReactContext()

  useEffect(() => {
    setLoadedParts(value => new Set(value).add('render'))
  }, [])

  useEffect(() => {
    if (isConnected) {
      setLoadedParts(value => new Set(value).add('connection'))
    }
  }, [isConnected])

  useEffect(() => {
    if (i18n.isReady) {
      setLoadedParts(value => new Set(value).add('translations'))
    }
  }, [i18n.isReady])

  useEffect(() => {
    if (projectJoined) {
      setLoadedParts(value => new Set(value).add('project'))
    }
  }, [projectJoined])

  const errorCode = connectionState.error || (i18n.error ? 'i18n-error' : '')
  const isWaitingForConnection = !isConnected || !projectJoined

  useEffect(() => {
    if (errorCode || !isWaitingForConnection) {
      setIsSlowConnecting(false)
      return
    }
    const timer = window.setTimeout(() => {
      setIsSlowConnecting(true)
    }, STILL_CONNECTING_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [errorCode, isWaitingForConnection])

  // Use loading text from the server, because i18n will not be ready initially
  const label = isSlowConnecting
    ? getMeta('ol-translationStillConnecting') || 'Still trying to connect'
    : getMeta('ol-loadingText') || 'Loading'
  const onRetry =
    errorCode === 'unable-to-connect' && !i18n.error
      ? tryReconnectNow
      : undefined

  return (
    <LoadingUI
      progress={progress}
      label={label}
      errorCode={errorCode}
      onRetry={onRetry}
    />
  )
}

type LoadingUiProps = {
  progress: number
  label: string
  errorCode: LoadingErrorProps['errorCode']
  onRetry?: () => void
}

export const LoadingUI: FC<LoadingUiProps> = ({
  progress,
  label,
  errorCode,
  onRetry,
}) => {
  return (
    <div className="loading-screen">
      <LoadingBranded
        loadProgress={progress}
        label={label}
        hasError={isHandledLoadingError(errorCode)}
      />
      {Boolean(errorCode) && (
        <LoadingError errorCode={errorCode} onRetry={onRetry} />
      )}
    </div>
  )
}
