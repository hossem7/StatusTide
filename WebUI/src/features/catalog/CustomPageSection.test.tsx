import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { nimbusMailPage, nimbusMailPreview } from '../../test/sampleCatalog'
import { CustomPageSection } from './CustomPageSection'
import type { UseCustomPages } from './useCustomPages'

const checkedUrl = 'status.nimbusmail.example'

function renderSection(overrides: Partial<UseCustomPages> = {}, extra: { isGuest?: boolean; catalogBusy?: boolean } = {}) {
  const props = {
    pages: { pages: [], limit: 10 },
    loadFailed: false,
    reload: vi.fn(),
    url: '',
    setUrl: vi.fn(),
    step: { kind: 'idle' },
    problem: null,
    announcement: '',
    check: vi.fn(),
    add: vi.fn(),
    onCreateAccount: vi.fn(),
    onFollowCatalogVendor: vi.fn(),
    onOpenPicker: vi.fn(),
    isGuest: false,
    ...overrides,
    ...extra,
  } satisfies Parameters<typeof CustomPageSection>[0]
  render(<CustomPageSection {...props} />)
  return props
}

const foundStep = { kind: 'found', url: checkedUrl, preview: nimbusMailPreview } as const

describe('CustomPageSection', () => {
  it('asks guests to create an account instead of showing the form', async () => {
    const { onCreateAccount } = renderSection({}, { isGuest: true })

    expect(screen.queryByLabelText('Status page URL')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(onCreateAccount).toHaveBeenCalled()
  })

  it('checks the typed address on submit', async () => {
    const { setUrl, check } = renderSection({ url: checkedUrl })

    await userEvent.type(screen.getByLabelText('Status page URL'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Detect format' }))

    expect(setUrl).toHaveBeenCalledWith(`${checkedUrl}x`)
    expect(check).toHaveBeenCalled()
  })

  it('says a check is running and waits for it', () => {
    renderSection({ url: checkedUrl, step: { kind: 'checking', url: checkedUrl } })

    expect(screen.getByRole('button', { name: 'Checking...' })).toBeDisabled()
    expect(screen.getByText(/can take up to 30 seconds/)).toBeInTheDocument()
  })

  it('shows which format was found and what the page lists', async () => {
    const { add } = renderSection({ step: foundStep })

    const steps = within(screen.getByRole('list', { name: 'Formats we looked for' })).getAllByRole('listitem')
    expect(steps[0]).toHaveTextContent('Statuspage JSONFound, 3 components')
    expect(steps[1]).toHaveTextContent('RSS or Atom feedNot needed')
    const preview = screen.getByRole('group', { name: `What ${nimbusMailPreview.name} lists` })
    expect(within(preview).getByText('Webhooks')).toBeInTheDocument()
    expect(within(preview).getByRole('link', { name: 'Open their status page' })).toHaveAttribute(
      'href',
      nimbusMailPreview.statusPageUrl,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Add and follow 3 components' }))
    expect(add).toHaveBeenCalled()
  })

  it('shows an RSS feed as found after Statuspage JSON was not', () => {
    renderSection({ step: { ...foundStep, preview: { ...nimbusMailPreview, format: 'rss' } } })

    const steps = within(screen.getByRole('list', { name: 'Formats we looked for' })).getAllByRole('listitem')
    expect(steps[0]).toHaveTextContent('Not found')
    expect(steps[1]).toHaveTextContent('Found, 3 components')
  })

  it('never links to a status page address that is not http or https', () => {
    renderSection({ step: { ...foundStep, preview: { ...nimbusMailPreview, statusPageUrl: 'javascript:alert(1)' } } })

    expect(screen.queryByRole('link', { name: 'Open their status page' })).not.toBeInTheDocument()
  })

  it('sends a page that is in the catalog to the catalog', async () => {
    const { onFollowCatalogVendor } = renderSection({
      step: { ...foundStep, preview: { ...nimbusMailPreview, catalogVendorId: 'v1' } },
    })

    expect(screen.queryByRole('button', { name: /^Add and follow/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Follow it from the catalog' }))

    expect(onFollowCatalogVendor).toHaveBeenCalledWith({ id: 'v1', name: nimbusMailPreview.name })
  })

  it('opens the picker for a page the user already follows', async () => {
    const { onOpenPicker } = renderSection({
      step: { ...foundStep, preview: { ...nimbusMailPreview, followingVendorId: nimbusMailPage.id } },
    })

    await userEvent.click(screen.getByRole('button', { name: 'Choose components' }))

    expect(onOpenPicker).toHaveBeenCalledWith({ id: nimbusMailPage.id, name: nimbusMailPreview.name })
  })

  it("can't add another page at the limit", () => {
    renderSection({ step: foundStep, pages: { pages: [nimbusMailPage], limit: 1 } })

    expect(screen.getByRole('button', { name: 'Add and follow 3 components' })).toBeDisabled()
    expect(screen.getByText(/Unfollow one to add another/)).toBeInTheDocument()
  })

  it("shows the reason no feed was found, with both formats tried", () => {
    renderSection({
      url: checkedUrl,
      problem: { kind: 'notFound', reason: 'notAFeed', message: 'That page has no feed we can read.' },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('That page has no feed we can read.')
    expect(screen.getByLabelText('Status page URL')).toHaveAttribute('aria-invalid', 'true')
    const steps = within(screen.getByRole('list', { name: 'Formats we looked for' })).getAllByRole('listitem')
    expect(steps.map((s) => s.textContent)).toEqual(['Statuspage JSONNot found', 'RSS or Atom feedNot found'])
  })

  it('offers sign-up when the server says the session is a guest', async () => {
    const { onCreateAccount } = renderSection({
      problem: { kind: 'guest', message: 'Create an account to add your own status pages.' },
    })

    await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Create account' }))

    expect(onCreateAccount).toHaveBeenCalled()
  })

  it('lists the pages the user added and opens their picker', async () => {
    const { onOpenPicker } = renderSection({ pages: { pages: [nimbusMailPage], limit: 10 } })

    expect(screen.getByText('1 of 10')).toBeInTheDocument()
    expect(screen.getByText('2 of 3 components')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: `Following ${nimbusMailPage.name}, choose components` }))

    expect(onOpenPicker).toHaveBeenCalledWith({ id: nimbusMailPage.id, name: nimbusMailPage.name })
  })

  it('offers a retry when the list fails to load', async () => {
    const { reload } = renderSection({ pages: null, loadFailed: true })

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(reload).toHaveBeenCalled()
  })
})
