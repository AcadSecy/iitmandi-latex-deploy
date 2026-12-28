import { useCallback, useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useShareProjectContext } from './share-project-modal'
import { renewShareLinks, setPublicAccessLevel } from '../utils/api'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import { useProjectContext } from '@/shared/context/project-context'
import * as eventTracking from '../../../infrastructure/event-tracking'
import { useUserContext } from '@/shared/context/user-context'
import { sendMB } from '../../../infrastructure/event-tracking'
import { getJSON } from '../../../infrastructure/fetch-json'
import { debugConsole } from '@/utils/debugging'
import getMeta from '@/utils/meta'
import OLRow from '@/shared/components/ol/ol-row'
import OLCol from '@/shared/components/ol/ol-col'
import OLButton from '@/shared/components/ol/ol-button'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import MaterialIcon from '@/shared/components/material-icon'
import { useFeatureFlag } from '@/shared/context/split-test-context'

type Tokens = {
  readAndWrite: string
  readAndWriteHashPrefix: string
  readAndWritePrefix: string
  readOnly: string
  readOnlyHashPrefix: string
}

type AccessLevel = 'private' | 'tokenBased' | 'readAndWrite' | 'readOnly'

export default function LinkSharing() {
  const isSharingUpdatesEnabled = useFeatureFlag('sharing-updates')
  const [inflight, setInflight] = useState(false)
  const [showLinks, setShowLinks] = useState(true)
  const linkSharingEnabled =
    getMeta('ol-capabilities')?.includes('link-sharing')

  const { monitorRequest, projectAccess } = useShareProjectContext()

  const { projectId, project } = useProjectContext()
  const { publicAccessLevel } = project || {}

  // set the access level of a project
  const setAccessLevel = useCallback(
    (newPublicAccessLevel: string) => {
      setInflight(true)
      sendMB('link-sharing-click-off', {
        project_id: projectId,
      })
      monitorRequest(() =>
        setPublicAccessLevel(projectId, newPublicAccessLevel)
      )
        .then(() => {
          // NOTE: not calling `updateProject` here as it receives data via
          // project:publicAccessLevel:changed over the websocket connection
          // TODO: eventTracking.sendMB('project-make-token-based') when newPublicAccessLevel is 'tokenBased'
        })
        .catch(debugConsole.error) // the dialog shows the error
        .finally(() => {
          setInflight(false)
        })
    },
    [monitorRequest, projectId]
  )

  if (!linkSharingEnabled) {
    return null
  }

  if (isSharingUpdatesEnabled) {
    if (projectAccess === 'legacyLinkSharing') {
      return <ReadAndWriteTokenLinks />
    }
    return null
  }

  switch (publicAccessLevel) {
    // Private (with token-access available)
    case 'private':
      return (
        <PrivateSharing
          setAccessLevel={setAccessLevel}
          inflight={inflight}
          projectId={projectId}
          setShowLinks={setShowLinks}
        />
      )

    // Token-based access
    case 'tokenBased':
      return (
        <TokenBasedSharing
          setAccessLevel={setAccessLevel}
          inflight={inflight}
          setShowLinks={setShowLinks}
          showLinks={showLinks}
        />
      )

    // Legacy public-access
    case 'readAndWrite':
    case 'readOnly':
      return (
        // TODO: do we even need this anymore?
        <LegacySharing
          setAccessLevel={setAccessLevel}
          accessLevel={publicAccessLevel}
          inflight={inflight}
        />
      )

    default:
      return null
  }
}

