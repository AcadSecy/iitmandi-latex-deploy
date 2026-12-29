import { expect } from 'chai'
import sinon from 'sinon'
import { act, screen, Screen, fireEvent, waitFor } from '@testing-library/react'
import fetchMock, { CallLog } from 'fetch-mock'
import userEvent from '@testing-library/user-event'

import ShareProjectModal from '../../../../../frontend/js/features/share-project-modal/components/share-project-modal'
import { renderWithEditorContext } from '../../../helpers/render-with-context'
import {
  makeProjectProvider,
  projectDefaults,
  USER_EMAIL,
  USER_ID,
} from '../../../helpers/editor-providers'
import { location } from '@/shared/components/location'
import { useProjectContext } from '@/shared/context/project-context'
import {
  ProjectMember,
  ProjectMetadata,
} from '@/shared/context/types/project-metadata'
import { UserId } from '@ol-types/user'
import { PublicAccessLevel } from '@ol-types/public-access-level'

// the body of an invitation that was sent
function inviteBody(index = 0) {
  const call = fetchMock.callHistory.calls(
    'express:/project/:projectId/invite'
  )[index]
  return JSON.parse((call.args[1] as { body: string }).body)
}

async function changePrivilegeLevel(
  screen: Screen,
  { current, next }: { current: string; next: string }
) {
  const select = screen.getByDisplayValue(current)
  fireEvent.click(select)
  const option = screen.getByRole('option', {
    name: next,
  })
  fireEvent.click(option)
}

const testProjectOverrides: Partial<ProjectMetadata> = {
  _id: 'test-project',
  name: 'Test Project',
  features: {
    collaborators: 10,
    compileGroup: 'standard',
  },
  owner: {
    _id: USER_ID,
    email: USER_EMAIL,
    first_name: 'Test',
    last_name: 'Owner',
    privileges: 'owner',
    signUpDate: new Date('2025-07-07').toISOString(),
  },
}

const shareModalProjectDefaults: ProjectMetadata = Object.assign(
  {},
  projectDefaults,
  testProjectOverrides
)

function createContextProps(projectOverrides?: Partial<ProjectMetadata>) {
  const project = Object.assign({}, shareModalProjectDefaults, projectOverrides)
  return { providers: { ProjectProvider: makeProjectProvider(project) } }
}

