import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMultipleSelection } from 'downshift'
import OLButton from '@/shared/components/ol/ol-button'
import OLForm from '@/shared/components/ol/ol-form'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormText from '@/shared/components/ol/ol-form-text'
import Notification from '@/shared/components/notification'
import { Select } from '@/shared/components/select'
import useIsMounted from '@/shared/hooks/use-is-mounted'
import { isValidEmail } from '@/shared/utils/email'
import getMeta from '@/utils/meta'
import { PermissionsLevel } from '@/features/ide-react/types/permissions'
import {
  sendInviteParams,
  useSendInvite,
} from '@/features/share-project-modal/utils/api'
import { hasInviteEmailDomains } from '@/features/share-project-modal/utils/complete-address'
import { Contact } from '@/features/share-project-modal/utils/types'
import { useUserContacts } from '@/features/share-project-modal/hooks/use-user-contacts'
import SelectCollaborators, {
  ContactItem,
} from '@/features/share-project-modal/components/select-collaborators'
import {
  buildPrivilegeOptions,
  inviteErrorCode,
  readSelectedEmails,
} from '@/features/share-project-modal/components/add-collaborators-select'
import ErrorMessage from '@/features/share-project-modal/components/error-message'
import {
  ShareProjectContext,
  ShareProjectContextValue,
} from '@/features/share-project-modal/components/share-project-modal'

export type CreatedProject = { id: string; name: string }
type SentInvite = { _id?: string; email: string; privileges: PermissionsLevel }
type InviteResponse = { invite?: Partial<SentInvite> | null; error?: string }
type ShareResult = {
  projectId: string
  projectName: string
  email: string
  status:
    | 'sent'
    | 'already-invited'
    | 'collaborator-limit'
    | 'not-logged-in'
    | 'error'
  error?: string
  notSent?: boolean
}
type ShareFormProps = {
  ariaLabel: string
  heading?: string
  contacts: Contact[]
  contactsLoading: boolean
  showHelpText?: boolean
  readOnly: boolean
  features: { trackChanges: boolean; trackChangesVisible: boolean }
  sending: boolean
  results: ShareResult[]
  showProjectName?: boolean
  onSubmit: (emails: string[], privileges: PermissionsLevel) => void
}

const noop = () => {}
const PER_ADDRESS_ERRORS = new Set([
  'cannot_invite_non_user',
  'cannot_invite_self',
  'invalid_email',
])
const resultKey = (item: ShareResult) =>
  `${item.projectId}:${item.email.toLowerCase()}`

function mergeResults(list: ShareResult[], items: ShareResult[]) {
  const byKey = new Map(list.map(item => [resultKey(item), item]))
  for (const item of items) byKey.set(resultKey(item), item)
  return [...byKey.values()]
}

