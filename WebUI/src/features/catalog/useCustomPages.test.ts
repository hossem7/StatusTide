import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/client'
import type { CatalogVendorDetail, CustomPagePreview, CustomPages, Problem } from '../../api/types'
import { nimbusMailDetail, nimbusMailPage, nimbusMailPreview } from '../../test/sampleCatalog'
import { problemFor, useCustomPages } from './useCustomPages'

const url = 'status.nimbusmail.example'
const refused = (status: number, problem: Problem | null = null) =>
  new ApiError(status, 'POST', '/api/custom-pages/preview', problem)

function setup(overrides: Partial<Parameters<typeof useCustomPages>[0]> = {}) {
  const load = vi.fn(async (_signal: AbortSignal): Promise<CustomPages> => ({ pages: [nimbusMailPage], limit: 10 }))
  const preview = vi.fn(async (_url: string, _signal: AbortSignal): Promise<CustomPagePreview> => nimbusMailPreview)
  const addPage = vi.fn(async (_url: string, _signal: AbortSignal): Promise<CatalogVendorDetail> => nimbusMailDetail)
  const onAdded = vi.fn()
  const onSignedOut = vi.fn()
  const hook = renderHook(() => useCustomPages({ load, preview, addPage, onAdded, onSignedOut, ...overrides }))
  return { ...hook, load, preview, addPage, onAdded, onSignedOut }
}

async function found(result: { current: ReturnType<typeof useCustomPages> }) {
  act(() => result.current.setUrl(` ${url} `))
  act(() => result.current.check())
  await waitFor(() => expect(result.current.step.kind).toBe('found'))
}

describe('useCustomPages', () => {
  it('loads the pages the user added', async () => {
    const { result } = setup()

    await waitFor(() => expect(result.current.pages).toEqual({ pages: [nimbusMailPage], limit: 10 }))
  })

  it("loads nothing for guests, who can't add pages", async () => {
    const { result, load } = setup({ enabled: false })

    await act(async () => {})

    expect(load).not.toHaveBeenCalled()
    expect(result.current.pages).toBeNull()
  })

  it('checks the trimmed address and shows what it found', async () => {
    const { result, preview } = setup()

    await found(result)

    expect(preview).toHaveBeenCalledWith(url, expect.anything())
    expect(result.current.step).toEqual({ kind: 'found', url, preview: nimbusMailPreview })
    expect(result.current.announcement).toBe('Found a feed with 3 components.')
  })

  it('asks for an address instead of checking an empty one', () => {
    const { result, preview } = setup()

    act(() => result.current.setUrl('   '))
    act(() => result.current.check())

    expect(preview).not.toHaveBeenCalled()
    expect(result.current.problem?.kind).toBe('invalid')
  })

  it('drops the preview when the address changes, since it no longer matches', async () => {
    const { result } = setup()
    await found(result)

    act(() => result.current.setUrl('status.other.example'))

    expect(result.current.step).toEqual({ kind: 'idle' })
  })

  it('ignores a check that answers after the address changed', async () => {
    let answer: (preview: CustomPagePreview) => void = () => {}
    const preview = vi.fn(() => new Promise<CustomPagePreview>((resolve) => (answer = resolve)))
    const { result } = setup({ preview })

    act(() => result.current.setUrl(url))
    act(() => result.current.check())
    act(() => result.current.setUrl('status.other.example'))
    await act(async () => answer(nimbusMailPreview))

    expect(result.current.step).toEqual({ kind: 'idle' })
  })

  it("shows the server's reason when no feed was found", async () => {
    const preview = vi
      .fn()
      .mockRejectedValue(refused(422, { detail: 'That page has no feed we can read.', reason: 'notAFeed' }))
    const { result } = setup({ preview })

    act(() => result.current.setUrl(url))
    act(() => result.current.check())

    await waitFor(() =>
      expect(result.current.problem).toEqual({
        kind: 'notFound',
        message: 'That page has no feed we can read.',
        reason: 'notAFeed',
      }),
    )
    expect(result.current.step).toEqual({ kind: 'idle' })
  })

  it('adds the checked page, opens it and reloads the list', async () => {
    const { result, addPage, onAdded, load } = setup()
    await found(result)
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1))

    act(() => result.current.add())

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(nimbusMailDetail))
    expect(addPage).toHaveBeenCalledWith(url, expect.anything())
    expect(result.current.url).toBe('')
    expect(result.current.step).toEqual({ kind: 'idle' })
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  })

  it('keeps the preview when adding fails', async () => {
    const addPage = vi.fn().mockRejectedValue(refused(409, { detail: 'You can add up to 10 of your own pages.' }))
    const { result, onAdded } = setup({ addPage })
    await found(result)

    act(() => result.current.add())

    await waitFor(() =>
      expect(result.current.problem).toEqual({ kind: 'limit', message: 'You can add up to 10 of your own pages.' }),
    )
    expect(result.current.step.kind).toBe('found')
    expect(onAdded).not.toHaveBeenCalled()
  })

  it('reports an ended session instead of a problem', async () => {
    const { result, onSignedOut } = setup({ preview: vi.fn().mockRejectedValue(refused(401)) })

    act(() => result.current.setUrl(url))
    act(() => result.current.check())

    await waitFor(() => expect(onSignedOut).toHaveBeenCalled())
    expect(result.current.problem).toBeNull()
  })
})

describe('problemFor', () => {
  it.each([
    [refused(403), 'guest', 'Create an account to add your own status pages.'],
    [refused(409, { detail: 'Already in the catalog.', vendorId: 'v1' }), 'inCatalog', 'Already in the catalog.'],
    [refused(409), 'limit', "You've reached the limit of services you can follow."],
    [refused(422), 'notFound', "We couldn't find a feed we can read at that address."],
    [refused(429), 'tooMany', "You've checked a lot of pages in the last hour. Try again later."],
    [refused(503), 'notChecked', "We couldn't check that page right now. Try again in a minute."],
    [refused(400), 'invalid', 'Check the address and try again.'],
    [new TypeError('Failed to fetch'), 'unreachable', "We couldn't reach the server. Try again."],
  ])('turns %s into %s', (error, kind, message) => {
    expect(problemFor(error)).toMatchObject({ kind, message })
  })

  it('keeps the catalog vendor to follow instead', () => {
    expect(problemFor(refused(409, { vendorId: 'v1' })).vendorId).toBe('v1')
  })
})