function PrivateSharing({
  setAccessLevel,
  inflight,
  projectId,
  setShowLinks,
}: {
  setAccessLevel: (level: AccessLevel) => void
  inflight: boolean
  projectId: string
  setShowLinks: (show: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <OLRow className="public-access-level">
      <OLCol xs={12} className="text-center">
        <strong>{t('link_sharing_is_off_short')}</strong>
        <span>&nbsp;&nbsp;</span>
        <OLButton
          variant="link"
          className="btn-inline-link"
          onClick={() => {
            setAccessLevel('tokenBased')
            eventTracking.sendMB('link-sharing-click', { projectId })
            setShowLinks(true)
          }}
          disabled={inflight}
        >
          {t('turn_on_link_sharing')}
        </OLButton>
        <span>&nbsp;&nbsp;</span>
        <LinkSharingInfo />
      </OLCol>
    </OLRow>
  )
}

// Another generation loads the links again
function useProjectTokens(
  generation = 0,
  onReloadError?: () => void,
  onReloadSuccess?: () => void
) {
  const { projectId } = useProjectContext()
  const [attempt, setAttempt] = useState(0)
  const [failedFor, setFailedFor] = useState<string | null>(null)
  const fetchKey = `${projectId}:${generation}:${attempt}`
  const [state, setState] = useState<{
    tokens: Tokens | null
    loadedFor: string | null
  }>({ tokens: null, loadedFor: null })

  useEffect(() => {
    const controller = new AbortController()
    getJSON(`/project/${projectId}/tokens`, { signal: controller.signal })
      .then(data => {
        if (!controller.signal.aborted) {
          setState({ tokens: data, loadedFor: fetchKey })
          if (generation > 0) {
            onReloadSuccess?.()
          }
        }
      })
      .catch(err => {
        debugConsole.error(err)
        if (!controller.signal.aborted) {
          setFailedFor(fetchKey)
          if (generation > 0) {
            onReloadError?.()
          }
        }
      })

    return () => controller.abort()
  }, [projectId, generation, fetchKey, onReloadError, onReloadSuccess])

  const isLoaded = state.loadedFor === fetchKey
  return {
    tokens: isLoaded ? state.tokens : null,
    isLoaded,
    // only when the links could not be loaded
    retry:
      failedFor === fetchKey
        ? () => setAttempt(current => current + 1)
        : undefined,
  }
}

function TokenBasedSharing({
  setAccessLevel,
  inflight,
  setShowLinks,
  showLinks,
}: {
  setAccessLevel: (level: AccessLevel) => void
  inflight: boolean
  setShowLinks: (show: boolean) => void
  showLinks: boolean
}) {
  const { t } = useTranslation()
  const { inFlight, setError } = useShareProjectContext()
  const [generation, setGeneration] = useState(0)
  const reloadFailedRef = useRef(false)
  const onReloadError = useCallback(() => {
    reloadFailedRef.current = true
    setError('generic_something_went_wrong')
  }, [setError])
  const onReloadSuccess = useCallback(() => {
    if (reloadFailedRef.current) {
      reloadFailedRef.current = false
      setError(current =>
        current === 'generic_something_went_wrong' ? undefined : current
      )
    }
  }, [setError])
  const { tokens, isLoaded, retry } = useProjectTokens(
    generation,
    onReloadError,
    onReloadSuccess
  )

  return (
    <OLRow className="public-access-level">
      <OLCol xs={12} className="text-center">
        <strong>{t('link_sharing_is_on')}</strong>
        <span>&nbsp;&nbsp;</span>
        <OLButton
          variant="link"
          className="btn-inline-link"
          onClick={() => setAccessLevel('private')}
          disabled={inflight || inFlight}
        >
          {t('turn_off_link_sharing')}
        </OLButton>
        <span>&nbsp;&nbsp;</span>
        <LinkSharingInfo />
        <OLButton
          variant="link"
          className="btn-chevron align-middle"
          onClick={() => setShowLinks(!showLinks)}
          aria-label={t('link_sharing')}
          aria-expanded={showLinks}
        >
          <MaterialIcon
            type={showLinks ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}
          />
        </OLButton>
      </OLCol>
      {showLinks && (
        <OLCol xs={12} className="access-token-display-area">
          <AccessTokenEditDisplayArea tokens={tokens} retry={retry} />
          <AccessTokenViewDisplayArea tokens={tokens} retry={retry} />
          <RenewLinks
            isNewLinkReady={isLoaded}
            onRenewed={() => {
              reloadFailedRef.current = false
              setGeneration(current => current + 1)
            }}
          />
        </OLCol>
      )}
    </OLRow>
  )
}

// The button that was pressed is gone, so the focus goes to the one after it
function takeFocus(button: HTMLButtonElement | null) {
  button?.focus()
}

function RenewLinks({
  isNewLinkReady,
  onRenewed,
}: {
  isNewLinkReady: boolean
  onRenewed: () => void
}) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { monitorRequest, inFlight } = useShareProjectContext()
  const [step, setStep] = useState<'offer' | 'confirm' | 'cancelled' | 'done'>(
    'offer'
  )
  const renewingRef = useRef(false)

  const renew = () => {
    if (renewingRef.current) {
      return
    }
    renewingRef.current = true
    monitorRequest(() => renewShareLinks(projectId))
      .then(() => {
        setStep('done')
        onRenewed()
      })
      .catch(debugConsole.error) // the dialog shows the error
      .finally(() => {
        renewingRef.current = false
      })
  }

  if (step === 'confirm') {
    return (
      <div className="share-link-renew">
        <p id="share-link-renew-info">{t('share_link_renew_info')}</p>
        <div className="share-link-renew-buttons">
          <OLButton
            variant="secondary"
            size="sm"
            onClick={() => setStep('cancelled')}
            disabled={inFlight}
            aria-describedby="share-link-renew-info"
            ref={takeFocus}
          >
            {t('cancel')}
          </OLButton>
          <OLButton
            variant="danger"
            size="sm"
            onClick={renew}
            disabled={inFlight}
            aria-describedby="share-link-renew-info"
          >
            {t('share_link_renew')}
          </OLButton>
        </div>
      </div>
    )
  }

  return (
    <div className="share-link-renew">
      <OLButton
        variant="link"
        className="btn-inline-link"
        onClick={() => setStep('confirm')}
        disabled={inFlight}
        ref={step === 'offer' ? undefined : takeFocus}
      >
        {t('share_link_renew')}
      </OLButton>
      <span role="status">
        {step === 'done' && isNewLinkReady && t('share_link_renew_done')}
      </span>
    </div>
  )
}

