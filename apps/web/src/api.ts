/**
 * The API base. Empty VITE_API_URL means "this site's own /api/v1", which Vite forwards to the
 * API in development (vite.config.ts) and the web host forwards in production. Set VITE_API_URL
 * to a full address only when the API is on another domain that lists this site in WEB_ORIGIN.
 */
export const API = import.meta.env.VITE_API_URL || '/api/v1';

type ApiListing = {
  id: string;
  ownerId?: string;
  dealType?: string | null;
  attributes?: Record<string, DetailValue> | null;
  bathroomType?: string | null;
  kitchen?: string | null;
  waterSource?: string | null;
  power?: string | null;
  hasFence?: boolean | null;
  furnished?: boolean | null;
  advanceMonths?: number | null;
  bedrooms?: number | null;
  verification?: {
    level: string;
    decidedAt: string | null;
    expiresAt: string | null;
    checks: Array<{ key: string; at: string | null }>;
  } | null;
  owner?: { name: string | null; initials: string; phoneConfirmed: boolean; publishedAt: string };
  viewer?: { signedIn: boolean; saved: boolean; isOwner: boolean };
  /** REQ-SEO-001: the stable address to share, /l/{county}/{community}/{slug}-{id}. */
  sharePath?: string;
  title: string;
  description?: string;
  priceAmountMinor?: string | number;
  currency?: string;
  pricePeriod?: string;
  status?: string;
  verificationLevel?: string;
  lastConfirmedAt?: string | null;
  category?: string | { key?: string; label?: string };
  county?: { id?: string; name?: string } | null;
  district?: { id?: string; name?: string } | null;
  community?: {
    id?: string;
    name?: string;
    district?: { name?: string; county?: { name?: string } };
  } | null;
  lat?: number | null;
  lng?: number | null;
  pinApproximate?: boolean;
  media?: Array<{ secureUrl?: string | null; thumbUrl?: string | null; url?: string; kind?: string }>;
  /** In search: the price in the currency the reader filtered by, converted with the admin rate (shown "≈"). */
  approxPrice?: { currency: string; amountMinor: string } | null;
  /** Pay-to-post: shown first in "Most relevant" and labelled. */
  paidPlacement?: boolean;
  /** Promotions: a featured slot, labelled; never changes the rank. */
  featured?: boolean;
};

export type ListingQuery = {
  q?: string;
  category?: string;
  sort?: string;
  priceMin?: string;
  priceMax?: string;
  currency?: string;
  bedrooms?: string;
  bathroomType?: string;
  waterSource?: string;
  power?: string;
  hasFence?: string;
  kitchen?: string;
  dealType?: string;
  furnished?: string;
  verifiedOnly?: string;
  communityId?: string;
  districtId?: string;
  countyId?: string;
  page?: string;
  limit?: string;
};

export type Listing = ReturnType<typeof normalizeListing>;

function normalizeListing(raw: ApiListing) {
  return {
    ...raw,
    category: typeof raw.category === 'string' ? raw.category : raw.category?.label,
    categoryKey: typeof raw.category === 'string' ? undefined : raw.category?.key,
    community: raw.community?.name ?? '',
    district: raw.district?.name ?? raw.community?.district?.name ?? '',
    county: raw.county?.name ?? raw.community?.district?.county?.name ?? '',
    media: (raw.media ?? [])
      .filter((item) => item.kind !== 'video')
      .map((item) => ({ url: item.secureUrl || item.url || undefined, thumbUrl: item.thumbUrl || item.secureUrl || item.url || undefined })),
  };
}

/** An API error with the stable problem code, e.g. invalid_code, rate_limited, locked. */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    public retryAfter: number | null = null,
    public fields: Array<{ field: string; code: string; message: string }> = [],
    /** The whole problem body, for errors that carry more (an account decision's reason, an appeal token). */
    public data: Record<string, any> = {},
  ) {
    super(message);
  }
}

// The CSRF token lives in memory; the API returns it from GET /auth/csrf and on sign-in.
let csrfToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

async function loadCsrf(): Promise<string | null> {
  try {
    const response = await fetch(`${API}/auth/csrf`, { credentials: 'include' });
    if (response.ok) csrfToken = (await response.json()).csrfToken ?? null;
  } catch {
    // Offline: the next request reports the problem.
  }
  return csrfToken;
}

/**
 * Renew the 15-minute access cookie with the refresh cookie. One refresh at a time: the API
 * treats a refresh token used twice as stolen and ends the session.
 */
