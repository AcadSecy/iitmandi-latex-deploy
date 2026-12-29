import { useMemo, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useMultipleSelection } from 'downshift'
import { Select } from '@/shared/components/select'
import ClickableElementEnhancer from '@/shared/components/clickable-element-enhancer'
import OLButton from '@/shared/components/ol/ol-button'
import { PermissionsLevel } from '@/features/ide-react/types/permissions'
import { useProjectContext } from '@/shared/context/project-context'
import {
  resendInvite,
  sendInviteParams,
  useSendInvite,
} from '@/features/share-project-modal/utils/api'
import { ContactItem } from '@/features/share-project-modal/components/select-collaborators'
import { useShareProjectContext } from '@/features/share-project-modal/components/share-project-modal'
import useIsMounted from '@/shared/hooks/use-is-mounted'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { sendMB } from '@/infrastructure/event-tracking'
import MaterialIcon, {
  AvailableUnfilledIcon,
} from '@/shared/components/material-icon'
import { isValidEmail } from '@/shared/utils/email'

type AddCollaboratorsSelectProps = {
  readOnly?: boolean
  multipleSelectionProps: ReturnType<typeof useMultipleSelection<ContactItem>>
  currentMemberEmails: string[]
  inputValue?: string
  onInviteSuccess?: () => void
  hasErrors?: boolean
}

export type PrivilegeOption = {
  key: PermissionsLevel
  label: string
  description?: string | null
  icon: AvailableUnfilledIcon
}

export function buildPrivilegeOptions(
  t: TFunction,
  features: { trackChanges?: boolean; trackChangesVisible?: boolean }
): PrivilegeOption[] {
  const options: PrivilegeOption[] = [
    {
      key: 'readAndWrite',
      label: t('editor'),
      icon: 'edit',
    },
  ]

  if (features.trackChangesVisible) {
    options.push({
      key: 'review',
      label: t('reviewer'),
      description: !features.trackChanges
        ? t('comment_only_upgrade_for_track_changes')
        : null,
      icon: 'mode_comment',
    })
  }

  options.push({
    key: 'readOnly',
    label: t('viewer'),
    icon: 'visibility',
  })

  return options
}

const emailOf = (contact: ContactItem) =>
  contact.type === 'user' ? contact.email : contact.display

export function readSelectedEmails(
  selectedItems: ContactItem[],
  inputValue?: string
): string[] | null {
  const text = inputValue?.trim()
  if (!selectedItems.length || (text && !isValidEmail(text))) {
    return null
  }
  const seen = new Set<string>()
  const emails: string[] = []
  for (const contact of selectedItems) {
    const email = emailOf(contact)
    const normalized = email.toLowerCase()
    if (!seen.has(normalized)) {
      seen.add(normalized)
      emails.push(email)
    }
  }
  return emails
}

export function inviteErrorCode(error: any): string {
  return (
    error?.data?.errorReason ||
    (error?.response?.status === 429
      ? 'too_many_requests'
      : 'generic_something_went_wrong')
  )
}

