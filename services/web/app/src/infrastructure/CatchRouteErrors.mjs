import Layer from 'express/lib/router/layer.js'

/**
 * Express 4 ignores what a route handler returns. When an async handler fails
 * and nobody catches it, Node.js ends the process, and the site stops for
 * everyone who is using it. Pass such errors to the error handlers instead,
 * like Express 5 does, so that only the one request fails.
 *
 * Handlers wrapped in expressify() already do this and are not changed by it.
 */
function catchRouteErrors(layerPrototype = Layer.prototype) {
  layerPrototype.handle_request = function handle(req, res, next) {
    const fn = this.handle
    if (fn.length > 3) {
      // an error handler: not for this request
      return next()
    }
    callAndCatch(() => fn(req, res, next), next)
  }

  layerPrototype.handle_error = function handleError(error, req, res, next) {
    const fn = this.handle
    if (fn.length !== 4) {
      // not an error handler
      return next(error)
    }
    callAndCatch(() => fn(error, req, res, next), next)
  }
}

function callAndCatch(call, next) {
  try {
    const result = call()
    if (result instanceof Promise) {
      result.catch(err =>
        next(
          err && err !== 'route' && err !== 'router'
            ? err
            : new Error(
                'request failed',
                err !== undefined ? { cause: err } : undefined
              )
        )
      )
    }
  } catch (err) {
    next(err)
  }
}

export default catchRouteErrors
