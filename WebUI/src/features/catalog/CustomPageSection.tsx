import type { FormEvent } from 'react'
import type { CustomPage, CustomPagePreview } from '../../api/types'
import { StatusPill } from '../../components/StatusPill'
import { initialsOf } from '../dashboard/format'
import { externalUrl, followSummary, pickerButtonId } from './catalogLabels'
import type { UseCustomPages } from './useCustomPages'
import type { VendorRef } from './useCatalog'

interface Props extends UseCustomPages {
  isGuest: boolean
  /** True while the catalog is saving a follow change, so the page buttons wait for it. */
  catalogBusy?: boolean
  onCreateAccount?: () => void
  /** Follows a catalog vendor the preview pointed to. */
  onFollowCatalogVendor: (vendor: VendorRef) => void
  /** Opens the component picker for a page the user already follows. */
  onOpenPicker: (vendor: VendorRef) => void
}

const urlFieldId = 'custom-page-url'
const problemId = 'custom-page-problem'

/** "Add a custom status page" from design screen 3: type a URL, see what we found, then add it. */
export function CustomPageSection(props: Props) {
  const { isGuest, onCreateAccount } = props
  return (
    <section className="custom-pages" aria-labelledby="custom-pages-heading">
      <div className="custom-pages__heading">
        <h2 id="custom-pages-heading">Add a custom status page</h2>
        <span className="custom-pages__badge">Needs an account</span>
      </div>
      {isGuest ? (
        <div className="custom-pages__guest">
          <p>Create an account to add a status page that isn't in the catalog. It's free and keeps what you follow.</p>
          <button type="button" className="button button--primary" onClick={onCreateAccount}>
            Create account
          </button>
        </div>
      ) : (
        <AccountForm {...props} />
      )}
      <p className="custom-pages__note">
        Only pages that publish Statuspage JSON or an RSS or Atom feed can be added. If several people add the same
        page, it's still polled only once.
      </p>
    </section>
  )
}

