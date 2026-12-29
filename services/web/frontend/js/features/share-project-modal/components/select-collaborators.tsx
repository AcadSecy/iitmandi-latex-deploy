import { useEffect, useMemo, useState, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { matchSorter } from 'match-sorter'
import { useCombobox, UseMultipleSelectionReturnValue } from 'downshift'
import classnames from 'classnames'

import MaterialIcon from '@/shared/components/material-icon'
import { OLDropdownItem } from '@/shared/components/ol/ol-dropdown-menu'
import { Contact } from '../utils/types'
import {
  completeAddress,
  hasInviteEmailDomains,
} from '../utils/complete-address'
import { pastedAddresses } from '../utils/pasted-addresses'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLRow from '@/shared/components/ol/ol-row'
import OLCol from '@/shared/components/ol/ol-col'
import OLTag from '@/shared/components/ol/ol-tag'
import AddCollaboratorsSelect from '@/features/share-project-modal/components/add-collaborators-select'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { isValidEmail } from '@/shared/utils/email'
import { useShareProjectContext } from '@/features/share-project-modal/components/share-project-modal'
import getMeta from '@/utils/meta'

export type ContactItem = {
  email: string
  display: string
  type: string
}

// Unicode characters in these Unicode groups:
//  "General Punctuation — Spaces"
//  "General Punctuation — Format character" (including zero-width spaces)
const matchAllSpaces =
  /[\u061C\u2000-\u200F\u202A-\u202E\u2060\u2066-\u2069\u2028\u2029\u202F]/g

const INPUT_ERRORS = {
  ALREADY_MEMBER: 'ALREADY_MEMBER',
  INVALID_FORMAT: 'INVALID_FORMAT',
} as const

type InputError = {
  key: `${InputError['email']}:${(typeof INPUT_ERRORS)[keyof typeof INPUT_ERRORS]}`
  email: string
  message: string
}

export default function SelectCollaborators({
  loading,
  options,
  multipleSelectionProps,
  currentMemberEmails,
  inputValue,
  setInputValue,
  readOnly,
  size,
  showInlineInvite = true,
  helpTextId,
}: {
  loading: boolean
  options: Contact[]
  multipleSelectionProps: UseMultipleSelectionReturnValue<ContactItem>
  currentMemberEmails: string[]
  inputValue: string
  setInputValue: (inputValue: string) => void
  readOnly?: boolean
  size?: 'lg'
  showInlineInvite?: boolean
  helpTextId?: string
}) {
  const isSharingUpdatesEnabled =
    useFeatureFlag('sharing-updates') && showInlineInvite
  const { t } = useTranslation()
  const { setError, setSuccessActionMessage, emailInputRef } =
    useShareProjectContext()
  const { inviteEmailDomains } = getMeta('ol-ExposedSettings')
  const {
    getSelectedItemProps,
    getDropdownProps,
    addSelectedItem,
    removeSelectedItem,
    selectedItems,
  } = multipleSelectionProps

  const [inviteSent, setInviteSent] = useState(false)
  const [inputErrors, setInputErrors] = useState<InputError[]>([])

  const selectedEmails = useMemo(
    () => selectedItems.map(item => item.email),
    [selectedItems]
  )

  const unselectedOptions = useMemo(
    () => options.filter(option => !selectedEmails.includes(option.email)),
    [options, selectedEmails]
  )

  const matchingContacts = useMemo(() => {
    if (inputValue === '') {
      return unselectedOptions
    }

    return matchSorter(unselectedOptions, inputValue, {
      keys: ['name', 'email'],
      threshold: matchSorter.rankings.CONTAINS,
      baseSort: (a, b) => {
        // Prefer server-side sorting for ties in the match ranking.
        return a.index - b.index > 0 ? 1 : -1
      },
    })
  }, [unselectedOptions, inputValue])

  // after the contacts, the text completed with each of the site's domains
  const filteredOptions = useMemo(() => {
    const known = [
      ...options.map(option => option.email.toLowerCase()),
      ...selectedEmails.map(email => email.toLowerCase()),
      ...currentMemberEmails,
    ]
    const { addresses } = completeAddress(inputValue, inviteEmailDomains)
    return [
      ...matchingContacts,
      ...addresses
        .filter(email => !known.includes(email.toLowerCase()))
        .map(buildAddressOption),
    ]
  }, [
    matchingContacts,
    options,
    selectedEmails,
    currentMemberEmails,
    inputValue,
    inviteEmailDomains,
  ])

  const inputRef = emailInputRef

  // whether the pointer was used last, or else the keyboard
  const pointerUsedRef = useRef(false)
  useEffect(() => {
    const onPointerDown = () => {
      pointerUsedRef.current = true
    }
    const onKeyDown = () => {
      pointerUsedRef.current = false
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])

  const focusInput = useCallback(() => {
    if (inputRef.current) {
      window.setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus()
        }
      }, 10)
    }
  }, [inputRef])

  const isValidInput = useMemo(() => {
    if (inputValue.includes('@')) {
      for (const selectedItem of selectedItems) {
        if (selectedItem.email === inputValue) {
          return false
        }
      }
    }

    return true
  }, [inputValue, selectedItems])

  const {
    isOpen,
    getLabelProps,
    getMenuProps,
    getInputProps,
    highlightedIndex,
    getItemProps,
    reset,
  } = useCombobox({
    inputValue,
    // Pinning `selectedItem` to null means every selection is treated as a change
    // by downshift, so re-selecting the same option reliably fires `onStateChange`.
    selectedItem: null,
    defaultHighlightedIndex: 0,
    items: filteredOptions,
    itemToString: item => (item && item.name) || '',
    stateReducer: (state, { type, changes }) => {
      switch (type) {
        // Only the keys move the highlight: moving the mouse across the list, on
        // the way to the Invite button, chooses nobody.
        case useCombobox.stateChangeTypes.ItemMouseMove:
        case useCombobox.stateChangeTypes.MenuMouseLeave:
          return { ...changes, highlightedIndex: state.highlightedIndex }

        // Keep the list open for as long as the box has the focus. A tap ends
        // before it moves the focus, and the list must not be gone by then.
        case useCombobox.stateChangeTypes.InputBlur:
          return document.activeElement === inputRef.current ? state : changes

        default:
          return changes
      }
    },
    onStateChange: ({ type, selectedItem }) => {
      switch (type) {
        // add a selected item on Enter (keypress), click or blur
        case useCombobox.stateChangeTypes.InputKeyDownEnter:
        case useCombobox.stateChangeTypes.ItemClick:
        case useCombobox.stateChangeTypes.InputBlur:
          if (selectedItem) {
            setInputValue('')
            addSelectedItem(selectedItem)
          }
          break
      }
    },
  })

  // The person that the text stands for: a contact of that name, or the text
  // completed with a domain.
  const findPerson = useCallback(
    (text: string): ContactItem | undefined => {
      const { guess } = completeAddress(text, inviteEmailDomains)
      const namesakes = matchingContacts.filter(
        ({ email }) => email.split('@')[0].toLowerCase() === text.toLowerCase()
      )
      if (hasInviteEmailDomains(inviteEmailDomains) && namesakes.length === 1) {
        return namesakes[0]
      }
      // a name that matches a part of some contact may stand for that contact
      const isAmbiguous = !text.includes('@') && matchingContacts.length > 0
      const people = isAmbiguous ? matchingContacts : filteredOptions
      const wanted = [text.toLowerCase(), guess?.toLowerCase()]
      return people.find(({ email }) => wanted.includes(email.toLowerCase()))
    },
    [filteredOptions, inviteEmailDomains, matchingContacts]
  )

  const addNewItem = useCallback(
    (
      _email: string,
      { focus = true, complete = true, allowUnfinished = false } = {}
    ) => {
      const text = _email.replace(matchAllSpaces, '')
      const person = complete ? findPerson(text) : undefined
      const email = person?.email ?? text
      const isUnfinished =
        !allowUnfinished &&
        !isValidEmail(email) &&
        completeAddress(email, inviteEmailDomains).addresses.length > 0

      if (
        isValidInput &&
        !isUnfinished &&
        email.includes('@') &&
        !selectedEmails.includes(email)
      ) {
        addSelectedItem(person ?? { email, display: email, type: 'user' })
        setInputValue('')
        reset()

        const inputErrorsSetter = (
          inputErrors: InputError[],
          errorType: (typeof INPUT_ERRORS)[keyof typeof INPUT_ERRORS],
          message: InputError['message']
        ) => {
          const key = `${email}:${errorType}` as const
          return [
            ...inputErrors.filter(e => !(e.email === email && e.key === key)),
            {
              key,
              email,
              message,
            },
          ]
        }

        // Validate email format
        if (!isValidEmail(email)) {
          setInputErrors(prev =>
            inputErrorsSetter(
              prev,
              INPUT_ERRORS.INVALID_FORMAT,
              t('email_must_be_a_valid_format')
            )
          )
        }

        // Validate against existing members
        if (currentMemberEmails.includes(email.toLowerCase())) {
          setInputErrors(prev =>
            inputErrorsSetter(
              prev,
              INPUT_ERRORS.ALREADY_MEMBER,
              t('only_add_people_who_dont_yet_have_access')
            )
          )
        }

        if (focus) {
          focusInput()
        }
        return true
      }
    },
    [
      addSelectedItem,
      selectedEmails,
      findPerson,
      inviteEmailDomains,
      isValidInput,
      focusInput,
      reset,
      setInputValue,
      currentMemberEmails,
      t,
    ]
  )

  // close and reset the menu when there are no matching items
  useEffect(() => {
    if (isOpen && filteredOptions.length === 0) {
      reset()
    }
  }, [reset, isOpen, filteredOptions.length])

  useEffect(() => {
    setInputErrors(prev => prev.filter(e => selectedEmails.includes(e.email)))
  }, [selectedEmails])

  useEffect(() => {
    setInviteSent(false)
  }, [selectedItems])

  // the text or the people have changed since Invite was pressed
  useEffect(() => {
    setError(error => (error === 'incomplete_email' ? undefined : error))
  }, [inputValue, selectedItems, setError])

  // The first time the dialog opens, this box loads after the dialog has put
  // the focus on its close button.
  useEffect(() => {
    if (
      document.activeElement?.matches(
        '.modal-header .btn-close, .focus-trap-container'
      )
    ) {
      inputRef.current?.focus()
    }
  }, [inputRef])

  return (
    <div className="tags-input tags-new">
      {isSharingUpdatesEnabled ? (
        // eslint-disable-next-line jsx-a11y/label-has-for
        <OLFormLabel {...getLabelProps()}>
          {t('enter_emails_separated_by_commas')}
        </OLFormLabel>
      ) : (
        // eslint-disable-next-line jsx-a11y/label-has-for
        <OLFormLabel className="small" {...getLabelProps()}>
          {t('add_email_address')}
          {loading && <OLSpinner size="sm" className="ms-2" />}
        </OLFormLabel>
      )}

      <OLRow
        className={classnames('align-items-start', {
          'g-2': isSharingUpdatesEnabled,
        })}
      >
        <OLCol>
          <div className="host">
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events,jsx-a11y/no-static-element-interactions */}
            <div
              className={classnames('tags form-control', {
                'form-control-lg': size === 'lg',
                'is-invalid':
                  !isValidInput ||
                  (isSharingUpdatesEnabled && inputErrors.length > 0),
              })}
              onClick={focusInput}
            >
              {selectedItems.map((selectedItem, index) => (
                <SelectedItem
                  key={`selected-item-${index}`}
                  removeSelectedItem={removeSelectedItem}
                  selectedItem={selectedItem}
                  focusInput={focusInput}
                  index={index}
                  getSelectedItemProps={getSelectedItemProps}
                  hasIssue={inputErrors.some(
                    ({ email }) => email === selectedItem.email
                  )}
                />
              ))}

              <input
                data-testid="collaborator-email-input"
                aria-describedby={helpTextId}
                {...getInputProps(
                  getDropdownProps({
                    className: classnames('input', {
                      'invalid-tag': !isSharingUpdatesEnabled && !isValidInput,
                      'is-invalid': !isSharingUpdatesEnabled && !isValidInput,
                    }),
                    type: 'email',
                    size: inputValue.length ? inputValue.length + 5 : 5,
                    ref: inputRef,
                    // preventKeyAction: showDropdown,
                    onBlur: () => {
                      if (document.activeElement === inputRef.current) {
                        // the window has lost the focus, so nobody was chosen
                        addNewItem(inputValue, {
                          focus: false,
                          complete: false,
                        })
                        return
                      }
                      const highlighted = filteredOptions[highlightedIndex]
                      if (isOpen && highlighted && !pointerUsedRef.current) {
                        return // downshift adds the highlighted option
                      }
                      addNewItem(
                        // the first option is highlighted without a choice
                        isOpen && highlighted && highlightedIndex > 0
                          ? highlighted.email
                          : inputValue,
                        {
                          focus: false,
                          // only take an address that can be seen in the list
                          complete: isOpen || !pointerUsedRef.current,
                        }
                      )
                    },
                    onChange: e => {
                      setInputValue((e.target as HTMLInputElement).value)
                      setInviteSent(false)
                    },
                    onClick: () => focusInput,
                    onKeyDown: event => {
                      if (
                        event.nativeEvent.isComposing ||
                        event.keyCode === 229
                      ) {
                        Object.assign(event.nativeEvent, {
                          preventDownshiftDefault: true,
                        })
                        return
                      }
                      switch (event.key) {
                        case 'Enter':
                          // Enter: always prevent form submission
                          event.preventDefault()
                          event.stopPropagation()
                          // an address that is not in the list is new
                          if (!isOpen || !filteredOptions[highlightedIndex]) {
                            addNewItem(inputValue)
                          }
                          break

                        case 'Tab':
                          // Tab: if the dropdown isn't open, try to create a new item using inputValue and prevent blur if successful
                          if (
                            !isOpen &&
                            document.activeElement === inputRef.current &&
                            addNewItem(inputValue)
                          ) {
                            event.preventDefault()
                            event.stopPropagation()
                          }
                          break

                        case ',':
                        case ' ':
                          event.preventDefault()
                          addNewItem(inputValue)
                          break

                        case 'Escape':
                          // Escape: closes the list if there is one, or else the dialog, so keep downshift from using it to clear the box
                          if (!isOpen) {
                            Object.assign(event.nativeEvent, {
                              preventDownshiftDefault: true,
                            })
                          }
                          break
                      }
                    },
                    onPaste: event => {
                      const data =
                        // modern browsers
                        event.clipboardData?.getData('text/plain') ??
                        // @ts-ignore IE11
                        window.clipboardData?.getData('text')

                      if (data) {
                        const emails = pastedAddresses(data)

                        if (emails.length) {
                          // pasted comma-separated email addresses
                          event.preventDefault()

                          // dedupe emails in pasted content and previously-entered items
                          const known = selectedEmails.map(email =>
                            email.toLowerCase()
                          )
                          const uniqueEmails = emails.filter(
                            email => !known.includes(email.toLowerCase())
                          )

                          for (const email of uniqueEmails) {
                            addNewItem(email, {
                              focus: false,
                              complete: false,
                              allowUnfinished: true,
                            })
                          }
                          focusInput()
                        }
                      }
                    },
                  })
                )}
              />
            </div>

            <div>
              <ul
                {...getMenuProps()}
                className={classnames('dropdown-menu select-dropdown-menu', {
                  show: isOpen,
                })}
              >
                {isOpen &&
                  filteredOptions.map((item, index) => (
                    <Option
                      key={item.email}
                      index={index}
                      item={item}
                      selected={index === highlightedIndex}
                      getItemProps={getItemProps}
                    />
                  ))}
              </ul>
            </div>
          </div>
        </OLCol>
        {isSharingUpdatesEnabled && (
          <OLCol xs="auto">
            <div className="add-collaborator-controls">
              <AddCollaboratorsSelect
                readOnly={readOnly}
                multipleSelectionProps={multipleSelectionProps}
                currentMemberEmails={currentMemberEmails}
                inputValue={inputValue}
                onInviteSuccess={() => {
                  setInviteSent(true)
                  setSuccessActionMessage(undefined)
                }}
                hasErrors={inputErrors.length > 0}
              />
            </div>
          </OLCol>
        )}
      </OLRow>
      {isSharingUpdatesEnabled && (
        <>
          {inputErrors.length > 0 ? (
            inputErrors.length === 1 ? (
              <OLFormFeedback type="invalid" unfilled className="d-block">
                {inputErrors[0].message}
              </OLFormFeedback>
            ) : (
              <ul className="text-danger m-0 mt-2">
                {inputErrors.map(inputError => (
                  <li key={inputError.key} className="small p-0">
                    {inputError.message}
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {inputErrors.length === 0 && inviteSent && (
            <OLFormFeedback type="valid" unfilled className="d-block">
              {t('invitations_sent')}
            </OLFormFeedback>
          )}
        </>
      )}
    </div>
  )
}

function buildAddressOption(email: string): Contact {
  return {
    id: email,
    display: email,
    email,
    first_name: '',
    last_name: '',
    name: email,
    type: 'user',
  }
}

function Option({
  selected,
  item,
  getItemProps,
  index,
}: {
  selected: boolean
  item: Contact
  getItemProps: (any: any) => any
  index: number
}) {
  const isSharingUpdatesEnabled = useFeatureFlag('sharing-updates')
  return (
    <li {...getItemProps({ item, index })}>
      <OLDropdownItem
        as="span"
        role={undefined}
        leadingIcon={
          isSharingUpdatesEnabled ? (
            <MaterialIcon type="person" unfilled />
          ) : (
            <MaterialIcon type="person" />
          )
        }
        className={classnames({
          active: selected,
        })}
      >
        {item.display}
      </OLDropdownItem>
    </li>
  )
}

function SelectedItem({
  removeSelectedItem,
  selectedItem,
  focusInput,
  getSelectedItemProps,
  index,
  hasIssue,
}: {
  removeSelectedItem: (item: ContactItem) => void
  selectedItem: ContactItem
  focusInput: () => void
  getSelectedItemProps: (any: any) => any
  index: number
  hasIssue?: boolean
}) {
  const isSharingUpdatesEnabled = useFeatureFlag('sharing-updates')
  const handleClick = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      removeSelectedItem(selectedItem)
      focusInput()
    },
    [focusInput, removeSelectedItem, selectedItem]
  )

  let prepend: React.ReactNode
  if (isSharingUpdatesEnabled) {
    if (hasIssue) {
      prepend = <MaterialIcon type="error" unfilled className="text-danger" />
    }
  } else {
    prepend = <MaterialIcon type="person" />
  }

  return (
    <OLTag
      prepend={prepend}
      closeBtnProps={{
        onClick: handleClick,
      }}
      translate="no"
      {...getSelectedItemProps({ selectedItem, index })}
    >
      {selectedItem.display}
    </OLTag>
  )
}
