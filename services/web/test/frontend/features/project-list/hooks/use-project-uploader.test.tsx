import { expect } from 'chai'
import sinon from 'sinon'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useProjectUploader } from '@/features/project-list/hooks/use-project-uploader'

describe('useProjectUploader', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      maxUploadSize: 1024 * 1024,
      projectUploadTimeout: 1000,
    })
  })

  it('removes the file and calls onError when shouldUpload rejects', async function () {
    const error = new Error('read failed')
    const onError = sinon.stub()
    const { result } = renderHook(() =>
      useProjectUploader({
        endpoint: '/project/new/upload',
        allowedFileTypes: ['.zip'],
        onSuccess: sinon.stub(),
        onError,
        shouldUpload: sinon.stub().rejects(error),
      })
    )

    act(() => {
      result.current.addFile({
        name: 'broken.zip',
        type: 'application/zip',
        data: new File(['zip'], 'broken.zip', { type: 'application/zip' }),
      })
    })

    await waitFor(() => {
      expect(onError.calledOnceWithExactly(undefined, error)).to.equal(true)
    })
    expect(result.current.getFiles()).to.have.lengthOf(0)
  })

  it('ignores upload-success events with a missing or empty project_id', function () {
    const onSuccess = sinon.stub()
    const { result } = renderHook(() =>
      useProjectUploader({
        endpoint: '/project/new/upload',
        allowedFileTypes: ['.zip'],
        onSuccess,
      })
    )

    expect(() => {
      result.current.emit('upload-success', undefined, {
        status: 200,
        body: undefined,
      } as any)
      result.current.emit('upload-success', undefined, {
        status: 200,
        body: null,
      } as any)
      result.current.emit('upload-success', undefined, {
        status: 200,
        body: { project_id: '' },
      } as any)
    }).to.not.throw()
    expect(onSuccess.called).to.equal(false)

    result.current.emit('upload-success', undefined, {
      status: 200,
      body: { project_id: 'proj-1' },
    } as any)
    expect(onSuccess.calledOnceWithExactly('proj-1')).to.equal(true)
  })

  it('forwards non-Error rejections from shouldUpload', async function () {
    const onError = sinon.stub()
    const { result } = renderHook(() =>
      useProjectUploader({
        endpoint: '/project/new/upload',
        allowedFileTypes: ['.zip'],
        onSuccess: sinon.stub(),
        onError,
        shouldUpload: () => Promise.reject('फ़ाइल खराब है'),
      })
    )

    act(() => {
      result.current.addFile({
        name: 'शोध.zip',
        type: 'application/zip',
        data: new File(['zip'], 'शोध.zip', { type: 'application/zip' }),
      })
    })

    await waitFor(() => {
      expect(
        onError.calledOnceWithExactly(undefined, 'फ़ाइल खराब है')
      ).to.equal(true)
    })
    expect(result.current.getFiles()).to.have.lengthOf(0)
  })
})
