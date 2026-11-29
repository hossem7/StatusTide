import type {
  AuthResponse,
  Catalog,
  CatalogQuery,
  CatalogVendorDetail,
  CustomPagePreview,
  CustomPages,
  Dashboard,
  DemoOutage,
  Incident,
  Me,
  Problem,
} from './types'

/**
 * A response other than 2xx. `status` lets screens tell "not signed in" from "server down", and
 * `problem` holds the server's problem details when it sent any.
 */
export class ApiError extends Error {
  readonly status: number
  readonly problem: Problem | null

  constructor(status: number, method: string, path: string, problem: Problem | null = null) {
    super(`${method} ${path} returned ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.problem = problem
  }
}

/** The problem details in a failed response, or null when the body is something else. */
async function readProblem(response: Response): Promise<Problem | null> {
  if (!response.headers.get('Content-Type')?.includes('json')) return null
  try {
    const body: unknown = await response.json()
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Problem) : null
  } catch {
    return null
  }
}

interface RequestOptions {
  signal?: AbortSignal
  body?: unknown
}

/** Get a new token this long before the old one expires, so a hub connection never starts on a dying one. */
const refreshMargin = 30_000

// In memory only, so a script injected into the page can't read it from storage. A reload gets a
// new one from the refresh cookie, which scripts can't read at all. Guests have none.
let access: { token: string; expiresAt: number } | null = null
let refreshing: Promise<Me> | null = null

function send(method: string, path: string, { signal, body }: RequestOptions) {
  return fetch(path, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(access ? { Authorization: `Bearer ${access.token}` } : {}),
    },
    credentials: 'same-origin',
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  let response = await send(method, path, options)
  if (response.status === 401 && access && !path.startsWith('/api/auth/')) {
    // The access token expired. A failed refresh throws, which is how a screen learns the session ended.
    await refreshSession()
    response = await send(method, path, options)
  }
  if (!response.ok) {
    throw new ApiError(response.status, method, path, await readProblem(response))
  }
  // Some answers, such as 204 from sign-out, have no body.
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}

function keepAccess(auth: AuthResponse): Me {
  access = { token: auth.accessToken, expiresAt: Date.parse(auth.expiresAt) }
  return auth.user
}

/**
 * Swaps the refresh cookie for a new access token. Requests that fail together share one refresh,
 * since each refresh replaces the cookie the others would be sending.
 */
function refreshSession(): Promise<Me> {
  refreshing ??= request<AuthResponse>('POST', '/api/auth/refresh')
    .then(keepAccess)
    .catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) access = null
      throw e
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

/** Forgets the access token. For sign-out, and for tests. */
export function clearAccess() {
  access = null
}

/** The one place the app talks to the API. */
export const api = {
  /**
   * Finds out who is using the app after a page load: an account through the refresh cookie, or
   * else a guest through the guest cookie. 401 when there is neither.
   */
  restoreSession: async (signal?: AbortSignal): Promise<Me> => {
    try {
      return await refreshSession()
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e
    }
    return request<Me>('GET', '/api/me', { signal })
  },
  /** A guest who calls this becomes the account and keeps their follows. 409 when the email is taken. */
  register: (email: string, password: string) =>
    request<AuthResponse>('POST', '/api/auth/register', { body: { email, password } }).then(keepAccess),
  /** 401 for a wrong email or password. */
  login: (email: string, password: string) =>
    request<AuthResponse>('POST', '/api/auth/login', { body: { email, password } }).then(keepAccess),
  /** Forgets the token even when the request fails, so the person is signed out on this device. */
  logout: () => request<void>('POST', '/api/auth/logout').finally(clearAccess),
  /** 400 when the link has expired or was already used. */
  confirmEmail: (token: string) => request<void>('POST', '/api/auth/confirm-email', { body: { token } }),
  resendConfirmation: () => request<void>('POST', '/api/auth/resend-confirmation'),
  /** For the SignalR connection, which asks each time it connects. Empty for guests. */
  getHubToken: async (): Promise<string> => {
    if (access && access.expiresAt - Date.now() < refreshMargin) {
      // If this fails the hub drops the connection, and the dashboard shows it is offline.
      await refreshSession().catch(() => {})
    }
    return access?.token ?? ''
  },
  /** 401 when there is no session yet. */
  getMe: (signal?: AbortSignal) => request<Me>('GET', '/api/me', { signal }),
  /** Sets the guest cookie. Returns the current user if there already is a session. */
  startGuest: () => request<Me>('POST', '/api/guest'),
  getDashboard: (signal?: AbortSignal) => request<Dashboard>('GET', '/api/dashboard', { signal }),
  getDemoOutage: (signal?: AbortSignal) => request<DemoOutage>('GET', '/api/demo/outage', { signal }),
  /** 409 when an outage is already running or the demo is cooling down. */
  startDemoOutage: () => request<DemoOutage>('POST', '/api/demo/outage'),
  /** 404 when no outage is running. */
  resolveDemoOutage: () => request<DemoOutage>('DELETE', '/api/demo/outage'),
  getCatalog: ({ search, category }: CatalogQuery, signal?: AbortSignal) => {
    const query = new URLSearchParams()
    if (search) query.set('search', search)
    if (category) query.set('category', category)
    const suffix = query.size > 0 ? `?${query}` : ''
    return request<Catalog>('GET', `/api/catalog${suffix}`, { signal })
  },
  /** 404 when the vendor isn't in the catalog. */
  getCatalogVendor: (vendorId: string, signal?: AbortSignal) =>
    request<CatalogVendorDetail>('GET', `/api/catalog/${encodeURIComponent(vendorId)}`, { signal }),
  /**
   * Follows exactly these components, or all of them when given null. 409 at the follow limit,
   * 404 when the vendor left the catalog, 400 when a component isn't the vendor's any more.
   */
  setFollows: (vendorId: string, componentIds: string[] | null) =>
    request<CatalogVendorDetail>('PUT', `/api/follows/${encodeURIComponent(vendorId)}`, {
      body: componentIds === null ? {} : { componentIds },
    }),
  unfollow: (vendorId: string) => request<void>('DELETE', `/api/follows/${encodeURIComponent(vendorId)}`),
  /** The status pages this user added by URL and still follows. */
  getCustomPages: (signal?: AbortSignal) => request<CustomPages>('GET', '/api/custom-pages', { signal }),
  /**
   * Looks for a feed at the URL and lists what it has, saving nothing. Can take up to 30 seconds.
   * 403 for guests, 422 with a reason when no feed can be read there, 503 when the check didn't finish.
   */
  previewCustomPage: (url: string, signal?: AbortSignal) =>
    request<CustomPagePreview>('POST', '/api/custom-pages/preview', { body: { url }, signal }),
  /**
   * Finds the feed again and follows all of it. The same errors as the preview, plus 409 when the
   * page is in the catalog (with its `vendorId`) or a limit is reached.
   */
  addCustomPage: (url: string, signal?: AbortSignal) =>
    request<CatalogVendorDetail>('POST', '/api/custom-pages', { body: { url }, signal }),
  /** 404 when the incident doesn't exist or the user may not see it. */
  getIncident: (incidentId: string, signal?: AbortSignal) =>
    request<Incident>('GET', `/api/incidents/${encodeURIComponent(incidentId)}`, { signal }),
}