function ImportProjectsShare({
  createdProjects,
  onSendingChange,
}: {
  createdProjects: CreatedProject[]
  onSendingChange: (sending: boolean) => void
}) {
  const { t } = useTranslation()
  const isMounted = useIsMounted()
  const { run: runInvite, renderRecaptcha } = useSendInvite()
  const { data: contacts, error: contactsError } = useUserContacts()
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set())
  const [invitesByProject, setInvitesByProject] = useState<
    Record<string, SentInvite[]>
  >({})
  const invitesRef = useRef<Record<string, SentInvite[]>>({})
  const [limitHit, setLimitHit] = useState<ReadonlySet<string>>(() => new Set())
  const limitHitRef = useRef<ReadonlySet<string>>(new Set())
  const [allResults, setAllResults] = useState<ShareResult[]>([])
  const [resultsByProject, setResultsByProject] = useState<
    Record<string, ShareResult[]>
  >({})

  const { emailEnabled } = getMeta('ol-ExposedSettings')
  const userFeatures = getMeta('ol-user')?.features
  const editLimit = userFeatures?.collaborators ?? -1
  const features = useMemo(
    () => ({
      trackChanges: Boolean(userFeatures?.trackChanges),
      trackChangesVisible: true,
    }),
    [userFeatures?.trackChanges]
  )

  const isAtLimit = useCallback(
    (projectId: string, invites: SentInvite[], hits: ReadonlySet<string>) =>
      hits.has(projectId) ||
      (editLimit >= 0 &&
        invites.filter(i => i.privileges !== 'readOnly').length >= editLimit),
    [editLimit]
  )

  const canAddEditors = (projectId: string) =>
    !isAtLimit(projectId, invitesByProject[projectId] || [], limitHit)

  const sendInvites = useCallback(
    async (
      targets: CreatedProject[],
      emails: string[],
      privileges: PermissionsLevel,
      fromAll: boolean
    ) => {
      if (sendingRef.current || !emails.length || !targets.length) return
      sendingRef.current = true
      setSending(true)
      onSendingChange(true)
      if (fromAll) setAllResults([])

      let stopError: Pick<ShareResult, 'status' | 'error'> | null = null
      const rejected = new Map<string, string>()
      let pending: ShareResult[] = []
      const flush = () => {
        if (!pending.length) return
        const batch = pending
        pending = []
        setResultsByProject(cur => {
          const byProject = new Map<string, ShareResult[]>()
          for (const item of batch) {
            const group = byProject.get(item.projectId)
            if (group) group.push(item)
            else byProject.set(item.projectId, [item])
          }
          const next = { ...cur }
          for (const [id, items] of byProject) {
            next[id] = mergeResults(cur[id] || [], items)
          }
          return next
        })
        if (fromAll) setAllResults(cur => mergeResults(cur, batch))
      }
      const recordError = (
        base: Pick<ShareResult, 'projectId' | 'projectName' | 'email'>,
        code: string
      ) => {
        if (PER_ADDRESS_ERRORS.has(code))
          rejected.set(base.email.toLowerCase(), code)
        else if (code === 'cannot_verify_user_not_robot')
          stopError = { status: 'error', error: code }
        pending.push({ ...base, status: 'error', error: code })
      }

      try {
        for (const project of targets) {
          const projectInvites = [...(invitesRef.current[project.id] || [])]
          for (const email of emails) {
            if (!isMounted.current) return
            const normalized = email.toLowerCase()
            const base = {
              projectId: project.id,
              projectName: project.name,
              email,
            }
            const existing = projectInvites.find(
              i => i.email.toLowerCase() === normalized
            )

            if (!isValidEmail(email)) {
              pending.push({ ...base, status: 'error', error: 'invalid_email' })
            } else if (rejected.has(normalized)) {
              pending.push({
                ...base,
                status: 'error',
                error: rejected.get(normalized),
              })
            } else if (existing?.privileges === privileges) {
              pending.push({ ...base, status: 'already-invited' })
            } else if (
              privileges !== 'readOnly' &&
              isAtLimit(project.id, projectInvites, limitHitRef.current)
            ) {
              pending.push({ ...base, status: 'collaborator-limit' })
            } else if (stopError) {
              pending.push({ ...base, ...stopError, notSent: true })
            } else {
              flush()
              try {
                const data = (await runInvite(
                  ...sendInviteParams(project.id, email, privileges)
                )) as InviteResponse | null | undefined
                if (!isMounted.current) return
                if (data?.error) {
                  recordError(base, data.error)
                } else if (data?.invite) {
                  const saved: SentInvite = {
                    _id: data.invite._id,
                    email: (data.invite.email || email).toLowerCase(),
                    privileges: data.invite.privileges || privileges,
                  }
                  const index = projectInvites.findIndex(
                    i => i.email.toLowerCase() === normalized
                  )
                  if (index === -1) projectInvites.push(saved)
                  else projectInvites[index] = saved
                  invitesRef.current = {
                    ...invitesRef.current,
                    [project.id]: [...projectInvites],
                  }
                  setInvitesByProject(invitesRef.current)
                  pending.push({ ...base, status: 'sent' })
                } else if (data?.invite === null) {
                  limitHitRef.current = new Set(limitHitRef.current).add(
                    project.id
                  )
                  setLimitHit(limitHitRef.current)
                  pending.push({ ...base, status: 'collaborator-limit' })
                } else {
                  pending.push({
                    ...base,
                    status: 'error',
                    error: 'generic_something_went_wrong',
                  })
                }
              } catch (error: any) {
                if (!isMounted.current) return
                const status = error?.response?.status
                if (error?.data?.errorReason) {
                  recordError(base, error.data.errorReason)
                } else {
                  stopError =
                    status === 401 || status === 403
                      ? { status: 'not-logged-in' }
                      : { status: 'error', error: inviteErrorCode(error) }
                  pending.push({ ...base, ...stopError })
                }
              }
            }
          }
        }
      } finally {
        sendingRef.current = false
        if (isMounted.current) {
          flush()
          setSending(false)
          onSendingChange(false)
        }
      }
    },
    [isAtLimit, isMounted, onSendingChange, runInvite]
  )

  const toggleProject = (id: string) =>
    setOpenIds(cur => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const single = createdProjects.length === 1 ? createdProjects[0] : undefined
  const shared = {
    contacts: contacts || [],
    contactsLoading: !contacts && !contactsError,
    features,
    sending,
  }

  return (
    <div className="mt-4 pt-3 border-top">
      <h5 className="mb-2">
        {single ? t('share_project') : t('import_projects_share_heading')}
      </h5>
      <p className="mb-2">
        {single
          ? t('import_projects_share_one_intro')
          : t('import_projects_share_intro')}
      </p>
      {emailEnabled === false && (
        <Notification
          type="info"
          content={t('import_projects_share_no_email')}
          className="mb-3"
        />
      )}
      {single ? (
        <ShareForm
          {...shared}
          ariaLabel={`${t('share')}: ${single.name}`}
          showHelpText
          readOnly={!canAddEditors(single.id)}
          results={resultsByProject[single.id] || []}
          onSubmit={(emails, privileges) =>
            sendInvites([single], emails, privileges, false)
          }
        />
      ) : (
        <>
          <ShareForm
            {...shared}
            ariaLabel={t('import_projects_share_all')}
            heading={t('import_projects_share_all')}
            showHelpText
            readOnly={!createdProjects.some(p => canAddEditors(p.id))}
            results={allResults}
            showProjectName
            onSubmit={(emails, privileges) =>
              sendInvites(createdProjects, emails, privileges, true)
            }
          />
          <ul className="list-unstyled mt-3 mb-0">
            {createdProjects.map(project => {
              const isOpen = openIds.has(project.id)
              return (
                <li key={project.id} className="mb-2">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <span
                      className="text-break"
                      style={{ minWidth: 0 }}
                      translate="no"
                    >
                      {project.name}
                    </span>
                    <OLButton
                      className="flex-shrink-0"
                      variant="secondary"
                      size="sm"
                      aria-expanded={isOpen}
                      aria-label={`${t('share')}: ${project.name}`}
                      onClick={() => toggleProject(project.id)}
                    >
                      {t('share')}
                    </OLButton>
                  </div>
                  {isOpen && (
                    <div className="mt-2 ps-3 border-start">
                      <ShareForm
                        {...shared}
                        ariaLabel={`${t('share')}: ${project.name}`}
                        readOnly={!canAddEditors(project.id)}
                        results={resultsByProject[project.id] || []}
                        onSubmit={(emails, privileges) =>
                          sendInvites([project], emails, privileges, false)
                        }
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
      {renderRecaptcha()}
    </div>
  )
}

function ShareForm({
  ariaLabel,
  heading,
  contacts,
  contactsLoading,
  showHelpText,
  readOnly,
  features,
  sending,
  results,
  showProjectName,
  onSubmit,
}: ShareFormProps) {
  const { t } = useTranslation()
  const { emailEnabled, inviteEmailDomains } = getMeta('ol-ExposedSettings')
  const [inputValue, setInputValue] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [privileges, setPrivileges] = useState<PermissionsLevel>(
    readOnly ? 'readOnly' : 'readAndWrite'
  )
  const emailInputRef = useRef<HTMLInputElement>(null)
  const helpTextId = useId()
  const multipleSelectionProps = useMultipleSelection<ContactItem>({
    initialActiveIndex: 0,
    initialSelectedItems: [],
  })
  const privilegeOptions = useMemo(
    () => buildPrivilegeOptions(t, features),
    [features, t]
  )
  const shareContextValue = useMemo<ShareProjectContextValue>(
    () => ({
      monitorRequest: request => request(),
      inFlight: false,
      setInFlight: noop,
      error,
      setError,
      errorEmail: undefined,
      setErrorEmail: noop,
      successActionMessage: undefined,
      setSuccessActionMessage: noop,
      projectAccess: undefined,
      setProjectAccess: noop,
      sharingLinkData: null,
      setSharingLinkData: noop,
      emailInputRef,
    }),
    [error]
  )

  const handleSubmit = () => {
    const emails = readSelectedEmails(
      multipleSelectionProps.selectedItems,
      inputValue
    )
    if (!emails) {
      setError('incomplete_email')
      return
    }
    multipleSelectionProps.reset()
    setError(undefined)
    onSubmit(emails, privileges)
  }

  const resultContent = (result: ShareResult) => {
    const prefix = result.notSent && <>{t('import_projects_share_not_sent')} </>
    if (result.status === 'sent') {
      return (
        <span className="text-success">
          {t(
            emailEnabled === false
              ? 'import_projects_share_added'
              : 'import_projects_share_sent'
          )}
        </span>
      )
    }
    if (result.status === 'already-invited') {
      return <span>{t('import_projects_share_already_invited')}</span>
    }
    const text =
      result.status === 'collaborator-limit' ? (
        t('import_projects_share_limit_reached')
      ) : result.status === 'not-logged-in' ? (
        t('session_ended')
      ) : (
        <ErrorMessage error={result.error} />
      )
    return (
      <span className="text-danger">
        {prefix}
        {text}
      </span>
    )
  }

  return (
    <section aria-label={ariaLabel}>
      {heading && <h6 className="mb-2">{heading}</h6>}
      <ShareProjectContext.Provider value={shareContextValue}>
        <OLForm onSubmit={event => event.preventDefault()}>
          <OLFormGroup className="mb-0">
            <SelectCollaborators
              loading={contactsLoading}
              options={contacts}
              multipleSelectionProps={multipleSelectionProps}
              currentMemberEmails={[]}
              inputValue={inputValue}
              setInputValue={setInputValue}
              showInlineInvite={false}
              helpTextId={showHelpText ? helpTextId : undefined}
            />
            {showHelpText && (
              <OLFormText id={helpTextId}>
                {t('add_comma_separated_emails_help')}
                {hasInviteEmailDomains(inviteEmailDomains) && (
                  <> {t('roll_number_or_username_help')}</>
                )}
              </OLFormText>
            )}
          </OLFormGroup>
          <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
            <Select
              dataTestId="add-collaborator-select"
              ariaLabel={t('select_access_level')}
              items={privilegeOptions}
              itemToKey={item => item.key}
              itemToString={item => item?.label || ''}
              itemToSubtitle={item => item?.description || ''}
              itemToDisabled={item => !!(readOnly && item?.key !== 'readOnly')}
              selected={privilegeOptions.find(
                option => option.key === privileges
              )}
              onSelectedItemChanged={item => {
                if (item) setPrivileges(item.key)
              }}
            />
            <OLButton
              className="flex-shrink-0"
              variant="primary"
              isLoading={sending}
              disabled={sending}
              onClick={handleSubmit}
            >
              {t('invite')}
            </OLButton>
          </div>
        </OLForm>
      </ShareProjectContext.Provider>
      {error && (
        <Notification
          type="error"
          content={<ErrorMessage error={error} />}
          ariaLive="polite"
          className="mt-2 mb-0"
        />
      )}
      {readOnly && (
        <Notification
          type="info"
          content={t('import_projects_share_limit_reached')}
          className="mt-2 mb-0"
        />
      )}
      {results.length > 0 && (
        <ul className="mt-2 mb-0 small" aria-live="polite">
          {results.map(result => (
            <li
              key={resultKey(result)}
              className="text-break"
              aria-atomic="true"
            >
              {showProjectName && (
                <>
                  <span translate="no">{result.projectName}</span>
                  {' · '}
                </>
              )}
              <span translate="no">{result.email}</span>
              {': '}
              {resultContent(result)}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default ImportProjectsShare