function LegacySharing({
  accessLevel,
  setAccessLevel,
  inflight,
}: {
  accessLevel: AccessLevel
  setAccessLevel: (level: AccessLevel) => void
  inflight: boolean
}) {
  const { t } = useTranslation()

  return (
    <OLRow className="public-access-level">
      <OLCol xs={12} className="text-center">
        <strong>
          {accessLevel === 'readAndWrite' && t('this_project_is_public')}
          {accessLevel === 'readOnly' && t('this_project_is_public_read_only')}
        </strong>
        <span>&nbsp;&nbsp;</span>
        <OLButton
          variant="link"
          className="btn-inline-link"
          onClick={() => setAccessLevel('private')}
          disabled={inflight}
        >
          {t('make_private')}
        </OLButton>
        <span>&nbsp;&nbsp;</span>
        <LinkSharingInfo />
      </OLCol>
    </OLRow>
  )
}

export function ReadAndWriteTokenLinks() {
  const { tokens, retry } = useProjectTokens()

  return (
    <OLRow className="public-access-level">
      <OLCol className="access-token-display-area">
        <AccessTokenEditDisplayArea tokens={tokens} retry={retry} />
        <AccessTokenViewDisplayArea tokens={tokens} retry={retry} />
      </OLCol>
    </OLRow>
  )
}

export function ReadOnlyTokenLink() {
  const { tokens, retry } = useProjectTokens()

  return (
    <OLRow className="public-access-level">
      <OLCol className="access-token-display-area">
        <AccessTokenViewDisplayArea tokens={tokens} retry={retry} />
      </OLCol>
    </OLRow>
  )
}

function AccessToken({
  token,
  tokenHashPrefix,
  path,
  tooltipId,
  retry,
}: {
  token?: string
  tokenHashPrefix?: string
  path: string
  tooltipId: string
  retry?: () => void
}) {
  const { t } = useTranslation()
  const { isAdmin } = useUserContext()

  if (!token && retry) {
    return (
      <div role="alert">
        {t('share_link_load_failed')}{' '}
        <OLButton variant="link" className="btn-inline-link" onClick={retry}>
          {t('try_again')}
        </OLButton>
      </div>
    )
  }

  if (!token) {
    return (
      <pre className="access-token">
        <span>{t('loading')}…</span>
      </pre>
    )
  }

  let origin = window.location.origin
  if (isAdmin) {
    origin = getMeta('ol-ExposedSettings').siteUrl
  }
  const link = `${origin}${path}${token}${
    tokenHashPrefix ? `#${tokenHashPrefix}` : ''
  }`

  return (
    <div className="access-token">
      <code>{link}</code>
      <CopyToClipboard content={link} tooltipId={tooltipId} kind="button" />
    </div>
  )
}

function LinkSharingInfo() {
  const { t } = useTranslation()

  return (
    <OLTooltip
      id="link-sharing-info"
      description={t('learn_more_about_link_sharing')}
    >
      <a
        href="/learn#sharing"
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('learn_more_about_link_sharing')}
      >
        <MaterialIcon type="help" className="align-middle" />
      </a>
    </OLTooltip>
  )
}

function AccessTokenEditDisplayArea({
  tokens,
  retry,
}: {
  tokens: Tokens | null
  retry?: () => void
}) {
  const { t } = useTranslation()

  // Share links can be set to give view access only
  if (getMeta('ol-ExposedSettings').shareLinksCanEdit === false) {
    return (
      <div className="access-token-wrapper">
        <p className="mb-0">{t('share_links_view_only')}</p>
      </div>
    )
  }

  return (
    <div className="access-token-wrapper">
      <strong className="access-token-wrapper-title">
        {t('anyone_with_link_can_edit')}
      </strong>
      <AccessToken
        token={tokens?.readAndWrite}
        tokenHashPrefix={tokens?.readAndWriteHashPrefix}
        path="/"
        tooltipId="tooltip-copy-link-rw"
        retry={retry}
      />
    </div>
  )
}

function AccessTokenViewDisplayArea({
  tokens,
  retry,
}: {
  tokens: Tokens | null
  retry?: () => void
}) {
  const { t } = useTranslation()

  return (
    <div className="access-token-wrapper">
      <strong className="access-token-wrapper-title">
        {t('anyone_with_link_can_view')}
      </strong>
      <AccessToken
        token={tokens?.readOnly}
        tokenHashPrefix={tokens?.readOnlyHashPrefix}
        path="/read/"
        tooltipId="tooltip-copy-link-ro"
        retry={retry}
      />
    </div>
  )
}