function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      const token = csrfToken ?? (await loadCsrf());
      const response = await fetch(`${API}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: token ? { 'X-CSRF-Token': token } : {},
      });
      if (!response.ok) return false;
      const data = await response.json();
      if (data?.csrfToken) csrfToken = data.csrfToken;
      return true;
    })()
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** A file sent as the request body (development photo uploads). */
  raw?: Blob;
  headers?: Record<string, string>;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  if (method !== 'GET' && !csrfToken) await loadCsrf();

  const send = () =>
    fetch(path.startsWith('http') ? path : `${API}${path}`, {
      method,
      credentials: 'include',
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.raw ? { 'Content-Type': options.raw.type || 'application/octet-stream' } : {}),
        ...(method !== 'GET' && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        ...(options.headers ?? {}),
      },
      body: options.raw ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
    });

  let response: Response;
  try {
    response = await send();
    if (response.status === 401 && !path.includes('/auth/') && (await refreshSession())) response = await send();
  } catch {
    throw new ApiError('Check your internet connection and try again.', 0, 'network_error');
  }

  if (!response.ok) {
    let body: any = null;
    try {
      body = await response.json();
    } catch {
      // Not JSON: keep the general message.
    }
    if (response.status === 403 && body?.code === 'csrf_failed' && !path.startsWith('/auth/csrf')) {
      csrfToken = null;
    }
    const retry = Number(response.headers.get('Retry-After'));
    throw new ApiError(
      body?.detail || 'The request could not be completed.',
      response.status,
      body?.code || 'error',
      Number.isFinite(retry) && retry > 0 ? retry : null,
      body?.errors ?? [],
      body && typeof body === 'object' ? body : {},
    );
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (data?.csrfToken) csrfToken = data.csrfToken;
  return data as T;
}

// ---------- Sign-in (REQ-AUTH-001) ----------

export type Me = {
  id: string;
  phone: string;
  displayName: string | null;
  whatsappPhone: string | null;
  roles: string[];
  needsProfile: boolean;
  status: string;
};

export type CodeSent = { sent: true; channel: 'sms' | 'whatsapp'; to: string; expiresInSeconds: number; resendAfterSeconds: number };

export const requestCode = (phone: string, ageConfirmed: boolean, channel: 'sms' | 'whatsapp' = 'sms') =>
  request<CodeSent>('/auth/otp/request', { method: 'POST', body: { phone, channel, ageConfirmed } });

export const verifyCode = (phone: string, code: string) =>
  request<{ user: Me; isNew: boolean }>('/auth/otp/verify', { method: 'POST', body: { phone, code } });

/** The signed-in user, or null when nobody is signed in. */
export async function getMe(): Promise<Me | null> {
  try {
    return (await request<{ user: Me }>('/users/me')).user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export const updateProfile = (changes: { displayName?: string; whatsappPhone?: string | null }) =>
  request<{ user: Me }>('/users/me', { method: 'PATCH', body: changes });

export async function signOut() {
  await request<void>('/auth/logout', { method: 'POST' });
  csrfToken = null;
}

export type ExchangeRateInfo = { pair: string; rate: number; effectiveAt: string; source?: string };

/** Search (REQ-SRCH-001): one page of ranked results; pass nextCursor back for the next page. */
export async function getListings(params: ListingQuery & { cursor?: string } = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    const clean = (value ?? '').trim();
    if (clean) query.set(key, clean);
  });

  const suffix = query.size ? `?${query.toString()}` : '';
  const response = await request<{ data: ApiListing[]; nextCursor: string | null; hasMore: boolean; total: number; rate: ExchangeRateInfo | null }>(`/listings${suffix}`);
  return {
    items: (response.data ?? []).map(normalizeListing),
    total: response.total ?? response.data?.length ?? 0,
    nextCursor: response.nextCursor ?? null,
    hasMore: Boolean(response.hasMore),
    rate: response.rate ?? null,
  };
}

// ---------- USD/LRD reference rate (REQ-CUR-001) ----------

export const getLatestRate = async () => (await request<{ item: ExchangeRateInfo | null }>('/exchange-rates/latest')).item;
export const getRateHistory = () =>
  request<{ current: ExchangeRateInfo | null; stale: boolean; ageDays: number | null; items: Array<{ id: string; rate: number; source: string; effectiveAt: string }> }>('/admin/exchange-rates');
export const setRate = (rate: number, source: string) => request<{ item: ExchangeRateInfo }>('/admin/exchange-rates', { method: 'PUT', body: { rate, source } });

export async function getListing(id: string) {
  const response = await request<{ item: ApiListing }>(
    `/listings/${encodeURIComponent(id)}`,
  );
  return { item: response.item ? normalizeListing(response.item) : null };
}

// ---------- Gazetteer (County › District › Community) ----------

export type Place = { id: string; name: string; aliases: string[]; lat: number | null; lng: number | null };
export type County = Place & { districtCount: number };
export type District = Place & { countyId: string; communityCount: number };
export type Community = Place & { districtId: string; matchedAlias?: string; addedByLister?: boolean };
export type CommunityHit = Place & {
  matchedAlias?: string;
  district: { id: string; name: string };
  county: { id: string; name: string };
};

// Locations change rarely (the API caches them for an hour), so keep each answer for the session.
const placeCache = new Map<string, Promise<unknown>>();
function cached<T>(path: string): Promise<T> {
  if (!placeCache.has(path)) {
    const pending = request<T>(path).catch((error) => {
      placeCache.delete(path);
      throw error;
    });
    placeCache.set(path, pending);
  }
  return placeCache.get(path) as Promise<T>;
}

export async function getCounties() {
  return (await cached<{ items: County[] }>('/locations/counties')).items;
}

export async function getDistricts(countyId: string) {
  return (await cached<{ items: District[] }>(`/locations/counties/${encodeURIComponent(countyId)}/districts`)).items;
}

export async function getCommunities(districtId: string) {
  return (await cached<{ items: Community[] }>(`/locations/districts/${encodeURIComponent(districtId)}/communities`)).items;
}

/** Find communities by name or local spelling ("Redlight" finds Red Light). */
/** Site settings: the launch pilot county (null when every county is open). */
/** Site settings: the pilot county and the names of switched-on features (switched-off ones are never named). */
export const getConfig = () => request<{ pilotCounty: { id: string; name: string } | null; features: string[]; links?: Record<string, string> }>('/config');

/** Add a community missing from a district. Returns the existing one when the name is already there. */
export const addCommunity = (districtId: string, name: string) =>
  request<{ item: Community; existing: boolean }>('/locations/communities', { method: 'POST', body: { districtId, name } });

export async function searchCommunities(q: string, countyId?: string) {
  const query = new URLSearchParams({ q, limit: '8' });
  if (countyId) query.set('countyId', countyId);
  return (await request<{ items: CommunityHit[] }>(`/locations/communities?${query}`)).items;
}

// ---------- Contact (REQ-CON-001) ----------

export type Contact = { name: string | null; phone: string; whatsapp: string; callUrl: string; whatsappUrl: string };

/** The owner's number. Needs sign-in; the number is never part of the listing page itself. */
export const revealContact = async (listingId: string) =>
  (await request<{ contact: Contact }>(`/listings/${encodeURIComponent(listingId)}/contact-reveal`, { method: 'POST' })).contact;

/** Count a Call or WhatsApp tap for the owner's dashboard. Never blocks the call itself. */
export const recordTap = (listingId: string, kind: 'call_tap' | 'whatsapp_tap') =>
  request<void>('/contact-events', { method: 'POST', body: { listingId, kind } }).catch(() => undefined);

// ---------- Saved rooms and contact history (REQ-FAV-001) ----------

export type ListingSummary = {
  id: string;
  title: string;
  priceAmountMinor: string;
  currency: string;
  pricePeriod: string;
  status: string;
  verificationLevel: string;
  lastConfirmedAt: string | null;
  community: { id: string; name: string } | null;
  district: { id: string; name: string } | null;
  county: { id: string; name: string } | null;
  media: Array<{ secureUrl: string | null }>;
  available: boolean;
  rented: boolean;
};

export const getFavorites = async () =>
  (await request<{ items: Array<{ listingId: string; savedAt: string; listing: ListingSummary }> }>('/favorites')).items;

export const saveFavorite = (listingId: string) => request<{ saved: true }>(`/favorites/${encodeURIComponent(listingId)}`, { method: 'PUT' });

export const removeFavorite = (listingId: string) => request<void>(`/favorites/${encodeURIComponent(listingId)}`, { method: 'DELETE' });

export type ContactHistoryItem = { listingId: string; kind: 'reveal' | 'call_tap' | 'whatsapp_tap' | 'message'; at: string; listing: ListingSummary };

export const getContactHistory = async () => (await request<{ items: ContactHistoryItem[] }>('/users/me/contacts')).items;

// ---------- Reports (REQ-RPT-001) ----------

export type ReportReason = 'scam' | 'wrong_info' | 'already_rented' | 'duplicate' | 'inappropriate' | 'other';

export const reportListing = (listingId: string, reason: ReportReason, note?: string) =>
  request<{ report: { id: string }; listingHidden: boolean; ownerAsked?: boolean; markedUnconfirmed?: boolean }>('/reports', {
    method: 'POST',
    body: { listingId, reason, ...(note?.trim() ? { note: note.trim() } : {}) },
  });

// ---------- Home ----------

export type PopularCommunity = { id: string; name: string; rooms: number; district: { id: string; name: string }; county: { id: string; name: string } };

export const getPopularCommunities = async (limit = 4) =>
  (await request<{ items: PopularCommunity[] }>(`/popular-communities?limit=${limit}`)).items;

// ---------- Categories (REQ-CAT-001) ----------

export type CategoryField = {
  key: string;
  label: string;
  type: 'select' | 'boolean' | 'integer' | 'text';
  required: boolean;
  filterable: boolean;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  maxLength?: number;
};
export type Pricing = { label: string; periods: PricePeriod[]; default: PricePeriod };
export type CategoryInfo = {
  id: number;
  key: string;
  label: string;
  groupKey: string;
  fields: CategoryField[] | null;
  /** How this type is priced; salePricing applies when dealType is "sale". */
  pricing: Pricing;
  salePricing: Pricing;
};

export const getCategories = async () => (await cached<{ items: CategoryInfo[] }>('/categories')).items;

// ---------- My listings (REQ-LST-001) ----------

export type PricePeriod = 'per_month' | 'per_year' | 'per_night' | 'one_time';
export type DetailValue = string | number | boolean | null;

export type OwnerListing = {
  id: string;
  status: string;
  statusLabel: string;
  title: string;
  description: string | null;
  category: { key: string; label: string; fields: CategoryField[] };
  county: { id: string; name: string };
  district: { id: string; name: string } | null;
  community: { id: string; name: string } | null;
  lat: number | null;
  lng: number | null;
  priceAmountMinor: string;
  currency: 'USD' | 'LRD';
  pricePeriod: PricePeriod;
  details: Record<string, DetailValue>;
  media: Array<{ id: string; kind: 'photo' | 'video'; url: string | null; thumbUrl: string | null; sortOrder: number }>;
  version: number;
  verificationLevel: string;
  lastConfirmedAt: string | null;
  confirmDueAt: string | null;
  expiresAt: string | null;
  publishedAt: string | null;
  closedReason: string | null;
  rejection: { reasonCode: string | null; note: string | null; at: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type ListingInput = {
  categoryKey: string;
  countyId: string;
  districtId?: string | null;
  communityId?: string | null;
  lat: number;
  lng: number;
  title: string;
  description: string;
  priceAmountMinor: number;
  currency: 'USD' | 'LRD';
  pricePeriod: PricePeriod;
  details?: Record<string, DetailValue>;
};

type OwnedResponse = { item: OwnerListing; notices: string[] };

export const createListing = (input: ListingInput) => request<OwnedResponse>('/listings', { method: 'POST', body: input });

/** Edits need the version you started from; a newer version on the server answers 412. */
export const updateListing = (id: string, version: number, changes: Partial<ListingInput>) =>
  request<OwnedResponse>(`/listings/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes, headers: { 'If-Match': `"${version}"` } });

export const submitListing = (id: string) => request<OwnedResponse>(`/listings/${encodeURIComponent(id)}/submit`, { method: 'POST' });

export const getMyListings = () => request<{ items: OwnerListing[]; counts: Record<string, number> }>('/me/listings');

export const getMyListing = async (id: string) => (await request<OwnedResponse>(`/me/listings/${encodeURIComponent(id)}`)).item;

export const closeListing = (id: string, reason: 'rented' | 'sold' | 'withdrawn') =>
  request<OwnedResponse>(`/listings/${encodeURIComponent(id)}/close`, { method: 'POST', body: { reason } });

export const deleteListing = (id: string) => request<void>(`/listings/${encodeURIComponent(id)}`, { method: 'DELETE' });

// ---------- Availability (REQ-AVL-001) ----------

