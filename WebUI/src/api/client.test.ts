import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from './client'

afterEach(() => vi.unstubAllGlobals())

describe('api.getDashboard', () => {
  it('returns the parsed body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ vendors: [] })))

    await expect(api.getDashboard()).resolves.toEqual({ vendors: [] })
    expect(fetch).toHaveBeenCalledWith('/api/dashboard', expect.objectContaining({ credentials: 'same-origin' }))
  })

  it('throws an ApiError with the status code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })))

    const error = await api.getDashboard().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(401)
  })
})

describe('problem details', () => {
  it('keeps the problem details of a failed response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { status: 422, detail: 'That page has no feed we can read.', reason: 'notAFeed' },
          { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )

    const error = (await api.previewCustomPage('status.nimbusmail.example').catch((e: unknown) => e)) as ApiError

    expect(error.status).toBe(422)
    expect(error.problem).toMatchObject({ detail: 'That page has no feed we can read.', reason: 'notAFeed' })
    expect(fetch).toHaveBeenCalledWith(
      '/api/custom-pages/preview',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ url: 'status.nimbusmail.example' }) }),
    )
  })

  it('has no problem details when the body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 502, headers: { 'Content-Type': 'text/html' } })))

    const error = (await api.addCustomPage('status.nimbusmail.example').catch((e: unknown) => e)) as ApiError

    expect(error.status).toBe(502)
    expect(error.problem).toBeNull()
  })
})

describe('session calls', () => {
  const me = { id: 'id', isGuest: true, email: null, guestExpiresAt: '2026-12-02T12:00:00Z' }

  it('getMe reads /api/me', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(me)))

    await expect(api.getMe()).resolves.toEqual(me)
    expect(fetch).toHaveBeenCalledWith('/api/me', expect.objectContaining({ method: 'GET' }))
  })

  it('startGuest posts to /api/guest and sends cookies along', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(me, { status: 201 })))

    await expect(api.startGuest()).resolves.toEqual(me)
    expect(fetch).toHaveBeenCalledWith(
      '/api/guest',
      expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
    )
  })
})

describe('demo outage calls', () => {
  it.each([
    ['startDemoOutage', 'POST'],
    ['resolveDemoOutage', 'DELETE'],
  ] as const)('%s sends %s to /api/demo/outage', async (call, method) => {
    const body = { state: 'active', startedAt: null, postsAt: null, resolvesAt: null, nextStartAt: null }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(body, { status: method === 'POST' ? 202 : 200 })))

    await expect(api[call]()).resolves.toEqual(body)
    expect(fetch).toHaveBeenCalledWith('/api/demo/outage', expect.objectContaining({ method }))
  })

  it('reports a conflict as an ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 409 })))

    const error = await api.startDemoOutage().catch((e: unknown) => e)

    expect((error as ApiError).status).toBe(409)
    expect((error as ApiError).message).toBe('POST /api/demo/outage returned 409')
  })
})
