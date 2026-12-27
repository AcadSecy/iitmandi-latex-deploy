import { act, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import { IdeReactProvider } from '@/features/ide-react/context/ide-react-context'
import { ConnectionContext } from '@/features/ide-react/context/connection-context'
import { SocketIOMock } from '@/ide/connection/SocketIoShim'
import {
  ProjectProvider,
  useProjectContext,
} from '@/shared/context/project-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'

describe('IdeReactProvider', function () {
  it('changes the main document in a browser that already joined the project', function () {
    const socket = new SocketIOMock()
    function MainDocument() {
      const { project } = useProjectContext()
      return <span>{project?.rootDocId || 'No main document'}</span>
    }

    render(
      <ConnectionContext.Provider value={{ socket } as any}>
        <SplitTestProvider>
          <UserSettingsProvider>
            <ProjectProvider>
              <IdeReactProvider>
                <MainDocument />
              </IdeReactProvider>
            </ProjectProvider>
          </UserSettingsProvider>
        </SplitTestProvider>
      </ConnectionContext.Provider>
    )
    act(() => {
      socket.emitToClient('joinProjectResponse', {
        project: { _id: 'project-1', rootDoc_id: 'old-doc' },
        permissionsLevel: 'readAndWrite',
      })
    })
    expect(screen.getByText('old-doc')).to.exist

    act(() => socket.emitToClient('rootDocUpdated', 'restored-doc'))
    expect(screen.getByText('restored-doc')).to.exist

    act(() => socket.emitToClient('removeEntity', 'restored-doc'))
    expect(screen.getByText('No main document')).to.exist
  })
})
