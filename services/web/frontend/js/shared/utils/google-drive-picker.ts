// Choose a file in Google Drive and download it in the browser, so that the
// upload dialogs can add it to their Uppy instance like a file from the
// computer. Everything here runs in the browser: the server never talks to
// Google and never sees the access token, which lives only in this page's
// memory until it expires.
//
// Flow: Google Identity Services asks the user, in a pop-up, to let this site
// open the files they pick (scope drive.file, which grants nothing else); the
// Google Picker shows their Drive; the picked file is fetched from the Drive
// API with the token. See deploy/server/README.md, Google Drive uploads.

import getMeta from '@/utils/meta'

export const GOOGLE_API_SCRIPT_URL = 'https://apis.google.com/js/api.js'
export const GOOGLE_IDENTITY_SCRIPT_URL =
  'https://accounts.google.com/gsi/client'
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
export const GOOGLE_DRIVE_FILES_URL =
  'https://www.googleapis.com/drive/v3/files/'

// Docs, Sheets, Slides, Forms, Drawings, shortcuts and folders: Drive keeps
// these in its own formats, which cannot be downloaded as they are.
const GOOGLE_NATIVE_MIME_TYPE_PREFIX = 'application/vnd.google-apps.'

export const ZIP_MIME_TYPES = [
  'application/zip',
  'application/x-zip-compressed',
  'application/x-zip',
]

export type GoogleDrivePickerConfig = {
  apiKey: string
  clientId: string
  appId: string
}

export type PickedDriveFile = {
  id: string
  name: string
  mimeType: string
  sizeBytes?: number
}

export type GoogleDriveErrorCode =
  // the Google scripts did not load (offline, or blocked by the network)
  | 'unavailable'
  // the user refused access, or the sign-in pop-up could not open
  | 'sign-in-failed'
  // a Google Docs, Sheets or Slides file
  | 'native-file'
  | 'download-failed'
  // the user closed the sign-in pop-up; nothing to report
  | 'cancelled'

export class GoogleDriveError extends Error {
  code: GoogleDriveErrorCode
  fileName?: string

  constructor(code: GoogleDriveErrorCode, fileName?: string) {
    super(`Google Drive: ${code}`)
    this.name = 'GoogleDriveError'
    this.code = code
    this.fileName = fileName
  }
}

// The few parts of Google's browser APIs that this module uses.
type TokenResponse = {
  access_token?: string
  expires_in?: number | string
  error?: string
}

type TokenClient = {
  requestAccessToken: (overrides?: { prompt?: string }) => void
}

type PickerDocument = Record<string, unknown>

type PickerResponse = Record<string, unknown>

type DocsView = {
  setIncludeFolders: (include: boolean) => DocsView
  setSelectFolderEnabled: (enabled: boolean) => DocsView
  setMimeTypes: (mimeTypes: string) => DocsView
  setEnableDrives: (enabled: boolean) => DocsView
}

type PickerBuilder = {
  addView: (view: DocsView) => PickerBuilder
  enableFeature: (feature: string) => PickerBuilder
  setOAuthToken: (token: string) => PickerBuilder
  setDeveloperKey: (key: string) => PickerBuilder
  setAppId: (appId: string) => PickerBuilder
  setCallback: (callback: (data: PickerResponse) => void) => PickerBuilder
  build: () => { setVisible: (visible: boolean) => void }
}

export type GooglePickerApi = {
  DocsView: new (viewId?: string) => DocsView
  PickerBuilder: new () => PickerBuilder
  ViewId: { DOCS: string }
  Feature: { SUPPORT_DRIVES: string }
  Action: { PICKED: string; CANCEL: string }
  Response: { ACTION: string; DOCUMENTS: string }
  Document: { ID: string; NAME: string; MIME_TYPE: string; SIZE_BYTES: string }
}

