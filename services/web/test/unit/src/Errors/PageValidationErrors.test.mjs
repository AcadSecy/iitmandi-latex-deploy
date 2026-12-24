import express from 'express'
import { describe, expect, it, vi } from 'vitest'
import {
  InvalidParamsError,
  InvalidRequestError,
} from '@overleaf/validation-tools'
import { z } from 'zod'

const MODULE_PATH = '../../../../app/src/Features/Errors/ErrorController.mjs'

async function handle(ErrorClass, { method = 'GET', accept }) {
  vi.doMock('../../../../app/src/Features/SamlLog/SamlLogHandler.mjs', () => ({
    default: { promises: { log: vi.fn() } },
  }))
  const ErrorController = (await import(MODULE_PATH)).default
  const { error } = z.object({ id: z.string() }).safeParse({})
  const res = { status: vi.fn(() => res), json: vi.fn(() => res) }
  const next = vi.fn()
  const err = new ErrorClass(error)
  const req = Object.assign(Object.create(express.request), {
    method,
    headers: accept === undefined ? {} : { accept },
  })
  ErrorController.handlePageValidationError(err, req, res, next)
  return { err, res, next }
}

describe('A request with a wrong or missing value', function () {
  const BROWSER =
    'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

  it('goes on to the "not found" page when a person opens a broken link', async function () {
    const { err, res, next } = await handle(InvalidParamsError, {
      accept: BROWSER,
    })
    expect(next).toHaveBeenCalledWith(err)
    expect(res.json).not.toHaveBeenCalled()
  })

  it('goes on to the error page when part of the address is missing', async function () {
    const { err, next } = await handle(InvalidRequestError, { accept: BROWSER })
    expect(next).toHaveBeenCalledWith(err)
  })

  for (const [who, request] of [
    ['a script that asks for JSON', { accept: 'application/json' }],
    ['a script that prefers JSON over HTML', { accept: 'application/json, text/html;q=0.1' }],
    ['a script that refuses HTML', { accept: 'text/html;q=0' }],
    ['a script that takes anything', { accept: '*/*' }],
    ['a script that names nothing', {}],
    ['a form or an upload', { method: 'POST', accept: BROWSER }],
  ]) {
    it(`stays JSON for ${who}`, async function () {
      const { res, next } = await handle(InvalidParamsError, request)
      expect(res.status).toHaveBeenCalledWith(404)
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 404 })
      )
      expect(next).not.toHaveBeenCalled()
    })
  }
})
