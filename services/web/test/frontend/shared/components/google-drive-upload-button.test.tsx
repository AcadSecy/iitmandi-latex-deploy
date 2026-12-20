import { expect } from 'chai'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import Uppy from '@uppy/core'
import GoogleDriveUploadButton from '@/shared/components/google-drive-upload-button'
import {
  GOOGLE_API_SCRIPT_URL,
  GOOGLE_DRIVE_FILES_URL,
  GOOGLE_IDENTITY_SCRIPT_URL,
  resetGoogleDrivePickerState,
  ZIP_MIME_TYPES,
} from '@/shared/utils/google-drive-picker'

const CONFIG = {
  apiKey: 'test-api-key',
  clientId: 'test-client.apps.googleusercontent.com',
  appId: '123456789012',
}

const MAX_UPLOAD_SIZE = 50 * 1024 * 1024

type PickedDocument = {
  id: string
  name: string
  mimeType: string
  sizeBytes?: number
}

// Stands in for Google Identity Services, the gapi loader and the Picker:
// the sign-in gives a token at once, and the Picker "picks" `picked`.
function installFakeGoogle(picked: PickedDocument | null) {
  const calls = {
    mimeTypes: [] as string[],
    tokenRequests: 0,
    appId: undefined as string | undefined,
  }

  class DocsView {
    setIncludeFolders() {
      return this
    }

    setSelectFolderEnabled() {
      return this
    }

    setEnableDrives() {
      return this
    }

    setMimeTypes(mimeTypes: string) {
      calls.mimeTypes.push(mimeTypes)
      return this
    }
  }

  class PickerBuilder {
    callback: ((data: Record<string, unknown>) => void) | undefined

    addView() {
      return this
    }

    enableFeature() {
      return this
    }

    setOAuthToken() {
      return this
    }

    setDeveloperKey() {
      return this
    }

    setAppId(appId: string) {
      calls.appId = appId
      return this
    }

    setCallback(callback: (data: Record<string, unknown>) => void) {
      this.callback = callback
      return this
    }

    build() {
      const callback = this.callback!
      return {
        setVisible() {
          setTimeout(() =>
            callback(
              picked
                ? { action: 'picked', docs: [picked] }
                : { action: 'cancel' }
            )
          )
        },
      }
    }
  }

  const win = window as any
  win.gapi = {
    load: (_api: string, options: { callback: () => void }) =>
      options.callback(),
  }
  win.google = {
    accounts: {
      oauth2: {
        initTokenClient: (options: {
          callback: (response: Record<string, unknown>) => void
        }) => ({
          requestAccessToken: () => {
            calls.tokenRequests += 1
            setTimeout(() =>
              options.callback({ access_token: 'test-token', expires_in: 3600 })
            )
          },
        }),
      },
    },
    picker: {
      DocsView,
      PickerBuilder,
      ViewId: { DOCS: 'all' },
      Feature: { SUPPORT_DRIVES: 'sdr' },
      Action: { PICKED: 'picked', CANCEL: 'cancel' },
      Response: { ACTION: 'action', DOCUMENTS: 'docs' },
      Document: {
        ID: 'id',
        NAME: 'name',
        MIME_TYPE: 'mimeType',
        SIZE_BYTES: 'sizeBytes',
      },
    },
  }
  return calls
}

function googleScripts() {
  return Array.from(
    document.head.querySelectorAll<HTMLScriptElement>(
      `script[src="${GOOGLE_API_SCRIPT_URL}"], script[src="${GOOGLE_IDENTITY_SCRIPT_URL}"]`
    )
  )
}

// jsdom does not fetch outside scripts, so report them as loaded.
async function loadGoogleScripts() {
  await waitFor(() => expect(googleScripts()).to.have.length(2))
  for (const script of googleScripts()) {
    script.dispatchEvent(new Event('load'))
  }
}

function driveDownloadUrl(id: string) {
  return `begin:${GOOGLE_DRIVE_FILES_URL}${id}?alt=media`
}

// The Upload Zipped Project dialog's Uppy: one .zip of at most 50 MiB.
function projectUploaderUppy() {
  return new Uppy({
    restrictions: {
      maxNumberOfFiles: 1,
      maxFileSize: MAX_UPLOAD_SIZE,
      allowedFileTypes: ['.zip'],
    },
  })
}

// The editor's file upload Uppy: any type, at most 50 MiB each.
function fileTreeUppy() {
  return new Uppy({
    allowMultipleUploadBatches: false,
    restrictions: { maxNumberOfFiles: 180, maxFileSize: MAX_UPLOAD_SIZE },
  })
}

