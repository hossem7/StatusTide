import type { CatalogVendor, CatalogVendorDetail, CustomPage, CustomPagePreview } from '../api/types'

// Sample catalog for tests only. Acme Cloud is our demo vendor; Nimbus is made up. Never use real
// vendors here.

export const acmeTile = {
  id: '0199e0a0-0000-7000-8000-000000000001',
  slug: 'acme-cloud',
  name: 'Acme Cloud (demo)',
  category: 'cloud',
  statusPageUrl: '/vendors/acme-cloud',
  componentCount: 4,
  followedComponentCount: 4,
} satisfies CatalogVendor

export const nimbusTile = {
  id: '0199e0a0-0000-7000-8000-000000000002',
  slug: 'nimbus',
  name: 'Nimbus',
  category: 'developerTools',
  statusPageUrl: 'https://status.nimbus.example',
  componentCount: 6,
  followedComponentCount: 0,
} satisfies CatalogVendor

export const acmeDetail = {
  id: acmeTile.id,
  name: acmeTile.name,
  statusPageUrl: acmeTile.statusPageUrl,
  components: [
    { id: 'a1', name: 'API', status: 'operational', followed: true },
    { id: 'a2', name: 'Dashboard', status: 'operational', followed: true },
    { id: 'a3', name: 'Managed Database', status: 'operational', followed: false },
  ],
} satisfies CatalogVendorDetail

// A page someone added by URL. The host is made up under .example, like every custom page in tests.
export const nimbusMailPage = {
  id: '0199e0a0-0000-7000-8000-000000000010',
  name: 'status.nimbusmail.example',
  feedUrl: 'https://status.nimbusmail.example/api/v2/summary.json',
  statusPageUrl: 'https://status.nimbusmail.example/',
  format: 'statuspage',
  componentCount: 3,
  followedComponentCount: 2,
} satisfies CustomPage

export const nimbusMailPreview = {
  feedUrl: nimbusMailPage.feedUrl,
  statusPageUrl: nimbusMailPage.statusPageUrl,
  name: nimbusMailPage.name,
  format: 'statuspage',
  components: [
    { name: 'SMTP relay', status: 'operational' },
    { name: 'Webhooks', status: 'degradedPerformance' },
    { name: 'Web app', status: 'operational' },
  ],
  catalogVendorId: null,
  followingVendorId: null,
} satisfies CustomPagePreview

export const nimbusMailDetail = {
  id: nimbusMailPage.id,
  name: nimbusMailPage.name,
  statusPageUrl: nimbusMailPage.statusPageUrl,
  components: [
    { id: 'n1', name: 'SMTP relay', status: 'operational', followed: true },
    { id: 'n2', name: 'Web app', status: 'operational', followed: true },
    { id: 'n3', name: 'Webhooks', status: 'degradedPerformance', followed: true },
  ],
} satisfies CatalogVendorDetail
