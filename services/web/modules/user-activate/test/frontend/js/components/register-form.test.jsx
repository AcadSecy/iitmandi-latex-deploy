import { expect } from 'chai'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import RegisterForm from '../../../../frontend/js/components/register-form'

describe('RegisterForm', function () {
  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })
  it('should render the register form', async function () {
    const setRegistrationSuccessStub = sinon.stub()
    const setEmailsStub = sinon.stub()
    const setRegisterErrorStub = sinon.stub()
    const setFailedEmailsStub = sinon.stub()

    render(
      <RegisterForm
        setRegistrationSuccess={setRegistrationSuccessStub}
        setEmails={setEmailsStub}
        setRegisterError={setRegisterErrorStub}
        setFailedEmails={setFailedEmailsStub}
      />
    )
    await screen.findByLabelText('Emails to register new users')
    screen.getByRole('button', { name: /register/i })
  })

  it('should call the fetch request when register button is pressed', async function () {
    const email = 'abc@gmail.com'
    const setRegistrationSuccessStub = sinon.stub()
    const setEmailsStub = sinon.stub()
    const setRegisterErrorStub = sinon.stub()
    const setFailedEmailsStub = sinon.stub()

    const endPointResponse = {
      status: 200,
      body: {
        email,
        setNewPasswordUrl: 'SetNewPasswordURL',
      },
    }
    const registerMock = fetchMock.post('/admin/register', endPointResponse)

    render(
      <RegisterForm
        setRegistrationSuccess={setRegistrationSuccessStub}
        setEmails={setEmailsStub}
        setRegisterError={setRegisterErrorStub}
        setFailedEmails={setFailedEmailsStub}
      />
    )
    const registerInput = screen.getByLabelText('Emails to register new users')
    const registerButton = screen.getByRole('button', { name: /register/i })
    fireEvent.change(registerInput, { target: { value: email } })
    fireEvent.click(registerButton)
    expect(registerMock.callHistory.called()).to.be.true
  })

  it('says which entries are not addresses, and registers the others', async function () {
    const setEmails = sinon.stub()
    const setRegisterError = sinon.stub()
    const setFailedEmails = sinon.stub()
    const registerMock = fetchMock.post('/admin/register', { status: 200 })

    render(
      <RegisterForm
        setRegistrationSuccess={sinon.stub()}
        setEmails={setEmails}
        setRegisterError={setRegisterError}
        setFailedEmails={setFailedEmails}
      />
    )
    fireEvent.change(screen.getByLabelText('Emails to register new users'), {
      target: { value: 'asha, bala@example.com; chetan@example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: /register/i }))

    await waitFor(() => sinon.assert.called(setFailedEmails))
    sinon.assert.calledWith(setFailedEmails, ['asha'])
    sinon.assert.calledWith(setRegisterError, true)
    expect(
      registerMock.callHistory
        .calls()
        .map(call => JSON.parse(call.options.body).email)
    ).to.deep.equal(['bala@example.com', 'chetan@example.com'])
  })
})