function AccountForm({
  pages,
  loadFailed,
  reload,
  url,
  setUrl,
  step,
  problem,
  announcement,
  check,
  add,
  catalogBusy = false,
  onCreateAccount,
  onFollowCatalogVendor,
  onOpenPicker,
}: Props) {
  const checking = step.kind === 'checking'
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    check()
  }

  return (
    <>
      <form className="custom-pages__form" onSubmit={onSubmit}>
        <label htmlFor={urlFieldId}>Status page URL</label>
        <div className="custom-pages__row">
          <input
            id={urlFieldId}
            type="text"
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            placeholder="https://status.example.com"
            maxLength={2048}
            value={url}
            aria-describedby={problem ? problemId : undefined}
            aria-invalid={problem?.kind === 'notFound' || problem?.kind === 'invalid' ? true : undefined}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button type="submit" className="button" disabled={checking || step.kind === 'adding'}>
            {checking ? 'Checking...' : 'Detect format'}
          </button>
        </div>
      </form>

      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>

      {checking && <p className="custom-pages__wait">Looking for a feed. This can take up to 30 seconds.</p>}

      {(step.kind === 'found' || step.kind === 'adding') && (
        <DetectionSteps format={step.preview.format} count={step.preview.components.length} />
      )}
      {problem?.kind === 'notFound' && problem.reason === 'notAFeed' && <DetectionSteps format={null} count={0} />}

      {problem && (
        <div id={problemId} className="catalog__error" role="alert">
          <p>{problem.message}</p>
          {problem.kind === 'guest' && (
            <button type="button" className="button button--primary" onClick={onCreateAccount}>
              Create account
            </button>
          )}
          {problem.kind === 'inCatalog' && problem.vendorId && (
            <button
              type="button"
              className="button"
              disabled={catalogBusy}
              onClick={() => onFollowCatalogVendor({ id: problem.vendorId!, name: previewName(step) })}
            >
              Follow it from the catalog
            </button>
          )}
        </div>
      )}

      {(step.kind === 'found' || step.kind === 'adding') && (
        <Preview
          preview={step.preview}
          adding={step.kind === 'adding'}
          atLimit={pages !== null && pages.pages.length >= pages.limit}
          catalogBusy={catalogBusy}
          onAdd={add}
          onFollowCatalogVendor={onFollowCatalogVendor}
          onOpenPicker={onOpenPicker}
        />
      )}

      {loadFailed && (
        <div className="catalog__error" role="alert">
          <p>We couldn't load the pages you added.</p>
          <button type="button" className="button" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {pages && pages.pages.length > 0 && (
        <YourPages pages={pages.pages} limit={pages.limit} busy={catalogBusy} onOpenPicker={onOpenPicker} />
      )}
    </>
  )
}

function previewName(step: UseCustomPages['step']): string {
  return step.kind === 'found' || step.kind === 'adding' ? step.preview.name : 'this page'
}

/** The design's two boxes: which formats we tried, in order, and what each found. */
function DetectionSteps({ format, count }: { format: CustomPagePreview['format'] | null; count: number }) {
  const found = `Found, ${count} ${count === 1 ? 'component' : 'components'}`
  const statuspage = format === 'statuspage' ? found : 'Not found'
  // Statuspage JSON wins when both exist, so RSS is only tried after it wasn't found.
  const rss = format === 'rss' ? found : format === 'statuspage' ? 'Not needed' : 'Not found'
  return (
    <ol className="custom-pages__steps" aria-label="Formats we looked for">
      <li data-found={format === 'statuspage'}>
        <span>Statuspage JSON</span>
        <b>{statuspage}</b>
      </li>
      <li data-found={format === 'rss'}>
        <span>RSS or Atom feed</span>
        <b>{rss}</b>
      </li>
    </ol>
  )
}

function Preview({
  preview,
  adding,
  atLimit,
  catalogBusy,
  onAdd,
  onFollowCatalogVendor,
  onOpenPicker,
}: {
  preview: CustomPagePreview
  adding: boolean
  atLimit: boolean
  catalogBusy: boolean
  onAdd: () => void
  onFollowCatalogVendor: (vendor: VendorRef) => void
  onOpenPicker: (vendor: VendorRef) => void
}) {
  const link = externalUrl(preview.statusPageUrl)
  const count = preview.components.length
  return (
    <div className="custom-pages__preview" aria-label={`What ${preview.name} lists`} role="group">
      <div className="custom-pages__preview-title">
        <h3>{preview.name}</h3>
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer">
            Open their status page
          </a>
        )}
      </div>
      <ul className="custom-pages__components">
        {preview.components.map((component, index) => (
          // Names can repeat on a page, so the position keeps keys apart.
          <li key={`${index}-${component.name}`}>
            <span>{component.name}</span>
            <StatusPill status={component.status} />
          </li>
        ))}
      </ul>
      {preview.catalogVendorId ? (
        <div className="custom-pages__actions">
          <p>This page is already in the catalog.</p>
          <button
            type="button"
            className="button button--primary"
            disabled={catalogBusy}
            onClick={() => onFollowCatalogVendor({ id: preview.catalogVendorId!, name: preview.name })}
          >
            Follow it from the catalog
          </button>
        </div>
      ) : preview.followingVendorId ? (
        <div className="custom-pages__actions">
          <p>You already follow this page.</p>
          <button
            type="button"
            className="button"
            disabled={catalogBusy}
            onClick={() => onOpenPicker({ id: preview.followingVendorId!, name: preview.name })}
          >
            Choose components
          </button>
        </div>
      ) : (
        <div className="custom-pages__actions">
          <p>
            {atLimit
              ? "You've added as many of your own pages as you can. Unfollow one to add another."
              : 'Adding follows every component. You can narrow it down right after.'}
          </p>
          <button type="button" className="button button--primary" disabled={adding || atLimit} onClick={onAdd}>
            {adding ? 'Adding...' : `Add and follow ${count} ${count === 1 ? 'component' : 'components'}`}
          </button>
        </div>
      )}
    </div>
  )
}

function YourPages({
  pages,
  limit,
  busy,
  onOpenPicker,
}: {
  pages: CustomPage[]
  limit: number
  busy: boolean
  onOpenPicker: (vendor: VendorRef) => void
}) {
  return (
    <div className="custom-pages__yours">
      <h3>
        Your pages{' '}
        <span>
          {pages.length} of {limit}
        </span>
      </h3>
      <ul className="catalog__tiles">
        {pages.map((page) => {
          const link = externalUrl(page.statusPageUrl)
          return (
            <li key={page.id} className="catalog-tile" data-following="true">
              <div className="catalog-tile__row">
                <span className="catalog-tile__initials" aria-hidden="true">
                  {initialsOf(page.name)}
                </span>
                <div className="catalog-tile__title">
                  <h4>{page.name}</h4>
                  <p>{followSummary(page)}</p>
                  {link && (
                    <p>
                      <a href={link} target="_blank" rel="noopener noreferrer">
                        Status page
                      </a>
                    </p>
                  )}
                </div>
                <button
                  id={pickerButtonId(page.id)}
                  type="button"
                  className="button catalog-tile__following"
                  aria-label={`Following ${page.name}, choose components`}
                  disabled={busy}
                  onClick={() => onOpenPicker({ id: page.id, name: page.name })}
                >
                  Following
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