/** Ask the owner whether a listing is still free (once a day per listing). */
export const requestAvailability = (id: string) => request<{ requested: true }>(`/listings/${encodeURIComponent(id)}/availability-requests`, { method: 'POST' });

export type ConfirmAnswer = 'available' | 'rented' | 'sold' | 'withdrawn';
export type ConfirmLink = {
  listing: { id: string; title: string; status: string; category: { key: string; label: string }; dealType: string | null; place: string; lastConfirmedAt: string | null };
  expiresAt: string;
};
/** The owner's one-tap link from the SMS; no sign-in needed. */
export const getConfirmLink = (token: string) => request<ConfirmLink>(`/confirm/${encodeURIComponent(token)}`);
export const answerConfirmLink = (token: string, answer: ConfirmAnswer) =>
  request<{ listing: { id: string; status: string }; answer: ConfirmAnswer }>(`/confirm/${encodeURIComponent(token)}`, { method: 'POST', body: { answer } });

export const confirmAvailability = (id: string) => request<OwnedResponse>(`/listings/${encodeURIComponent(id)}/confirm-availability`, { method: 'POST' });

// ---------- Media (REQ-MED-001) ----------

type SignResponse =
  | { mode: 'local'; uploadUrl: string; rules: MediaRules }
  | { mode: 'cloudinary'; uploadUrl: string; fields: Record<string, string | number>; rules: MediaRules };
export type MediaRules = { maxBytes: number; formats: string[]; maxSeconds: number | null; maxEdge: number | null };

export type PreparedMedia = { blob: Blob; kind: 'photo' | 'video'; width?: number; height?: number; hash?: string; duration?: number };

/**
 * Upload one photo or the video: ask the API for a signed upload, send the file straight to
 * Cloudinary (or to the API in development), then return the updated listing.
 */
export async function uploadMedia(listingId: string, media: PreparedMedia): Promise<OwnedResponse> {
  const signed = await request<SignResponse>(`/listings/${encodeURIComponent(listingId)}/media/sign`, { method: 'POST', body: { kind: media.kind } });
  if (media.blob.size > signed.rules.maxBytes) {
    throw new ApiError(media.kind === 'photo' ? 'Photos must be 10 MB or smaller.' : 'The video must be 100 MB or smaller.', 413, 'media.too_large');
  }
  if (signed.mode === 'local') {
    return request<OwnedResponse>(signed.uploadUrl, {
      method: 'POST',
      raw: media.blob,
      headers: {
        ...(media.hash ? { 'X-Image-Hash': media.hash } : {}),
        ...(media.width ? { 'X-Image-Width': String(media.width), 'X-Image-Height': String(media.height ?? 0) } : {}),
      },
    });
  }
  const form = new FormData();
  Object.entries(signed.fields).forEach(([key, value]) => form.append(key, String(value)));
  form.append('file', media.blob);
  let uploaded: any;
  try {
    const response = await fetch(signed.uploadUrl, { method: 'POST', body: form });
    uploaded = await response.json();
    if (!response.ok) throw new Error(uploaded?.error?.message || 'Upload failed');
  } catch (error) {
    throw new ApiError(error instanceof Error ? error.message : 'Upload failed. Try again.', 0, 'upload_failed');
  }
  return request<OwnedResponse>(`/listings/${encodeURIComponent(listingId)}/media`, {
    method: 'POST',
    body: {
      kind: media.kind,
      publicId: uploaded.public_id,
      version: uploaded.version,
      signature: uploaded.signature,
      secureUrl: uploaded.secure_url,
      width: uploaded.width,
      height: uploaded.height,
      bytes: uploaded.bytes,
      format: uploaded.format,
      ...(uploaded.duration ? { duration: uploaded.duration } : {}),
      ...(uploaded.phash ? { phash: String(uploaded.phash) } : media.hash ? { phash: media.hash } : {}),
    },
  });
}

export const deleteMedia = (listingId: string, mediaId: string) =>
  request<OwnedResponse>(`/listings/${encodeURIComponent(listingId)}/media/${encodeURIComponent(mediaId)}`, { method: 'DELETE' });

export const reorderMedia = (listingId: string, ids: string[]) =>
  request<OwnedResponse>(`/listings/${encodeURIComponent(listingId)}/media/order`, { method: 'PUT', body: { ids } });

// ---------- Review (REQ-MOD-001, staff only) ----------

export type AdminOverview = {
  reviewAll: boolean;
  /** REQ-CUR-001: the newest USD/LRD rate; stale when none was set in the last 7 days. */
  rate?: { rate: number | null; source: string | null; effectiveAt: string | null; stale: boolean; ageDays: number | null };
  metrics: Record<
    'users' | 'listings' | 'active' | 'pending' | 'queued' | 'suspended' | 'rejected' | 'verified' | 'certified' | 'openReports' | 'scamAlerts' | 'confirmationsDue' | 'submittedToday',
    number
  >;
};

export type OnBehalf = { agentName: string | null; agentPhone: string; method: string; note: string | null; consentAt: string; confirmation: 'waiting' | 'confirmed' | 'declined' | 'expired'; answeredAt: string | null };

export type QueueItem = {
  onBehalf?: OnBehalf | null;
  id: string;
  title: string;
  status: string;
  category: { key: string; label: string };
  place: string;
  priceAmountMinor: string;
  currency: string;
  pricePeriod: string;
  lister: { id: string; name: string | null; phone: string; memberSince: string };
  photos: number;
  coverUrl: string | null;
  riskFlags: string[];
  openReports: number;
  risk: number;
  waitingSince: string;
  reason: string | null;
};

export type AdminListing = {
  onBehalf?: OnBehalf | null;
  id: string;
  title: string;
  description: string | null;
  status: string;
  category: { key: string; label: string };
  place: { community: string | null; district: string | null; county: string };
  lat: number | null;
  lng: number | null;
  priceAmountMinor: string;
  currency: string;
  pricePeriod: string;
  details: Array<{ key: string; label: string; value: DetailValue; options: Array<{ value: string; label: string }> | null }>;
  media: Array<{ id: string; kind: string; url: string | null; thumbUrl: string | null }>;
  riskFlags: string[];
  lister: { id: string; name: string | null; phone: string; whatsapp: string | null; phoneConfirmed: boolean; memberSince: string; otherListings: number };
  history: Array<{ fromStatus: string | null; toStatus: string; reasonCode: string | null; note: string | null; occurredAt: string }>;
  reports: Array<{ id: string; reason: string; note: string | null; createdAt: string; open: boolean }>;
};

export type ReasonCodes = { approve: Array<{ code: string; label: string }>; reject: Array<{ code: string; label: string }> };

export const getAdminOverview = () => request<AdminOverview>('/admin/overview');
export const getReviewQueue = (status: 'pending' | 'queued' | 'suspended') => request<{ status: string; items: QueueItem[] }>(`/admin/moderation/queue?status=${status}`);
export const getAdminListing = async (id: string) => (await request<{ item: AdminListing }>(`/admin/listings/${encodeURIComponent(id)}`)).item;
export const getReasonCodes = () => cached<ReasonCodes>('/admin/reason-codes');
export const decideListing = (id: string, decision: 'approve' | 'reject', reasonCode: string, note?: string) =>
  request<{ id: string; status: string }>(`/admin/listings/${encodeURIComponent(id)}/${decision}`, {
    method: 'POST',
    body: { reasonCode, ...(note?.trim() ? { note: note.trim() } : {}) },
  });

// ---------- Feedback ----------

export type FeedbackKind = 'idea' | 'problem' | 'praise' | 'other';
export const sendFeedback = (input: { kind: FeedbackKind; message: string; page?: string; contact?: string; website?: string }) =>
  request<{ received: true }>('/feedback', { method: 'POST', body: input });

export type FeedbackItem = {
  id: string;
  kind: FeedbackKind;
  message: string;
  page: string | null;
  contact: string | null;
  status: 'new' | 'read' | 'done';
  from: { name: string | null; phone: string } | null;
  createdAt: string;
  handledAt: string | null;
};
export const getAdminFeedback = (status = '') =>
  request<{ items: FeedbackItem[]; counts: Record<'new' | 'read' | 'done', number> }>(`/admin/feedback${status ? `?status=${status}` : ''}`);
