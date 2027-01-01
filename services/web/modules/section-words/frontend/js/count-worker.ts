export const createCountWorker = () =>
  new Worker(
    /* webpackChunkName: "section-words-worker" */
    new URL('./count-sections.worker.ts', import.meta.url),
    { type: 'module' }
  )
