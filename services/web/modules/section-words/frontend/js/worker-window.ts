// The word counter reads window.location when it is loaded, and a worker has
// no window. This has to be imported before it.
const scope = globalThis as { window?: unknown }
scope.window ??= globalThis

export {}