export const setFeedbackStatus = (id: string, status: FeedbackItem['status']) =>
  request<{ item: { id: string; status: string } }>(`/admin/feedback/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } });

// ---------- Communities added by listers (staff review) ----------

export type AddedCommunity = {
  id: string;
  name: string;
  district: { id: string; name: string };
  county: { id: string; name: string };
  addedBy: { name: string | null; phone: string } | null;
  listings: number;
  createdAt: string;
  similar: Array<{ id: string; name: string }>;
};
export const getAddedCommunities = () => request<{ items: AddedCommunity[] }>('/admin/locations/communities/added');
export const reviewCommunity = (id: string, body: { action: 'approve'; name?: string } | { action: 'merge'; intoId: string } | { action: 'remove' }) =>
  request<unknown>(`/admin/locations/communities/${encodeURIComponent(id)}/review`, { method: 'POST', body });

// ---------- Verified and Certified badges (REQ-VER-001) ----------

export type VerificationStatus = 'requested' | 'in_progress' | 'needs_info' | 'approved' | 'rejected' | 'expired' | 'revoked';
export type ProofFile = { id: string; format: string; bytes: number; name: string | null; addedAt: string; deleted: boolean };
export type VerificationRequest = {
  id: string;
  listingId: string;
  level: 'verified' | 'certified';
  status: VerificationStatus;
  proofKind: string | null;
  proofLabel: string | null;
  callSlotAt: string | null;
  reason: { code: string | null; label: string | null; note: string | null } | null;
  decidedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  files: ProofFile[];
  events: Array<{ type: string; at: string }>;
};
export type VerificationScreen = {
  listing: { id: string; title: string; status: string; place: string; priceAmountMinor: string; currency: string; pricePeriod: string; coverUrl: string | null; photos: number; videos: number };
  eligibility: { eligible: boolean; missing: Array<{ code: string; message: string }> };
  badge: { level: 'verified' | 'certified'; decidedAt: string | null; expiresAt: string } | null;
  request: VerificationRequest | null;
  slots: Array<{ startsAt: string; endsAt: string }>;
  proofKinds: Array<{ code: string; label: string }>;
  rules: { maxBytes: number; maxFiles: number; formats: string[]; photosMin: number; photosMax: number; requireVideo: boolean };
};

export const getVerificationScreen = (listingId: string) => request<VerificationScreen>(`/listings/${encodeURIComponent(listingId)}/verification`);

export const requestVerification = async (listingId: string, proofKind: string, callSlotAt: string) =>
  (await request<{ item: VerificationRequest }>('/verifications', { method: 'POST', body: { listingId, proofKind, callSlotAt } })).item;

/** Send one proof file to private storage (Cloudinary in production, the API in development). */
export async function uploadProof(verificationId: string, file: File): Promise<VerificationRequest> {
  type Sign =
    | { mode: 'local'; uploadUrl: string; rules: { maxBytes: number } }
    | { mode: 'cloudinary'; uploadUrl: string; fields: Record<string, string | number>; rules: { maxBytes: number } };
  const signed = await request<Sign>(`/verifications/${encodeURIComponent(verificationId)}/files/sign`, { method: 'POST' });
  if (file.size > signed.rules.maxBytes) throw new ApiError('Each file must be 10 MB or smaller.', 413, 'proof.too_large');
  const name = file.name.replace(/[^\w .-]/g, '').slice(0, 120);
  if (signed.mode === 'local') {
    // Some phones give HEIC photos and PDFs no type; name it from the extension.
    const guessed = /\.pdf$/i.test(file.name) ? 'application/pdf' : /\.hei[cf]$/i.test(file.name) ? 'image/heic' : '';
    const body = file.type ? file : new Blob([file], { type: guessed });
    return (await request<{ item: VerificationRequest }>(signed.uploadUrl, { method: 'POST', raw: body, headers: { 'X-File-Name': name } })).item;
  }
  const form = new FormData();
  Object.entries(signed.fields).forEach(([key, value]) => form.append(key, String(value)));
  form.append('file', file);
  let uploaded: any;
  try {
    const response = await fetch(signed.uploadUrl, { method: 'POST', body: form });
    uploaded = await response.json();
    if (!response.ok) throw new Error(uploaded?.error?.message || 'Upload failed');
  } catch (error) {
    throw new ApiError(error instanceof Error ? error.message : 'Upload failed. Try again.', 0, 'upload_failed');
  }
  return (
    await request<{ item: VerificationRequest }>(`/verifications/${encodeURIComponent(verificationId)}/files`, {
      method: 'POST',
      body: { publicId: uploaded.public_id, version: uploaded.version, signature: uploaded.signature, format: uploaded.format, bytes: uploaded.bytes, name },
    })
  ).item;
}

export type AdminVerificationSummary = {
  id: string;
  status: VerificationStatus;
  level: 'verified' | 'certified';
  proofKind: string | null;
  proofLabel: string | null;
  files: number;
  callSlotAt: string | null;
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
  listing: { id: string; title: string; status: string; category: string; place: string; priceAmountMinor: string; currency: string; pricePeriod: string; coverUrl: string | null; photos: number; hasVideo: boolean };
  lister: { id: string; name: string | null; phone: string };
};
export type AdminVerification = AdminVerificationSummary & {
  reason: { code: string | null; label: string | null; note: string | null };
  checks: Record<string, unknown>;
  listing: AdminVerificationSummary['listing'] & {
    lat: number | null;
    lng: number | null;
    verificationLevel: string;
    media: Array<{ id: string; kind: 'photo' | 'video'; url: string | null; thumbUrl: string | null }>;
  };
  lister: AdminVerificationSummary['lister'] & { whatsapp: string | null; phoneConfirmed: boolean; memberSince: string; otherListings: number };
  proof: ProofFile[];
  events: Array<{ type: string; at: string; note: string | null; by: string }>;
  history: Array<{ id: string; level: string; status: string; decidedAt: string | null; expiresAt: string | null; reasonCode: string | null }>;
  reasons: { reject: Array<{ code: string; label: string }>; revoke: Array<{ code: string; label: string }> };
  visitMaxMetres: number;
  /** Field agents' site visits for this listing (last 90 days). */
  siteVisits?: Array<{ id: string; lat: number | null; lng: number | null; accuracyM: number | null; distanceM: number; photosMatch: boolean; note: string | null; visitedAt: string; by: string }>;
};
export type VerificationChecklist = { photosMatch: boolean; videoMatch: boolean; callCompleted: boolean; proofAccepted: boolean };
type StaffResult = { id: string; status: VerificationStatus; level: string; expiresAt: string | null; listingBadge: string };

export const getVerificationQueue = (status: 'open' | 'approved' | 'closed') =>
  request<{ status: string; items: AdminVerificationSummary[] }>(`/admin/verifications?status=${status}`);
export const getAdminVerification = async (id: string) => (await request<{ item: AdminVerification }>(`/admin/verifications/${encodeURIComponent(id)}`)).item;
export const openProof = (id: string, fileId: string) =>
  request<{ url: string; expiresAt: string; format: string }>(`/admin/verifications/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}/link`, { method: 'POST' });
export const startVerification = (id: string) => request<StaffResult>(`/admin/verifications/${encodeURIComponent(id)}/start`, { method: 'POST' });
export const askForProof = (id: string, note: string) => request<StaffResult>(`/admin/verifications/${encodeURIComponent(id)}/needs-info`, { method: 'POST', body: { note } });
export const approveVerification = (id: string, input: { level: 'verified' | 'certified'; checklist: VerificationChecklist; visit?: { lat: number; lng: number }; note?: string }) =>
  request<StaffResult>(`/admin/verifications/${encodeURIComponent(id)}/approve`, { method: 'POST', body: input });
export const rejectVerification = (id: string, reasonCode: string, note?: string) =>
  request<StaffResult>(`/admin/verifications/${encodeURIComponent(id)}/reject`, { method: 'POST', body: { reasonCode, ...(note ? { note } : {}) } });
export const revokeVerification = (id: string, reasonCode: string, note: string) =>
  request<StaffResult>(`/admin/verifications/${encodeURIComponent(id)}/revoke`, { method: 'POST', body: { reasonCode, note } });

// ---------- Admin security, settings and audit (REQ-ADM-001) ----------

export type MfaStatus = { staff: boolean; required: boolean; enrolled: boolean; verified: boolean; verifiedUntil: string | null; lockedUntil: string | null };
export const getMfaStatus = () => request<MfaStatus>('/auth/mfa/status');
export const startMfaSetup = (code?: string) =>
  request<{ secret: string; otpauthUri: string; account: string; issuer: string }>('/auth/mfa/setup', { method: 'POST', body: code ? { code } : {} });
export const enableMfa = (code: string) => request<{ recoveryCodes: string[]; verifiedUntil: string | null }>('/auth/mfa/enable', { method: 'POST', body: { code } });
export const verifyMfa = (input: { code: string } | { recoveryCode: string }) =>
  request<{ verifiedUntil: string | null; recoveryCodesLeft: number | null }>('/auth/mfa/verify', { method: 'POST', body: input });

export type SettingItem = {
  key: string;
  value: boolean | number | string;
  defaultValue: boolean | number | string;
  type: 'boolean' | 'number' | 'string' | 'date';
  group: string;
  label: string;
  help: string | null;
  min: number | null;
  max: number | null;
  locked: string | null;
  format?: 'url' | 'email' | 'phone' | null;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
};
export const getSettings = () => request<{ items: SettingItem[] }>('/admin/settings');
export const changeSetting = (key: string, input: { value: boolean | number | string; reason: string; version: number; code?: string }) =>
  request<{ key: string; value: boolean | number | string; version: number }>(`/admin/settings/${encodeURIComponent(key)}`, { method: 'PATCH', body: input });

export type AuditEntry = {
  id: string;
  at: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: { id: string; name: string | null; phone: string | null } | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  note: string | null;
  ip: string | null;
  requestId: string;
};
export type AuditFilters = { actor?: string; action?: string; entityType?: string; entityId?: string; from?: string; to?: string };
export async function getAuditLog(filters: AuditFilters, cursor?: string) {
  const query = new URLSearchParams();
  Object.entries({ ...filters, cursor, limit: '50' }).forEach(([key, value]) => value && query.set(key, value.trim()));
  return request<{ data: AuditEntry[]; nextCursor: string | null; hasMore: boolean }>(`/admin/audit-logs?${query}`);
}

// ---------- Notifications (REQ-NOT-001) ----------

export type NotificationSettings = { email: string | null; notifyEmail: boolean; notifyPush: boolean; pushDevices: number; pushAvailable: boolean };
export const getNotificationSettings = () => request<NotificationSettings>('/users/me/notifications');
export const updateNotificationSettings = (changes: { email?: string | null; notifyEmail?: boolean; notifyPush?: boolean }) =>
  request<Pick<NotificationSettings, 'email' | 'notifyEmail' | 'notifyPush'>>('/users/me/notifications', { method: 'PATCH', body: changes });
export const sendTestNotification = () => request<{ channels: string[] }>('/users/me/notifications/test', { method: 'POST' });

const base64ToBytes = (value: string) => {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
};

/** Is push possible in this browser, and is this browser already subscribed? */
export async function pushState(): Promise<'unsupported' | 'blocked' | 'on' | 'off'> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const subscription = await registration?.pushManager.getSubscription();
  return subscription ? 'on' : 'off';
}

/** Ask permission, subscribe this browser and save it on the server. */
export async function enablePush(): Promise<void> {
  const { publicKey } = await request<{ publicKey: string | null }>('/notifications/push-key');
  if (!publicKey) throw new ApiError('Notifications on this device are not set up on the server yet.', 0, 'push.unavailable');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new ApiError('Notifications are blocked. Allow them for this site in the browser settings.', 0, 'push.blocked');
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(publicKey) }));
  await request('/users/me/push-subscriptions', { method: 'POST', body: subscription.toJSON() });
}

export async function disablePush(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await request('/users/me/push-subscriptions', { method: 'DELETE', body: { endpoint: subscription.endpoint } });
  await subscription.unsubscribe();
}

export type MessageLog = {
  status: string;
  providers: { sms: string; email: string; push: string };
  counts: Array<{ status: string; channel: string; count: number }>;
  items: Array<{ id: string; channel: string; template: string; status: string; destination: string | null; subject: string | null; attempts: number; lastError: string | null; createdAt: string; sentAt: string | null }>;
};
export const getMessageLog = (status: 'failed' | 'queued' | 'sent' | 'skipped') => request<MessageLog>(`/admin/notifications?status=${status}`);
export const retryMessage = (id: string) => request<{ sent: number; retried: number; failed: number }>(`/admin/notifications/${encodeURIComponent(id)}/retry`, { method: 'POST' });

// ---------- Lister dashboard (REQ-DASH-001) ----------

/** The listing page reports a view; the server counts it once per viewer per day. */
export const recordView = (listingId: string) => request<void>(`/listings/${encodeURIComponent(listingId)}/views`, { method: 'POST' });

export type ActivityTotals = { views: number; reveals: number; callTaps: number; whatsappTaps: number };
export type DashboardOverview = {
  counts: { total: number; active: number; pending: number; rejected: number; hidden: number; closed: number; drafts: number };
  last30Days: ActivityTotals & { leads: number };
  saves: number;
  confirmationsDue: number;
  attention: Array<{ kind: 'confirm_overdue' | 'confirm_due' | 'verification_needs_info' | 'rejected'; listingId: string; title: string; detail: string; dueAt: string | null }>;
  recent: Array<{
    id: string;
    title: string;
    status: string;
    place: string | null;
    priceAmountMinor: string;
    currency: string;
    pricePeriod: string;
    verificationLevel: string;
    coverUrl: string | null;
    lastConfirmedAt: string | null;
    updatedAt: string;
    saves: number;
    last30Days: { views: number; callTaps: number; whatsappTaps: number };
  }>;
  tapNote: string;
};
export const getDashboard = () => request<DashboardOverview>('/dashboard/overview');

export type ListingStats = {
  listing: { id: string; title: string; status: string; place: string | null; createdAt: string };
  days: 7 | 30;
  totals: ActivityTotals & { leads: number; saves: number };
  series: Array<ActivityTotals & { day: string }>;
  tapNote: string;
};
export const getListingStats = (id: string, days: 7 | 30) => request<ListingStats>(`/dashboard/listings/${encodeURIComponent(id)}/stats?days=${days}`);

// ---------- Reports and cases, users, appeals (admin console) ----------

export type Reason = { code: string; label: string };
export type CaseAction = 'dismiss' | 'hold' | 'remove' | 'warn';

export type CaseItem = {
  id: string;
  status: 'open' | 'claimed' | 'resolved';
  priority: 'normal' | 'high';
  createdAt: string;
  dueAt: string;
  overdue: boolean;
  reports: number;
  reasons: Record<string, number>;
  claimedBy: { id: string; name: string | null } | null;
  claimedUntil: string | null;
  outcome: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  listing: { id: string; title: string; status: string; place: string; coverUrl: string | null; owner: { id: string; name: string | null; phone: string; status: string } } | null;
};

export type CaseDetail = {
  id: string;
  status: 'open' | 'claimed' | 'resolved';
  priority: 'normal' | 'high';
  createdAt: string;
  dueAt: string;
  claimedBy: { id: string; name: string | null } | null;
  claimedUntil: string | null;
  outcome: string | null;
  resolvedAt: string | null;
  listing: { id: string; title: string; description: string | null; status: string; priceAmountMinor: string; currency: string; pricePeriod: string; verificationLevel: string; place: string; photos: Array<string | null>; createdAt: string };
  owner: { id: string; name: string | null; phone: string; status: string; statusReason: string | null; memberSince: string; listings: number; upheldReports: number };
  reports: Array<{ id: string; inThisCase: boolean; reason: string; note: string | null; outcome: string | null; createdAt: string; reporter: { id: string; name: string | null; phone: string } }>;
  history: Array<{ fromStatus: string | null; toStatus: string; reasonCode: string | null; note: string | null; by: string | null; occurredAt: string }>;
  actions: Array<{ action: string; reasonCode: string | null; note: string | null; by: string | null; createdAt: string }>;
};

export const getCases = (status: 'open' | 'resolved' = 'open') => request<{ status: string; items: CaseItem[] }>(`/admin/cases?status=${status}`);
export const getCase = (id: string) => request<{ item: CaseDetail }>(`/admin/cases/${id}`);
export const getCaseReasons = () => request<{ actions: Record<CaseAction, Reason[]> }>('/admin/cases/reasons');
export const claimCase = (id: string) => request<{ id: string; claimedUntil: string }>(`/admin/cases/${id}/claim`, { method: 'POST', body: {} });
export const releaseCase = (id: string) => request<void>(`/admin/cases/${id}/release`, { method: 'POST', body: {} });
export const actOnCase = (id: string, body: { action: CaseAction; reasonCode: string; note?: string }) =>
  request<{ id: string; action: CaseAction; listingStatus: string; caseStatus: string; outcome: string | null }>(`/admin/moderation/cases/${id}/actions`, { method: 'POST', body });

export type AccountStatus = 'active' | 'restricted' | 'suspended';
export type UserRow = {
  id: string;
  phone: string;
  name: string | null;
  status: string;
  statusReason: string | null;
  statusChangedAt: string | null;
  roles: string[];
  memberSince: string;
  listings: number;
  reportsMade: number;
  reportsAgainst: number;
};
export type UserDetail = {
  id: string;
  phone: string;
  phoneConfirmed: boolean;
  name: string | null;
  email: string | null;
  roles: string[];
  staff: boolean;
  status: string;
  statusReason: string | null;
  statusReasonLabel: string | null;
  statusNote: string | null;
  statusChangedAt: string | null;
  statusChangedBy: string | null;
  appealUntil: string | null;
  memberSince: string;
  activeSessions: number;
  listings: Array<{ id: string; title: string; status: string; createdAt: string; reports: number }>;
  reportsAgainst: Array<{ id: string; reason: string; note: string | null; outcome: string | null; caseId: string | null; createdAt: string; listing: { id: string; title: string } }>;
  reportsMade: Array<{ id: string; reason: string; outcome: string | null; createdAt: string; listing: { id: string; title: string } }>;
  appeals: Array<{ id: string; kind: string; listingId: string | null; message: string; status: string; createdAt: string; decisionNote: string | null; decidedAt: string | null }>;
};
export const searchUsers = (q: string) => request<{ q: string; items: UserRow[] }>(`/admin/users?q=${encodeURIComponent(q)}`);
export const getAdminUser = (id: string) => request<{ item: UserDetail }>(`/admin/users/${id}`);
export const getUserReasons = () => request<Record<AccountStatus, Reason[]>>('/admin/users/reasons');
export const setUserStatus = (id: string, body: { status: AccountStatus; reasonCode: string; note?: string }) =>
  request<{ id: string; status: AccountStatus; listingsMoved: number; appealUntil: string | null }>(`/admin/users/${id}`, { method: 'PATCH', body });

export type AppealItem = {
  id: string;
  kind: 'account' | 'listing';
  message: string;
  status: 'open' | 'upheld' | 'overturned';
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  user: { id: string; name: string | null; phone: string; status: string; statusReason: string | null } | null;
  listing: { id: string; title: string; status: string } | null;
};
export const getAppeals = (status: 'open' | 'decided' = 'open') => request<{ items: AppealItem[] }>(`/admin/appeals?status=${status}`);
export const decideAppeal = (id: string, body: { outcome: 'upheld' | 'overturned'; note: string }) =>
  request<{ id: string; status: string }>(`/admin/appeals/${id}/decision`, { method: 'POST', body });

export type MyAppeals = {
  account: { status: string; reason: string | null; note: string | null; since: string | null; appealUntil: string | null; canAppeal: boolean } | null;
  listings: Array<{ id: string; title: string; removedAt: string | null; appealUntil: string | null; canAppeal: boolean }>;
  appeals: Array<{ id: string; kind: string; listingId: string | null; status: string; createdAt: string; decisionNote: string | null; decidedAt: string | null }>;
};
export const getMyAppeals = () => request<MyAppeals>('/me/appeals');
export const sendAppeal = (body: { kind: 'account' | 'listing'; listingId?: string; message: string; appealToken?: string }) =>
  request<{ id: string; status: string; createdAt: string }>('/appeals', { method: 'POST', body });

// ---------- Field agents ----------

export type ConsentMethod = 'in_person' | 'phone_call' | 'written';
export type Confirmation = 'waiting' | 'confirmed' | 'declined' | 'expired';
export type AgentOverview = {
  unrestricted: boolean;
  communities: Array<{ id: string; name: string; district: string; county: string }>;
  forOwners: Array<{ id: string; title: string; status: string; place: string; owner: { name: string | null; phone: string }; method: string; consentAt: string; confirmation: Confirmation; answeredAt: string | null; sends: number; canResend: boolean }>;
  toVisit: Array<{ id: string; title: string; status: string; badge: string; community: string }>;
  visits: Array<{ id: string; listingId: string; title: string; distanceM: number; photosMatch: boolean; visitedAt: string }>;
};
export const getAgentOverview = () => request<AgentOverview>('/agent/overview');
export const submitForOwner = (listingId: string, body: { ownerPhone: string; ownerName: string; method: ConsentMethod; note?: string; consent: true }) =>
  request<{ id: string; status: string; owner: { name: string; phone: string; newAccount: boolean }; confirmation: Confirmation }>(`/listings/${listingId}/submit-for-owner`, { method: 'POST', body });
export const resendOwnerLink = (listingId: string) => request<{ id: string; sends: number }>(`/agent/listings/${listingId}/resend`, { method: 'POST', body: {} });
export const recordVisit = (body: { listingId: string; lat: number; lng: number; accuracyM?: number; photosMatch: boolean; note?: string }) =>
  request<{ id: string; distanceM: number; withinCertified: boolean; visitedAt: string }>('/agent/visits', { method: 'POST', body });

export type OwnerConfirmView = {
  listing: { title: string; description: string | null; status: string; priceAmountMinor: string; currency: string; pricePeriod: string; place: string; photos: Array<string | null> };
  agentName: string;
  method: string;
  consentAt: string;
  answer: 'confirmed' | 'declined' | null;
};
export const getOwnerConfirm = (token: string) => request<OwnerConfirmView>(`/owner-confirm/${encodeURIComponent(token)}`);
export const answerOwnerConfirm = (token: string, answer: 'confirm' | 'decline') =>
  request<{ answer: 'confirmed' | 'declined' }>(`/owner-confirm/${encodeURIComponent(token)}`, { method: 'POST', body: { answer } });

export type AgentRow = {
  id: string;
  name: string | null;
  phone: string;
  status: string;
  communities: Array<{ id: string; name: string; district: string }>;
  stats: { forOwners: number; waiting: number; confirmed: number; declined: number; live: number; visits: number };
  lastVisitAt: string | null;
};
export type AgentListing = { id: string; title: string; status: string; place: string; owner: { id: string; name: string | null; phone: string }; method: string; note: string | null; consentAt: string; confirmation: Confirmation; answeredAt: string | null };
export const getAgents = () => request<{ items: AgentRow[] }>('/admin/agents');
export const getAgentListings = (agentId: string) => request<{ items: AgentListing[] }>(`/admin/agents/${agentId}/listings`);
export const assignCommunity = (agentId: string, communityId: string) => request<void>(`/admin/agents/${agentId}/communities/${communityId}`, { method: 'PUT', body: {} });
export const unassignCommunity = (agentId: string, communityId: string) => request<void>(`/admin/agents/${agentId}/communities/${communityId}`, { method: 'DELETE' });
export const setRole = (userId: string, role: 'field_agent' | 'moderator' | 'admin' | 'bulk_uploader', grant: boolean) =>
  request<{ id: string; roles: string[]; changed: boolean }>(`/admin/users/${userId}/roles/${role}`, grant ? { method: 'PUT', body: {} } : { method: 'DELETE' });

// ---------- Locations and categories (admin console) ----------

export type AdminCategory = {
  key: string;
  label: string;
  enabled: boolean;
  group: string;
  sortOrder: number;
  confirmDays: number;
  hideDays: number;
  expireDays: number;
  fields: number;
  ready: boolean;
  alwaysOn: boolean;
  listings: { live: number; total: number };
};
export const getAdminCategories = () => request<{ items: AdminCategory[] }>('/admin/categories');
export const updateCategory = (key: string, body: Partial<Pick<AdminCategory, 'enabled' | 'label' | 'sortOrder' | 'confirmDays' | 'hideDays' | 'expireDays'>>) =>
  request<Pick<AdminCategory, 'key' | 'enabled' | 'label' | 'sortOrder' | 'confirmDays' | 'hideDays' | 'expireDays'> & { notice: string | null }>(`/admin/categories/${encodeURIComponent(key)}`, { method: 'PATCH', body });

export type AdminCounty = Place & { districts: number; communities: number; liveListings: number };
export type AdminDistrict = Place & { countyId: string; communities: number; liveListings: number };
export type AdminCommunity = Place & { districtId: string; source: string; waitingReview: boolean; liveListings: number; listings: number; agents: number };
export const getAdminCounties = () => request<{ items: AdminCounty[] }>('/admin/locations/counties');
export const getAdminDistricts = (countyId: string) => request<{ items: AdminDistrict[] }>(`/admin/locations/counties/${countyId}/districts`);
export const getAdminCommunities = (districtId: string) => request<{ items: AdminCommunity[] }>(`/admin/locations/districts/${districtId}/communities`);
type PlaceEdit = { name?: string; aliases?: string[]; lat?: number | null; lng?: number | null };
export const createDistrict = (body: { countyId: string; name: string; aliases?: string[] }) => request<{ item: Place }>('/admin/locations/districts', { method: 'POST', body });
export const updateDistrict = (id: string, body: PlaceEdit) => request<{ item: Place }>(`/admin/locations/districts/${id}`, { method: 'PATCH', body });
export const updateCounty = (id: string, body: { aliases?: string[] }) => request<{ item: Place }>(`/admin/locations/counties/${id}`, { method: 'PATCH', body });
export const createCommunity = (body: { districtId: string; name: string; aliases?: string[]; lat?: number; lng?: number }) => request<{ item: Place }>('/admin/locations/communities', { method: 'POST', body });
export const updateCommunity = (id: string, body: PlaceEdit) => request<{ item: Place }>(`/admin/locations/communities/${id}`, { method: 'PATCH', body });
export const mergeCommunity = (id: string, intoId: string) => request<{ item: Place; listingsMoved: number }>(`/admin/locations/communities/${id}/merge`, { method: 'POST', body: { intoId } });
export const deleteCommunity = (id: string) => request<void>(`/admin/locations/communities/${id}`, { method: 'DELETE' });

// ---------- In-app chat (feature.messaging) ----------

export type ChatSummary = {
  id: string;
  side: 'seeker' | 'lister';
  listing: { id: string; title: string; status: string; coverUrl: string | null } | null;
  otherName: string;
  last: { mine: boolean; text: string; createdAt: string } | null;
  unread: number;
  blocked: boolean;
  blockedByMe: boolean;
};
export type ChatMessage = { id: string; mine: boolean; body: string | null; removed: boolean; warning: string | null; createdAt: string };
export type ChatThread = {
  item: {
    id: string;
    side: 'seeker' | 'lister';
    otherName: string;
    listing: { id: string; title: string; status: string; priceAmountMinor: string; currency: 'USD' | 'LRD'; pricePeriod: string; coverUrl: string | null } | null;
    blocked: boolean;
    blockedByMe: boolean;
    canSend: boolean;
  };
  messages: ChatMessage[];
  hasMore: boolean;
};
export const getChats = () => request<{ items: ChatSummary[]; unread: number }>('/conversations');
export const startChat = (listingId: string, body: string) => request<{ id: string }>('/conversations', { method: 'POST', body: { listingId, body } });
export const getChat = (id: string, before?: string) => request<ChatThread>(`/conversations/${id}${before ? `?before=${before}` : ''}`);
export const sendChatMessage = (id: string, body: string) => request<{ message: ChatMessage }>(`/conversations/${id}/messages`, { method: 'POST', body: { body } });
export const markChatRead = (id: string) => request<void>(`/conversations/${id}/read`, { method: 'POST', body: {} });
export const blockChat = (id: string, block: boolean) => request<void>(`/conversations/${id}/${block ? 'block' : 'unblock'}`, { method: 'POST', body: {} });
export const reportChatMessage = (id: string, reason: 'scam' | 'harassment' | 'spam' | 'other', note?: string) =>
  request<{ reported: boolean }>(`/messages/${id}/report`, { method: 'POST', body: { reason, ...(note ? { note } : {}) } });

export type ChatReport = {
  messageId: string;
  status: string;
  reasons: Array<{ reason: string; note: string | null; by: string }>;
  sender: { id: string; name: string };
  listing: { id: string; title: string } | null;
  body: string;
  hidden: boolean;
  context: Array<{ id: string; fromSender: boolean; body: string; createdAt: string; reported: boolean }>;
  reportedAt: string;
  dueAt: string;
  overdue: boolean;
  decidedAt: string | null;
};
export const getChatReports = (status: 'open' | 'decided' = 'open') => request<{ items: ChatReport[] }>(`/admin/chat/reports?status=${status}`);
export const decideChatReport = (messageId: string, outcome: 'remove' | 'dismiss', note?: string) =>
  request<{ messageId: string; outcome: string }>(`/admin/chat/messages/${messageId}/decision`, { method: 'POST', body: { outcome, ...(note ? { note } : {}) } });

// ---------- Reviews (feature.reviews) ----------

export type ReviewItem = { id: string; rating: number; body: string | null; author: string; mine: boolean; createdAt: string; edited: boolean; reply: { text: string; at: string | null } | null };
export type ReviewsView = {
  listing: { average: number; count: number } | null;
  owner: { average: number; count: number } | null;
  items: ReviewItem[];
  viewer: { canWrite: boolean; reason: string | null; existingId: string | null; isOwner: boolean } | null;
  reportReasons: Record<string, string>;
};
export const getReviews = (listingId: string) => request<ReviewsView>(`/reviews?listingId=${listingId}`);
export const writeReview = (listingId: string, rating: number, body?: string) => request<{ id: string }>('/reviews', { method: 'POST', body: { listingId, rating, ...(body ? { body } : {}) } });
export const editReview = (id: string, changes: { rating?: number; body?: string }) => request<void>(`/reviews/${id}`, { method: 'PATCH', body: changes });
export const deleteReview = (id: string) => request<void>(`/reviews/${id}`, { method: 'DELETE' });
export const replyToReview = (id: string, reply: string) => request<void>(`/reviews/${id}/reply`, { method: 'POST', body: { reply } });
export const reportReview = (id: string, reason: string, note?: string) => request<{ reported: boolean }>(`/reviews/${id}/report`, { method: 'POST', body: { reason, ...(note ? { note } : {}) } });
export type ReportedReview = { id: string; rating: number; body: string | null; author: string; owner: string; listing: { id: string; title: string } | null; reportedBy: string; reason: string | null; note: string | null; reportedAt: string | null; contacts: Array<{ kind: string; at: string }> };
export const getReportedReviews = () => request<{ items: ReportedReview[] }>('/admin/reviews/reported');
export const decideReview = (id: string, outcome: 'keep' | 'hide') => request<{ id: string }>(`/admin/reviews/${id}/decision`, { method: 'POST', body: { outcome } });

// ---------- Payments (pay-to-post, deposits, promotions; off at launch) ----------

export type Payment = {
  id: string;
  purpose: 'listing_fee' | 'booking_deposit' | 'promotion' | string;
  refId: string;
  amountMinor: string;
  currency: 'USD' | 'LRD';
  amountLabel: string;
  provider: string;
  payee: string;
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded';
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
};
export type PaymentProviderInfo = { key: string; label: string; available: boolean };
export type ListingFeeQuote = {
  listing: { id: string; title: string; category: string };
  charging: boolean;
  due: boolean;
  amountMinor: string;
  currency: 'USD';
  amountLabel: string;
  days: number;
  paidUntil: string | null;
  provider: PaymentProviderInfo;
};
export const getListingFeeQuote = (listingId: string) => request<ListingFeeQuote>(`/payments/quote?listingId=${encodeURIComponent(listingId)}`);
export const payListingFee = (listingId: string, phone: string) =>
  request<{ payment: Payment; approveOnPhone: boolean }>('/payments', { method: 'POST', body: { purpose: 'listing_fee', refId: listingId, phone } });
export const getPayment = (id: string) => request<{ payment: Payment }>(`/payments/${encodeURIComponent(id)}`);
export const listMyPayments = () => request<{ items: Payment[] }>('/payments');
/** Test provider only: approve or decline as if on the phone. */
export const testPaymentDecision = (id: string, approve: boolean) =>
  request<{ payment: Payment }>(`/payments/${encodeURIComponent(id)}/test-decision`, { method: 'POST', body: { approve } });
export type AdminPayment = Payment & { phone: string; payer: string | null };
export type AdminPayments = {
  provider: PaymentProviderInfo;
  totals: Array<{ payee: string; currency: string; kind: string; amountMinor: string; count: number }>;
  items: AdminPayment[];
};
export const getAdminPayments = (status = '') => request<AdminPayments>(`/admin/payments${status ? `?status=${status}` : ''}`);
export const refundPaymentAdmin = (id: string, note: string) =>
  request<{ payment: Payment }>(`/admin/payments/${encodeURIComponent(id)}/refund`, { method: 'POST', body: { note } });
export const reconcilePaymentsAdmin = () => request<{ checked: number; settled: number; expired: number }>('/admin/payments/jobs/reconcile', { method: 'POST', body: {} });

// ---------- Booking (hotels and guest houses; off at launch) ----------

export type Booking = {
  id: string;
  role: 'guest' | 'owner' | 'staff';
  status: 'requested' | 'accepted' | 'confirmed' | 'declined' | 'cancelled' | 'expired';
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  note: string | null;
  ownerNote: string | null;
  deposit: { amountMinor: string; currency: 'USD' | 'LRD'; label: string };
  dueAt: string;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
  listing: { id: string; title: string; priceAmountMinor: string; currency: string; pricePeriod: string; coverUrl: string | null } | null;
  guest: { name: string; phone: string | null };
  owner: { name: string; phone: string | null };
  payment: Payment | null;
};
export const requestBooking = (input: { listingId: string; checkIn: string; checkOut: string; guests: number; note?: string }) =>
  request<{ booking: Booking }>('/bookings', { method: 'POST', body: input });
export const listBookings = (as: 'guest' | 'owner') => request<{ items: Booking[]; waiting?: number }>(`/bookings?as=${as}`);
export const getBooking = (id: string) => request<{ booking: Booking; provider: PaymentProviderInfo }>(`/bookings/${encodeURIComponent(id)}`);
export const answerBooking = (id: string, action: 'accept' | 'decline', note?: string) =>
  request<{ booking: Booking }>(`/bookings/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: note ? { note } : {} });
