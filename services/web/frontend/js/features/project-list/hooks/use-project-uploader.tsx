import { useEffect, useRef, useState } from 'react'
import Uppy, { ErrorResponse } from '@uppy/core'
import XHRUpload from '@uppy/xhr-upload'
import getMeta from '@/utils/meta'
import { registerUploadEncodingPreProcessor } from '@/shared/utils/upload-encoding'
import { uploadRequestHeaders } from '@/shared/utils/upload-refusal'
import useIsMounted from '@/shared/hooks/use-is-mounted'

type UploaderConfig = {
  endpoint: string
  allowedFileTypes: string[]
  onSuccess: (projectId: string) => void
  onError?: (response: ErrorResponse | undefined, error: unknown) => void
  onFileAdded?: () => void
  onFileRemoved?: () => void
  maxFileSize?: number
  // Resolves to false when the file must not be uploaded as it is
  shouldUpload?: (file: Blob) => Promise<boolean>
}

type ImportResponse = {
  project_id?: string
}

export function useProjectUploader({
  endpoint,
  allowedFileTypes,
  onSuccess,
  onError,
  onFileAdded,
  onFileRemoved,
  maxFileSize,
  shouldUpload,
}: UploaderConfig) {
  const { maxUploadSize, projectUploadTimeout } = getMeta('ol-ExposedSettings')
  const [ableToUpload, setAbleToUpload] = useState(false)
  const isMounted = useIsMounted()
  const removingFailedRef = useRef(false)

  const [uppy] = useState(() => {
    const instance = new Uppy({
      allowMultipleUploadBatches: false,
      restrictions: {
        maxNumberOfFiles: 1,
        maxFileSize: maxFileSize ?? maxUploadSize,
        allowedFileTypes,
      },
    })
      .use(XHRUpload, {
        endpoint,
        headers: uploadRequestHeaders(),
        limit: 1,
        fieldName: 'qqfile',
        timeout: projectUploadTimeout,
      })
      .on('file-added', async file => {
        // this function can be invoked multiple times depending on maxNumberOfFiles
        // in this case, since have maxNumberOfFiles = 1, this function will be invoked
        // once if the correct file were added
        // if user dragged more files than the maxNumberOfFiles allow,
        // the rest of the files will appear on the 'restriction-failed' event callback
        if (shouldUpload) {
          let allowed = false
          try {
            allowed = await shouldUpload(file.data)
          } catch (error) {
            instance.removeFile(file.id)
            setAbleToUpload(false)
            onError?.(undefined, error)
            return
          }
          if (!allowed) {
            instance.removeFile(file.id)
            return
          }
        }
        setAbleToUpload(true)
      })
      .on('upload-error', (_file, error, response) => {
        // refresh state so they can try uploading a new file
        setAbleToUpload(false)
        onError?.(response, error)
      })
      .on('upload-success', (_file, response) => {
        const projectId = (response?.body as ImportResponse | undefined)
          ?.project_id

        if (projectId) {
          onSuccess(projectId)
        }
      })
      .on('restriction-failed', () => {
        // 'restriction-failed event will be invoked when one of the "restrictions" above
        // is not complied:
        // 1. maxNumberOfFiles: if the uploaded files is more than 1, the rest of the files will appear here
        // for example, user drop 5 files to the uploader, this function will be invoked 4 times and the `file-added` event
        // will be invoked once
        // 2. maxFileSize: if the uploaded file has size > maxFileSize, it will appear here
        // 3. allowedFileTypes: if the file type is not allowed by allowedFileTypes, it will also appear here

        // reset state so they can try uploading a different file, etc
        setAbleToUpload(false)
      })
      .on('file-added', () => {
        onFileAdded?.()
      })
      .on('file-removed', () => {
        if (!removingFailedRef.current) {
          onFileRemoved?.()
        }
      })
    registerUploadEncodingPreProcessor(instance)
    return instance
  })

  useEffect(() => {
    if (ableToUpload) {
      const cleanupFailed = () => {
        if (!isMounted.current) {
          return
        }
        setAbleToUpload(false)
        // With allowMultipleUploadBatches false, Uppy refuses new files until
        // a failed file is removed. Remove it only after upload() has settled.
        removingFailedRef.current = true
        try {
          for (const file of uppy.getFiles()) {
            if (file.error) {
              uppy.removeFile(file.id)
            }
          }
        } finally {
          removingFailedRef.current = false
        }
      }
      uppy.upload().then(cleanupFailed, cleanupFailed)
    }
  }, [ableToUpload, isMounted, uppy])

  return uppy
}
