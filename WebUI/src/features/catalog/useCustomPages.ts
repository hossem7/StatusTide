import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../../api/client'
import type { CatalogVendorDetail, CustomPagePreview, CustomPages, FeedRefusal } from '../../api/types'

/** Why a check or an add didn't go through, with the words to show. */
export interface CustomPageProblem {
  kind: 'guest' | 'inCatalog' | 'limit' | 'notFound' | 'tooMany' | 'notChecked' | 'invalid' | 'unreachable'
  message: string
  /** Set for 'notFound': which kind of refusal it was. */
  reason?: FeedRefusal
  /** Set for 'inCatalog': the catalog vendor to follow instead. */
  vendorId?: string
}

export type CustomPageStep =
  | { kind: 'idle' }
  | { kind: 'checking'; url: string }
  | { kind: 'found'; url: string; preview: CustomPagePreview }
  | { kind: 'adding'; url: string; preview: CustomPagePreview }

export interface UseCustomPages {
  /** Null until the first load finishes, and always null for guests. */
  pages: CustomPages | null
  loadFailed: boolean
  reload: () => void
  url: string
  /** Typing a new address drops the preview, since it no longer matches. */
  setUrl: (url: string) => void
  step: CustomPageStep
  problem: CustomPageProblem | null
  /** The latest change in words, for the screen reader announcement. */
  announcement: string
  check: () => void
  add: () => void
}

interface Options {
  enabled?: boolean
  onSignedOut?: () => void
  /** Called with the new page once it is saved and followed, so the screen can open its picker. */
  onAdded?: (detail: CatalogVendorDetail) => void
  load?: (signal: AbortSignal) => Promise<CustomPages>
  preview?: (url: string, signal: AbortSignal) => Promise<CustomPagePreview>
  addPage?: (url: string, signal: AbortSignal) => Promise<CatalogVendorDetail>
}

/** Turns a failed request into what the screen says. The server's own text wins where it sent one. */
export function problemFor(e: unknown): CustomPageProblem {
  if (!(e instanceof ApiError)) {
    return { kind: 'unreachable', message: "We couldn't reach the server. Try again." }
  }
  const detail = e.problem?.detail
  switch (e.status) {
    case 400:
      return { kind: 'invalid', message: 'Check the address and try again.' }
    case 403:
      return { kind: 'guest', message: detail ?? 'Create an account to add your own status pages.' }
    case 409:
      return e.problem?.vendorId
        ? { kind: 'inCatalog', message: detail ?? 'That page is already in the catalog.', vendorId: e.problem.vendorId }
        : { kind: 'limit', message: detail ?? "You've reached the limit of services you can follow." }
    case 422:
      return {
        kind: 'notFound',
        message: detail ?? "We couldn't find a feed we can read at that address.",
        reason: e.problem?.reason,
      }
    case 429:
      return { kind: 'tooMany', message: "You've checked a lot of pages in the last hour. Try again later." }
    case 503:
      return { kind: 'notChecked', message: detail ?? "We couldn't check that page right now. Try again in a minute." }
    default:
      return { kind: 'unreachable', message: "We couldn't reach the server. Try again." }
  }
}

/**
 * Adds status pages by URL: check finds the feed and shows what it lists, add saves it and follows
 * all of it. Only one check or add runs at a time; starting another cancels the one before.
 */
export function useCustomPages({
  enabled = true,
  onSignedOut,
  onAdded,
  load = api.getCustomPages,
  preview = api.previewCustomPage,
  addPage = api.addCustomPage,
}: Options = {}): UseCustomPages {
  const [pages, setPages] = useState<CustomPages | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reloads, setReloads] = useState(0)
  const [url, setUrlState] = useState('')
  const [step, setStep] = useState<CustomPageStep>({ kind: 'idle' })
  const [problem, setProblem] = useState<CustomPageProblem | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const pending = useRef<AbortController | null>(null)

  const reload = useCallback(() => setReloads((n) => n + 1), [])

  const isSignedOut = useCallback(
    (e: unknown) => {
      if (!(e instanceof ApiError && e.status === 401)) return false
      onSignedOut?.()
      return true
    },
    [onSignedOut],
  )

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    load(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return
        setPages(list)
        setLoadFailed(false)
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted || isSignedOut(e)) return
        setLoadFailed(true)
      })
    return () => controller.abort()
  }, [enabled, reloads, load, isSignedOut])

  useEffect(() => () => pending.current?.abort(), [])

  const start = () => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    return controller
  }

  const setUrl = useCallback((next: string) => {
    pending.current?.abort()
    setUrlState(next)
    setStep({ kind: 'idle' })
    setProblem(null)
  }, [])

  const check = useCallback(() => {
    const typed = url.trim()
    if (!typed) {
      setProblem({ kind: 'invalid', message: 'Type the address of a status page.' })
      return
    }
    const controller = start()
    setStep({ kind: 'checking', url: typed })
    setProblem(null)
    setAnnouncement('Checking the page.')
    preview(typed, controller.signal)
      .then((found) => {
        if (controller.signal.aborted) return
        setStep({ kind: 'found', url: typed, preview: found })
        setAnnouncement(`Found a feed with ${found.components.length} components.`)
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return
        setStep({ kind: 'idle' })
        if (isSignedOut(e)) return
        const next = problemFor(e)
        setProblem(next)
        setAnnouncement(next.message)
      })
  }, [url, preview, isSignedOut])

  const add = useCallback(() => {
    if (step.kind !== 'found') return
    const { url: checked, preview: found } = step
    const controller = start()
    setStep({ kind: 'adding', url: checked, preview: found })
    setProblem(null)
    addPage(checked, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return
        setStep({ kind: 'idle' })
        setUrlState('')
        reload()
        setAnnouncement(`Added ${detail.name}. Choose the components you use.`)
        onAdded?.(detail)
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return
        // The preview stays, so the person can see what they tried to add.
        setStep({ kind: 'found', url: checked, preview: found })
        if (isSignedOut(e)) return
        const next = problemFor(e)
        setProblem(next)
        setAnnouncement(next.message)
      })
  }, [step, addPage, reload, onAdded, isSignedOut])

  return { pages, loadFailed, reload, url, setUrl, step, problem, announcement, check, add }
}