export const payBookingDeposit = (id: string, phone: string) => request<{ payment: Payment }>(`/bookings/${encodeURIComponent(id)}/pay`, { method: 'POST', body: { phone } });
export const cancelBooking = (id: string, note?: string) =>
  request<{ booking: Booking; refunded: boolean }>(`/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: note ? { note } : {} });

// ---------- Promotions (featured slots and banners; off at launch) ----------

export type PromoCard = { id: string; title: string; priceAmountMinor: string; currency: string; pricePeriod: string; verificationLevel: string; coverUrl: string | null };
export type PromotionSlots = { featured: Array<{ promotionId: string; label: string; listing: PromoCard }>; banner: { promotionId: string; label: string; text: string; listing: PromoCard } | null };
export type Promotion = {
  id: string;
  kind: 'featured' | 'banner';
  status: 'pending_payment' | 'pending_review' | 'active' | 'rejected' | 'ended' | 'cancelled';
  text: string | null;
  days: number;
  amount: { amountMinor: string; currency: string; label: string };
  startsAt: string | null;
  endsAt: string | null;
  rejectReason: string | null;
  impressions: number;
  clicks: number;
  listing: { id: string; title: string; community: string | null } | null;
  createdAt: string;
};
export type PromotionQuote = {
  listing: { id: string; title: string; status: string; community: string | null };
  community: { open: true; left: number; confirmed: number; min: number; slots: number } | { open: false; reason: string; confirmed: number; min: number; slots: number } | null;
  prices: Array<{ days: number; featured: string; banner: string }>;
  provider: PaymentProviderInfo;
};
export const getPromotionSlots = (communityId: string) => request<PromotionSlots>(`/promotions/slots?communityId=${encodeURIComponent(communityId)}`);
export const clickPromotion = (id: string) => request<void>(`/promotions/${encodeURIComponent(id)}/click`, { method: 'POST', body: {} });
export const getPromotionQuote = (listingId: string) => request<PromotionQuote>(`/promotions/quote?listingId=${encodeURIComponent(listingId)}`);
export const createPromotion = (input: { kind: 'featured' | 'banner'; listingId: string; days: number; text?: string }) => request<{ promotion: Promotion }>('/promotions', { method: 'POST', body: input });
export const payPromotion = (id: string, phone: string) => request<{ payment: Payment }>(`/promotions/${encodeURIComponent(id)}/pay`, { method: 'POST', body: { phone } });
export const listMyPromotions = () => request<{ items: Promotion[] }>('/promotions');
export const cancelPromotion = (id: string) => request<{ promotion: Promotion }>(`/promotions/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
export const getPromotionsToReview = () => request<{ items: Promotion[] }>('/admin/promotions');
export const decidePromotion = (id: string, outcome: 'approve' | 'reject', reason?: string) =>
  request<{ promotion: Promotion; refunded: boolean }>(`/admin/promotions/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { outcome, ...(reason ? { reason } : {}) } });

// ---------- Agent portal (property agents; off at launch) ----------

export type AgentProfile = { businessName: string; licenceNo: string | null; officeAddress: string; status: 'pending' | 'approved' | 'rejected' | 'revoked'; note: string | null; appliedAt: string; decidedAt: string | null };
export type AgentLeads = {
  days: number;
  totals: { listings: number; live: number; people: number; leads: number; views: number; unansweredAvailability: number };
  listings: Array<{ id: string; title: string; status: string; community: string | null; views: number; saves: number; reveals: number; calls: number; whatsapp: number; messages: number; availability: number; bookings: number; people: number; unansweredAvailability: number }>;
  recent: Array<{ at: string; kind: string; label: string; listingId: string; listing: string; seeker: string }>;
};
export const getAgentPortal = () => request<{ agent: AgentProfile | null; liveListings: number; cap: number; agentCap: number }>('/agent-portal/me');
export const applyAgentPortal = (input: { businessName: string; licenceNo?: string; officeAddress: string }) => request<{ agent: AgentProfile }>('/agent-portal/apply', { method: 'POST', body: input });
export const getAgentLeads = (days: number) => request<AgentLeads>(`/agent-portal/leads?days=${days}`);
export const agentLeadsCsvUrl = (days: number) => `${API}/agent-portal/leads.csv?days=${days}`;
export type AgentApplication = AgentProfile & { userId: string; name: string | null; phone: string | null; memberSince: string | null; listings: number };
export const getAgentApplications = (status = 'pending') => request<{ items: AgentApplication[] }>(`/admin/agent-portal?status=${status}`);
export const decideAgentApplication = (userId: string, outcome: 'approve' | 'reject' | 'revoke', note?: string) =>
  request<{ status: string }>(`/admin/agent-portal/${encodeURIComponent(userId)}/decision`, { method: 'POST', body: { outcome, ...(note ? { note } : {}) } });

// ---------- AI search (built-in parser; off at launch) ----------

export type AskAnswer = { question: string; labels: string[]; ignored: string[]; params: Record<string, string>; matched: boolean };
export const askSearch = (q: string) => request<AskAnswer>(`/search/ask?q=${encodeURIComponent(q)}`);

// ---------- Disputes centre (off at launch) ----------

export type Dispute = {
  id: string;
  role: 'opener' | 'other' | 'staff';
  status: 'awaiting_response' | 'under_review' | 'resolved' | 'withdrawn';
  reason: string;
  reasonLabel: string;
  wants: string;
  description: string;
  respondBy: string;
  decideBy: string | null;
  outcome: string | null;
  outcomeNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  opener: { name: string; phone: string | null };
  other: { name: string; phone: string | null };
  booking: { id: string; checkIn: string; checkOut: string; status: string } | null;
  payment: Payment | null;
  listing: { id: string; title: string } | null;
  messages: Array<{ id: string; side: string; author: string; mine: boolean; body: string; at: string }>;
  overdue?: boolean;
};
export const DISPUTE_REASONS: Array<[string, string]> = [
  ['no_show', 'The other side did not show up'],
  ['not_as_listed', 'The place was not as listed'],
  ['refund_not_received', 'A refund did not arrive'],
  ['cancelled_unfairly', 'Cancelled without a good reason'],
  ['overcharged', 'Charged more than agreed'],
  ['other', 'Something else'],
];
export const openDispute = (input: { bookingId?: string; paymentId?: string; reason: string; wants: string; description: string }) => request<{ dispute: Dispute }>('/disputes', { method: 'POST', body: input });
export const listDisputes = () => request<{ items: Dispute[] }>('/disputes');
export const getDispute = (id: string) => request<{ dispute: Dispute }>(`/disputes/${encodeURIComponent(id)}`);
export const postDisputeMessage = (id: string, body: string) => request<{ dispute: Dispute }>(`/disputes/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { body } });
export const withdrawDispute = (id: string) => request<{ dispute: Dispute }>(`/disputes/${encodeURIComponent(id)}/withdraw`, { method: 'POST', body: {} });
export const getAdminDisputes = (status: 'open' | 'closed') => request<{ items: Dispute[] }>(`/admin/disputes?status=${status}`);
export const staffDisputeMessage = (id: string, body: string) => request<{ ok: true }>(`/admin/disputes/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { body } });
export const decideDispute = (id: string, outcome: 'refund' | 'no_refund' | 'settled_outside', note: string) =>
  request<{ dispute: Dispute; refunded: boolean }>(`/admin/disputes/${encodeURIComponent(id)}/decision`, { method: 'POST', body: { outcome, note } });

// ---------- Bulk upload (off at launch) ----------

export type BulkRow = { row: number; title: string; ok?: boolean; listingId?: string; errors?: Array<{ field: string; message: string }> };
export const bulkTemplateUrl = (categoryKey: string) => `${API}/bulk/template?categoryKey=${encodeURIComponent(categoryKey)}`;
export const previewBulk = (categoryKey: string, csv: string) => request<{ rows: BulkRow[]; good: number; bad: number }>('/bulk/preview', { method: 'POST', body: { categoryKey, csv } });
export const importBulk = (categoryKey: string, csv: string, fileName?: string) =>
  request<{ batchId: string; created: number; failed: number; report: BulkRow[] }>('/bulk/import', { method: 'POST', body: { categoryKey, csv, ...(fileName ? { fileName } : {}) } });
export const listBulkBatches = () => request<{ items: Array<{ id: string; categoryKey: string; fileName: string | null; rows: number; created: number; failed: number; createdAt: string }> }>('/bulk/batches');