describe('<GoogleDriveUploadButton />', function () {
  let previousExposedSettings: unknown

  beforeEach(function () {
    previousExposedSettings =
      window.metaAttributesCache.get('ol-ExposedSettings')
    resetGoogleDrivePickerState()
  })

  afterEach(function () {
    if (previousExposedSettings === undefined) {
      window.metaAttributesCache.delete('ol-ExposedSettings')
    } else {
      window.metaAttributesCache.set(
        'ol-ExposedSettings',
        previousExposedSettings
      )
    }
    for (const script of googleScripts()) {
      script.remove()
    }
    resetGoogleDrivePickerState()
    delete (window as any).google
    delete (window as any).gapi
    fetchMock.removeRoutes().clearHistory()
  })

  it('is hidden and loads nothing from Google without the config', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {})
    render(<GoogleDriveUploadButton uppy={fileTreeUppy()} />)

    expect(screen.queryByRole('button', { name: 'Upload from Google Drive' }))
      .to.be.null
    expect(googleScripts()).to.have.length(0)
  })

  it('is hidden when only some of the config is set', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      googleDrivePicker: { apiKey: 'test-api-key', clientId: '', appId: '' },
    })
    render(<GoogleDriveUploadButton uppy={fileTreeUppy()} />)

    expect(screen.queryByRole('button', { name: 'Upload from Google Drive' }))
      .to.be.null
  })

  it('adds a .zip from Drive to the project uploader', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      googleDrivePicker: CONFIG,
    })
    const calls = installFakeGoogle({
      id: 'zip-file-id',
      name: 'thesis.zip',
      mimeType: 'application/zip',
      sizeBytes: 2048,
    })
    fetchMock.get(
      driveDownloadUrl('zip-file-id'),
      { status: 200, body: 'PK zip bytes' },
      { name: 'drive-download' }
    )
    const uppy = projectUploaderUppy()

    render(<GoogleDriveUploadButton uppy={uppy} mimeTypes={ZIP_MIME_TYPES} />)
    await loadGoogleScripts()
    fireEvent.click(
      screen.getByRole('button', { name: 'Upload from Google Drive' })
    )

    await waitFor(() => expect(uppy.getFiles()).to.have.length(1))
    const [file] = uppy.getFiles()
    expect(file.name).to.equal('thesis.zip')
    expect(file.source).to.equal('GoogleDrive')

    expect(calls.tokenRequests).to.equal(1)
    expect(calls.appId).to.equal(CONFIG.appId)
    // the Picker offers only .zip files
    expect(calls.mimeTypes).to.include(ZIP_MIME_TYPES.join(','))

    const call = fetchMock.callHistory.lastCall('drive-download')
    const headers = call?.options.headers as Record<string, string>
    expect(headers.authorization ?? headers.Authorization).to.equal(
      'Bearer test-token'
    )
  })

  it('adds any file from Drive to the editor file upload', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      googleDrivePicker: CONFIG,
    })
    const calls = installFakeGoogle({
      id: 'image-file-id',
      name: 'figure.png',
      mimeType: 'image/png',
      sizeBytes: 512,
    })
    fetchMock.get(driveDownloadUrl('image-file-id'), {
      status: 200,
      body: 'png bytes',
    })
    const uppy = fileTreeUppy()

    render(<GoogleDriveUploadButton uppy={uppy} />)
    await loadGoogleScripts()
    fireEvent.click(
      screen.getByRole('button', { name: 'Upload from Google Drive' })
    )

    await waitFor(() => expect(uppy.getFiles()).to.have.length(1))
    expect(uppy.getFiles()[0].name).to.equal('figure.png')
    expect(uppy.getFiles()[0].type).to.equal('image/png')
    // no type filter in the Picker
    expect(calls.mimeTypes).to.have.length(0)
  })

  for (const [kind, mimeType] of [
    ['Doc', 'application/vnd.google-apps.document'],
    ['Sheet', 'application/vnd.google-apps.spreadsheet'],
    ['Slides file', 'application/vnd.google-apps.presentation'],
  ]) {
    it(`refuses a Google ${kind} without downloading it`, async function () {
      window.metaAttributesCache.set('ol-ExposedSettings', {
        googleDrivePicker: CONFIG,
      })
      installFakeGoogle({ id: 'native-file-id', name: 'My notes', mimeType })
      fetchMock.get(
        driveDownloadUrl('native-file-id'),
        { status: 200, body: 'never' },
        { name: 'drive-download' }
      )
      const uppy = fileTreeUppy()

      render(<GoogleDriveUploadButton uppy={uppy} />)
      await loadGoogleScripts()
      fireEvent.click(
        screen.getByRole('button', { name: 'Upload from Google Drive' })
      )

      await screen.findByText(/is a Google Docs, Sheets or Slides file/)
      screen.getByText(/My notes/)
      expect(fetchMock.callHistory.called('drive-download')).to.be.false
      expect(uppy.getFiles()).to.have.length(0)
    })
  }

  it('does not download a file over the upload limit', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      googleDrivePicker: CONFIG,
    })
    installFakeGoogle({
      id: 'big-file-id',
      name: 'big.zip',
      mimeType: 'application/zip',
      sizeBytes: MAX_UPLOAD_SIZE + 1,
    })
    fetchMock.get(
      driveDownloadUrl('big-file-id'),
      { status: 200, body: 'never' },
      { name: 'drive-download' }
    )
    const uppy = projectUploaderUppy()

    render(<GoogleDriveUploadButton uppy={uppy} mimeTypes={ZIP_MIME_TYPES} />)
    await loadGoogleScripts()
    fireEvent.click(
      screen.getByRole('button', { name: 'Upload from Google Drive' })
    )

    // Uppy shows its own "too large" message, as for a file from the computer
    await waitFor(
      () =>
        expect(uppy.getState().info?.some(info => info.type === 'error')).to.be
          .true
    )
    expect(fetchMock.callHistory.called('drive-download')).to.be.false
    expect(uppy.getFiles()).to.have.length(0)
  })
})