export type GoogleGlobal = {
  accounts?: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string
        scope: string
        callback: (response: TokenResponse) => void
        error_callback?: (error: { type?: string }) => void
      }) => TokenClient
    }
  }
  picker?: GooglePickerApi
}

export type GapiGlobal = {
  load: (
    api: string,
    options: {
      callback: () => void
      onerror?: () => void
      timeout?: number
      ontimeout?: () => void
    }
  ) => void
}

declare global {
  interface Window {
    google?: GoogleGlobal
    gapi?: GapiGlobal
  }
}

export function getGoogleDrivePickerConfig(): GoogleDrivePickerConfig | null {
  const config = getMeta('ol-ExposedSettings')?.googleDrivePicker
  if (!config?.apiKey || !config.clientId || !config.appId) {
    return null
  }
  return config
}

export function isGoogleNativeFile(mimeType: string | undefined) {
  return Boolean(mimeType?.startsWith(GOOGLE_NATIVE_MIME_TYPE_PREFIX))
}

const scriptPromises = new Map<string, Promise<void>>()

function loadScript(src: string): Promise<void> {
  let promise = scriptPromises.get(src)
  if (!promise) {
    promise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = src
      script.async = true
      script.addEventListener('load', () => resolve())
      script.addEventListener('error', () => {
        // let a later click try again
        scriptPromises.delete(src)
        script.remove()
        reject(new GoogleDriveError('unavailable'))
      })
      document.head.appendChild(script)
    })
    scriptPromises.set(src, promise)
  }
  return promise
}

let pickerApiPromise: Promise<void> | undefined

function loadPickerApi(): Promise<void> {
  if (!pickerApiPromise) {
    pickerApiPromise = loadScript(GOOGLE_API_SCRIPT_URL)
      .then(
        () =>
          new Promise<void>((resolve, reject) => {
            const fail = () => reject(new GoogleDriveError('unavailable'))
            if (!window.gapi) {
              fail()
              return
            }
            window.gapi.load('picker', {
              callback: resolve,
              onerror: fail,
              timeout: 20000,
              ontimeout: fail,
            })
          })
      )
      .catch(error => {
        pickerApiPromise = undefined
        throw error
      })
  }
  return pickerApiPromise
}

// Loads both Google scripts. The upload dialogs call this when they open, so
// that a click on the button can open the sign-in pop-up straight away:
// browsers block pop-ups that open long after the click.
export function loadGoogleDriveApis(): Promise<void> {
  return Promise.all([
    loadPickerApi(),
    loadScript(GOOGLE_IDENTITY_SCRIPT_URL),
  ]).then(() => undefined)
}

let cachedToken: { value: string; expiresAt: number } | null = null

export function forgetGoogleDriveAccessToken() {
  cachedToken = null
}

export function requestGoogleDriveAccessToken(
  clientId: string
): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return Promise.resolve(cachedToken.value)
  }
  const oauth2 = window.google?.accounts?.oauth2
  if (!oauth2) {
    return Promise.reject(new GoogleDriveError('unavailable'))
  }
  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_DRIVE_SCOPE,
      callback: response => {
        if (response.error || !response.access_token) {
          reject(new GoogleDriveError('sign-in-failed'))
          return
        }
        cachedToken = {
          value: response.access_token,
          expiresAt: Date.now() + Number(response.expires_in || 0) * 1000,
        }
        resolve(response.access_token)
      },
      error_callback: error => {
        reject(
          new GoogleDriveError(
            error?.type === 'popup_closed' ? 'cancelled' : 'sign-in-failed'
          )
        )
      },
    })
    client.requestAccessToken({ prompt: '' })
  })
}

function readSize(value: unknown): number | undefined {
  const size = Number(value)
  return Number.isFinite(size) && size > 0 ? size : undefined
}

