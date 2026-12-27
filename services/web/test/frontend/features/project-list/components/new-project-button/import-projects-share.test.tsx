import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import ImportProjectsModal from '@/features/project-list/components/new-project-button/import-projects-modal'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import { location } from '@/shared/components/location'
import getMeta from '@/utils/meta'
import { buildZip, projectZip, zipFile } from '../../helpers/multi-project-zip'
import { readProjectZips } from '@/features/project-list/util/project-zips'

const UPLOAD_URL = '/project/new/upload'
const CONTACTS_URL = '/user/contacts'
const INVITE_URL = 'express:/project/:projectId/invite'
const MB = 1024 * 1024

describe('sharing projects after importing from Overleaf', function () {
  let savedSettings: Record<string, unknown>
  let savedUser: unknown
  let savedVariants: unknown
  let reload: sinon.SinonStub
  let appName: string

  beforeEach(function () {
    savedSettings = { ...getMeta('ol-ExposedSettings') }
    appName = String(savedSettings.appName)
    savedUser = window.metaAttributesCache.get('ol-user')
    savedVariants = window.metaAttributesCache.get('ol-splitTestVariants')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...savedSettings,
      maxUploadSize: MB,
      projectUploadTimeout: 30000,
      emailEnabled: true,
      inviteEmailDomains: undefined,
    })
    window.metaAttributesCache.set('ol-user', {
      email: 'owner@example.edu',
      features: { collaborators: -1, trackChanges: true },
    })
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-token')
    reload = sinon.stub(location, 'reload')
    fetchMock.post('express:/project/:id/compile', {
      status: 'success',
      outputFiles: [],
    })
    fetchMock.get(
      CONTACTS_URL,
      {
        contacts: [
          {
            id: 'c-1',
            email: 'asha@example.edu',
            first_name: 'Asha',
            last_name: 'Rao',
            type: 'user',
          },
        ],
      },
      { name: 'contacts' }
    )
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', savedSettings)
    if (savedUser === undefined) window.metaAttributesCache.delete('ol-user')
    else window.metaAttributesCache.set('ol-user', savedUser)
    if (savedVariants === undefined) {
      window.metaAttributesCache.delete('ol-splitTestVariants')
    } else {
      window.metaAttributesCache.set('ol-splitTestVariants', savedVariants)
    }
    window.metaAttributesCache.delete('ol-csrfToken')
    reload.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  async function renderImported(
    names: string[],
    uploadResponses?: { status: number; body: object }[],
    onHide: sinon.SinonStub = sinon.stub()
  ) {
    const file = zipFile(
      await buildZip(
        await Promise.all(
          names.map(async name => ({
            name: `${name}.zip`,
            content: await projectZip(name),
          }))
        )
      )
    )
    const zips = (await readProjectZips(file))!
    let count = 0
    fetchMock.post(UPLOAD_URL, () => {
      const response = uploadResponses?.[count] ?? {
        status: 200,
        body: { success: true, project_id: `id-${count + 1}` },
      }
      count++
      return response
    })
    render(
      <SplitTestProvider>
        <UserSettingsProvider>
          <ImportProjectsModal file={file} zips={zips} onHide={onHide} />
        </UserSettingsProvider>
      </SplitTestProvider>
    )
    const created = uploadResponses
      ? uploadResponses.filter(r => r.status === 200).length
      : names.length
    await screen.findByText(`Created ${created} of ${names.length} projects.`)
  }

  const emailInput = (section: HTMLElement) =>
    within(section).getAllByLabelText<HTMLInputElement>('Add email address')[0]
  const findLine = (section: HTMLElement, pattern: RegExp) =>
    within(section).findByText(
      (_, el) => el?.tagName === 'LI' && pattern.test(el.textContent || '')
    )
  const getLine = (section: HTMLElement, pattern: RegExp) =>
    within(section).getByText(
      (_, el) => el?.tagName === 'LI' && pattern.test(el.textContent || '')
    )
  const paste = (input: HTMLInputElement, text: string) =>
    fireEvent.paste(input, { clipboardData: { getData: () => text } })
  const inviteCalls = () => fetchMock.callHistory.calls(INVITE_URL)
  const invitePath = (call: any) => new URL(call.url).pathname
  const parseBody = (call: any) => JSON.parse(call.options.body as string)
  const okInvite = ({ url, options }: any) => {
    const { email, privileges } = JSON.parse(options.body as string)
    return {
      status: 200,
      body: { invite: { _id: `inv-${url}-${email}`, email, privileges } },
    }
  }

  it('hides sharing controls and skips contacts when no project was created', async function () {
    await renderImported(
      ['Empty'],
      [{ status: 422, body: { success: false, error: 'Bad zip' } }]
    )
    expect(screen.queryByRole('heading', { name: 'Share these projects' })).to
      .be.null
    expect(fetchMock.callHistory.called(CONTACTS_URL)).to.be.false
    expect(inviteCalls()).to.have.length(0)
  })

  it('sends nothing until Invite is clicked, invites one at a time with chosen rights, and tracks already-invited addresses', async function () {
    const user = userEvent.setup()
    let inFlight = 0
    let maxInFlight = 0
    fetchMock.post(INVITE_URL, async (req: any) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise(resolve => setTimeout(resolve, 0))
      inFlight--
      return okInvite(req)
    })

    await renderImported(['Thesis', 'Paper'])
    const section = await screen.findByRole('region', {
      name: 'Share all created projects',
    })
    const input = emailInput(section)
    paste(
      input,
      '"Asha Rao" <asha@example.edu>, newperson@example.org; ASHA@EXAMPLE.EDU'
    )
    expect(inviteCalls()).to.have.length(0)

    await user.click(
      within(section).getByRole('combobox', { name: 'Select access level' })
    )
    await user.click(await screen.findByRole('option', { name: /Viewer/ }))
    expect(inviteCalls()).to.have.length(0)

    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await waitFor(() => expect(inviteCalls()).to.have.length(4))
    expect(maxInFlight).to.equal(1)
    expect(
      inviteCalls().map(c => ({ url: invitePath(c), body: parseBody(c) }))
    ).to.deep.equal([
      {
        url: '/project/id-1/invite',
        body: { email: 'asha@example.edu', privileges: 'readOnly' },
      },
      {
        url: '/project/id-1/invite',
        body: { email: 'newperson@example.org', privileges: 'readOnly' },
      },
      {
        url: '/project/id-2/invite',
        body: { email: 'asha@example.edu', privileges: 'readOnly' },
      },
      {
        url: '/project/id-2/invite',
        body: { email: 'newperson@example.org', privileges: 'readOnly' },
      },
    ])
    await findLine(section, /Thesis · asha@example\.edu: Invitation sent\./)
    getLine(section, /Paper · newperson@example\.org: Invitation sent\./)

    // Same address and rights does not re-send; changed rights sends again
    paste(input, 'asha@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await findLine(section, /Thesis · asha@example\.edu: Already invited\./)
    expect(inviteCalls()).to.have.length(4)

    await user.click(
      within(section).getByRole('combobox', { name: 'Select access level' })
    )
    await user.click(await screen.findByRole('option', { name: /Editor/ }))
    paste(input, 'asha@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await waitFor(() => expect(inviteCalls()).to.have.length(6))
    expect(parseBody(inviteCalls()[4])).to.deep.equal({
      email: 'asha@example.edu',
      privileges: 'readAndWrite',
    })
  })

  it('shares a single project directly without a Share all section', async function () {
    const user = userEvent.setup()
    fetchMock.post(INVITE_URL, okInvite)

    await renderImported(['Solo'])
    expect(screen.queryByRole('region', { name: 'Share all created projects' }))
      .to.be.null
    const solo = screen.getByRole('region', { name: 'Share: Solo' })
    await user.type(emailInput(solo), 'ravi@example.edu')
    await user.click(within(solo).getByRole('button', { name: 'Invite' }))
    await findLine(solo, /ravi@example\.edu: Invitation sent\./)
    expect(inviteCalls().map(invitePath)).to.deep.equal([
      '/project/id-1/invite',
    ])
  })

  it('supports individual sharing on multiple projects', async function () {
    const user = userEvent.setup()
    fetchMock.post(INVITE_URL, okInvite)

    await renderImported(['Thesis', 'Paper'])
    await user.click(screen.getByRole('button', { name: 'Share: Paper' }))
    const paper = screen.getByRole('region', { name: 'Share: Paper' })
    expect(emailInput(paper).hasAttribute('aria-describedby')).to.be.false
    await user.type(emailInput(paper), 'maya@example.edu')
    await user.click(within(paper).getByRole('button', { name: 'Invite' }))
    await findLine(paper, /maya@example\.edu: Invitation sent\./)
    expect(inviteCalls().map(invitePath)).to.deep.equal([
      '/project/id-2/invite',
    ])
  })

  it('uses the report invite controls when sharing updates are enabled', async function () {
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'sharing-updates': 'enabled',
    })
    const user = userEvent.setup()
    fetchMock.post(INVITE_URL, okInvite)

    await renderImported(['शोध', 'Paper'])
    await user.click(screen.getByRole('button', { name: 'Share: शोध' }))
    await user.click(screen.getByRole('button', { name: 'Share: Paper' }))
    const all = screen.getByRole('region', {
      name: 'Share all created projects',
    })
    const hindi = screen.getByRole('region', { name: 'Share: शोध' })
    const paper = screen.getByRole('region', { name: 'Share: Paper' })
    for (const section of [all, hindi, paper]) {
      expect(
        within(section).getAllByRole('button', { name: 'Invite' })
      ).to.have.length(1)
    }
    const input = emailInput(all)
    const helpId = input.getAttribute('aria-describedby')
    expect(helpId).to.be.a('string').and.not.empty
    expect(document.getElementById(helpId!)?.textContent).to.include('comma')
    expect(emailInput(hindi).hasAttribute('aria-describedby')).to.be.false
    expect(emailInput(paper).hasAttribute('aria-describedby')).to.be.false
    const ids = [
      ...document.querySelectorAll('#import-projects-modal [id]'),
    ].map(element => element.id)
    expect(new Set(ids).size).to.equal(ids.length)
    paste(input, 'one@example.edu, two@example.edu')
    await user.click(within(all).getByRole('button', { name: 'Invite' }))
    await findLine(all, /Paper · two@example\.edu: Invitation sent\./)
    expect(inviteCalls()).to.have.length(4)
  })

  it('starts with Viewer when the account has zero editor slots', async function () {
    window.metaAttributesCache.set('ol-user', {
      email: 'owner@example.edu',
      features: { collaborators: 0 },
    })
    const user = userEvent.setup()
    fetchMock.post(INVITE_URL, okInvite)

    await renderImported(['Thesis'])
    const section = screen.getByRole('region', { name: 'Share: Thesis' })
    const access = within(section).getByRole<HTMLInputElement>('combobox', {
      name: 'Select access level',
    })
    expect(access.value).to.equal('Viewer')
    await user.click(access)
    expect(
      within(section)
        .getByRole('option', { name: 'Editor' })
        .getAttribute('aria-disabled')
    ).to.equal('true')
    expect(
      within(section)
        .getByRole('option', { name: /Reviewer/ })
        .getAttribute('aria-disabled')
    ).to.equal('true')
    expect(
      within(section)
        .getByRole('option', { name: 'Viewer' })
        .getAttribute('aria-disabled')
    ).to.be.null
    await user.click(within(section).getByRole('option', { name: 'Viewer' }))
    paste(emailInput(section), 'one@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await findLine(section, /one@example\.edu: Invitation sent\./)
    expect(parseBody(inviteCalls()[0]).privileges).to.equal('readOnly')
  })

  it('uses Share dialog validation, domain completion, and error messages', async function () {
    const user = userEvent.setup()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...getMeta('ol-ExposedSettings'),
      inviteEmailDomains: ['example.edu', 'students.example.edu'],
    })
    fetchMock.post(
      INVITE_URL,
      (req: any) => {
        const { email } = parseBody(req)
        if (email === 'owner@example.edu') {
          return {
            status: 200,
            body: { invite: null, error: 'cannot_invite_self' },
          }
        }
        if (email === 'outside@other.org') {
          return {
            status: 200,
            body: { invite: null, error: 'cannot_invite_non_user' },
          }
        }
        return okInvite(req)
      },
      { name: 'invite' }
    )

    await renderImported(['Thesis'])
    const section = await screen.findByRole('region', { name: 'Share: Thesis' })
    within(section).getByText(/a roll number or username is enough/)
    const input = emailInput(section)

    await user.type(input, 'friend')
    fireEvent.click(within(section).getByRole('button', { name: 'Invite' }))
    await within(section).findByText('Enter a full email address')
    expect(input.value).to.equal('friend')
    expect(inviteCalls()).to.have.length(0)

    await user.clear(input)
    await waitFor(
      () =>
        expect(within(section).queryByText('Enter a full email address')).to.be
          .null
    )
    await user.type(input, 'b23001{Enter}')
    await within(section).findByText('b23001@students.example.edu')
    expect(inviteCalls()).to.have.length(0)

    paste(input, 'bad@, owner@example.edu, outside@other.org, good@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))

    await findLine(section, /b23001@students\.example\.edu: Invitation sent\./)
    getLine(section, /bad@: An email address is invalid/)
    getLine(section, /owner@example\.edu: Can’t send invite to yourself/)
    getLine(
      section,
      new RegExp(
        `outside@other\\.org: Can’t send invite\\. Recipient must already have an ${appName} account`
      )
    )
    getLine(section, /good@example\.edu: Invitation sent\./)
    expect(inviteCalls().map(c => parseBody(c).email)).to.deep.equal([
      'b23001@students.example.edu',
      'owner@example.edu',
      'outside@other.org',
      'good@example.edu',
    ])

    fetchMock.clearHistory()
    const longEmail = `${'a'.repeat(250)}@example.edu`
    fetchMock.modifyRoute('invite', {
      response: (req: any) =>
        parseBody(req).email === longEmail
          ? { status: 400, body: { errorReason: 'invalid_email' } }
          : {
              status: 200,
              body: { invite: null, error: 'cannot_verify_user_not_robot' },
            },
    })
    paste(input, `${longEmail}, one@example.edu, two@example.edu`)
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await findLine(section, /a{20}.*: An email address is invalid/)
    await findLine(
      section,
      /one@example\.edu: Sorry, we could not verify that you are not a robot/
    )
    await findLine(
      section,
      /two@example\.edu: Not sent\. Sorry, we could not verify that you are not a robot/
    )
    expect(inviteCalls()).to.have.length(2)
  })

  it('enforces the collaborator limit and stops on rate limits and session expiry', async function () {
    const user = userEvent.setup()
    window.metaAttributesCache.set('ol-user', {
      email: 'owner@example.edu',
      features: { collaborators: 2, trackChanges: false },
    })

    let mode: 'limit' | 'rate' | 'auth' = 'limit'
    let calls = 0
    fetchMock.post(INVITE_URL, (req: any) => {
      calls++
      if (mode === 'limit') {
        return calls === 1 || parseBody(req).privileges === 'readOnly'
          ? okInvite(req)
          : { status: 200, body: { invite: null } }
      }
      return mode === 'rate'
        ? { status: 429, body: 'Too many requests' }
        : { status: 403, body: 'Forbidden' }
    })

    await renderImported(['Thesis', 'Paper'])
    const section = await screen.findByRole('region', {
      name: 'Share all created projects',
    })
    const input = emailInput(section)

    await user.click(
      within(section).getByRole('combobox', { name: 'Select access level' })
    )
    await screen.findByText('Comment only. Upgrade for track changes.')
    await user.click(await screen.findByRole('option', { name: /Reviewer/ }))

    // Invite one as Reviewer on Thesis, then hit the limit on Thesis; Paper stays open until checked
    await user.click(screen.getByRole('button', { name: 'Share: Thesis' }))
    const thesis = screen.getByRole('region', { name: 'Share: Thesis' })
    await user.click(
      within(thesis).getByRole('combobox', { name: 'Select access level' })
    )
    await user.click(await screen.findByRole('option', { name: /Reviewer/ }))
    paste(emailInput(thesis), 'one@example.edu, two@example.edu')
    await user.click(within(thesis).getByRole('button', { name: 'Invite' }))
    await findLine(thesis, /one@example\.edu: Invitation sent\./)
    await findLine(thesis, /two@example\.edu: Collaborator limit reached/)
    expect(inviteCalls()).to.have.length(2)

    // Share all is still Editor-capable (Paper is not limited); inviting one@example.edu as
    // Editor skips Thesis (already limited, even though existing invite is Reviewer) and hits Paper
    fetchMock.clearHistory()
    await user.click(
      within(section).getByRole('combobox', { name: 'Select access level' })
    )
    await user.click(await screen.findByRole('option', { name: /Editor/ }))
    paste(input, 'one@example.edu, two@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await findLine(
      section,
      /Thesis · one@example\.edu: Collaborator limit reached/
    )
    await findLine(
      section,
      /Paper · one@example\.edu: Collaborator limit reached/
    )
    await findLine(
      section,
      /Paper · two@example\.edu: Collaborator limit reached/
    )
    expect(inviteCalls().map(invitePath)).to.deep.equal([
      '/project/id-2/invite',
    ])
    const allAccess = within(section).getByRole<HTMLInputElement>('combobox', {
      name: 'Select access level',
    })
    expect(allAccess.value).to.equal('Editor')
    await user.click(allAccess)
    expect(
      within(section)
        .getByRole('option', { name: 'Editor' })
        .getAttribute('aria-disabled')
    ).to.equal('true')
    await user.click(within(section).getByRole('option', { name: 'Viewer' }))

    // Choose Viewer to send an invite after the limit is reached.
    fetchMock.clearHistory()
    await user.click(
      within(thesis).getByRole('combobox', { name: 'Select access level' })
    )
    await user.click(within(thesis).getByRole('option', { name: 'Viewer' }))
    paste(emailInput(thesis), 'one@example.edu')
    await user.click(within(thesis).getByRole('button', { name: 'Invite' }))
    await findLine(thesis, /one@example\.edu: Invitation sent\./)
    expect(inviteCalls()).to.have.length(1)
    expect(parseBody(inviteCalls()[0]).privileges).to.equal('readOnly')

    mode = 'rate'
    fetchMock.clearHistory()
    paste(input, 'three@example.edu, four@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await findLine(
      section,
      /Paper · four@example\.edu: Not sent\. Too many requests/
    )
    expect(inviteCalls()).to.have.length(1)

    mode = 'auth'
    fetchMock.clearHistory()
    paste(input, 'five@example.edu, six@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await findLine(
      section,
      /Thesis · five@example\.edu: Your session has ended/
    )
    getLine(
      section,
      /Paper · six@example\.edu: Not sent\. Your session has ended/
    )
    expect(inviteCalls()).to.have.length(1)
  })

  it('explains when email is not set up, disables Done while sending, and handles contacts errors', async function () {
    const user = userEvent.setup()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...getMeta('ol-ExposedSettings'),
      emailEnabled: false,
    })
    fetchMock.modifyRoute('contacts', { response: 500 })
    let finishInvite!: (value: object) => void
    fetchMock.post(
      INVITE_URL,
      () =>
        new Promise(resolve => {
          finishInvite = resolve
        })
    )

    await renderImported(['Thesis'])
    await screen.findByText(
      `Email is not set up on this ${appName} server, so no invitation emails are sent. People with an account see the invitation on their project list.`
    )
    const section = screen.getByRole('region', { name: 'Share: Thesis' })
    await user.type(emailInput(section), 'asha@example.edu')
    await user.click(within(section).getByRole('button', { name: 'Invite' }))

    const doneButton = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Done',
    })
    await waitFor(() => expect(doneButton.disabled).to.equal(true))

    finishInvite({
      status: 200,
      body: {
        invite: {
          _id: 'inv-1',
          email: 'asha@example.edu',
          privileges: 'readAndWrite',
        },
      },
    })
    await findLine(section, /asha@example\.edu: Invitation added\./)
    await waitFor(() => expect(doneButton.disabled).to.equal(false))
  })

  it('handles duplicate Hindi project names and Hindi/long addresses', async function () {
    const user = userEvent.setup()
    fetchMock.post(INVITE_URL, okInvite)

    await renderImported(['शोध', 'शोध'])
    const shareButtons = screen.getAllByRole('button', { name: 'Share: शोध' })
    expect(shareButtons).to.have.length(2)
    await user.click(shareButtons[1])

    const section = screen.getByRole('region', { name: 'Share: शोध' })
    const longEmail = `${'x'.repeat(230)}@example.edu`
    paste(
      emailInput(section),
      `आशा राव <asha@example.edu>; रवि <ravi@example.edu>; ${longEmail}`
    )
    await user.click(within(section).getByRole('button', { name: 'Invite' }))
    await findLine(section, /asha@example\.edu: Invitation sent\./)
    getLine(section, /ravi@example\.edu: Invitation sent\./)
    getLine(section, new RegExp(`${'x'.repeat(20)}.*: Invitation sent\\.`))
    expect(inviteCalls().map(invitePath)).to.deep.equal([
      '/project/id-2/invite',
      '/project/id-2/invite',
      '/project/id-2/invite',
    ])
  })

  it('rejects empty/malformed input, guards double-click, and preserves per-address errors after 429', async function () {
    const user = userEvent.setup()
    let calls = 0
    fetchMock.post(INVITE_URL, (req: any) => {
      calls++
      return calls === 1
        ? okInvite(req)
        : { status: 429, body: 'Too many requests' }
    })

    await renderImported(['Thesis', 'Paper'])
    const section = await screen.findByRole('region', {
      name: 'Share all created projects',
    })
    const input = emailInput(section)
    const inviteButton = within(section).getByRole('button', { name: 'Invite' })

    await user.click(inviteButton)
    await within(section).findByText('Enter a full email address')
    paste(input, '   ,,, ;;;   ')
    fireEvent.click(inviteButton)
    await within(section).findByText('Enter a full email address')
    expect(inviteCalls()).to.have.length(0)

    await user.type(input, '@only ')
    await user.click(inviteButton)
    await findLine(section, /Thesis · @only: An email address is invalid/)
    await findLine(section, /Paper · @only: An email address is invalid/)
    expect(inviteCalls()).to.have.length(0)

    paste(input, 'already@example.edu ; <mailto:already@example.edu>')
    fireEvent.click(inviteButton)
    fireEvent.click(inviteButton)
    await findLine(section, /Thesis · already@example\.edu: Invitation sent\./)
    await findLine(section, /Paper · already@example\.edu: Too many requests/)
    expect(inviteCalls()).to.have.length(2)

    calls = 0
    fetchMock.clearHistory()
    const batch = [
      'already@example.edu',
      'bad@',
      ...Array.from({ length: 98 }, (_, i) => `u${i}@example.edu`),
    ]
    paste(input, batch.join('; '))
    await user.click(inviteButton)

    await findLine(section, /Thesis · already@example\.edu: Already invited\./)
    await findLine(section, /Thesis · bad@: An email address is invalid/)
    await findLine(section, /Paper · bad@: An email address is invalid/)
    await findLine(
      section,
      /Paper · u97@example\.edu: Not sent\. Too many requests/
    )
    expect(inviteCalls()).to.have.length(2)
  })

  it('skips a project already at its local collaborator limit during Share all', async function () {
    const user = userEvent.setup()
    window.metaAttributesCache.set('ol-user', {
      email: 'owner@example.edu',
      features: { collaborators: 1, trackChanges: true },
    })
    fetchMock.post(INVITE_URL, okInvite)

    await renderImported(['Thesis', 'Paper'])
    await user.click(screen.getByRole('button', { name: 'Share: Thesis' }))
    const thesis = screen.getByRole('region', { name: 'Share: Thesis' })
    paste(emailInput(thesis), 'one@example.edu')
    await user.click(within(thesis).getByRole('button', { name: 'Invite' }))
    await findLine(thesis, /one@example\.edu: Invitation sent\./)
    expect(inviteCalls().map(invitePath)).to.deep.equal([
      '/project/id-1/invite',
    ])

    // The last editor slot is now taken. A second press keeps the invite and
    // refuses new editors and malformed addresses without sending.
    paste(emailInput(thesis), 'ONE@EXAMPLE.EDU, bad@, two@example.edu')
    await user.click(within(thesis).getByRole('button', { name: 'Invite' }))
    await findLine(thesis, /ONE@EXAMPLE\.EDU: Already invited\./)
    getLine(thesis, /bad@: An email address is invalid/)
    getLine(thesis, /two@example\.edu: Collaborator limit reached/)
    expect(inviteCalls()).to.have.length(1)

    fetchMock.clearHistory()
    const all = screen.getByRole('region', {
      name: 'Share all created projects',
    })
    paste(emailInput(all), 'one@example.edu, two@example.edu')
    await user.click(within(all).getByRole('button', { name: 'Invite' }))
    await findLine(all, /Thesis · one@example\.edu: Already invited\./)
    await findLine(all, /Thesis · two@example\.edu: Collaborator limit reached/)
    await findLine(all, /Paper · one@example\.edu: Invitation sent\./)
    await findLine(all, /Paper · two@example\.edu: Collaborator limit reached/)
    expect(inviteCalls().map(invitePath)).to.deep.equal([
      '/project/id-2/invite',
    ])
  })

  it('handles Hindi, invisible characters, emoji, very long names, and random pasted input safely', async function () {
    const user = userEvent.setup()
    let inFlight = 0
    let maxInFlight = 0
    fetchMock.post(INVITE_URL, async (req: any) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise(resolve => setTimeout(resolve, 0))
      inFlight--
      return okInvite(req)
    })

    const longProject = 'शोधपत्र'.repeat(30)
    await renderImported([longProject])
    const link = screen.getByRole('link', { name: longProject })
    expect(link.closest('li')?.classList.contains('text-break')).to.be.true
    const section = await screen.findByRole('region', {
      name: `Share: ${longProject}`,
    })
    const input = emailInput(section)

    const longValid = `${'l'.repeat(240)}@example.edu`
    const tokens = [
      '',
      '   ',
      'a\u200Bsha@example.edu।',
      'ASHA@EXAMPLE.EDU',
      'आशा राव <ravi@example.edu>',
      '<mailto:meera@example.edu>',
      'bad@',
      '@only',
      'no-at-sign',
      '${id}; rm -rf /',
      '😀@example.edu',
      'a\uD83Db@',
      longValid,
    ]
    // Deterministic shuffle/noise mix
    let seed = 7
    const next = (n: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed % n
    }
    const seps = [', ', '; ', '\n', '\t', ' , ']
    const parts = tokens.slice()
    for (let i = 0; i < 25; i++) {
      const a = next(parts.length)
      const b = next(parts.length)
      ;[parts[a], parts[b]] = [parts[b], parts[a]]
    }
    const payload = parts.map(p => `${p}${seps[next(seps.length)]}`).join('')

    paste(input, payload)
    await user.click(within(section).getByRole('button', { name: 'Invite' }))

    await findLine(section, /asha@example\.edu: Invitation sent\./i)
    await findLine(section, /ravi@example\.edu: Invitation sent\./)
    await findLine(section, /meera@example\.edu: Invitation sent\./)
    await findLine(
      section,
      new RegExp(`${'l'.repeat(20)}.*: Invitation sent\\.`)
    )
    getLine(section, /bad@: An email address is invalid/)
    getLine(section, /a\uD83Db@: An email address is invalid/)

    expect(maxInFlight).to.equal(1)
    const sentEmails = inviteCalls().map(c => parseBody(c).email.toLowerCase())
    expect(new Set(sentEmails).size).to.equal(sentEmails.length)
    expect(sentEmails).not.to.include('bad@')
    expect(sentEmails).not.to.include('@only')
    expect(sentEmails).not.to.include('no-at-sign')
    expect(sentEmails).to.include('asha@example.edu')
    expect(sentEmails).to.include('ravi@example.edu')
    expect(sentEmails).to.include('meera@example.edu')
    expect(sentEmails).to.include(longValid)
  })

  it('closes open dropdowns on Escape before closing the import report', async function () {
    const user = userEvent.setup()
    const onHide = sinon.stub()

    await renderImported(['Thesis'], undefined, onHide)
    const section = await screen.findByRole('region', { name: 'Share: Thesis' })
    const input = emailInput(section)

    await user.type(input, 'asha')
    await within(section).findByRole('option', { name: /asha@example\.edu/ })
    await user.keyboard('{Escape}')
    await waitFor(
      () =>
        expect(
          within(section).queryByRole('option', { name: /asha@example\.edu/ })
        ).to.be.null
    )
    expect(document.activeElement).to.equal(input)
    expect(onHide.callCount).to.equal(0)
    expect(reload.callCount).to.equal(0)

    const access = within(section).getByRole('combobox', {
      name: 'Select access level',
    })
    access.focus()
    await user.keyboard('{Enter}')
    await within(section).findByRole('option', { name: 'Viewer' })
    await user.keyboard('{Escape}')
    await waitFor(
      () =>
        expect(within(section).queryByRole('option', { name: 'Viewer' })).to.be
          .null
    )
    expect(document.activeElement).to.equal(access)
    expect(onHide.callCount).to.equal(0)
    expect(reload.callCount).to.equal(0)

    await user.keyboard('{Escape}')
    expect(onHide.callCount).to.equal(1)
    expect(reload.callCount).to.equal(1)
  })
})