describe('<ShareProjectModal/>', function () {
  const contacts = [
    // user with edited name
    {
      type: 'user',
      email: 'test-user@example.com',
      first_name: 'Test',
      last_name: 'User',
      name: 'Test User',
    },
    // user with default name (email prefix)
    {
      type: 'user',
      email: 'test@example.com',
      first_name: 'test',
    },
    // no last name
    {
      type: 'user',
      first_name: 'Eratosthenes',
      email: 'eratosthenes@example.com',
    },
    // more users
    {
      type: 'user',
      first_name: 'Claudius',
      last_name: 'Ptolemy',
      email: 'ptolemy@example.com',
    },
    {
      type: 'user',
      first_name: 'Abd al-Rahman',
      last_name: 'Al-Sufi',
      email: 'al-sufi@example.com',
    },
    {
      type: 'user',
      first_name: 'Nicolaus',
      last_name: 'Copernicus',
      email: 'copernicus@example.com',
    },
  ]

  const modalProps = {
    show: true,
    handleHide: sinon.stub(),
    handleOpen: sinon.stub(),
  }

  beforeEach(function () {
    this.exposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
    this.locationWrapperSandbox = sinon.createSandbox()
    this.locationWrapperStub = this.locationWrapperSandbox.stub(location)
    fetchMock.get('/user/contacts', { contacts })
    window.metaAttributesCache.set('ol-user', { allowedFreeTrial: true })
    window.metaAttributesCache.set('ol-showUpgradePrompt', true)
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', this.exposedSettings)
    this.locationWrapperSandbox.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  it('renders the modal', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    await screen.findByText('Share Project')
  })

  it('tells the owner where the invite appears when email is off', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      emailEnabled: false,
    })
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({
        publicAccessLevel: 'tokenBased',
        invites: [
          {
            _id: 'invited-author' as UserId,
            email: 'invited-author@example.com',
            privileges: 'readAndWrite',
            first_name: '',
            last_name: '',
          },
        ],
      })
    )

    await screen.findByText(
      'Ask your friend to sign in before you invite them. They can refresh their project list to find the invitation. This server does not send email.'
    )
    screen.getByRole('button', { name: 'Renew invite' })
  })

  it('calls handleHide when a Close button is pressed', async function () {
    const handleHide = sinon.stub()

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} handleHide={handleHide} />,
      createContextProps()
    )

    const closeButton = screen.getByRole('button', { name: 'Close dialog' })
    await userEvent.click(closeButton)

    expect(handleHide.callCount).to.equal(1)
  })

  it('handles access level "private"', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'private' })
    )

    await screen.findByText('Link sharing is off')
    await screen.findByRole('button', { name: 'Turn on link sharing' })

    expect(screen.queryByText('Anyone with this link can view this project')).to
      .be.null
    expect(screen.queryByText('Anyone with this link can edit this project')).to
      .be.null
  })

  it('handles access level "tokenBased"', async function () {
    const tokens = {
      readAndWrite: '6862414195fwtbrtrdtskb',
      readAndWritePrefix: '6862414195',
      readOnly: 'wrnjfzkysqkr',
      readAndWriteHashPrefix: 'taEVki',
      readOnlyHashPrefix: 'j2xYbL',
    }
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, tokens)
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased' })
    )

    await screen.findByText('Link sharing is on')
    await screen.findByRole('button', { name: 'Turn off link sharing' })

    expect(screen.queryByText('Anyone with this link can view this project'))
      .not.to.be.null
    expect(screen.queryByText('Anyone with this link can edit this project'))
      .not.to.be.null

    screen.getByText(
      `https://www.test-overleaf.com/${tokens.readAndWrite}#${tokens.readAndWriteHashPrefix}`
    )
    screen.getByText(
      `https://www.test-overleaf.com/read/${tokens.readOnly}#${tokens.readOnlyHashPrefix}`
    )
  })

  describe('getting a new share link', function () {
    const tokensUrl = `/project/${shareModalProjectDefaults._id}/tokens`
    const renewUrl = `${tokensUrl}/renew`
    const oldLink = 'https://www.test-overleaf.com/read/oldoldoldold#aaaaaa'
    const newLink = 'https://www.test-overleaf.com/read/newnewnewnew#bbbbbb'

    beforeEach(async function () {
      fetchMock.getOnce(tokensUrl, {
        readOnly: 'oldoldoldold',
        readOnlyHashPrefix: 'aaaaaa',
      })
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )
      await screen.findByText(oldLink)
    })

    it('asks first, and Cancel changes nothing', async function () {
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      screen.getByText(/The old link stops working/)
      expect(fetchMock.callHistory.called(renewUrl)).to.be.false

      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByText(/The old link stops working/)).to.be.null
      expect(document.activeElement).to.equal(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      expect(fetchMock.callHistory.called(renewUrl)).to.be.false
      screen.getByText(oldLink)
    })

    it('shows the new link in place of the old one', async function () {
      fetchMock.postOnce(renewUrl, 204)
      fetchMock.getOnce(
        tokensUrl,
        { readOnly: 'newnewnewnew', readOnlyHashPrefix: 'bbbbbb' },
        { name: 'new tokens' }
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      await screen.findByText(newLink)
      expect(screen.queryByText(oldLink)).to.be.null
      screen.getByText('This is the new link. The old one no longer works.')
    })

    it('keeps the old link on screen when the request fails', async function () {
      fetchMock.postOnce(renewUrl, 500)
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      await screen.findByText(/something went wrong/i)
      screen.getByText(oldLink)
      expect(
        screen.queryByText('This is the new link. The old one no longer works.')
      ).to.be.null
    })

    it('sends only one request when confirmed twice at once', async function () {
      let resolveRenew!: () => void
      const renewDone = new Promise<void>(resolve => {
        resolveRenew = resolve
      })
      fetchMock.postOnce(renewUrl, () => renewDone.then(() => 204))
      fetchMock.getOnce(
        tokensUrl,
        { readOnly: 'newnewnewnew', readOnlyHashPrefix: 'bbbbbb' },
        { name: 'new tokens' }
      )

      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      const confirm = screen.getByRole('button', { name: 'Get a new link' })
      // Two clicks before React re-renders with disabled={true}
      fireEvent.click(confirm)
      fireEvent.click(confirm)

      expect(fetchMock.callHistory.calls(renewUrl)).to.have.length(1)
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: 'Turn off link sharing' })
        ).to.have.property('disabled', true)
      })
      resolveRenew()
      await screen.findByText(newLink)
    })

    it('hides the old link while loading the new one and confirms only once loaded', async function () {
      let resolveTokens!: () => void
      const tokensDone = new Promise<void>(resolve => {
        resolveTokens = resolve
      })
      fetchMock.postOnce(renewUrl, 204)
      fetchMock.getOnce(
        tokensUrl,
        () =>
          tokensDone.then(() => ({
            readOnly: 'newnewnewnew',
            readOnlyHashPrefix: 'bbbbbb',
          })),
        { name: 'new tokens' }
      )

      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )

      await waitFor(() => {
        expect(screen.queryByText(oldLink)).to.be.null
      })
      expect(
        screen.queryByText('This is the new link. The old one no longer works.')
      ).to.be.null

      resolveTokens()
      await screen.findByText(newLink)
      screen.getByText('This is the new link. The old one no longer works.')
    })

    it('hides the old link and shows an error when loading the new link fails', async function () {
      fetchMock.postOnce(renewUrl, 204)
      fetchMock.getOnce(tokensUrl, 500, { name: 'failed tokens' })

      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )

      await screen.findByText(/something went wrong/i)
      expect(screen.queryByText(oldLink)).to.be.null
      expect(
        screen.queryByText('This is the new link. The old one no longer works.')
      ).to.be.null
    })

    it('clears the reload error when retrying the new link succeeds', async function () {
      fetchMock.postOnce(renewUrl, 204)
      fetchMock.getOnce(tokensUrl, 500, { name: 'failed tokens' })

      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )
      await userEvent.click(
        screen.getByRole('button', { name: 'Get a new link' })
      )

      await screen.findByText(/something went wrong/i)
      const [retryButton] = await screen.findAllByRole('button', {
        name: 'Please try again',
      })
      fetchMock.getOnce(
        tokensUrl,
        { readOnly: 'newnewnewnew', readOnlyHashPrefix: 'bbbbbb' },
        { name: 'retried tokens' }
      )
      await userEvent.click(retryButton)

      await screen.findByText(newLink)
      screen.getByText('This is the new link. The old one no longer works.')
      expect(screen.queryByText(/something went wrong/i)).to.be.null
    })
  })

  it('handles legacy access level "readAndWrite"', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'readAndWrite' })
    )

    await screen.findByText(
      'This project is public and can be edited by anyone with the URL.'
    )
    await screen.findByRole('button', { name: 'Make private' })
  })

  it('handles legacy access level "readOnly"', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'readOnly' })
    )

    await screen.findByText(
      'This project is public and can be viewed but not edited by anyone with the URL'
    )
    await screen.findByRole('button', { name: 'Make private' })
  })

  it('displays actions for project-owners', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

    const invites: ProjectMember[] = [
      {
        _id: 'invited-author' as UserId,
        email: 'invited-author@example.com',
        privileges: 'readAndWrite',
        first_name: 'Invited',
        last_name: 'Author',
      },
    ]

    // render as project owner: actions should be present
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased', invites })
    )

    await screen.findByRole('button', { name: 'Turn off link sharing' })
    await screen.findByRole('button', { name: 'Resend' })
  })

  it('hides actions from non-project-owners when link sharing on', async function () {
    const invites: ProjectMember[] = [
      {
        _id: 'invited-author' as UserId,
        email: 'invited-author@example.com',
        privileges: 'readAndWrite',
        first_name: 'Invited',
        last_name: 'Author',
      },
    ]

    renderWithEditorContext(<ShareProjectModal {...modalProps} />, {
      ...createContextProps({ publicAccessLevel: 'tokenBased', invites }),
      user: {
        id: 'non-project-owner' as UserId,
        email: 'non-project-owner@example.com',
      },
    })

    await screen.findByText(
      'To change access permissions, please ask the project owner'
    )

    expect(screen.queryByRole('button', { name: 'Turn off link sharing' })).to
      .be.null
    expect(screen.queryByRole('button', { name: 'Turn on link sharing' })).to.be
      .null
    expect(screen.queryByRole('button', { name: 'Resend' })).to.be.null
  })

  it('hides actions from non-project-owners when link sharing off', async function () {
    const invites: ProjectMember[] = [
      {
        _id: 'invited-author' as UserId,
        email: 'invited-author@example.com',
        privileges: 'readAndWrite',
        first_name: 'Invited',
        last_name: 'Author',
      },
    ]

    renderWithEditorContext(<ShareProjectModal {...modalProps} />, {
      ...createContextProps({ publicAccessLevel: 'private', invites }),
      user: {
        id: 'non-project-owner' as UserId,
        email: 'non-project-owner@example.com',
      },
    })

    await screen.findByText(
      'To add more collaborators or turn on link sharing, please ask the project owner'
    )

    expect(screen.queryByRole('button', { name: 'Turn off link sharing' })).to
      .be.null
    expect(screen.queryByRole('button', { name: 'Turn on link sharing' })).to.be
      .null
    expect(screen.queryByRole('button', { name: 'Resend' })).to.be.null
  })

  it('only shows read-only token link to restricted token members', async function () {
    window.metaAttributesCache.set('ol-isRestrictedTokenMember', true)
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

    renderWithEditorContext(<ShareProjectModal {...modalProps} />, {
      ...createContextProps({ publicAccessLevel: 'private' }),
      isRestrictedTokenMember: true,
    })

    // no buttons
    expect(screen.queryByRole('button', { name: 'Turn on link sharing' })).to.be
      .null
    expect(screen.queryByRole('button', { name: 'Turn off link sharing' })).to
      .be.null

    // only read-only token link
    await screen.findByText('Anyone with this link can view this project')
    expect(screen.queryByText('Anyone with this link can edit this project')).to
      .be.null
  })

  it('offers to load the read-only link again for restricted token members', async function () {
    window.metaAttributesCache.set('ol-isRestrictedTokenMember', true)
    try {
      fetchMock.getOnce('express:/project/:projectId/tokens', 500)
      renderWithEditorContext(<ShareProjectModal {...modalProps} />, {
        ...createContextProps({ publicAccessLevel: 'tokenBased' }),
        isRestrictedTokenMember: true,
      })

      const retryButton = await screen.findByRole('button', {
        name: 'Please try again',
      })
      fetchMock.getOnce('express:/project/:projectId/tokens', {
        readOnly: 'readonlytoken',
        readOnlyHashPrefix: 'abc123',
      })
      await userEvent.click(retryButton)
      await screen.findByText(/\/read\/readonlytoken#abc123$/)
    } finally {
      window.metaAttributesCache.delete('ol-isRestrictedTokenMember')
    }
  })

  it('displays project members and invites', async function () {
    const members: ProjectMember[] = [
      {
        _id: 'member-author' as UserId,
        email: 'member-author@example.com',
        privileges: 'readAndWrite',
        first_name: 'Member',
        last_name: 'Author',
      },
      {
        _id: 'member-viewer' as UserId,
        email: 'member-viewer@example.com',
        privileges: 'readOnly',
        first_name: 'Member',
        last_name: 'Viewer',
      },
    ]

    const invites: ProjectMember[] = [
      {
        _id: 'invited-author' as UserId,
        email: 'invited-author@example.com',
        privileges: 'readAndWrite',
        first_name: 'Invited',
        last_name: 'Author',
      },
      {
        _id: 'invited-viewer' as UserId,
        email: 'invited-viewer@example.com',
        privileges: 'readOnly',
        first_name: 'Invited',
        last_name: 'Viewer',
      },
    ]

    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased', members, invites })
    )

    const projectOwnerEmail = USER_EMAIL

    await screen.findByText(projectOwnerEmail)
    expect(screen.queryAllByText(projectOwnerEmail)).to.have.length(1)
    expect(screen.queryAllByText('member-author@example.com')).to.have.length(1)
    expect(screen.queryAllByText('member-viewer@example.com')).to.have.length(1)
    expect(screen.queryAllByText('invited-author@example.com')).to.have.length(
      1
    )
    expect(screen.queryAllByText('invited-viewer@example.com')).to.have.length(
      1
    )

    expect(screen.queryAllByText('Invite not yet accepted.')).to.have.length(
      invites.length
    )
    expect(screen.queryAllByRole('button', { name: 'Resend' })).to.have.length(
      invites.length
    )
  })

  it('resends an invite', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    fetchMock.postOnce(
      'express:/project/:projectId/invite/:inviteId/resend',
      204
    )

    const invites: ProjectMember[] = [
      {
        _id: 'invited-author' as UserId,
        email: 'invited-author@example.com',
        privileges: 'readAndWrite',
        first_name: 'Invited',
        last_name: 'Author',
      },
    ]

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased', invites })
    )

    const closeButton = screen.getByRole('button', {
      name: 'Close',
    })

    const resendButton = screen.getByRole('button', { name: 'Resend' })
    fireEvent.click(resendButton)

    await waitFor(
      () => expect((closeButton as HTMLButtonElement).disabled).to.be.true
    )

    expect(fetchMock.callHistory.done()).to.be.true
    await waitFor(
      () => expect((closeButton as HTMLButtonElement).disabled).to.be.false
    )
  })

  it('revokes an invite', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    fetchMock.deleteOnce('express:/project/:projectId/invite/:inviteId', 204)

    const invites: ProjectMember[] = [
      {
        _id: 'invited-author' as UserId,
        email: 'invited-author@example.com',
        privileges: 'readAndWrite',
        first_name: 'Invited',
        last_name: 'Author',
      },
    ]

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased', invites })
    )

    const closeButton = screen.getByRole('button', {
      name: 'Close',
    })

    const revokeButton = screen.getByRole('button', { name: 'Revoke' })
    fireEvent.click(revokeButton)
    await waitFor(
      () => expect((closeButton as HTMLButtonElement).disabled).to.be.true
    )

    expect(fetchMock.callHistory.done()).to.be.true
    await waitFor(
      () => expect((closeButton as HTMLButtonElement).disabled).to.be.false
    )
  })

  it('changes member privileges to read + write', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    fetchMock.putOnce('express:/project/:projectId/users/:userId', 204)

    const members: ProjectMember[] = [
      {
        _id: 'member-viewer' as UserId,
        email: 'member-viewer@example.com',
        privileges: 'readOnly',
        first_name: 'Member',
        last_name: 'Viewer',
      },
    ]

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased', members })
    )

    const closeButton = screen.getByRole('button', {
      name: 'Close',
    })

    expect(
      await screen.findAllByText('member-viewer@example.com')
    ).to.have.length(1)

    await changePrivilegeLevel(screen, { current: 'Viewer', next: 'Editor' })

    await waitFor(
      () => expect((closeButton as HTMLButtonElement).disabled).to.be.true
    )

    const body = fetchMock.callHistory.calls().at(-1)?.options?.body
    expect(JSON.parse(body as string)).to.deep.equal({
      privilegeLevel: 'readAndWrite',
    })

    expect(fetchMock.callHistory.done()).to.be.true
    await waitFor(
      () => expect((closeButton as HTMLButtonElement).disabled).to.be.false
    )
  })

  it('offers to load the share link again when that failed', async function () {
    fetchMock.getOnce('express:/project/:projectId/tokens', 500)
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased' })
    )
    const [button] = await screen.findAllByRole('button', {
      name: 'Please try again',
    })
    expect(screen.queryByText('Loading…')).to.equal(null)

    fetchMock.removeRoutes()
    fetchMock.get('express:/project/:projectId/tokens', {
      readOnly: 'readonlytoken',
      readOnlyHashPrefix: 'abc123',
    })
    fireEvent.click(button)
    await screen.findByText(/\/read\/readonlytoken#abc123$/)
  })

  it('removes a member from the project', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    fetchMock.deleteOnce('express:/project/:projectId/users/:userId', 204)

    const members: ProjectMember[] = [
      {
        _id: 'member-viewer' as UserId,
        email: 'member-viewer@example.com',
        privileges: 'readOnly',
        first_name: 'Member',
        last_name: 'Viewer',
      },
    ]

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased', members })
    )

    expect(
      await screen.findAllByText('member-viewer@example.com')
    ).to.have.length(1)

    await changePrivilegeLevel(screen, {
      current: 'Viewer',
      next: 'Remove access',
    })
    const removeButton = screen.getByRole('button', {
      name: 'Confirm',
    })
    fireEvent.click(removeButton)

    const url = fetchMock.callHistory.calls().at(-1)?.url
    expect(url).to.equal(
      'https://www.test-overleaf.com/project/test-project/users/member-viewer'
    )

    expect(fetchMock.callHistory.done()).to.be.true
  })

  it('shows the saved access again when a change or a removal fails', async function () {
    const member = {
      _id: 'member-viewer' as UserId,
      email: 'member-viewer@example.com',
      privileges: 'readOnly',
      first_name: 'Member',
      last_name: 'Viewer',
    } as ProjectMember
    fetchMock.put('express:/project/:projectId/users/:userId', 500)
    fetchMock.delete('express:/project/:projectId/users/:userId', 500)

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ members: [member] })
    )
    await screen.findByText('member-viewer@example.com')

    await changePrivilegeLevel(screen, { current: 'Viewer', next: 'Editor' })
    await screen.findByText('Sorry, something went wrong')
    await screen.findByDisplayValue('Viewer')

    await changePrivilegeLevel(screen, {
      current: 'Viewer',
      next: 'Remove access',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await screen.findByDisplayValue('Viewer')
    expect(screen.queryByRole('button', { name: 'Confirm' })).to.equal(null)
  })

  it('keeps the latest saved access when an earlier change fails or resolves late', async function () {
    const member = {
      _id: 'member-viewer' as UserId,
      email: 'member-viewer@example.com',
      privileges: 'readOnly',
      first_name: 'Member',
      last_name: 'Viewer',
    } as ProjectMember
    let rejectFirst!: () => void
    let resolveSecond!: () => void
    const first = new Promise<void>((_resolve, reject) => {
      rejectFirst = () => reject(new Error('failed'))
    })
    const second = new Promise<void>(resolve => {
      resolveSecond = resolve
    })
    let callCount = 0
    fetchMock.put('express:/project/:projectId/users/:userId', () => {
      callCount += 1
      return callCount === 1 ? first.then(() => 500) : second.then(() => 204)
    })

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({
        members: [member],
        features: { collaborators: 10, trackChangesVisible: true },
      })
    )
    await screen.findByText('member-viewer@example.com')
    const viewerSelect = () =>
      screen.getByRole('combobox', {
        name: 'member-viewer@example.com: Select access level',
      }) as HTMLInputElement

    fireEvent.click(viewerSelect())
    fireEvent.click(screen.getByRole('option', { name: 'Editor' }))
    fireEvent.click(viewerSelect())
    fireEvent.click(screen.getByRole('option', { name: 'Reviewer' }))

    resolveSecond()
    await waitFor(() => {
      expect(
        (screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement)
          .disabled
      ).to.be.false
    })
    expect(viewerSelect().value).to.equal('Reviewer')

    rejectFirst()
    await screen.findByText('Sorry, something went wrong')
    expect(viewerSelect().value).to.equal('Reviewer')
  })

  it('keeps the latest saved access when an earlier change succeeds late', async function () {
    const member = {
      _id: 'member-viewer' as UserId,
      email: 'member-viewer@example.com',
      privileges: 'readOnly',
      first_name: 'Member',
      last_name: 'Viewer',
    } as ProjectMember
    let resolveFirst!: () => void
    let resolveSecond!: () => void
    let callCount = 0
    fetchMock.put('express:/project/:projectId/users/:userId', () => {
      callCount += 1
      return callCount === 1
        ? new Promise<number>(resolve => {
            resolveFirst = () => resolve(204)
          })
        : new Promise<number>(resolve => {
            resolveSecond = () => resolve(204)
          })
    })

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({
        members: [member],
        features: { collaborators: 10, trackChangesVisible: true },
      })
    )
    await screen.findByText('member-viewer@example.com')
    const viewerSelect = () =>
      screen.getByRole('combobox', {
        name: 'member-viewer@example.com: Select access level',
      }) as HTMLInputElement

    fireEvent.click(viewerSelect())
    fireEvent.click(screen.getByRole('option', { name: 'Editor' }))
    fireEvent.click(viewerSelect())
    fireEvent.click(screen.getByRole('option', { name: 'Reviewer' }))

    resolveSecond()
    await screen.findByDisplayValue('Reviewer')
    resolveFirst()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(viewerSelect().value).to.equal('Reviewer')
  })

  it('reverts to the latest saved access after an external update and removes by _id', async function () {
    const member = {
      _id: 'member-viewer' as UserId,
      email: 'member-viewer@example.com',
      privileges: 'readOnly',
      first_name: 'Member',
      last_name: 'Viewer',
    } as ProjectMember
    let resolvePut!: (status: number) => void
    let resolveDelete!: (status: number) => void
    fetchMock.put(
      'express:/project/:projectId/users/:userId',
      () => new Promise<number>(resolve => (resolvePut = resolve))
    )
    fetchMock.delete(
      'express:/project/:projectId/users/:userId',
      () => new Promise<number>(resolve => (resolveDelete = resolve))
    )

    let updateProject!: (update: Partial<ProjectMetadata>) => void
    function ProjectHandle() {
      updateProject = useProjectContext().updateProject
      return null
    }

    renderWithEditorContext(
      <>
        <ProjectHandle />
        <ShareProjectModal {...modalProps} />
      </>,
      createContextProps({
        members: [member],
        features: { collaborators: 10, trackChangesVisible: true },
      })
    )
    await screen.findByText('member-viewer@example.com')

    await changePrivilegeLevel(screen, { current: 'Viewer', next: 'Editor' })
    act(() => {
      updateProject({
        members: [{ ...member, privileges: 'review' }],
      })
    })
    await screen.findByDisplayValue('Reviewer')

    resolvePut(500)
    await screen.findByText('Sorry, something went wrong')
    expect(screen.getByDisplayValue('Reviewer')).to.exist

    await changePrivilegeLevel(screen, {
      current: 'Reviewer',
      next: 'Remove access',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    act(() => {
      updateProject({
        members: [{ ...member, privileges: 'review' }],
      })
    })
    resolveDelete(204)
    await waitFor(() => {
      expect(screen.queryByText('member-viewer@example.com')).to.equal(null)
    })
  })

  it('keeps both updates when two members are changed at the same time', async function () {
    const alice = {
      _id: 'member-alice' as UserId,
      email: 'alice@example.com',
      privileges: 'readOnly',
      first_name: 'Alice',
      last_name: 'A',
    } as ProjectMember
    const bob = {
      _id: 'member-bob' as UserId,
      email: 'bob@example.com',
      privileges: 'readOnly',
      first_name: 'Bob',
      last_name: 'B',
    } as ProjectMember
    let resolveAlice!: (status: number) => void
    let resolveBob!: (status: number) => void
    fetchMock.put(
      'express:/project/:projectId/users/member-alice',
      () => new Promise<number>(resolve => (resolveAlice = resolve))
    )
    fetchMock.put(
      'express:/project/:projectId/users/member-bob',
      () => new Promise<number>(resolve => (resolveBob = resolve))
    )

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ members: [alice, bob] })
    )
    await screen.findByText('alice@example.com')

    const aliceSelect = screen.getByRole('combobox', {
      name: 'alice@example.com: Select access level',
    }) as HTMLInputElement
    fireEvent.click(aliceSelect)
    fireEvent.click(screen.getByRole('option', { name: 'Editor' }))

    const bobSelect = screen.getByRole('combobox', {
      name: 'bob@example.com: Select access level',
    }) as HTMLInputElement
    fireEvent.click(bobSelect)
    fireEvent.click(screen.getByRole('option', { name: 'Editor' }))

    resolveBob(204)
    await waitFor(() => {
      expect(aliceSelect.value).to.equal('Editor')
      expect(bobSelect.value).to.equal('Editor')
    })
    resolveAlice(204)
    await waitFor(() => {
      expect(
        (screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement)
          .disabled
      ).to.be.false
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(aliceSelect.value).to.equal('Editor')
    expect(bobSelect.value).to.equal('Editor')
  })

  it('catches a refused link-sharing toggle without an unhandled rejection', async function () {
    const rejections: unknown[] = []
    const onRejection = (reason: unknown) => {
      rejections.push(reason)
    }
    process.on('unhandledRejection', onRejection)
    try {
      fetchMock.postOnce('express:/project/:projectId/settings/admin', 500)
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'private' })
      )
      await userEvent.click(
        await screen.findByRole('button', { name: 'Turn on link sharing' })
      )
      await screen.findByText('Sorry, something went wrong')
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(rejections).to.have.length(0)
    } finally {
      process.off('unhandledRejection', onRejection)
    }
  })

  it('changes member privileges to owner with confirmation', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    fetchMock.postOnce('express:/project/:projectId/transfer-ownership', 204)

    const members: ProjectMember[] = [
      {
        _id: 'member-viewer' as UserId,
        email: 'member-viewer@example.com',
        privileges: 'readOnly',
        first_name: 'Member',
        last_name: 'Viewer',
      },
    ]

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased', members })
    )

    await screen.findByText('member-viewer@example.com')
    expect(screen.queryAllByText('member-viewer@example.com')).to.have.length(1)

    await changePrivilegeLevel(screen, {
      current: 'Viewer',
      next: 'Make owner',
    })

    screen.getByText((_, node) => {
      return (
        node !== null &&
        node.textContent ===
          'Are you sure you want to make member-viewer@example.com the owner of Test Project?'
      )
    })

    const confirmButton: HTMLButtonElement = screen.getByRole('button', {
      name: 'Change owner',
    })
    fireEvent.click(confirmButton)
    await waitFor(() => expect(confirmButton.disabled).to.be.true)

    const body = fetchMock.callHistory.calls().at(-1)?.options?.body
    expect(JSON.parse(body as string)).to.deep.equal({
      user_id: 'member-viewer',
    })

    expect(fetchMock.callHistory.done()).to.be.true
  })

  it('sends invites to input email addresses', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased' })
    )

    const [inputElement] = await screen.findAllByLabelText('Add email address')

    // loading contacts
    await waitFor(() => {
      expect(fetchMock.callHistory.called('express:/user/contacts')).to.be.true
    })

    // displaying a list of matching contacts
    inputElement.focus()
    fireEvent.change(inputElement, { target: { value: 'ptolemy' } })

    await screen.findByText(/ptolemy@example.com/)

    // sending invitations

    fetchMock.post(
      'express:/project/:projectId/invite',
      ({ args: [, req] }) => {
        const data = JSON.parse((req as { body: string }).body)

        if (data.email === 'a@b.c') {
          return {
            status: 400,
            body: { errorReason: 'invalid_email' },
          }
        }

        return {
          status: 200,
          body: {
            invite: {
              ...data,
              _id: data.email,
            },
          },
        }
      }
    )

    fireEvent.paste(inputElement, {
      clipboardData: {
        getData: () =>
          `test@example.com; foo@example.com
          bar@example.com, a@b.c`,
      },
    })

    const user = userEvent.setup()
    await user.click(screen.getByTestId('add-collaborator-select'))
    await user.click(await screen.findByRole('option', { name: 'Viewer' }))

    const submitButton = screen.getByRole('button', { name: 'Invite' })
    await user.click(submitButton)

    let calls: CallLog[] = []
    await waitFor(
      () => {
        calls = fetchMock.callHistory.calls(
          'express:/project/:projectId/invite'
        )
        expect(calls).to.have.length(4)
      },
      { timeout: 5000 } // allow time for delay between each request
    )

    expect((calls[0].args[1] as { body: string }).body).to.equal(
      JSON.stringify({ email: 'test@example.com', privileges: 'readOnly' })
    )
    expect((calls[1].args[1] as { body: string }).body).to.equal(
      JSON.stringify({ email: 'foo@example.com', privileges: 'readOnly' })
    )
    expect((calls[2].args[1] as { body: string }).body).to.equal(
      JSON.stringify({ email: 'bar@example.com', privileges: 'readOnly' })
    )
    expect((calls[3].args[1] as { body: string }).body).to.equal(
      JSON.stringify({ email: 'a@b.c', privileges: 'readOnly' })
    )

    // error from the last invite
    screen.getByText('“a@b.c” is not a valid email address')

    // everyone who was invited is in the list, not only the last one
    screen.getByText('test@example.com')
    screen.getByText('foo@example.com')
    screen.getByText('bar@example.com')
  })

  it('asks for a full email address when the text is not one', async function () {
    fetchMock.post('express:/project/:projectId/invite', {
      invite: { _id: 'invite', email: 'friend@example.com' },
    })
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    const user = userEvent.setup()
    const [input] =
      await screen.findAllByLabelText<HTMLInputElement>('Add email address')
    const submitButton = screen.getByRole('button', { name: 'Invite' })
    await user.type(input, 'friend')
    await user.click(submitButton)

    screen.getByText('Enter a full email address')
    expect(input.value).to.equal('friend')

    // the message goes when the text is corrected
    await user.type(input, '@example.com')
    expect(screen.queryByText('Enter a full email address')).to.be.null

    // nobody is invited while other text is still in the box
    await user.type(input, ',other')
    await user.click(submitButton)
    screen.getByText('Enter a full email address')
    expect(fetchMock.callHistory.called('express:/project/:projectId/invite'))
      .to.be.false

    fireEvent.change(input, { target: { value: '' } })
    await user.click(submitButton)
    await waitFor(() => {
      expect(
        fetchMock.callHistory.calls('express:/project/:projectId/invite')
      ).to.have.length(1)
    })
  })

  it('displays a message when the collaborator limit is reached', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    fetchMock.post(
      '/event/paywall-prompt',
      {},
      { body: { 'paywall-type': 'project-sharing' } }
    )

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({
        publicAccessLevel: 'tokenBased',
        features: {
          collaborators: 0,
          compileGroup: 'standard',
          trackChangesVisible: true,
        },
      })
    )

    await screen.findByText('Add more collaborators')

    const user = userEvent.setup()
    await user.click(screen.getByTestId('add-collaborator-select'))
    const editorOption = await screen.findByRole('option', { name: 'Editor' })
    const reviewerOption = screen.getByRole('option', { name: /Reviewer/ })
    const viewerOption = screen.getByRole('option', { name: 'Viewer' })

    expect(editorOption?.classList.contains('disabled')).to.be.true
    expect(reviewerOption?.classList.contains('disabled')).to.be.true
    expect(viewerOption?.classList.contains('disabled')).to.be.false

    screen.getByText(
      /Upgrade to add more collaborators and access higher AI allowance, track changes, and full project history/
    )
  })

  it('counts reviewers towards the collaborator limit', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({
        features: {
          collaborators: 1,
          trackChangesVisible: true,
        },
        members: [
          {
            _id: 'reviewer-id' as UserId,
            email: 'reviewer@example.com',
            privileges: 'review',
            first_name: 'Reviewer',
            last_name: 'LastName',
          },
        ],
      })
    )

    await screen.findByText('Add more collaborators')

    const user = userEvent.setup()
    await user.click(screen.getByTestId('add-collaborator-select'))

    const editorOption = await screen.findByRole('option', { name: 'Editor' })
    const reviewerOption = screen.getByRole('option', { name: /Reviewer/ })
    const viewerOption = screen.getByRole('option', { name: 'Viewer' })

    expect(editorOption?.classList.contains('disabled')).to.be.true
    expect(reviewerOption?.classList.contains('disabled')).to.be.true
    expect(viewerOption?.classList.contains('disabled')).to.be.false

    screen.getByText(
      /Upgrade to add more collaborators and access higher AI allowance, track changes, and full project history/
    )
  })

  it('handles server error responses', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({
        publicAccessLevel: 'tokenBased',
      })
    )

    // loading contacts
    await waitFor(() => {
      expect(fetchMock.callHistory.called('express:/user/contacts')).to.be.true
    })

    const [inputElement] = await screen.findAllByLabelText('Add email address')

    const submitButton: HTMLButtonElement = screen.getByRole('button', {
      name: 'Invite',
    })

    const respondWithError = async function (errorReason: string) {
      fireEvent.focus(inputElement)
      fireEvent.change(inputElement, {
        target: { value: 'invited-author-1@example.com' },
      })
      fireEvent.blur(inputElement)

      fetchMock.postOnce('express:/project/:projectId/invite', {
        status: 400,
        body: { errorReason },
      })

      expect(submitButton.disabled).to.be.false
      await userEvent.click(submitButton)
      await fetchMock.callHistory.flush(true)
      expect(fetchMock.callHistory.done()).to.be.true
    }

    await respondWithError('cannot_invite_non_user')
    await screen.findByText(
      `Can’t send invite. Recipient must already have an Overleaf account`
    )

    await respondWithError('cannot_verify_user_not_robot')
    await screen.findByText(
      `Sorry, we could not verify that you are not a robot. Please check that Google reCAPTCHA is not being blocked by an ad blocker or firewall.`
    )

    await respondWithError('cannot_invite_self')
    await screen.findByText(`Can’t send invite to yourself`)

    await respondWithError('invalid_email')
    await screen.findByText(
      '“invited-author-1@example.com” is not a valid email address'
    )

    await respondWithError('too_many_requests')
    await screen.findByText(
      `Too many requests were received in a short space of time. Please wait for a few moments and try again.`
    )
  })

  it('keeps the addresses that were not invited, to correct them', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps({ publicAccessLevel: 'tokenBased' })
    )
    const [inputElement] = await screen.findAllByLabelText('Add email address')
    fireEvent.focus(inputElement)
    await userEvent.type(
      inputElement,
      'right@example.com,wrong@example.com,later@example.com,'
    )

    fetchMock.post('express:/project/:projectId/invite', ({ options }) => {
      const { email } = JSON.parse(options!.body as string)
      return email === 'right@example.com'
        ? { invite: { _id: 'i1', email, privileges: 'readAndWrite' } }
        : { status: 400, body: { errorReason: 'invalid_email' } }
    })
    await userEvent.click(screen.getByRole('button', { name: 'Invite' }))
    await screen.findByText('“wrong@example.com” is not a valid email address')

    const box = inputElement.closest('.add-collabs') as HTMLElement
    await waitFor(() => {
      expect(box.textContent).to.include('wrong@example.com')
    })
    expect(box.textContent).to.include('later@example.com')
    expect(box.textContent).not.to.include('right@example.com')
  })

  it('handles switching between access levels', async function () {
    fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})
    fetchMock.post('express:/project/:projectId/settings/admin', 204)

    let setPublicAccessLevel = function (_: PublicAccessLevel) {}

    function WrappedModal() {
      const { updateProject } = useProjectContext()
      setPublicAccessLevel = (publicAccessLevel: PublicAccessLevel) => {
        updateProject({ publicAccessLevel })
      }
      return <ShareProjectModal {...modalProps} />
    }

    renderWithEditorContext(
      <WrappedModal />,
      createContextProps({
        publicAccessLevel: 'private',
      })
    )

    await screen.findByText('Link sharing is off')

    const enableButton: HTMLButtonElement = await screen.findByRole('button', {
      name: 'Turn on link sharing',
    })
    fireEvent.click(enableButton)
    await waitFor(() => expect(enableButton.disabled).to.be.true)

    const tokenBody = fetchMock.callHistory.calls().at(-1)?.options.body
    expect(JSON.parse(tokenBody as string)).to.deep.equal({
      publicAccessLevel: 'tokenBased',
    })

    // NOTE: the project data is usually updated via the websocket connection
    // but we can't do that so we're doing it via the project context, which is
    // exposed in a hacky way here
    setPublicAccessLevel('tokenBased')

    await screen.findByText('Link sharing is on')
    const disableButton: HTMLButtonElement = await screen.findByRole('button', {
      name: 'Turn off link sharing',
    })
    fireEvent.click(disableButton)
    await waitFor(() => expect(disableButton.disabled).to.be.true)

    const privateBody = fetchMock.callHistory.calls().at(-1)?.options.body
    expect(JSON.parse(privateBody as string)).to.deep.equal({
      publicAccessLevel: 'private',
    })

    setPublicAccessLevel('private')

    await screen.findByText('Link sharing is off')
  })

  it('avoids selecting unmatched contact', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    const [inputElement] = await screen.findAllByLabelText('Add email address')

    // Wait for contacts to load
    await waitFor(() => {
      expect(fetchMock.callHistory.called('express:/user/contacts')).to.be.true
    })

    // Enter a prefix that matches a contact
    inputElement.focus()
    fireEvent.change(inputElement, { target: { value: 'ptolemy' } })

    // The matching contact should now be present and selected
    await screen.findByRole('option', {
      name: `Claudius Ptolemy <ptolemy@example.com>`,
      selected: true,
    })

    // Keep entering text so the contact no longer matches
    fireEvent.change(inputElement, {
      target: { value: 'ptolemy.new@example.com' },
    })

    // The matching contact should no longer be present
    expect(
      screen.queryByRole('option', {
        name: `Claudius Ptolemy <ptolemy@example.com>`,
      })
    ).to.be.null

    // No items should be added yet
    expect(screen.queryByRole('button', { name: 'Remove' })).to.be.null

    // Pressing Tab should add the entered item
    fireEvent.keyDown(inputElement, { key: 'Tab', code: 'Tab' })
    const collaborators = await waitFor(() => {
      return screen.getAllByRole('button', { name: /Remove/ })
    })

    expect(collaborators).to.not.be.null

    // Blurring the input should not add another contact
    fireEvent.blur(inputElement)
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Remove/ }).length).to.eql(
        collaborators.length
      )
    })
  })

  it('selects contact by typing the entire email and blurring the input', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    const [inputElement] = await screen.findAllByLabelText('Add email address')

    // Wait for contacts to load
    await waitFor(() => {
      expect(fetchMock.callHistory.called('express:/user/contacts')).to.be.true
    })

    // Enter a prefix that matches a contact
    await userEvent.type(inputElement, 'ptolemy@example.com')

    // The matching contact should now be present and selected
    await screen.findByRole('option', {
      name: `Claudius Ptolemy <ptolemy@example.com>`,
      selected: true,
    })

    // No items should be added yet
    expect(screen.queryByRole('button', { name: /Remove/ })).to.be.null

    // Click anywhere on the form to blur the input
    await userEvent.click(screen.getByRole('dialog'))

    // The contact should be added
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Remove/ })).to.have.length(
        1
      )
    })
  })

  it('selects contact by typing a partial email and selecting the suggestion', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    const [inputElement] = await screen.findAllByLabelText('Add email address')

    // Wait for contacts to load
    await waitFor(() => {
      expect(fetchMock.callHistory.called('express:/user/contacts')).to.be.true
    })

    // Enter a prefix that matches a contact
    await userEvent.type(inputElement, 'pto')

    // The matching contact should now be present and selected
    await userEvent.click(
      screen.getByRole('option', {
        name: `Claudius Ptolemy <ptolemy@example.com>`,
        selected: true,
      })
    )

    // Click anywhere on the form to blur the input
    await userEvent.click(screen.getByRole('dialog'))

    // The contact should be added
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Remove/ })).to.have.length(
        1
      )
    })
  })

  it('re-selects the same suggestion after removing it', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    const [inputElement] = await screen.findAllByLabelText('Add email address')

    await waitFor(() => {
      expect(fetchMock.callHistory.called('express:/user/contacts')).to.be.true
    })

    await userEvent.type(inputElement, 'pto')
    await userEvent.click(
      screen.getByRole('option', {
        name: `Claudius Ptolemy <ptolemy@example.com>`,
      })
    )

    const removeButton = await screen.findByRole('button', { name: /Remove/ })

    await userEvent.click(removeButton)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /remove/i })).to.be.null
    })

    await userEvent.click(inputElement)
    await userEvent.click(
      await screen.findByRole('option', {
        name: `Claudius Ptolemy <ptolemy@example.com>`,
      })
    )

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /remove/i })).to.have.length(
        1
      )
    })
  })

  describe('sharing-updates feature flag enabled', function () {
    beforeEach(function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'sharing-updates': 'enabled',
        'sharing-updates-new-link': 'enabled',
      })
    })

    afterEach(function () {
      window.metaAttributesCache.delete('ol-splitTestVariants')
    })

    it('sets "Via sharing links (legacy)" when `publicAccessLevel` is `tokenBased`', async function () {
      fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      await screen.findByText('Via sharing links (legacy)')
    })

    it('sets "Only invited people" when sharing-link returns 404', async function () {
      fetchMock.get(
        `/project/${shareModalProjectDefaults._id}/sharing-link`,
        404
      )

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'private' })
      )

      await screen.findByText('Only invited people')
    })

    it('sets "Anyone with the link" when sharing-link returns a link without `subscriptionId`', async function () {
      fetchMock.get(`/project/${shareModalProjectDefaults._id}/sharing-link`, {
        _id: 'link-id',
        token: 'abc123',
        privileges: 'readOnly',
      })

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'private' })
      )

      await screen.findByText('Anyone with the link')
    })

    it('sets "Anyone in your group with the link" when sharing-link returns a link with subscriptionId', async function () {
      fetchMock.get(`/project/${shareModalProjectDefaults._id}/sharing-link`, {
        _id: 'link-id',
        token: 'abc123',
        privileges: 'readOnly',
        subscriptionId: 'sub-123',
      })

      renderWithEditorContext(<ShareProjectModal {...modalProps} />, {
        ...createContextProps({ publicAccessLevel: 'private' }),
        user: {
          id: USER_ID,
          email: USER_EMAIL,
          activeProfessionalGroupSubscriptions: [{ _id: 'sub-123' }],
        },
      })

      await screen.findByText('Anyone in your group with the link')
    })

    describe('invited people count', function () {
      beforeEach(function () {
        fetchMock.get(
          `/project/${shareModalProjectDefaults._id}/sharing-link`,
          404
        )
      })

      it('shows "No one invited yet" when the owner is the only person', async function () {
        renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps({ publicAccessLevel: 'private' })
        )

        await screen.findByText('No one invited yet')
        expect(screen.queryByText('1 person invited')).to.be.null
      })

      it('shows the invited people count, excluding the owner, when there are collaborators', async function () {
        const members: ProjectMember[] = [
          {
            _id: 'member-author' as UserId,
            email: 'member-author@example.com',
            privileges: 'readAndWrite',
            first_name: 'Member',
            last_name: 'Author',
          },
          {
            _id: 'member-viewer' as UserId,
            email: 'member-viewer@example.com',
            privileges: 'readOnly',
            first_name: 'Member',
            last_name: 'Viewer',
          },
        ]

        renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps({ publicAccessLevel: 'private', members })
        )

        await screen.findByText('2 people invited')
        expect(screen.queryByText('No one invited yet')).to.be.null
      })

      it('shows "1 person invited" when there is a single collaborator', async function () {
        const members: ProjectMember[] = [
          {
            _id: 'member-author' as UserId,
            email: 'member-author@example.com',
            privileges: 'readAndWrite',
            first_name: 'Member',
            last_name: 'Author',
          },
        ]

        renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps({ publicAccessLevel: 'private', members })
        )

        await screen.findByText('1 person invited')
        expect(screen.queryByText('No one invited yet')).to.be.null
      })
    })

    describe('copy link button', function () {
      let clipboardWriteTextStub: sinon.SinonStub

      beforeEach(function () {
        clipboardWriteTextStub = sinon.stub().resolves()
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: clipboardWriteTextStub },
          configurable: true,
          writable: true,
        })
      })

      afterEach(function () {
        window.metaAttributesCache.delete('ol-splitTestVariants')
        delete (navigator as any).clipboard
      })

      it('shows a disabled copy sharing link button when access is "Only invited people"', async function () {
        fetchMock.get('express:/project/:projectId/sharing-link', 404)

        renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps()
        )

        const copyButton: HTMLButtonElement = await screen.findByRole(
          'button',
          {
            name: /copy sharing link/i,
          }
        )
        expect(copyButton.disabled).to.be.true
      })

      it('enables the copy sharing link button when access is "Anyone with the link" and copies the correct URL on click', async function () {
        const sharingLinkToken = 'abc123token'
        fetchMock.get('express:/project/:projectId/sharing-link', {
          _id: 'invite-id',
          token: sharingLinkToken,
          privileges: 'readAndWrite',
        })

        renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps()
        )

        const copyButton: HTMLButtonElement = await screen.findByRole(
          'button',
          {
            name: /copy sharing link/i,
          }
        )
        expect(copyButton.disabled).to.be.false

        await userEvent.click(copyButton)

        expect(clipboardWriteTextStub.calledOnce).to.be.true
        expect(clipboardWriteTextStub.firstCall.args[0]).to.equal(
          `${window.location.origin}/project/${shareModalProjectDefaults._id}/share#${sharingLinkToken}`
        )

        await screen.findByText(/link copied/i)
      })
    })
  })

  it('allows an email address to be selected, removed, then re-added', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    const [inputElement] = await screen.findAllByLabelText('Add email address')

    // Wait for contacts to load
    await waitFor(() => {
      expect(fetchMock.callHistory.called('express:/user/contacts')).to.be.true
    })

    // Enter a prefix that matches a contact
    await userEvent.type(inputElement, 'pto')

    // Select the suggested contact
    await userEvent.click(
      screen.getByRole('option', {
        name: `Claudius Ptolemy <ptolemy@example.com>`,
        selected: true,
      })
    )

    // Click anywhere on the form to blur the input
    await userEvent.click(screen.getByRole('dialog'))

    // Remove the just-added collaborator
    await userEvent.click(screen.getByRole('button', { name: /Remove/ }))

    // Remove button should now be gone
    expect(screen.queryByRole('button', { name: /Remove/ })).to.be.null

    // Add the same collaborator again
    await userEvent.type(inputElement, 'pto')

    // Click the suggested contact again
    await userEvent.click(
      screen.getByRole('option', {
        name: `Claudius Ptolemy <ptolemy@example.com>`,
        selected: true,
      })
    )

    // Click anywhere on the form to blur the input
    await userEvent.click(screen.getByRole('dialog'))

    // The contact should be added
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Remove/ })).to.have.length(
        1
      )
    })
  })

  it('does not show the "Give feedback" link', async function () {
    renderWithEditorContext(
      <ShareProjectModal {...modalProps} />,
      createContextProps()
    )

    expect(screen.queryByRole('link', { name: 'Give feedback' })).to.be.null
  })

  describe('sharing-updates enabled, new sharing links disabled', function () {
    // The new reusable-link functionality is gated behind
    // `sharing-updates-new-link`. With only `sharing-updates` on, the modal
    // shows the new UI wired to legacy token-based link sharing: two options
    // ("Only invited people" / "Via sharing links") driven by publicAccessLevel.
    beforeEach(function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'sharing-updates': 'enabled',
      })
    })

    afterEach(function () {
      window.metaAttributesCache.delete('ol-splitTestVariants')
    })

    it('shows "Via sharing links" without the legacy label when `publicAccessLevel` is `tokenBased`', async function () {
      fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      await screen.findByText('Via sharing links')
      expect(screen.queryByText('Via sharing links (legacy)')).to.be.null
    })

    it('shows "Only invited people" when `publicAccessLevel` is `private`, without calling the sharing-link endpoint', async function () {
      // Deliberately not mocking /sharing-link: it must not be requested when
      // the new-link flag is off (fetch-mock throws on unmatched routes).
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'private' })
      )

      await screen.findByText('Only invited people')
      // The copy-sharing-link button is for the new reusable links only.
      expect(screen.queryByRole('button', { name: 'Copy sharing link' })).to.be
        .null
    })

    it('offers only the two legacy access options, not "Anyone with the link"', async function () {
      fetchMock.get(`/project/${shareModalProjectDefaults._id}/tokens`, {})

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      const toggle = await screen.findByRole('button', {
        name: 'Via sharing links',
      })
      await userEvent.click(toggle)

      await screen.findByText('Only invited people')
      expect(screen.queryByText('Anyone with the link')).to.be.null
    })
  })

  describe('with "sharing-updates" feature flag', function () {
    beforeEach(function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'sharing-updates': 'enabled',
        'sharing-updates-new-link': 'enabled',
      })
    })

    afterEach(function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {})
      window.metaAttributesCache.set('ol-splitTestInfo', {})
      delete (navigator as any).clipboard
    })

    it('disables the invite button when no email is entered', async function () {
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      const inviteButton = (await screen.findByRole('button', {
        name: /invite/i,
      })) as HTMLButtonElement

      expect(inviteButton.disabled).to.be.true
    })

    it('enables the invite button once a valid email is typed', async function () {
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      const inviteButton = (await screen.findByRole('button', {
        name: /invite/i,
      })) as HTMLButtonElement

      expect(inviteButton.disabled).to.be.true

      const inputElement = await screen.findByTestId('collaborator-email-input')
      fireEvent.change(inputElement, {
        target: { value: 'new@example.com' },
      })

      await waitFor(() => expect(inviteButton.disabled).to.be.false)
    })

    it('shows a validation error and disables invite button for an invalid email format', async function () {
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      const inputElement = await screen.findByTestId('collaborator-email-input')
      fireEvent.change(inputElement, { target: { value: 'invalid@' } })
      fireEvent.blur(inputElement)

      await screen.findByText('Email addresses must be a valid format.')

      const inviteButton = screen.getByRole('button', {
        name: /invite/i,
      }) as HTMLButtonElement
      expect(inviteButton.disabled).to.be.true
    })

    it('shows a validation error and disables invite button when email already has access', async function () {
      const members: ProjectMember[] = [
        {
          _id: 'existing-member' as UserId,
          email: 'member@example.com',
          privileges: 'readAndWrite',
          first_name: 'Existing',
          last_name: 'Member',
        },
      ]

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased', members })
      )

      const inputElement = await screen.findByTestId('collaborator-email-input')
      fireEvent.change(inputElement, {
        target: { value: 'member@example.com' },
      })
      fireEvent.blur(inputElement)

      await screen.findByText('Only add people who don’t yet have access.')

      const inviteButton = screen.getByRole('button', {
        name: /invite/i,
      }) as HTMLButtonElement
      expect(inviteButton.disabled).to.be.true
    })

    it('shows "invitations sent" message after a successful invite', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        status: 200,
        body: {
          invite: {
            _id: 'new-invite',
            email: 'new@example.com',
            privileges: 'readAndWrite',
          },
        },
      })

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      const inputElement = await screen.findByTestId('collaborator-email-input')
      fireEvent.change(inputElement, { target: { value: 'new@example.com' } })
      fireEvent.blur(inputElement)

      const inviteButton = (await screen.findByRole('button', {
        name: /invite/i,
      })) as HTMLButtonElement
      await waitFor(() => expect(inviteButton.disabled).to.be.false)
      await userEvent.click(inviteButton)

      await screen.findByText('Invitation(s) sent.')
    })

    it('shows a generic error and no success message when an invite fails (e.g. collaborator limit reached)', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        status: 200,
        body: {
          invite: null,
        },
      })

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({ publicAccessLevel: 'tokenBased' })
      )

      const inputElement = await screen.findByTestId('collaborator-email-input')
      fireEvent.change(inputElement, { target: { value: 'new@example.com' } })
      fireEvent.blur(inputElement)

      const inviteButton = (await screen.findByRole('button', {
        name: /invite/i,
      })) as HTMLButtonElement
      await waitFor(() => expect(inviteButton.disabled).to.be.false)
      await userEvent.click(inviteButton)

      await screen.findByText('Sorry, something went wrong')
      expect(screen.queryByText('Invitation(s) sent.')).to.be.null
    })

    it('clears "successActionMessage" when invitations are sent', async function () {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: sinon.stub().resolves() },
        configurable: true,
        writable: true,
      })

      const sharingLinkToken = 'abc123token'
      fetchMock.get('express:/project/:projectId/sharing-link', {
        _id: 'invite-id',
        token: sharingLinkToken,
        privileges: 'readAndWrite',
      })
      fetchMock.post('express:/project/:projectId/invite', {
        status: 200,
        body: {
          invite: {
            _id: 'new-invite',
            email: 'new@example.com',
            privileges: 'readAndWrite',
          },
        },
      })

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps()
      )

      const copyButton: HTMLButtonElement = await screen.findByRole('button', {
        name: /copy sharing link/i,
      })
      expect(copyButton.disabled).to.be.false

      await userEvent.click(copyButton)
      await screen.findByText(/link copied/i)

      const inputElement = screen.getByTestId('collaborator-email-input')
      fireEvent.change(inputElement, { target: { value: 'new@example.com' } })
      fireEvent.blur(inputElement)

      const inviteButton = (await screen.findByRole('button', {
        name: /invite/i,
      })) as HTMLButtonElement
      await waitFor(() => expect(inviteButton.disabled).to.be.false)
      await userEvent.click(inviteButton)

      await screen.findByText('Invitation(s) sent.')
      expect(screen.queryByText(/link copied/i)).to.be.null
    })

    it('clears "invitations sent" message when input is changed', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        status: 200,
        body: {
          invite: {
            _id: 'new-invite',
            email: 'new@example.com',
            privileges: 'readAndWrite',
          },
        },
      })

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps()
      )

      const inputElement = await screen.findByTestId('collaborator-email-input')
      fireEvent.change(inputElement, { target: { value: 'new@example.com' } })
      fireEvent.blur(inputElement)

      const inviteButton = (await screen.findByRole('button', {
        name: /invite/i,
      })) as HTMLButtonElement
      await waitFor(() => expect(inviteButton.disabled).to.be.false)
      await userEvent.click(inviteButton)

      await screen.findByText('Invitation(s) sent.')

      fireEvent.change(inputElement, { target: { value: 'a' } })

      await waitFor(
        () => expect(screen.queryByText('Invitation(s) sent.')).to.be.null
      )
    })

    it('clears "invitations sent" message when a selected item is removed', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        status: 200,
        body: {
          invite: {
            _id: 'new-invite',
            email: 'new@example.com',
            privileges: 'readAndWrite',
          },
        },
      })

      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps()
      )

      const inputElement = await screen.findByTestId('collaborator-email-input')
      fireEvent.change(inputElement, { target: { value: 'new@example.com' } })
      fireEvent.blur(inputElement)

      const inviteButton = (await screen.findByRole('button', {
        name: /invite/i,
      })) as HTMLButtonElement
      await waitFor(() => expect(inviteButton.disabled).to.be.false)
      await userEvent.click(inviteButton)

      await screen.findByText('Invitation(s) sent.')

      fireEvent.change(inputElement, {
        target: { value: 'another@example.com' },
      })
      fireEvent.blur(inputElement)

      const removeButton = await screen.findByRole('button', {
        name: /remove/i,
      })
      await userEvent.click(removeButton)

      await waitFor(
        () => expect(screen.queryByText('Invitation(s) sent.')).to.be.null
      )
    })
  })

  describe('inviteEmailDomains', function () {
    const domains = ['example.edu', 'students.example.edu']
    let savedSettings: Record<string, unknown> | undefined

    const optionText = (option: HTMLElement) =>
      option.textContent?.replace(/^person/, '')

    beforeEach(function () {
      savedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...savedSettings,
        inviteEmailDomains: domains,
      })
    })

    afterEach(function () {
      if (savedSettings) {
        window.metaAttributesCache.set('ol-ExposedSettings', savedSettings)
      }
    })

    function setDomains(next: string[] | undefined) {
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...savedSettings,
        inviteEmailDomains: next,
      })
    }

    async function openAndLoadContacts(
      projectOverrides?: Partial<ProjectMetadata>
    ) {
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps(projectOverrides)
      )
      await waitFor(() => {
        expect(fetchMock.callHistory.called('express:/user/contacts')).to.be
          .true
      })
      const [input] =
        await screen.findAllByLabelText<HTMLInputElement>('Add email address')
      return input
    }

    it('keeps pasted unfinished and wrong addresses instead of dropping or completing them', async function () {
      const input = await openAndLoadContacts()
      fireEvent.paste(input, {
        clipboardData: {
          getData: () =>
            'asha@, asha@ex, Asha Rao <asha@example.org> ravi@example.org',
        },
      })

      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(4)
      })
      screen.getByText('asha@')
      screen.getByText('asha@ex')
      screen.getByText('asha@example.org')
      screen.getByText('ravi@example.org')
      expect(screen.queryByText('asha@example.edu')).to.be.null
    })

    it('mentions roll numbers in the help text only when domains are configured', async function () {
      const { unmount } = renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps()
      )
      await screen.findByText(/a roll number or username is enough/)
      unmount()

      setDomains(undefined)
      {
        const view = renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps()
        )
        await screen.findByText(
          'Separate multiple email addresses using the comma (,) character.'
        )
        expect(screen.queryByText(/roll number/i)).to.be.null
        view.unmount()
      }
    })

    it('completes nothing when no domains, a wildcard alone, or a wildcard beside exact domains is set', async function () {
      for (const next of [
        [],
        ['*.example.edu'],
        ['example.edu', '*.example.edu'],
      ]) {
        setDomains(next)
        const view = renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps()
        )
        await waitFor(() => {
          expect(fetchMock.callHistory.called('express:/user/contacts')).to.be
            .true
        })
        const [input] =
          await screen.findAllByLabelText<HTMLInputElement>('Add email address')
        const user = userEvent.setup()

        await user.type(input, 'b23999')
        expect(screen.queryByText(/roll number/i)).to.be.null
        expect(screen.queryAllByRole('option')).to.have.length(0)
        await user.click(screen.getByRole('button', { name: 'Invite' }))
        screen.getByText('Enter a full email address')
        expect(
          fetchMock.callHistory.called('express:/project/:projectId/invite')
        ).to.be.false

        fireEvent.change(input, { target: { value: 'ptolemy' } })
        await user.click(screen.getByRole('button', { name: 'Invite' }))
        screen.getByText('Enter a full email address')
        expect(
          fetchMock.callHistory.called('express:/project/:projectId/invite')
        ).to.be.false
        view.unmount()
        fetchMock.clearHistory()
      }
    })

    it('does not guess a fallback domain when a digit has no students domain', async function () {
      setDomains(['example.edu'])
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'b23999')
      const options = await screen.findAllByRole('option')
      expect(options.map(optionText)).to.deep.equal(['b23999@example.edu'])

      await user.click(screen.getByRole('button', { name: 'Invite' }))
      screen.getByText('Enter a full email address')
      expect(input.value).to.equal('b23999')
      expect(fetchMock.callHistory.called('express:/project/:projectId/invite'))
        .to.be.false
    })

    it('offers domain completions after matching contacts and excludes existing members, contacts, and selected items', async function () {
      const input = await openAndLoadContacts({
        members: [
          {
            _id: 'member-1' as UserId,
            email: 'b23999@example.edu',
            privileges: 'readOnly',
            first_name: 'Existing',
            last_name: 'Member',
          },
        ],
      })
      const user = userEvent.setup()

      // no '@': contact first, then domains best guess first
      await user.type(input, 'ptolemy')
      const options = await screen.findAllByRole('option')
      expect(options.map(optionText)).to.deep.equal([
        'Claudius Ptolemy <ptolemy@example.com>',
        'ptolemy@example.edu',
        'ptolemy@students.example.edu',
      ])

      // member email is excluded from suggestions
      fireEvent.change(input, { target: { value: 'b23999' } })
      const rollOptions = await screen.findAllByRole('option')
      expect(rollOptions.map(optionText)).to.deep.equal([
        'b23999@students.example.edu',
      ])

      // prefix after '@' filters domains
      fireEvent.change(input, { target: { value: 'b24001@stu' } })
      const prefixOptions = await screen.findAllByRole('option')
      expect(prefixOptions.map(optionText)).to.deep.equal([
        'b24001@students.example.edu',
      ])

      // already-selected email is excluded
      await user.click(prefixOptions[0])
      await user.type(input, 'b24001')
      const remainingOptions = await screen.findAllByRole('option')
      expect(remainingOptions.map(optionText)).to.deep.equal([
        'b24001@example.edu',
      ])
    })

    it('sends one invite to the visible best guess when clicking Invite by mouse', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'b23999@students.example.edu' },
      })
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'b23999')
      await screen.findByRole('option', {
        name: /b23999@students\.example\.edu/,
      })
      await user.click(screen.getByRole('button', { name: 'Invite' }))

      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(1)
      })
      const body = inviteBody()
      expect(body.email).to.equal('b23999@students.example.edu')
    })

    it('does not guess after Escape or toggling the list closed, for either bare text or an unfinished domain', async function () {
      const input = await openAndLoadContacts()
      const user = userEvent.setup()
      const inviteButton = screen.getByRole('button', { name: 'Invite' })

      // bare text + Escape -> Invite
      await user.type(input, 'b23999')
      await screen.findByRole('option', {
        name: /b23999@students\.example\.edu/,
      })
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByRole('option')).to.be.null
      })
      await user.click(inviteButton)
      screen.getByText('Enter a full email address')
      expect(input.value).to.equal('b23999')
      expect(fetchMock.callHistory.called('express:/project/:projectId/invite'))
        .to.be.false

      // unfinished domain + Escape -> Invite
      fireEvent.change(input, { target: { value: 'b23999@stu' } })
      await screen.findByRole('option', {
        name: /b23999@students\.example\.edu/,
      })
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByRole('option')).to.be.null
      })
      await user.click(inviteButton)
      screen.getByText('Enter a full email address')
      expect(input.value).to.equal('b23999@stu')
      expect(fetchMock.callHistory.called('express:/project/:projectId/invite'))
        .to.be.false

      // toggle closed by clicking input -> Invite
      await user.click(input)
      await screen.findByRole('option', {
        name: /b23999@students\.example\.edu/,
      })
      await user.click(input)
      await waitFor(() => {
        expect(screen.queryByRole('option')).to.be.null
      })
      await user.click(inviteButton)
      screen.getByText('Enter a full email address')
      expect(fetchMock.callHistory.called('express:/project/:projectId/invite'))
        .to.be.false
    })

    it('takes the best guess on touch tap outside when the list was open, and not after Escape', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'b23999@students.example.edu' },
      })
      const input = await openAndLoadContacts()
      const inviteButton = screen.getByRole('button', { name: 'Invite' })

      const tapButton = (button: HTMLElement) => {
        fireEvent.pointerDown(button)
        fireEvent.touchStart(button)
        fireEvent.pointerUp(button)
        fireEvent.touchEnd(button)
        fireEvent.mouseDown(button)
        act(() => button.focus())
        fireEvent.mouseUp(button)
        fireEvent.click(button)
      }

      // closed with Escape first: touch tap must NOT guess
      await userEvent.type(input, 'b23999')
      await screen.findByRole('option', {
        name: /b23999@students\.example\.edu/,
      })
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByRole('option')).to.be.null
      })
      tapButton(inviteButton)
      screen.getByText('Enter a full email address')
      expect(fetchMock.callHistory.called('express:/project/:projectId/invite'))
        .to.be.false

      // typing reopens list: touch tap closes on touchend then blurs and MUST take the visible guess
      fireEvent.change(input, { target: { value: 'b24000' } })
      await screen.findByRole('option', {
        name: /b24000@students\.example\.edu/,
      })
      tapButton(inviteButton)
      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(1)
      })
      const body = inviteBody()
      expect(body.email).to.equal('b24000@students.example.edu')
    })

    it('prefers an exact local-part contact match and leaves partial contact matches', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'ptolemy@example.com' },
      })
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      // partial contact match: do not guess, show error on Invite
      await user.type(input, 'pto')
      await user.click(screen.getByRole('button', { name: 'Invite' }))
      screen.getByText('Enter a full email address')
      expect(input.value).to.equal('pto')
      expect(
        screen.queryAllByRole('button', { name: /Remove/ })
      ).to.have.length(0)

      // exact local-part contact match: contact wins, exactly one tag
      await user.type(input, 'lemy')
      await user.click(screen.getByRole('button', { name: 'Invite' }))
      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(1)
      })
      const body = inviteBody()
      expect(body.email).to.equal('ptolemy@example.com')
    })

    it('completes an unfinished domain with a single match on Invite while the list is open', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'b23999@students.example.edu' },
      })
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'b23999@stu')
      await screen.findByRole('option', {
        name: /b23999@students\.example\.edu/,
      })
      await user.click(screen.getByRole('button', { name: 'Invite' }))

      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(1)
      })
      const body = inviteBody()
      expect(body.email).to.equal('b23999@students.example.edu')
    })

    it('takes the arrow-highlighted option on Tab and on Invite with mouse, ignoring mouse hover on the way', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'b23999@example.edu' },
      })
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      // ArrowDown to second option + Tab takes the highlighted option, not the guess
      await user.type(input, 'b23999')
      await screen.findByRole('option', { name: /b23999@example\.edu/ })
      await user.keyboard('{ArrowDown}')
      await user.tab()
      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(1)
      })
      expect(screen.getByText('b23999@example.edu')).to.exist
      expect(screen.queryByText('b23999@students.example.edu')).to.be.null

      // ArrowDown + hover across option 0 + Invite takes the arrow choice
      await user.click(input)
      await user.type(input, 'b24001')
      const [firstOption] = await screen.findAllByRole('option')
      await user.keyboard('{ArrowDown}')
      fireEvent.mouseMove(firstOption)
      await user.click(screen.getByRole('button', { name: 'Invite' }))
      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(2)
      })
      const calls = fetchMock.callHistory.calls(
        'express:/project/:projectId/invite'
      )
      expect(inviteBody(0).email).to.equal('b23999@example.edu')
      expect(inviteBody(1).email).to.equal('b24001@example.edu')
    })

    it('ignores mouse hover without arrow keys when clicking Invite', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'b23999@students.example.edu' },
      })
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'b23999')
      const secondOption = await screen.findByRole('option', {
        name: /b23999@example\.edu/,
      })
      fireEvent.mouseMove(secondOption)
      await user.click(screen.getByRole('button', { name: 'Invite' }))

      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(1)
      })
      const body = inviteBody()
      expect(body.email).to.equal('b23999@students.example.edu')
    })

    it('adds exactly one tag on Tab with the list open for exact contacts', async function () {
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'ptolemy')
      await screen.findByRole('option', {
        name: /Claudius Ptolemy <ptolemy@example\.com>/,
      })
      await user.tab()
      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(1)
      })
      expect(screen.getByText('Claudius Ptolemy <ptolemy@example.com>')).to
        .exist
      expect(screen.queryByText('ptolemy@example.edu')).to.be.null
      expect(screen.queryByText('ptolemy@students.example.edu')).to.be.null
    })

    it('adds exactly one tag on Tab with the list closed', async function () {
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'b23999')
      await screen.findByRole('option', {
        name: /b23999@students\.example\.edu/,
      })
      // close dropdown without clearing text
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByRole('option')).to.be.null
      })
      fireEvent.keyDown(input, { key: 'Tab', code: 'Tab' })
      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(1)
      })
      expect(screen.getByText('b23999@students.example.edu')).to.exist
    })

    it('adds the highlighted domain option on ArrowDown and Enter', async function () {
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'b23999')
      await screen.findByRole('option', { name: /b23999@example\.edu/ })
      await user.keyboard('{ArrowDown}{Enter}')

      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(1)
      })
      expect(screen.getByText('b23999@example.edu')).to.exist
      expect(screen.queryByText('b23999@students.example.edu')).to.be.null
    })

    it('adds one tag on comma, space, and clicking elsewhere', async function () {
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.type(input, 'b23999,')
      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(1)
      })
      expect(screen.getByText('b23999@students.example.edu')).to.exist

      await user.type(input, 'othername ')
      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(2)
      })
      expect(screen.getByText('othername@example.edu')).to.exist

      await user.type(input, 'facultyname')
      await screen.findByRole('option', { name: /facultyname@example\.edu/ })
      await user.click(screen.getByRole('dialog'))
      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(3)
      })
      expect(screen.getByText('facultyname@example.edu')).to.exist
    })

    it('adds nobody when the window loses the focus or the empty box is pressed', async function () {
      const input = await openAndLoadContacts()
      const user = userEvent.setup()

      await user.click(input)
      await screen.findAllByRole('option')

      // the window has lost the focus: the box is still the active element
      fireEvent.blur(input)
      expect(screen.queryByRole('button', { name: /Remove/ })).to.be.null

      await user.click(input.parentElement!)
      expect(screen.queryByRole('button', { name: /Remove/ })).to.be.null

      await user.type(input, 'b23999')
      fireEvent.blur(input)
      expect(input.value).to.equal('b23999')
      expect(screen.queryByRole('button', { name: /Remove/ })).to.be.null
    })

    it('does not throw on blur when options shrink below the highlighted index', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'b23999@students.example.edu' },
      })
      let updateProject!: ReturnType<typeof useProjectContext>['updateProject']
      function CaptureUpdate() {
        updateProject = useProjectContext().updateProject
        return null
      }
      const contextProps = createContextProps()
      const BaseProvider = contextProps.providers.ProjectProvider
      renderWithEditorContext(
        <>
          <CaptureUpdate />
          <ShareProjectModal {...modalProps} />
        </>,
        {
          providers: {
            ProjectProvider: ({ children }) => (
              <BaseProvider>{children}</BaseProvider>
            ),
          },
        }
      )
      await waitFor(() => {
        expect(fetchMock.callHistory.called('express:/user/contacts')).to.be
          .true
      })
      const [input] =
        await screen.findAllByLabelText<HTMLInputElement>('Add email address')
      const user = userEvent.setup()

      await user.type(input, 'b23999')
      await screen.findByRole('option', { name: /b23999@example\.edu/ })
      await user.keyboard('{ArrowDown}')

      // Shrink filteredOptions to 1 item while highlightedIndex is still 1
      act(() => {
        updateProject({
          members: [
            {
              _id: 'member-1' as UserId,
              email: 'b23999@example.edu',
              privileges: 'readOnly',
              first_name: 'New',
              last_name: 'Member',
            },
          ],
        })
      })
      await waitFor(() => {
        expect(screen.queryAllByRole('option')).to.have.length(1)
      })

      const errors: unknown[] = []
      const onError = (event: ErrorEvent) => {
        errors.push(event.error ?? event.message)
      }
      window.addEventListener('error', onError)
      try {
        await user.click(screen.getByRole('button', { name: 'Invite' }))
      } finally {
        window.removeEventListener('error', onError)
      }
      expect(errors).to.eql([])
      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(1)
      })
      const body = inviteBody()
      expect(body.email).to.equal('b23999@students.example.edu')
    })

    it('keeps Invite disabled in sharing-updates until an address is chosen', async function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'sharing-updates': 'enabled',
      })
      try {
        renderWithEditorContext(
          <ShareProjectModal {...modalProps} />,
          createContextProps()
        )
        const [input] = await screen.findAllByLabelText<HTMLInputElement>(
          'Enter emails separated by commas'
        )
        await userEvent.type(input, 'b23999')
        const inviteButton = screen.getByRole<HTMLButtonElement>('button', {
          name: 'Invite',
        })
        expect(inviteButton.disabled).to.be.true
      } finally {
        window.metaAttributesCache.delete('ol-splitTestVariants')
      }
    })
  })

  describe('accessibility and keyboard', function () {
    // jsdom lays nothing out, so the focus trap takes every element for hidden
    const originalGetClientRects = HTMLElement.prototype.getClientRects

    beforeEach(function () {
      HTMLElement.prototype.getClientRects = () =>
        [{ width: 100, height: 20 }] as unknown as DOMRectList
    })

    afterEach(function () {
      HTMLElement.prototype.getClientRects = originalGetClientRects
    })

    it('names the dialog from its title and focuses the email box on first and later openings', async function () {
      const { rerender } = renderWithEditorContext(
        <ShareProjectModal {...modalProps} show />,
        createContextProps()
      )

      screen.getByRole('dialog', { name: 'Share Project' })
      const [input] = await screen.findAllByLabelText('Add email address')
      await waitFor(() => {
        expect(document.activeElement).to.equal(input)
      })

      // close and reopen: this time the content is there from the start
      rerender(<ShareProjectModal {...modalProps} show={false} />)
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).to.be.null
      })
      rerender(<ShareProjectModal {...modalProps} show />)
      const [reopenedInput] =
        await screen.findAllByLabelText('Add email address')
      await waitFor(() => {
        expect(document.activeElement).to.equal(reopenedInput)
      })
    })

    it('keeps default focus when Share has no email box', async function () {
      renderWithEditorContext(<ShareProjectModal {...modalProps} show />, {
        ...createContextProps({ publicAccessLevel: 'private' }),
        user: {
          id: 'non-project-owner' as UserId,
          email: 'non-project-owner@example.com',
        },
      })

      await screen.findByText(
        'To add more collaborators or turn on link sharing, please ask the project owner'
      )
      const closeButton = screen.getByRole('button', { name: 'Close dialog' })
      await waitFor(() => {
        expect(document.activeElement).to.equal(closeButton)
      })
    })

    it('does not steal focus from the footer Close button when the email box mounts later', async function () {
      let updateProject!: ReturnType<typeof useProjectContext>['updateProject']
      function CaptureUpdate() {
        updateProject = useProjectContext().updateProject
        return null
      }
      const contextProps = createContextProps({
        publicAccessLevel: 'private',
        owner: {
          ...shareModalProjectDefaults.owner!,
          _id: 'other-owner' as UserId,
        },
      })
      const BaseProvider = contextProps.providers.ProjectProvider
      renderWithEditorContext(
        <>
          <CaptureUpdate />
          <ShareProjectModal {...modalProps} show />
        </>,
        {
          providers: {
            ProjectProvider: ({ children }) => (
              <BaseProvider>{children}</BaseProvider>
            ),
          },
        }
      )

      await screen.findByText(
        'To add more collaborators or turn on link sharing, please ask the project owner'
      )
      const footerCloseButton = screen.getByRole('button', { name: 'Close' })
      footerCloseButton.focus()
      expect(document.activeElement).to.equal(footerCloseButton)

      // Mount SelectCollaborators while focus is on the footer Close button
      act(() => {
        updateProject({ owner: shareModalProjectDefaults.owner })
      })
      await screen.findAllByLabelText('Add email address')
      expect(document.activeElement).to.equal(footerCloseButton)
    })

    it('closes on one Escape when no list is open, and closes only the list first when open', async function () {
      const handleHide = sinon.stub()
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} handleHide={handleHide} />,
        createContextProps()
      )

      await waitFor(() => {
        expect(fetchMock.callHistory.called('express:/user/contacts')).to.be
          .true
      })
      const [input] = await screen.findAllByLabelText('Add email address')
      input.focus()

      // list closed, empty box: one Escape closes the dialog
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
      expect(handleHide.callCount).to.equal(1)

      // list open: first Escape closes only the list, second closes the dialog
      fireEvent.change(input, { target: { value: 'ptolemy' } })
      await screen.findByRole('option', {
        name: /ptolemy@example.com/,
      })
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
      expect(handleHide.callCount).to.equal(1)
      await waitFor(() => {
        expect(screen.queryByRole('option')).to.be.null
      })

      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
      expect(handleHide.callCount).to.equal(2)
    })

    it('invites a new address and closes with the keyboard alone', async function () {
      const handleHide = sinon.stub()
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'new@example.com' },
      })
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} handleHide={handleHide} />,
        createContextProps()
      )
      const user = userEvent.setup()
      const [input] = await screen.findAllByLabelText('Add email address')
      input.focus()

      // Enter takes an address that is not among the contacts
      await user.keyboard('new@example.com{Enter}')
      await screen.findByRole('button', { name: /Remove/ })
      expect(input).to.have.property('value', '')
      expect(
        fetchMock.callHistory.calls('express:/project/:projectId/invite')
      ).to.have.length(0)

      screen.getByRole('button', { name: 'Invite' }).focus()
      await user.keyboard('{Enter}')
      await waitFor(() => {
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/invite')
        ).to.have.length(1)
      })

      const close = screen.getByRole('button', { name: 'Close' })
      await waitFor(() => {
        expect(close).to.have.property('disabled', false)
      })
      close.focus()
      await user.keyboard(' ')
      expect(handleHide.callCount).to.equal(1)
    })

    it('invites a person once who was entered twice', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: { _id: 'invite', email: 'new@example.com' },
      })
      fetchMock.post('express:/project/:projectId/invite/:inviteId/resend', 201)
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps()
      )
      const user = userEvent.setup()
      const [input] = await screen.findAllByLabelText('Add email address')
      input.focus()
      await user.keyboard('new@example.com,New@Example.com,')
      await user.click(screen.getByRole('button', { name: 'Invite' }))

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Close' })).to.have.property(
          'disabled',
          false
        )
      })
      expect(
        fetchMock.callHistory.calls('express:/project/:projectId/invite')
      ).to.have.length(1)
      expect(
        fetchMock.callHistory.calls(
          'express:/project/:projectId/invite/:inviteId/resend'
        )
      ).to.have.length(0)
    })

    it('sends a new invite when inviting a pending email with a different role', async function () {
      fetchMock.post('express:/project/:projectId/invite', {
        invite: {
          _id: 'invite-new',
          email: 'pending@example.com',
          privileges: 'readAndWrite',
        },
      })
      fetchMock.post('express:/project/:projectId/invite/:inviteId/resend', 201)
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({
          invites: [
            {
              _id: 'invite-old' as UserId,
              email: 'pending@example.com',
              first_name: '',
              last_name: '',
              privileges: 'readOnly',
            },
          ],
        })
      )
      const user = userEvent.setup()
      const [input] = await screen.findAllByLabelText('Add email address')
      input.focus()
      await user.keyboard('Pending@Example.com,')
      await user.click(screen.getByRole('button', { name: 'Invite' }))

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Close' })).to.have.property(
          'disabled',
          false
        )
      })
      expect(
        fetchMock.callHistory.calls(
          'express:/project/:projectId/invite/:inviteId/resend'
        )
      ).to.have.length(0)
      expect(inviteBody()).to.deep.equal({
        email: 'Pending@Example.com',
        privileges: 'readAndWrite',
      })
      expect(screen.getAllByText('pending@example.com')).to.have.length(1)
    })

    it('counts one click of the mouse once', async function () {
      const handleHide = sinon.stub()
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} handleHide={handleHide} />,
        createContextProps()
      )
      const user = userEvent.setup()
      const close = await screen.findByRole('button', { name: 'Close' })

      await user.click(close)
      expect(handleHide.callCount).to.equal(1)

      // and the keyboard still works right after it
      close.focus()
      await user.keyboard('{Enter}')
      expect(handleHide.callCount).to.equal(2)
    })

    it('names the drop-downs for access', async function () {
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps({
          members: [
            {
              _id: 'member-viewer',
              type: 'user',
              privileges: 'readOnly',
              email: 'member-viewer@example.com',
              first_name: 'Viewer',
              last_name: 'Member',
            } as unknown as ProjectMetadata['members'][number],
          ],
        })
      )

      await screen.findByRole('combobox', { name: 'Select access level' })
      await screen.findByRole('combobox', {
        name: 'member-viewer@example.com: Select access level',
      })
    })

    it('ignores a right-click on Close', async function () {
      const handleHide = sinon.stub()
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} handleHide={handleHide} />,
        createContextProps()
      )
      const close = await screen.findByRole('button', { name: 'Close' })

      fireEvent.mouseDown(close, { button: 2, clientX: 0, clientY: 0 })
      fireEvent.mouseUp(document, { button: 2, clientX: 0, clientY: 0 })
      expect(handleHide.callCount).to.equal(0)

      await userEvent.click(close)
      expect(handleHide.callCount).to.equal(1)
    })

    it('pastes 200 addresses without dropping any', async function () {
      renderWithEditorContext(
        <ShareProjectModal {...modalProps} />,
        createContextProps()
      )
      const [input] = await screen.findAllByLabelText('Add email address')
      const list = Array.from(
        { length: 200 },
        (_, i) => `Student ${i} <b23${String(i).padStart(3, '0')}@example.com>`
      ).join(';\n')

      fireEvent.paste(input, {
        clipboardData: {
          getData: () => list,
        },
      })

      await waitFor(() => {
        expect(
          screen.getAllByRole('button', { name: /Remove/ })
        ).to.have.length(200)
      })
    })
  })
})