// Opens the Picker; resolves with the chosen file, or null when it is closed.
export function showGoogleDrivePicker({
  config,
  token,
  mimeTypes,
}: {
  config: GoogleDrivePickerConfig
  token: string
  mimeTypes?: string[]
}): Promise<PickedDriveFile | null> {
  const picker = window.google?.picker
  if (!picker) {
    return Promise.reject(new GoogleDriveError('unavailable'))
  }
  return new Promise(resolve => {
    const myDrive = new picker.DocsView(picker.ViewId.DOCS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false)
    const sharedDrives = new picker.DocsView(picker.ViewId.DOCS)
      .setEnableDrives(true)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false)
    if (mimeTypes?.length) {
      myDrive.setMimeTypes(mimeTypes.join(','))
      sharedDrives.setMimeTypes(mimeTypes.join(','))
    }

    new picker.PickerBuilder()
      .addView(myDrive)
      .addView(sharedDrives)
      .enableFeature(picker.Feature.SUPPORT_DRIVES)
      .setOAuthToken(token)
      .setDeveloperKey(config.apiKey)
      // the Cloud project number: files picked here become readable with the
      // drive.file token of this project's OAuth client
      .setAppId(config.appId)
      .setCallback(data => {
        const action = data[picker.Response.ACTION]
        if (action === picker.Action.PICKED) {
          const documents = data[picker.Response.DOCUMENTS] as
            | PickerDocument[]
            | undefined
          const document = documents?.[0]
          if (!document) {
            resolve(null)
            return
          }
          resolve({
            id: String(document[picker.Document.ID]),
            name: String(document[picker.Document.NAME] ?? ''),
            mimeType: String(document[picker.Document.MIME_TYPE] ?? ''),
            sizeBytes: readSize(document[picker.Document.SIZE_BYTES]),
          })
        } else if (action === picker.Action.CANCEL) {
          resolve(null)
        }
      })
      .build()
      .setVisible(true)
  })
}

export async function downloadGoogleDriveFile(
  file: PickedDriveFile,
  token: string
): Promise<File> {
  if (isGoogleNativeFile(file.mimeType)) {
    throw new GoogleDriveError('native-file', file.name)
  }

  const url = `${GOOGLE_DRIVE_FILES_URL}${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true`
  let response: Response
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
      cache: 'no-store',
    })
  } catch {
    throw new GoogleDriveError('download-failed', file.name)
  }
  if (!response.ok) {
    if (response.status === 401) {
      // the token was revoked or has expired: ask again next time
      forgetGoogleDriveAccessToken()
    }
    throw new GoogleDriveError('download-failed', file.name)
  }

  let blob: Blob
  try {
    blob = await response.blob()
  } catch {
    throw new GoogleDriveError('download-failed', file.name)
  }
  return new File([blob], file.name, {
    type: file.mimeType || blob.type,
  })
}

// Signs in if needed, shows the Picker and downloads the chosen file.
// Resolves with null when the user closes the Picker, or when `accept`
// refuses the chosen file (it has then explained why). `onPicked` runs once
// the Picker has closed, before the download starts.
export async function chooseGoogleDriveFile({
  config,
  mimeTypes,
  accept,
  onPicked,
}: {
  config: GoogleDrivePickerConfig
  mimeTypes?: string[]
  accept?: (file: PickedDriveFile) => boolean
  onPicked?: (file: PickedDriveFile | null) => void
}): Promise<File | null> {
  await loadGoogleDriveApis()
  const token = await requestGoogleDriveAccessToken(config.clientId)
  const picked = await showGoogleDrivePicker({ config, token, mimeTypes })
  onPicked?.(picked)
  if (!picked) {
    return null
  }
  if (isGoogleNativeFile(picked.mimeType)) {
    throw new GoogleDriveError('native-file', picked.name)
  }
  if (accept && !accept(picked)) {
    return null
  }
  return await downloadGoogleDriveFile(picked, token)
}

// for tests
export function resetGoogleDrivePickerState() {
  scriptPromises.clear()
  pickerApiPromise = undefined
  cachedToken = null
}
