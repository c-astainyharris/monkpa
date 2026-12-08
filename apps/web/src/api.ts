const API = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';

type ApiListing = {
  id: string;
  title: string;
  description?: string;
  priceAmount?: string | number;
  currency?: string;
  pricePeriod?: string;
  status?: string;
  verificationLevel?: string;
  category?: string | { label?: string };
  community?: {
    name?: string;
    district?: { name?: string; county?: { name?: string } };
  } | null;
  media?: Array<{ secureUrl?: string | null; url?: string }>;
};

function normalizeListing(raw: ApiListing) {
  return {
    ...raw,
    category: typeof raw.category === 'string' ? raw.category : raw.category?.label,
    community: raw.community?.name ?? '',
    district: raw.community?.district?.name ?? '',
    county: raw.community?.district?.county?.name ?? '',
    media: (raw.media ?? []).map((item) => ({
      url: item.secureUrl || item.url || undefined,
    })),
  };
}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`);
  if (!response.ok) {
    let message = 'The request could not be completed.';
    try {
      const body = await response.json();
      message = body?.detail || body?.error?.message || message;
    } catch {
      // Keep the general message when the API does not return JSON.
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

export async function getListings(params: Record<string, string> = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value.trim()) query.set(key, value.trim());
  });

  const suffix = query.size ? `?${query.toString()}` : '';
  const response = await request<{ items: ApiListing[] }>(`/listings${suffix}`);
  return { items: (response.items ?? []).map(normalizeListing) };
}

export async function getListing(id: string) {
  const response = await request<{ item: ApiListing }>(
    `/listings/${encodeURIComponent(id)}`,
  );
  return { item: response.item ? normalizeListing(response.item) : null };
}