function AddCollaboratorsSelect({
  readOnly,
  multipleSelectionProps,
  currentMemberEmails,
  inputValue,
  onInviteSuccess,
  hasErrors,
}: AddCollaboratorsSelectProps) {
  const isSharingUpdatesEnabled = useFeatureFlag('sharing-updates')
  const { t } = useTranslation()
  const { features } = useProjectContext()
  const [privileges, setPrivileges] = useState<PermissionsLevel>('readAndWrite')

  const isMounted = useIsMounted()

  const { setInFlight, setError, setErrorEmail } = useShareProjectContext()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const { projectId, project, updateProject } = useProjectContext()
  const sendInviteHook = useSendInvite()
  const { members, invites } = project || {}

  const privilegeOptions = useMemo(
    () =>
      buildPrivilegeOptions(t, {
        trackChanges: features.trackChanges,
        trackChangesVisible: features.trackChangesVisible,
      }),
    [features.trackChanges, features.trackChangesVisible, t]
  )

  const { reset, selectedItems, setSelectedItems } = multipleSelectionProps

  useEffect(() => {
    if (readOnly && privileges !== 'readOnly') {
      setPrivileges('readOnly')
    }
  }, [privileges, readOnly])

  const handleSubmit = useCallback(async () => {
    // text left in the box was not accepted as an email address
    const emails = readSelectedEmails(selectedItems, inputValue)
    if (!emails) {
      setError('incomplete_email')
      return
    }

    // reset the selected items
    reset()

    setError(undefined)
    if (isSharingUpdatesEnabled) {
      setIsSubmitting(true)
    } else {
      setInFlight(true)
    }

    let hasError = false
    let hasInvited = false
    // The lists as they grow: `invites` and `members` are those from before
    let newInvites = invites || []
    let newMembers = members || []
    // A second e-mail would end the link in the first one
    const handled = new Set(currentMemberEmails)
    // These go back into the box, to be corrected or tried again
    const notInvited = new Set<string>()

    for (const [index, email] of emails.entries()) {
      // unmounting means can't add any more collaborators
      if (!isMounted.current) {
        break
      }

      const normalisedEmail = email.toLowerCase()

      if (handled.has(normalisedEmail)) {
        continue
      }
      handled.add(normalisedEmail)

      let data

      try {
        const invite = newInvites.find(
          invite => invite.email.toLowerCase() === normalisedEmail
        )

        if (invite && invite.privileges === privileges) {
          data = await resendInvite(projectId, invite)
        } else {
          data = await sendInviteHook.run(
            ...sendInviteParams(projectId, email, privileges)
          )
        }

        const role = data?.invite?.privileges
        const membersAndInvites = (members || []).concat(invites || [])
        const previousEditorsAmount = membersAndInvites.filter(
          member => member.privileges === 'readAndWrite'
        ).length
        const previousReviewersAmount = membersAndInvites.filter(
          member => member.privileges === 'review'
        ).length
        const previousViewersAmount = membersAndInvites.filter(
          member => member.privileges === 'readOnly'
        ).length

        sendMB('collaborator-invited', {
          project_id: projectId,
          // invitation is only populated on successful invite, meaning that for paywall and other cases this will be null
          successful_invite: !!data.invite,
          users_updated: !!(data.users || data.user),
          current_collaborators_amount: members?.length || 0,
          current_invites_amount: invites?.length || 0,
          role,
          previousEditorsAmount,
          previousReviewersAmount,
          previousViewersAmount,
          newEditorsAmount:
            role === 'readAndWrite'
              ? previousEditorsAmount + 1
              : previousEditorsAmount,
          newReviewersAmount:
            role === 'review'
              ? previousReviewersAmount + 1
              : previousReviewersAmount,
          newViewersAmount:
            role === 'readOnly'
              ? previousViewersAmount + 1
              : previousViewersAmount,
        })
      } catch (error: any) {
        hasError = true
        if (isSharingUpdatesEnabled) {
          setIsSubmitting(false)
        } else {
          setInFlight(false)
        }
        setErrorEmail(email)
        setError(inviteErrorCode(error))
        emails.slice(index).forEach(rest => notInvited.add(rest))
        break
      }

      if (data.error) {
        hasError = true
        notInvited.add(email)
        setErrorEmail(email)
        setError(data.error)
        if (isSharingUpdatesEnabled) {
          setIsSubmitting(false)
        } else {
          setInFlight(false)
        }
      } else if (data.invite) {
        hasInvited = true
        newInvites = newInvites
          .filter(existing => existing.email.toLowerCase() !== normalisedEmail)
          .concat(data.invite)
        updateProject({ invites: newInvites })
      } else if (data.users) {
        hasInvited = true
        newMembers = newMembers.concat(data.users)
        updateProject({ members: newMembers })
      } else if (data.user) {
        hasInvited = true
        newMembers = newMembers.concat(data.user)
        updateProject({ members: newMembers })
      } else if (!('invite' in data)) {
        // a successful resend returns an empty body (no `invite` field)
        hasInvited = true
      } else {
        hasError = true
        notInvited.add(email)
        setError('generic_something_went_wrong')
        if (isSharingUpdatesEnabled) {
          setIsSubmitting(false)
        } else {
          setInFlight(false)
        }
      }

      // wait for a short time, so canAddCollaborators has time to update with new collaborator information
      await new Promise(resolve => setTimeout(resolve, 100))
    }

    if (isSharingUpdatesEnabled) {
      setIsSubmitting(false)
    } else {
      setInFlight(false)
    }

    if (notInvited.size && isMounted.current) {
      setSelectedItems(
        selectedItems.filter(contact => notInvited.has(emailOf(contact)))
      )
    }

    if (!hasError && hasInvited) {
      onInviteSuccess?.()
    }
  }, [
    currentMemberEmails,
    inputValue,
    invites,
    isMounted,
    isSharingUpdatesEnabled,
    members,
    onInviteSuccess,
    privileges,
    projectId,
    reset,
    selectedItems,
    sendInviteHook,
    setError,
    setErrorEmail,
    setInFlight,
    setSelectedItems,
    updateProject,
  ])

  const canInvite =
    !hasErrors &&
    ((inputValue &&
      isValidEmail(inputValue) &&
      !currentMemberEmails.includes(inputValue.toLowerCase())) ||
      selectedItems.length > 0)

  const showPermissionsSelect = Boolean(inputValue) || selectedItems.length > 0

  const permissionComponent = (
    <Select
      dataTestId="add-collaborator-select"
      ariaLabel={t('select_access_level')}
      items={privilegeOptions}
      itemToKey={item => item.key}
      itemToString={item => item?.label || ''}
      itemToSubtitle={item => item?.description || ''}
      itemToDisabled={item => !!(readOnly && item?.key !== 'readOnly')}
      itemToLeadingIcon={item =>
        isSharingUpdatesEnabled &&
        item && <MaterialIcon type={item.icon} unfilled />
      }
      selected={privilegeOptions.find(option => option.key === privileges)}
      onSelectedItemChanged={item => {
        if (item) {
          setPrivileges(item.key)
        }
      }}
      selectedIcon={isSharingUpdatesEnabled}
      size={isSharingUpdatesEnabled ? 'lg' : undefined}
    />
  )

  return (
    <>
      {isSharingUpdatesEnabled
        ? showPermissionsSelect
          ? permissionComponent
          : null
        : permissionComponent}
      <ClickableElementEnhancer
        as={OLButton}
        onClick={handleSubmit}
        variant="primary"
        size={isSharingUpdatesEnabled ? 'lg' : undefined}
        disabled={isSharingUpdatesEnabled && !canInvite}
        isLoading={isSharingUpdatesEnabled && isSubmitting}
      >
        {t('invite')}
      </ClickableElementEnhancer>
      {sendInviteHook.renderRecaptcha()}
    </>
  )
}

export default AddCollaboratorsSelect
