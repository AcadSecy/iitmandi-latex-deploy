import { render, screen } from '@testing-library/react'
import FileViewRefreshError from '@/features/file-view/components/file-view-refresh-error'
import { imageFile } from '../util/files'

describe('<FileViewRefreshError />', function () {
  it('shows correct error message', function () {
    render(
      <FileViewRefreshError file={imageFile} refreshError="An error message" />
    )

    // modules/zotero registers tprFileViewRefreshError, which renders refreshError directly.
    screen.getByText('An error message')
  })
})
