import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  getUserFacingMessage,
  postJSON,
} from '../../../infrastructure/fetch-json'
import getMeta from '../../../utils/meta'
import useAsync from '../../../shared/hooks/use-async'
import { useUserContext } from '../../../shared/context/user-context'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormText from '@/shared/components/ol/ol-form-text'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import ProfileHeader from './profile-header'

function AccountInfoSection() {
  const { t } = useTranslation()
  const { hasAffiliationsFeature } = getMeta('ol-ExposedSettings')
  const isExternalAuthenticationSystemUsed = getMeta(
    'ol-isExternalAuthenticationSystemUsed'
  )
  const shouldAllowEditingDetails = getMeta('ol-shouldAllowEditingDetails')
  const {
    first_name: initialFirstName = '',
    last_name: initialLastName = '',
    email: initialEmail = '',
    role: initialRole,
    institution: initialDepartment,
  } = useUserContext()

  const [email, setEmail] = useState(initialEmail)
  const [firstName, setFirstName] = useState(initialFirstName)
  const [lastName, setLastName] = useState(initialLastName)
  const [role, setRole] = useState(initialRole)
  const [department, setDepartment] = useState(initialDepartment)
  const { isLoading, isSuccess, isError, error, runAsync } = useAsync()
  const [isFormValid, setIsFormValid] = useState(true)

  const handleEmailChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setEmail(event.target.value)
    setIsFormValid(event.target.validity.valid)
  }

  const handleFirstNameChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    setFirstName(event.target.value)
  }

  const handleLastNameChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setLastName(event.target.value)
  }

  const canUpdateEmail =
    !hasAffiliationsFeature && !isExternalAuthenticationSystemUsed
  const canUpdateNames = shouldAllowEditingDetails

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isFormValid) {
      return
    }
    runAsync(
      postJSON('/user/settings', {
        body: {
          email: canUpdateEmail ? email : undefined,
          first_name: canUpdateNames ? firstName : undefined,
          last_name: canUpdateNames ? lastName : undefined,
          role,
          institution: department,
        },
      })
    ).catch(() => {})
  }

  const roles = [
    { value: 'student', label: t('student') },
    { value: 'faculty', label: t('faculty') },
    { value: 'staff', label: t('staff') },
    { value: 'other', label: t('other') },
  ]
  // Keep a role that was saved in other words
  if (initialRole && !roles.some(({ value }) => value === initialRole)) {
    roles.push({ value: initialRole, label: initialRole })
  }

  return (
    <>
      <h2 className="h3" id="update-account-info">
        {t('profile')}
      </h2>
      <ProfileHeader />
      <form id="account-info-form" onSubmit={handleSubmit}>
        {hasAffiliationsFeature ? null : (
          <ReadOrWriteFormGroup
            id="email-input"
            type="email"
            label={t('email')}
            value={email}
            handleChange={handleEmailChange}
            canEdit={canUpdateEmail}
            required
          />
        )}
        <ReadOrWriteFormGroup
          id="first-name-input"
          type="text"
          label={t('first_name')}
          value={firstName}
          maxLength={255}
          handleChange={handleFirstNameChange}
          canEdit={canUpdateNames}
          required={false}
        />
        <ReadOrWriteFormGroup
          id="last-name-input"
          type="text"
          label={t('last_name')}
          maxLength={255}
          value={lastName}
          handleChange={handleLastNameChange}
          canEdit={canUpdateNames}
          required={false}
        />
        <OLFormGroup controlId="role-input">
          <OLFormLabel>{t('role')}</OLFormLabel>
          <OLFormSelect
            value={role ?? ''}
            onChange={event => setRole(event.target.value)}
          >
            <option value="">{t('not_set')}</option>
            {roles.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </OLFormSelect>
        </OLFormGroup>
        <ReadOrWriteFormGroup
          id="department-input"
          type="text"
          label={t('department_or_office')}
          maxLength={255}
          value={department ?? ''}
          handleChange={event => setDepartment(event.target.value)}
          canEdit
          required={false}
        />
        {isSuccess ? (
          <OLFormGroup>
            <div className="notification-list">
              <Notification
                type="success"
                content={t('thanks_settings_updated')}
              />
            </div>
          </OLFormGroup>
        ) : null}
        {isError ? (
          <OLFormGroup>
            <div className="notification-list">
              <Notification
                type="error"
                content={getUserFacingMessage(error) ?? ''}
              />
            </div>
          </OLFormGroup>
        ) : null}
        <OLFormGroup>
          <OLButton
            type="submit"
            variant="primary"
            form="account-info-form"
            disabled={!isFormValid}
            isLoading={isLoading}
            loadingLabel={t('saving') + '…'}
          >
            {t('save_profile')}
          </OLButton>
        </OLFormGroup>
      </form>
    </>
  )
}

type ReadOrWriteFormGroupProps = {
  id: string
  type: string
  label: string
  value?: string
  handleChange: (event: any) => void
  canEdit: boolean
  maxLength?: number
  required: boolean
}

function ReadOrWriteFormGroup({
  id,
  type,
  label,
  value,
  handleChange,
  canEdit,
  maxLength,
  required,
}: ReadOrWriteFormGroupProps) {
  const [validationMessage, setValidationMessage] = useState('')

  const handleInvalid = (event: React.InvalidEvent<HTMLInputElement>) => {
    event.preventDefault()
  }

  const handleChangeAndValidity = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    handleChange(event)
    setValidationMessage(event.target.validationMessage)
  }

  if (!canEdit) {
    return (
      <OLFormGroup controlId={id}>
        <OLFormLabel>{label}</OLFormLabel>
        <OLFormControl type="text" readOnly value={value} />
      </OLFormGroup>
    )
  }

  return (
    <OLFormGroup controlId={id}>
      <OLFormLabel>{label}</OLFormLabel>
      <OLFormControl
        type={type}
        required={required}
        value={value}
        maxLength={maxLength}
        data-ol-dirty={!!validationMessage}
        onChange={handleChangeAndValidity}
        onInvalid={handleInvalid}
      />
      {validationMessage && (
        <OLFormText type="error">{validationMessage}</OLFormText>
      )}
    </OLFormGroup>
  )
}

export default AccountInfoSection
