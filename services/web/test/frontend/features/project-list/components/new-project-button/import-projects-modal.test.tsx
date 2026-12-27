import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import { Blob } from 'node:buffer'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import ImportFromOverleafModal from '../../../../../../frontend/js/features/project-list/components/new-project-button/import-from-overleaf-modal'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import { location } from '@/shared/components/location'
import getMeta from '@/utils/meta'
import { Project } from '../../../../../../types/project/dashboard/api'
import { buildZip, projectZip, zipFile } from '../../helpers/multi-project-zip'

const UPLOAD_URL = '/project/new/upload'
const COMPILE_URL = 'express:/project/:id/compile'
const PROJECTS_URL = '/api/project'
const MB = 1024 * 1024

type FakeRequest = {
  url: string
  requestBody?: unknown
  respond(status: number, headers: Record<string, string>, body: string): void
}

type FakeXhr = {
  onCreate: (request: FakeRequest) => void
  restore(): void
}

describe('importing a .zip file of several projects', function () {
  let maxUploadSize: number
  let reload: sinon.SinonStub
  let existingProjects: Partial<Project>[]

  beforeEach(function () {
    existingProjects = []
    maxUploadSize = getMeta('ol-ExposedSettings').maxUploadSize
    getMeta('ol-ExposedSettings').maxUploadSize = MB
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-token')
    reload = sinon.stub(location, 'reload')
    fetchMock.post(
      COMPILE_URL,
      { status: 'success', outputFiles: [] },
      { name: 'compile' }
    )
    fetchMock.post(
      PROJECTS_URL,
      () => ({
        totalSize: existingProjects.length,
        projects: existingProjects,
      }),
      { name: 'projects' }
    )
  })

  afterEach(function () {
    getMeta('ol-ExposedSettings').maxUploadSize = maxUploadSize
    window.metaAttributesCache.delete('ol-csrfToken')
    reload.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  async function chooseFile(file: File) {
    // As on the page, hiding the dialog removes it
    const onHide = sinon.stub().callsFake(() => unmount())
    const openProject = sinon.stub()
    const { unmount } = render(
      <SplitTestProvider>
        <UserSettingsProvider>
          <ImportFromOverleafModal onHide={onHide} openProject={openProject} />
        </UserSettingsProvider>
      </SplitTestProvider>
    )
    const input = await waitFor(() => {
      const element = document.querySelector('input[type="file"]')
      expect(element).not.to.equal(null)
      return element!
    })
    fireEvent.change(input, { target: { files: [file] } })
    return { onHide, openProject }
  }

  // Answers the uploads in order, and records the names they were sent with
  function answerUploads(
    ...answers: { status: number; body: object | string }[]
  ) {
    const names: string[] = []
    fetchMock.post(UPLOAD_URL, ({ options }: any) => {
      const name = options.body.get('name')
      names.push(Buffer.from(name, 'base64').toString())
      return answers[names.length - 1]
    })
    return names
  }

  const created = (id: string) => ({
    status: 200,
    body: { success: true, project_id: id },
  })

  it('creates one project per zip and links to each', async function () {
    const names = answerUploads(created('id-1'), created('id-2'))
    const { onHide, openProject } = await chooseFile(
      zipFile(
        await buildZip([
          { name: 'Thesis.zip', content: await projectZip('one') },
          { name: 'Thesis.zip', content: await projectZip('two') },
        ])
      )
    )

    await screen.findByText('Created 2 of 2 projects.')
    expect(names).to.deep.equal(['Thesis.zip', 'Thesis.zip'])
    const links = screen.getAllByRole('link', { name: /Thesis/ })
    expect(links.map(link => link.getAttribute('href'))).to.deep.equal([
      '/project/id-1',
      '/project/id-2',
    ])
    const { options } = fetchMock.callHistory.calls(UPLOAD_URL)[0]
    expect(options.headers).to.include({ 'x-csrf-token': 'csrf-token' })
    // Named as in the download, not after the title in the document
    expect((options.body as FormData).get('keepName')).to.equal('true')
    expect((options.body as FormData).has('importAsCopy')).to.equal(false)
    expect(
      links.map(link => link.closest('.import-projects-item'))
    ).to.deep.equal(
      Array.from(document.querySelectorAll('.import-projects-item'))
    )
    expect(openProject).not.to.have.been.called

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onHide).to.have.been.calledOnce
    expect(reload).to.have.been.calledOnce
  })

  it('skips an unchanged project and links to the existing one', async function () {
    answerUploads(
      {
        status: 200,
        body: { success: true, project_id: 'old-id', unchanged: true },
      },
      created('id-2')
    )
    await chooseFile(
      zipFile(
        await buildZip([
          { name: 'Same.zip', content: await projectZip('one') },
          { name: 'Edited.zip', content: await projectZip('two') },
        ])
      )
    )

    await screen.findByText('The first compile made a PDF.')
    screen.getByText('Created 1 of 2 projects.')
    screen.getByText('Skipped. Its files are the same as in an earlier import.')
    const link = screen.getByRole('link', { name: 'Same' })
    expect(link.getAttribute('href')).to.equal('/project/old-id')
    expect(screen.queryByRole('region', { name: 'Share: Same' })).to.be.null
    screen.getByRole('region', { name: 'Share: Edited' })
    const progress = screen.getByRole<HTMLProgressElement>('progressbar')
    expect(progress.value).to.equal(2)
    expect(progress.max).to.equal(2)
    // Only the new project is compiled
    const compiles = fetchMock.callHistory.calls('compile')
    expect(compiles).to.have.length(1)
    expect(compiles[0].url).to.match(/\/project\/id-2\/compile$/)
    // The second upload names the project that the first one matched
    expect(
      fetchMock.callHistory
        .calls(UPLOAD_URL)
        .map(({ options }: any) => options.body.get('importedProjectIds'))
    ).to.deep.equal(['', 'old-id'])
  })

  it('compiles the new projects one at a time and shows the checks', async function () {
    fetchMock.removeRoute('compile')
    answerUploads(
      {
        status: 200,
        body: {
          success: true,
          project_id: 'id-1',
          mainFile: 'thesis.tex',
          compiler: 'pdflatex',
        },
      },
      created('id-2'),
      created('id-3')
    )
    let finishFirst: (response: object) => void
    fetchMock.post(
      'end:/project/id-1/compile',
      new Promise<object>(resolve => {
        finishFirst = resolve
      })
    )
    fetchMock.post('end:/project/id-2/compile', {
      status: 'failure',
      outputFiles: [],
    })
    fetchMock.post('end:/project/id-3/compile', 429)
    // The Response of the tests has no web stream
    const log = Object.defineProperty(new Response(), 'body', {
      value: new Blob([
        [
          'This is XeTeX',
          '! Package fontspec Error: ',
          '(fontspec)                The font "Nofont Sans" cannot be found; this may',
          '(fontspec)                be but usually is not a fontspec bug.',
          '',
          'For immediate help type H <return>.',
          ' ...                                              ',
          '',
          'l.4 \\setmainfont{Nofont Sans}',
          '',
        ].join('\n'),
      ]).stream(),
    })
    log.clone = () => log
    fetchMock.get({
      url: 'path:/output.log',
      query: { clsiserverid: 'compile-server', compileGroup: 'standard' },
      response: log,
    })
    await chooseFile(
      zipFile(
        await buildZip([
          { name: 'One.zip', content: await projectZip('one') },
          { name: 'Two.zip', content: await projectZip('two') },
          { name: 'Three.zip', content: await projectZip('three') },
        ])
      )
    )

    await screen.findByText('Compiling…')
    screen.getByText('Main file: thesis.tex')
    // The uploads do not wait for the compile. Once they are done the dialog can be closed
    await screen.findByRole('button', { name: 'Done' })
    screen.getByText(/Compiling the new projects one at a time/)
    expect(fetchMock.callHistory.calls(/compile$/)).to.have.length(1)

    finishFirst!({
      status: 'success',
      engineSwitch: { from: 'pdflatex', to: 'xelatex' },
      outputFiles: [{ path: 'output.log', url: '/output.log' }],
      clsiServerId: 'compile-server',
      compileGroup: 'standard',
    })
    await screen.findByText('The first compile made a PDF.')
    screen.getByText('Compiler: XeLaTeX')
    screen.getByText(/Fonts not found here: Nofont Sans\./)
    await screen.findByText(/The first compile failed/)
    // A busy server says nothing about the project
    await screen.findByText(/could not be checked/)
    expect(screen.queryByText(/Compiling the new projects/)).to.equal(null)
  })

  it('compiles a new project while the next one uploads', async function () {
    let finishUpload: (response: object) => void
    const secondUpload = new Promise<object>(resolve => {
      finishUpload = resolve
    })
    let uploads = 0
    fetchMock.post(UPLOAD_URL, () =>
      uploads++ === 0 ? created('id-1') : secondUpload
    )
    await chooseFile(
      zipFile(
        await buildZip([
          { name: 'One.zip', content: await projectZip('one') },
          { name: 'Two.zip', content: await projectZip('two') },
        ])
      )
    )

    await screen.findByText('The first compile made a PDF.')
    screen.getByText('Created 1 of 2 projects.')
    screen.getByText('Importing')

    finishUpload!(created('id-2'))
    await screen.findByText('Created 2 of 2 projects.')
  })

  it('carries on after a project fails, and gives the reason', async function () {
    const names = answerUploads(
      {
        status: 422,
        body: { success: false, error: 'Zip doesn’t contain any file' },
      },
      created('id-2')
    )
    await chooseFile(
      zipFile(
        await buildZip([
          { name: 'Empty.zip', content: await buildZip([]) },
          { name: 'Huge.zip', content: Buffer.alloc(MB + 1) },
          { name: 'Good.zip', content: await projectZip() },
        ])
      )
    )

    await screen.findByText('Created 1 of 3 projects.')
    screen.getByText('Zip doesn’t contain any file')
    screen.getByText(
      'This file is too large to upload. The maximum size is 1 MB.'
    )
    screen.getByRole('link', { name: /Good/ })
    // The one over the limit is not sent
    expect(names).to.deep.equal(['Empty.zip', 'Good.zip'])
  })

  it('waits and tries again when the upload limit is reached', async function () {
    const names = answerUploads(
      { status: 429, body: 'Rate limit reached' },
      created('id-1')
    )
    const file = zipFile(
      await buildZip([{ name: 'Thesis.zip', content: await projectZip() }])
    )
    // Hold back only the one-minute wait; other timers run as usual
    const { setTimeout: realSetTimeout } = globalThis
    let endWait: (() => void) | undefined
    const timeouts = sinon.stub(globalThis, 'setTimeout').callsFake(((
      callback: () => void,
      ms?: number,
      ...args: any[]
    ) => {
      if (ms !== 60_000) return realSetTimeout(callback, ms, ...args)
      endWait = callback
      return 0
    }) as any)
    try {
      await chooseFile(file)
      await screen.findByText(/Waiting for the upload limit to reset/)
      expect(names).to.have.length(1)
      endWait!()
      await screen.findByText('Created 1 of 1 projects.')
      expect(names).to.have.length(2)
    } finally {
      timeouts.restore()
    }
  })

  it('stops when the session has ended', async function () {
    const names = answerUploads({ status: 403, body: 'Forbidden' })
    await chooseFile(
      zipFile(
        await buildZip([
          { name: 'One.zip', content: await projectZip() },
          { name: 'Two.zip', content: await projectZip() },
        ])
      )
    )

    await screen.findByRole('button', { name: 'Done' })
    screen.getByText('Created 0 of 2 projects.')
    expect(screen.getAllByText('Your session has ended')).to.have.length(2)
    expect(names).to.deep.equal(['One.zip'])
  })

  it('stops uploading when the dialog is closed', async function () {
    let signal: AbortSignal | undefined
    fetchMock.post(UPLOAD_URL, ({ options }: any) => {
      signal = options.signal
      return new Promise(() => {})
    })
    await chooseFile(
      zipFile(
        await buildZip([{ name: 'One.zip', content: await projectZip() }])
      )
    )
    await waitFor(() => expect(signal).to.exist)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(signal!.aborted).to.equal(true)
    // The project may have been created all the same
    expect(reload).to.have.been.calledOnce
  })

  it('refuses a file with too many projects', async function () {
    const content = await projectZip()
    await chooseFile(
      zipFile(
        await buildZip(
          Array.from({ length: 101 }, (_, i) => ({ name: `${i}.zip`, content }))
        )
      )
    )

    await screen.findByText(/more than 100 projects/)
    expect(fetchMock.callHistory.calls(UPLOAD_URL)).to.have.length(0)
  })

  it('refuses a file whose projects are too large together', async function () {
    const content = Buffer.alloc(MB)
    await chooseFile(
      zipFile(
        await buildZip(
          Array.from({ length: 11 }, (_, i) => ({ name: `${i}.zip`, content }))
        )
      )
    )

    await screen.findByText(/more than 10 MB/)
    expect(fetchMock.callHistory.calls(UPLOAD_URL)).to.have.length(0)
  })

  it('accepts a file over the limit for one project, if each project is under it', async function () {
    const names = answerUploads(created('id-1'), created('id-2'))
    const content = Buffer.alloc(0.75 * MB)
    await chooseFile(
      zipFile(
        await buildZip(
          [
            { name: 'One.zip', content },
            { name: 'Two.zip', content },
          ],
          { store: true }
        )
      )
    )

    await screen.findByText('Created 2 of 2 projects.')
    expect(names).to.have.length(2)
  })

  describe('when some of the projects already exist', function () {
    const downloadOf = async (...names: string[]) =>
      zipFile(
        await buildZip(
          await Promise.all(
            names.map(async name => ({
              name: `${name}.zip`,
              content: await projectZip(name),
            }))
          )
        )
      )
    const existingProject = (id: string, name: string) => ({
      id,
      name,
      archived: false,
      trashed: false,
      accessLevel: 'owner' as const,
    })
    const skipBox = (name: string) =>
      screen.getByRole<HTMLInputElement>('checkbox', { name })
    const importButton = () =>
      screen.getByRole<HTMLButtonElement>('button', { name: 'Import' })

    it('lists them before importing, and skips them unless asked not to', async function () {
      existingProjects = [
        existingProject('id-old', 'Thesis'),
        existingProject('id-other', 'Slides'),
      ]
      const names = answerUploads(created('id-1'), created('id-2'))
      await chooseFile(await downloadOf('Thesis', 'Paper', 'Résumé'))

      await screen.findByText('Projects to import: 2 of 3')
      expect(skipBox('Thesis').checked).to.equal(true)
      expect(screen.getAllByRole('checkbox')).to.have.length(1)
      expect(
        screen
          .getByRole('link', { name: 'Open Project: Thesis' })
          .getAttribute('href')
      ).to.equal('/project/id-old')
      expect(names).to.have.length(0)

      fireEvent.click(importButton())
      await screen.findByText('Created 2 of 2 projects.')
      expect(names).to.deep.equal(['Paper.zip', 'Résumé.zip'])
    })

    it('creates nothing when the same file is imported twice', async function () {
      const file = await downloadOf('Thesis', 'Paper')
      const names = answerUploads(created('id-1'), created('id-2'))
      await chooseFile(file)
      await screen.findByText('Created 2 of 2 projects.')
      fireEvent.click(screen.getByRole('button', { name: 'Done' }))

      existingProjects = names.map((name, index) =>
        existingProject(`id-${index + 1}`, name.replace(/\.zip$/, ''))
      )
      const { onHide } = await chooseFile(file)
      await screen.findByText('Projects to import: 0 of 2')
      expect(importButton().disabled).to.equal(true)
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(onHide).to.have.been.calledOnce
      expect(names).to.have.length(2)
    })

    it('imports a second copy of a project that is unticked', async function () {
      existingProjects = [
        existingProject('id-a', 'Thesis'),
        existingProject('id-b', 'Paper'),
      ]
      const names = answerUploads(created('id-1'))
      await chooseFile(await downloadOf('Thesis', 'Paper'))

      await screen.findByText('Projects to import: 0 of 2')
      fireEvent.click(skipBox('Paper'))
      screen.getByText('Projects to import: 1 of 2')
      expect(skipBox('Skip all of these').checked).to.equal(false)

      fireEvent.click(importButton())
      await screen.findByText('Created 1 of 1 projects.')
      expect(names).to.deep.equal(['Paper.zip'])
      const { options } = fetchMock.callHistory.calls(UPLOAD_URL)[0]
      expect((options.body as FormData).get('importAsCopy')).to.equal('true')
    })

    it('can take all of them again, or skip them all', async function () {
      existingProjects = [
        existingProject('id-a', 'Thesis'),
        existingProject('id-b', 'Paper'),
      ]
      await chooseFile(await downloadOf('Thesis', 'Paper', 'Slides'))

      await screen.findByText('Projects to import: 1 of 3')
      fireEvent.click(skipBox('Skip all of these'))
      screen.getByText('Projects to import: 3 of 3')
      expect(skipBox('Thesis').checked).to.equal(false)
      fireEvent.click(skipBox('Skip all of these'))
      screen.getByText('Projects to import: 1 of 3')
      expect(skipBox('Thesis').checked).to.equal(true)
    })

    it('imports nothing while the list of projects cannot be read', async function () {
      fetchMock.modifyRoute('projects', { response: 500 })
      const names = answerUploads(created('id-1'))
      await chooseFile(await downloadOf('Thesis'))

      await screen.findByText(
        'The projects you already have could not be checked.'
      )
      expect(names).to.have.length(0)

      let finishRetry!: (value: { totalSize: number; projects: [] }) => void
      fetchMock.modifyRoute('projects', {
        response: () =>
          new Promise(resolve => {
            finishRetry = resolve
          }),
      })
      const modal = document.getElementById('existing-projects-modal')
      const retryButton = screen.getByRole('button', { name: 'Try again' })
      retryButton.focus()
      fireEvent.click(retryButton)
      expect(document.getElementById('existing-projects-modal')).to.equal(modal)
      expect(document.activeElement).to.equal(retryButton)

      finishRetry({ totalSize: 0, projects: [] })
      await screen.findByText('Created 1 of 1 projects.')
    })

    it('wraps long project names without shrinking the open link', async function () {
      const longName = 'VeryLongProjectNameWithoutSpaces'.repeat(4)
      existingProjects = [existingProject('id-long', longName)]
      await chooseFile(await downloadOf(longName))

      const checkbox = await screen.findByRole('checkbox', { name: longName })
      const item = checkbox.closest('li')!
      const link = screen.getByRole('link', {
        name: `Open Project: ${longName}`,
      })
      const checkWrapper = checkbox.closest('.form-checkbox') as HTMLElement
      expect(item.className).to.include('flex-wrap')
      expect(checkWrapper.style.minWidth).to.equal('0')
      expect(checkWrapper.className).to.include('mw-100')
      expect(item.querySelector('.text-break')?.textContent).to.equal(longName)
      expect(link.className).to.include('flex-shrink-0')
    })
  })

  describe('with the .zip file of a single project', function () {
    let xhr: FakeXhr
    let requests: FakeRequest[]

    beforeEach(function () {
      requests = []
      // @ts-expect-error the sinon types are newer than the installed sinon
      xhr = sinon.useFakeXMLHttpRequest() as FakeXhr
      xhr.onCreate = request => requests.push(request)
    })

    afterEach(function () {
      xhr.restore()
    })

    it('uploads it and opens the project, as before', async function () {
      const { openProject } = await chooseFile(zipFile(await projectZip()))

      await waitFor(() => expect(requests[0]?.requestBody).to.exist)
      expect(requests[0].url).to.equal(UPLOAD_URL)
      requests[0].respond(
        200,
        { 'Content-Type': 'application/json' },
        JSON.stringify({ success: true, project_id: 'id-1' })
      )

      await waitFor(() => expect(openProject).to.have.been.calledWith('id-1'))
    })

    it('still refuses one over the upload limit', async function () {
      await chooseFile(
        zipFile(
          await buildZip([{ name: 'a.pdf', content: Buffer.alloc(1.5 * MB) }], {
            store: true,
          })
        )
      )

      await screen.findByText(
        'This file is too large to upload. The maximum size is 1 MB.'
      )
      expect(requests).to.have.length(0)
    })
  })
})
