import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { debugConsole } from '@/utils/debugging'
import { minimalChange } from '../../../bib-tidy/frontend/js/tidy-bib'
import { pauser } from '../../../project-map/frontend/js/project-files'
import type { Yield } from '../../../project-map/frontend/js/read-document'
import {
  useFileChange,
  type Change,
} from '../../../reference-check/frontend/js/use-file-change'
import type { Loaded } from './use-project-reader'

export type Message = {
  type: 'success' | 'error' | 'info'
  text: string
  /** the file before and after the change, to take it back */
  done?: { path: string; before: string; after: string }
}

type State<T> =
  | { status: 'loading' | 'failed' }
  | { status: 'ready'; loaded: Loaded; report: T }

/**
 * What a window found out about the project. It is read when the window opens,
 * and again after each change that the window makes.
 */
export function useReport<T>(
  load: () => Promise<Loaded>,
  read: (loaded: Loaded, pause: Yield, signal?: AbortSignal) => Promise<T>
) {
  const { t } = useTranslation()
  const changeFile = useFileChange()
  const [state, setState] = useState<State<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const latest = useRef({ load, read })
  latest.current = { load, read }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setState({ status: 'loading' })
    const run = async () => {
      const loaded = await latest.current.load()
      const report = await latest.current.read(loaded, pauser(), signal)
      if (!signal.aborted) setState({ status: 'ready', loaded, report })
    }
    run().catch(error => {
      if (signal.aborted) return
      debugConsole.error(error)
      setState({ status: 'failed' })
    })
    return () => controller.abort()
  }, [attempt])

  const again = useCallback(() => {
    setMessage(null)
    setAttempt(attempt => attempt + 1)
  }, [])

  /** Reads the project again with other texts of its files */
  const update = async (files: Map<string, string>) => {
    if (state.status !== 'ready') return
    const loaded = { ...state.loaded, files }
    const report = await latest.current.read(loaded, pauser())
    if (alive.current) setState({ status: 'ready', loaded, report })
  }

  /** Changes a file and looks at it again; true when all went well */
  const change = async (
    path: string,
    changesFor: (text: string) => Change[] | null,
    success: string,
    isUndo = false
  ) => {
    if (state.status !== 'ready' || busy) return false
    setBusy(true)
    setMessage(null)
    let next: Message
    try {
      let before = ''
      const outcome = await changeFile(path, text => {
        before = text
        return changesFor(text)
      })
      if (outcome.status === 'done') {
        const after = outcome.text
        await update(new Map(state.loaded.files).set(path, after))
        next = {
          type: 'success',
          text: success,
          done: isUndo ? undefined : { path, before, after },
        }
      } else {
        const text = {
          gone: t('todo_list_gone', { file: path }),
          locked: t('todo_list_locked', { file: path }),
          failed: t('todo_list_not_changed', { file: path }),
        }[outcome.status]
        next = { type: 'error', text }
      }
    } catch (error) {
      debugConsole.error(error)
      next = { type: 'error', text: t('todo_list_not_changed', { file: path }) }
    }
    if (alive.current) {
      setBusy(false)
      setMessage(next)
    }
    return next.type === 'success'
  }

  const takeBack = ({ path, before, after }: NonNullable<Message['done']>) =>
    change(
      path,
      text => {
        // whatever was typed since then stays
        const back = text === after ? minimalChange(after, before) : null
        return back && [back]
      },
      t('todo_list_undone'),
      true
    )

  return { state, busy, message, setMessage, again, update, change, takeBack }
}
