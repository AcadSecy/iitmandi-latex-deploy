import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import { UserContext } from '@/shared/context/user-context'
import TemplateDetails from '../../frontend/js/features/template/components/template-details'
import { TemplateProvider } from '../../frontend/js/features/template/context/template-context'
import ManageTemplateModalContent from '../../frontend/js/features/template/components/manage-template-modal/manage-template-modal-content'
import { updateTemplate } from '../../frontend/js/features/template/util/api'
import type { Template } from '../../types/template'

const baseTemplate = {
  id: '6afd337ac183797af77f70f7',
  version: 1,
  name: 'IIT Mandi Thesis',
  author: 'Author',
  authorMD: 'Author',
  description: 'Description',
  descriptionMD: 'Description',
  license: 'lppl_1.3c',
  category: '/templates/thesis',
  compiler: 'pdflatex',
  mainFile: 'main.tex',
  owner: 'owner-1',
  lastUpdated: new Date('2026-01-01T00:00:00.000Z'),
}

describe('TemplateDetails open-as-template link', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-languages', [
      { code: 'en', name: 'English', dic: 'en' },
    ])
  })

  it('omits language when the template has none instead of sending "undefined"', function () {
    window.metaAttributesCache.set('ol-template', {
      ...baseTemplate,
      language: undefined,
    })
    render(
      <TemplateProvider>
        <TemplateDetails />
      </TemplateProvider>
    )
    const link = screen.getByRole('link', { name: 'Open as Template' })
    const params = new URL(link.getAttribute('href')!, 'https://example.test')
      .searchParams
    expect(params.has('language')).to.equal(false)
  })

  it('maps the latex compiler to latex_dvipdf so the server preserves it', function () {
    window.metaAttributesCache.set('ol-template', {
      ...baseTemplate,
      compiler: 'latex',
    })
    render(
      <TemplateProvider>
        <TemplateDetails />
      </TemplateProvider>
    )
    const link = screen.getByRole('link', { name: 'Open as Template' })
    const params = new URL(link.getAttribute('href')!, 'https://example.test')
      .searchParams
    expect(params.get('latexEngine')).to.equal('latex_dvipdf')
  })
})

function ModalHarness({ projectName = 'My Thesis' }) {
  const [inFlight, setInFlight] = useState(false)
  return (
    <UserContext.Provider
      value={{ first_name: 'Ada', last_name: 'Lovelace' } as any}
    >
      <DetachCompileContext.Provider
        value={{ pdfFile: { build: '1234-abcd' } } as any}
      >
        <ManageTemplateModalContent
          handleHide={sinon.stub()}
          inFlight={inFlight}
          setInFlight={setInFlight}
          handleAfterPublished={sinon.stub()}
          projectId="proj-1"
          projectName={projectName}
        />
      </DetachCompileContext.Provider>
    </UserContext.Provider>
  )
}

describe('ManageTemplateModalContent', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      templateLinks: [
        { name: 'Thesis', url: '/templates/thesis', description: '' },
      ],
    })
    fetchMock.get('express:/api/template', {
      status: 200,
      body: 'null',
      headers: { 'Content-Type': 'application/json' },
    })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('keeps publish usable after a non-409 validation error', async function () {
    fetchMock.post('/template/new/proj-1', {
      status: 400,
      body: {
        message: 'Template title exceeds the maximum length of 150 characters.',
      },
    })
    render(<ModalHarness />)
    const submit = screen.getByRole('button', { name: 'Publish' })
    fireEvent.click(submit)
    await screen.findByText(
      'Template title exceeds the maximum length of 150 characters.'
    )
    const description = screen.getByLabelText('Description:')
    fireEvent.change(description, { target: { value: 'Shorter description' } })
    expect((submit as HTMLButtonElement).disabled).to.equal(false)
  })

  it('shows a fallback message when publishing fails without response data', async function () {
    fetchMock.post('/template/new/proj-1', {
      throws: new TypeError('Failed to fetch'),
    })
    render(<ModalHarness />)
    const submit = screen.getByRole('button', { name: 'Publish' })
    fireEvent.click(submit)
    await waitFor(
      () => expect(screen.getByText('Sorry, something went wrong')).to.exist
    )
    expect((submit as HTMLButtonElement).disabled).to.equal(false)
  })
})

describe('updateTemplate', function () {
  beforeEach(function () {
    fetchMock.post('/template/6afd337ac183797af77f70f7/edit', {
      name: 'Renamed Thesis',
    })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('saves edits when optional authorMD and descriptionMD are missing', async function () {
    const template = {
      ...baseTemplate,
      authorMD: undefined,
      descriptionMD: undefined,
    } as unknown as Template
    const editedTemplate = {
      ...template,
      name: 'Renamed Thesis',
    }
    const result = await updateTemplate({ template, editedTemplate })
    expect(result).to.deep.equal({ name: 'Renamed Thesis' })
  })
})
