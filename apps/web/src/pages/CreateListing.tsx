import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  getLatestRate,
  ApiError,
  createListing,
  deleteMedia,
  getCategories,
  getCommunities,
  getCounties,
  getDistricts,
  getMyListing,
  reorderMedia,
  submitForOwner,
  submitListing,
  type ConsentMethod,
  updateListing,
  updateProfile,
  uploadMedia,
  type CategoryField,
  type CategoryInfo,
  type Community,
  type County,
  type DetailValue,
  type District,
  type ListingInput,
  type OwnerListing,
  type PricePeriod,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { Page, TopBar } from '../ui/Shell';
import { describeDetail, typeCopy } from '../ui/listingTypes';
import { CommunityPicker } from '../ui/CommunityPicker';
import { usePilot } from '../ui/pilot';
import { money, priceLabel, shortDate } from '../ui/format';
import { MediaProblem, preparePhoto, prepareVideo } from '../ui/media';
import { useToast } from '../ui/state';

const STEPS = ['Type', 'Details and price', 'Location', 'Photos', 'Contact', 'Preview', 'Submitted'];
const LOCAL_KEY = 'monkpa_listing_draft';
const field =
  'min-h-[44px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline font-body text-body-md text-light-on-surface focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none disabled:opacity-60';

const PERIOD_LABELS: Record<PricePeriod, string> = {
  per_month: 'Per month',
  per_year: 'Per year',
  per_night: 'Per night',
  one_time: 'One-time',
};

/** Example text for fields where an example helps. */
const PLACEHOLDERS: Record<string, string> = {
  bedrooms: 'e.g. 2',
  bathrooms: 'e.g. 1',
  rooms: 'e.g. 4',
  floorArea: 'e.g. 400',
  checkIn: 'e.g. From 12 noon',
  openingHours: 'e.g. Mon to Sat, 8 am to 9 pm',
  dishes: 'e.g. Jollof rice, palm butter, fufu',
};
const UNITS: Record<string, string> = {};

type Form = {
  categoryKey: string;
  title: string;
  description: string;
  price: string;
  currency: 'USD' | 'LRD';
  pricePeriod: PricePeriod;
  details: Record<string, DetailValue>;
  countyId: string;
  districtId: string;
  communityId: string;
  lat: string;
  lng: string;
};

const EMPTY: Form = {
  categoryKey: 'empty_single_room',
  title: '',
  description: '',
  price: '',
  currency: 'USD',
  pricePeriod: 'per_month',
  details: {},
  countyId: '',
  districtId: '',
  communityId: '',
  lat: '',
  lng: '',
};

function readLocal(): Form | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(LOCAL_KEY) ?? 'null');
    return saved && typeof saved === 'object' ? { ...EMPTY, ...saved } : null;
  } catch {
    return null;
  }
}
function writeLocal(form: Form | null) {
  try {
    if (form) window.localStorage.setItem(LOCAL_KEY, JSON.stringify(form));
    else window.localStorage.removeItem(LOCAL_KEY);
  } catch {
    // Autosave on this phone only; the server draft is the real copy.
  }
}

function fromListing(listing: OwnerListing): Form {
  return {
    categoryKey: listing.category.key,
    title: listing.title,
    description: listing.description ?? '',
    price: String(Number(listing.priceAmountMinor) / 100),
    currency: listing.currency,
    pricePeriod: listing.pricePeriod,
    details: listing.details,
    countyId: listing.county.id,
    districtId: listing.district?.id ?? '',
    communityId: listing.community?.id ?? '',
    lat: listing.lat === null ? '' : String(listing.lat),
    lng: listing.lng === null ? '' : String(listing.lng),
  };
}

function problemText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 412) return 'This listing changed in another window. It has been reloaded; make your change again.';
    return error.fields.length > 1 ? `${error.message}` : error.fields[0]?.message && error.code === 'validation_failed' ? error.fields[0].message : error.message;
  }
  if (error instanceof MediaProblem) return error.message;
  return 'Something went wrong. Try again.';
}

/**
 * The seven-step "Post a listing" wizard (create_listing_wizard mockup), REQ-LST-001 with
 * REQ-CAT-001 fields and REQ-MED-001 uploads. Also edits an existing listing
 * (/my-listings/:id/edit). The draft is kept on the phone until step 3, then on the server.
 */
export function CreateListing() {
  const { id: editId } = useParams();
  const { user, loading, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [form, setForm] = useState<Form>(() => (editId ? EMPTY : (readLocal() ?? EMPTY)));
  const [listing, setListing] = useState<OwnerListing | null>(null);
  const [step, setStep] = useState(editId ? 2 : 1);
  const [reached, setReached] = useState(editId ? 6 : 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notices, setNotices] = useState<string[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const [whatsapp, setWhatsapp] = useState('');
  const [submittedLabel, setSubmittedLabel] = useState('');
  // Field agents: list for an owner who agreed (spec: "list a room for an owner with consent").
  const [forOwner, setForOwner] = useState(false);
  const [ownerForm, setOwnerForm] = useState({ phone: '', name: '', method: 'in_person' as ConsentMethod, note: '', consent: false });
  const [ownerSent, setOwnerSent] = useState<{ name: string; phone: string } | null>(null);

  useEffect(() => {
    getCategories()
      .then(setCategories)
      .catch(() => setError('Categories could not load. Check your connection.'));
  }, []);

  // Edit mode: load the listing.
  useEffect(() => {
    if (!editId || !user) return;
    getMyListing(editId)
      .then((item) => {
        setListing(item);
        setForm(fromListing(item));
      })
      .catch(() => setError('This listing could not be opened.'));
  }, [editId, user]);

  useEffect(() => {
    if (user) setWhatsapp(user.whatsappPhone ?? '');
  }, [user]);

  // Autosave on this phone before the server draft exists.
  useEffect(() => {
    if (!editId && !listing && step < 7) writeLocal(form);
  }, [form, listing, editId, step]);

  const category = categories.find((item) => item.key === form.categoryKey);
  const fields: CategoryField[] = (listing?.category.key === form.categoryKey ? listing.category.fields : category?.fields) ?? [];
  const pricing = (form.details.dealType === 'sale' ? category?.salePricing : category?.pricing) ?? {
    label: 'Price',
    periods: ['per_month', 'per_year', 'per_night', 'one_time'] as PricePeriod[],
    default: 'per_month' as PricePeriod,
  };
  const copy = typeCopy(form.categoryKey);
  const requiredFields = fields.filter((item) => item.required);
  const optionalFields = fields.filter((item) => !item.required);

  // Keep the price period valid for the chosen type (and for a sale).
  const periodsKey = pricing.periods.join(',');
  useEffect(() => {
    if (!pricing.periods.includes(form.pricePeriod)) setForm((current) => ({ ...current, pricePeriod: pricing.default }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodsKey, form.pricePeriod]);

  const canChangeCategory = !listing || listing.status === 'draft' || listing.status === 'rejected';
  const submittable = !listing || listing.status === 'draft' || listing.status === 'rejected';
  const photos = (listing?.media ?? []).filter((item) => item.kind === 'photo');
  const video = (listing?.media ?? []).find((item) => item.kind === 'video');

  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname)}`} replace />;

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));
  const setDetail = (key: string, value: DetailValue) =>
    setForm((current) => ({
      ...current,
      details: { ...current.details, [key]: value },
    }));

  const input = (): ListingInput => ({
    categoryKey: form.categoryKey,
    countyId: form.countyId,
    districtId: form.districtId || null,
    communityId: form.communityId || null,
    lat: Number(form.lat),
    lng: Number(form.lng),
    title: form.title.trim(),
    description: form.description.trim(),
    priceAmountMinor: Math.round(Number(form.price) * 100),
    currency: form.currency,
    pricePeriod: form.pricePeriod,
    details: Object.fromEntries(Object.entries(form.details).filter(([key]) => fields.some((item) => item.key === key))),
  });

  /** Save the given changes to the server draft, keeping the version in step. */
  async function save(changes: Partial<ListingInput>) {
    if (!listing) return;
    try {
      const result = await updateListing(listing.id, listing.version, changes);
      setListing(result.item);
      if (result.notices.length) setNotices(result.notices);
    } catch (e) {
      if (e instanceof ApiError && e.status === 412) {
        const fresh = await getMyListing(listing.id);
        setListing(fresh);
        setForm(fromListing(fresh));
      }
      throw e;
    }
  }

  const goTo = (next: number) => {
    setError('');
    setStep(next);
    setReached((current) => Math.max(current, next));
    window.scrollTo(0, 0);
  };

  async function next() {
    setError('');
    setBusy(true);
    try {
      if (step === 1) {
        if (!category) throw new MediaProblem('Choose what you are listing.');
        // Details from another type do not carry over.
        setForm((current) => ({
          ...current,
          details: Object.fromEntries(Object.entries(current.details).filter(([key]) => category.fields?.some((item) => item.key === key))),
        }));
        if (listing && listing.category.key !== form.categoryKey) {
          await save({
            categoryKey: form.categoryKey,
            pricePeriod: pricing.periods.includes(form.pricePeriod) ? form.pricePeriod : pricing.default,
          });
        }
        goTo(2);
      } else if (step === 2) {
        const title = form.title.trim();
        const description = form.description.trim();
        if (title.length < 10 || title.length > 80) throw new MediaProblem('The title needs 10 to 80 characters.');
        if (!(Number(form.price) > 0)) throw new MediaProblem(`Enter the ${pricing.label.toLowerCase()}.`);
        if (description.length < 30) throw new MediaProblem(`The description needs at least 30 characters. Say what the ${copy.noun} has and what is nearby.`);
        const missing = fields.filter((item) => item.required && (form.details[item.key] === undefined || form.details[item.key] === null || form.details[item.key] === ''));
        if (missing.length) throw new MediaProblem(`Please fill in: ${missing.map((item) => item.label.toLowerCase()).join(', ')}.`);
        if (listing) {
          const data = input();
          await save({
            title: data.title,
            description: data.description,
            priceAmountMinor: data.priceAmountMinor,
            currency: data.currency,
            pricePeriod: data.pricePeriod,
            details: data.details,
          });
        }
        goTo(3);
      } else if (step === 3) {
        if (!form.countyId) throw new MediaProblem('Choose the county.');
        if (!form.districtId) throw new MediaProblem('Choose the district.');
        if (!form.lat || !form.lng || Number.isNaN(Number(form.lat)) || Number.isNaN(Number(form.lng))) throw new MediaProblem('Set the map pin.');
        if (listing) {
          const data = input();
          await save({
            countyId: data.countyId,
            districtId: data.districtId,
            communityId: data.communityId,
            lat: data.lat,
            lng: data.lng,
          });
        } else {
          const result = await createListing(input());
          setListing(result.item);
          if (result.notices.length) setNotices(result.notices);
          writeLocal(null);
          // A reload now opens this draft from the server (address changed without leaving the page).
          window.history.replaceState(window.history.state, '', `/my-listings/${result.item.id}/edit`);
        }
        goTo(4);
      } else if (step === 4) {
        if (photos.length < 3) throw new MediaProblem('Add at least 3 photos to continue.');
        goTo(5);
      } else if (step === 5) {
        const wa = whatsapp.trim();
        if (wa !== (user!.whatsappPhone ?? '')) {
          const result = await updateProfile({ whatsappPhone: wa || null });
          setUser(result.user);
        }
        goTo(6);
      } else if (step === 6) {
        if (submittable && listing && forOwner && listing.status === 'draft') {
          if (!ownerForm.consent) {
            setError('Confirm that the owner agreed before you send it.');
            return;
          }
          const result = await submitForOwner(listing.id, {
            ownerPhone: ownerForm.phone.trim(),
            ownerName: ownerForm.name.trim(),
            method: ownerForm.method,
            ...(ownerForm.note.trim() ? { note: ownerForm.note.trim() } : {}),
            consent: true,
          });
          setListing({ ...listing, status: result.status });
          setOwnerSent({ name: result.owner.name, phone: result.owner.phone });
          setNotices([]);
          goTo(7);
        } else if (submittable && listing) {
          const result = await submitListing(listing.id);
          setListing(result.item);
          setSubmittedLabel(result.notices[0] ?? '');
          setNotices([]);
          goTo(7);
        } else {
          toast('Changes saved');
          navigate('/my-listings');
        }
      }
    } catch (e) {
      // Pay-to-post (after the free period): pay for the period, then the listing is sent.
      if (e instanceof ApiError && e.code === 'payment.required' && listing) {
        navigate(`/my-listings/${listing.id}/pay?then=submit`);
        return;
      }
      setError(problemText(e));
    } finally {
      setBusy(false);
    }
  }

  async function addFiles(files: FileList | null, kind: 'photo' | 'video') {
    if (!files || !listing) return;
    setError('');
    let current = listing;
    for (const file of Array.from(files)) {
      if (kind === 'photo' && current.media.filter((item) => item.kind === 'photo').length >= 5) {
        setError('A listing can have at most 5 photos.');
        break;
      }
      setUploading(file.name);
      try {
        const prepared = kind === 'photo' ? await preparePhoto(file) : await prepareVideo(file);
        const result = await uploadMedia(current.id, prepared);
        current = result.item;
        setListing(result.item);
        if (result.notices.length) setNotices(result.notices);
      } catch (e) {
        setError(problemText(e));
        break;
      } finally {
        setUploading(null);
      }
    }
  }

  async function removeMedia(mediaId: string) {
    if (!listing) return;
    try {
      const result = await deleteMedia(listing.id, mediaId);
      setListing(result.item);
      if (result.notices.length) setNotices(result.notices);
    } catch (e) {
      setError(problemText(e));
    }
  }

  async function makeCover(mediaId: string) {
    if (!listing) return;
    const ids = [mediaId, ...listing.media.map((item) => item.id).filter((id) => id !== mediaId)];
    try {
      setListing((await reorderMedia(listing.id, ids)).item);
    } catch (e) {
      setError(problemText(e));
    }
  }

  const close = () => navigate(editId ? '/my-listings' : '/');

  return (
    <Page bottom={editId && step === 7 ? 0 : 92}>
      <div className="hidden md:block">
        <TopBar />
      </div>
      <header className="md:hidden sticky top-0 z-30 bg-light-surface-container-lowest/95 backdrop-blur border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm">
          <button type="button" onClick={close} className="press w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low" aria-label="Close">
            <Icon name="close" className="text-[22px]" />
          </button>
          <div className="flex flex-col">
            <h1 className="font-headline text-title-lg text-light-on-surface leading-none">{editId && !submittable ? 'Edit listing' : 'Post a listing'}</h1>
            <span className="font-body text-body-sm text-light-on-surface-variant mt-0.5">
              Step {step} of 7 · {STEPS[step - 1]}
            </span>
          </div>
        </div>
        {listing && step < 7 && <span className="font-body text-body-sm text-light-on-surface-variant">Draft saved</span>}
      </header>
      <div className="md:hidden w-full h-1.5 bg-light-surface-container-high">
        <div className="h-full bg-light-primary transition-all duration-300 ease-out" style={{ width: `${(step / 7) * 100}%` }} />
      </div>

      <div className="w-full md:max-w-5xl md:mx-auto md:px-gutter-lg md:pt-gutter-xl md:pb-gutter-xl md:grid md:grid-cols-12 md:gap-gutter-xl md:items-start">
        {/* Steps: a row of numbers on phones, a list on the left from tablet up */}
        <nav aria-label="Steps" className="px-gutter-md pt-gutter-sm md:p-0 md:col-span-4 lg:col-span-3 md:sticky md:top-[96px]">
          <div className="hidden md:flex flex-col gap-gutter-xs mb-gutter-md">
            <h1 className="font-headline text-headline-md text-light-on-surface">{editId && !submittable ? 'Edit listing' : 'Post a listing'}</h1>
            <span className="font-body text-body-sm text-light-on-surface-variant">{listing && step < 7 ? 'Draft saved' : 'Takes about five minutes'}</span>
          </div>
          <ol className="flex md:flex-col items-center md:items-stretch justify-between gap-gutter-xs">
            {STEPS.map((label, index) => {
              const number = index + 1;
              const allowed = number <= reached && step < 7 && number < 7 && (number !== 1 || canChangeCategory) && (number < 4 || Boolean(listing));
              const current = number === step;
              const done = number < reached || number < step;
              return (
                <li key={label} className="flex-1 md:flex-none">
                  <button
                    type="button"
                    disabled={!allowed}
                    onClick={() => goTo(number)}
                    aria-current={current ? 'step' : undefined}
                    aria-label={`Step ${number}: ${label}`}
                    className={`press w-full min-h-[32px] md:min-h-[40px] rounded-full md:rounded md:px-gutter-sm flex items-center justify-center md:justify-start gap-gutter-sm font-label text-label-sm md:text-label-md transition-colors duration-200 ${
                      current
                        ? 'bg-light-primary text-light-on-primary'
                        : number <= reached
                          ? 'bg-light-primary-container text-light-on-primary-container md:bg-transparent md:text-light-on-surface md:hover:bg-light-surface-container-low'
                          : 'bg-light-surface-container-low text-light-on-surface-variant md:bg-transparent'
                    }`}
                  >
                    <span
                      className={`md:w-6 md:h-6 md:rounded-full md:flex md:items-center md:justify-center md:shrink-0 ${current ? 'md:bg-light-on-primary/20' : done ? 'md:bg-light-primary-container md:text-light-on-primary-container' : 'md:border md:border-light-outline-variant'}`}
                    >
                      {done && !current ? <Icon name="check_circle" className="hidden md:inline text-[16px]" /> : null}
                      <span className={done && !current ? 'md:hidden' : ''}>{number}</span>
                    </span>
                    <span className="hidden md:inline">{label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <main
          key={step}
          className="page-enter flex-1 px-gutter-md pt-gutter-md pb-gutter-md md:p-gutter-lg md:col-span-8 lg:col-span-9 md:bg-light-surface-container-lowest md:border md:border-light-outline-variant md:rounded-md flex flex-col gap-gutter-md"
        >
          {listing?.status === 'rejected' && listing.rejection && step < 7 && (
            <div className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
              Not approved: {listing.rejection.note || listing.rejection.reasonCode}. Fix it and submit again.
            </div>
          )}
          {notices.map((notice) => (
            <div key={notice} role="status" className="p-gutter-sm rounded bg-warning-container text-on-warning-container font-body text-body-sm animate-fade-in">
              {notice}
            </div>
          ))}

          {step === 1 && (
            <section className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-on-surface">What are you listing?</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">The next step asks only for the details that fit this type.</p>
              {categories.length === 0 && !error ? (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-gutter-sm" aria-label="Loading types">
                  {[0, 1, 2, 3, 4, 5].map((key) => (
                    <span key={key} className="skeleton h-20 rounded-md" />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
                  {categories.map((item, index) => {
                    const on = item.key === form.categoryKey;
                    const info = typeCopy(item.key);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setForm((current) =>
                            current.categoryKey === item.key
                              ? current
                              : {
                                  ...current,
                                  categoryKey: item.key,
                                  pricePeriod: item.pricing.default,
                                },
                          )
                        }
                        style={{ animationDelay: `${index * 30}ms` }}
                        className={`press animate-fade-up ${index === 0 ? 'col-span-2 lg:col-span-1' : ''} p-gutter-sm md:p-gutter-md rounded-md text-left flex items-start gap-gutter-sm border transition-colors duration-150 ${
                          on
                            ? 'bg-light-primary text-light-on-primary border-light-primary shadow-card'
                            : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:border-light-primary'
                        }`}
                      >
                        <Icon name={info.icon} className={`text-[22px] shrink-0 ${on ? '' : 'text-light-primary'}`} />
                        <span className="flex flex-col min-w-0 flex-1">
                          <span className="font-title text-label-lg md:text-title-md">{item.label}</span>
                          <span className={`font-body text-body-sm ${on ? 'text-light-on-primary/85' : 'text-light-on-surface-variant'}`}>{info.note}</span>
                        </span>
                        {on && <Icon name="check_circle" className="text-[20px] shrink-0 animate-pop" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {step === 2 && (
            <section className="flex flex-col gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <h2 className="font-headline text-headline-md text-light-on-surface">{copy.name} details and price</h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">Fields marked optional can be left empty.</p>
              </div>
              <Labelled label="Listing title" hint={`${form.title.trim().length}/80`}>
                <input type="text" value={form.title} maxLength={80} onChange={(e) => set('title', e.target.value)} placeholder={`e.g. ${copy.titleExample}`} className={`${field} px-gutter-md`} />
              </Labelled>

              {requiredFields.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
                  {requiredFields.map((item) => (
                    <DetailInput key={item.key} field={item} value={form.details[item.key]} onChange={(value) => setDetail(item.key, value)} />
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 gap-gutter-sm">
                <Labelled label={pricing.label}>
                  <input type="number" inputMode="decimal" min={0} placeholder="0" value={form.price} onChange={(e) => set('price', e.target.value)} className={field} />
                </Labelled>
                <Labelled label="Currency">
                  <select value={form.currency} onChange={(e) => set('currency', e.target.value as Form['currency'])} className={`${field} px-gutter-xs`}>
                    <option value="USD">USD ($)</option>
                    <option value="LRD">LRD (L$)</option>
                  </select>
                </Labelled>
                {pricing.periods.length > 1 ? (
                  <Labelled label="Charged">
                    <select value={form.pricePeriod} onChange={(e) => set('pricePeriod', e.target.value as PricePeriod)} className={`${field} px-gutter-xs`}>
                      {pricing.periods.map((value) => (
                        <option key={value} value={value}>
                          {PERIOD_LABELS[value]}
                        </option>
                      ))}
                    </select>
                  </Labelled>
                ) : (
                  <Labelled label="Charged">
                    <input type="text" readOnly value={PERIOD_LABELS[pricing.periods[0]]} className={`${field} bg-light-surface-container-low text-light-on-surface-variant`} />
                  </Labelled>
                )}
              </div>
              <PriceHint price={form.price} currency={form.currency} />

              {optionalFields.length > 0 && (
                <fieldset className="flex flex-col gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
                  <legend className="font-title text-title-md text-light-on-surface pt-gutter-sm">More details</legend>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-gutter-sm">
                    {optionalFields.map((item) => (
                      <DetailInput key={item.key} field={item} value={form.details[item.key]} onChange={(value) => setDetail(item.key, value)} />
                    ))}
                  </div>
                </fieldset>
              )}

              <Labelled label="Description" hint={`${form.description.trim().length}/2000`}>
                <textarea
                  rows={4}
                  value={form.description}
                  maxLength={2000}
                  onChange={(e) => set('description', e.target.value)}
                  placeholder={`e.g. ${copy.descriptionExample}`}
                  className={`${field} p-gutter-sm`}
                />
              </Labelled>
              <p className="font-body text-body-sm text-light-on-surface-variant">Do not write phone numbers or links here; they are removed. People reach you with the Call and WhatsApp buttons.</p>
            </section>
          )}

          {step === 3 && <LocationStep form={form} set={set} />}

          {step === 4 && listing && (
            <section className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-on-surface">Add 3 to 5 photos</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">{copy.photoTips} The first photo is the cover. Use real photos you took; AI-made or AI-edited photos are not accepted. <Link to="/help#photos" className="text-light-primary underline">Photo tips</Link></p>
              <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-gutter-xs">
                {photos.map((photo, index) => (
                  <div key={photo.id} className="group relative h-24 md:h-28 rounded overflow-hidden border border-light-outline-variant bg-light-surface-container-high animate-scale-in">
                    {photo.thumbUrl && <img src={photo.thumbUrl} alt={`Photo ${index + 1}`} className="w-full h-full object-cover" />}
                    {index === 0 ? (
                      <span className="absolute bottom-1 left-1 px-gutter-xs rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm">Cover</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void makeCover(photo.id)}
                        className="absolute bottom-1 left-1 px-gutter-xs rounded-sm bg-light-surface-container-lowest/90 text-light-on-surface font-label text-label-sm"
                      >
                        Make cover
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void removeMedia(photo.id)}
                      aria-label={`Remove photo ${index + 1}`}
                      className="absolute top-1 right-1 w-7 h-7 rounded-full bg-light-surface-container-lowest/90 text-light-error flex items-center justify-center"
                    >
                      <Icon name="close" className="text-[16px]" />
                    </button>
                  </div>
                ))}
                {photos.length < 5 && (
                  <label className="h-24 md:h-28 rounded border-2 border-dashed border-light-outline text-light-primary flex flex-col items-center justify-center gap-gutter-xs cursor-pointer hover:border-light-primary hover:bg-light-primary/5 transition-colors focus-within:ring-2 focus-within:ring-light-primary">
                    <Icon name="add" className="text-[24px]" />
                    <span className="font-label text-label-sm">Add photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/heic"
                      multiple
                      className="sr-only"
                      disabled={Boolean(uploading)}
                      onChange={(e) => void addFiles(e.target.files, 'photo').then(() => (e.target.value = ''))}
                    />
                  </label>
                )}
              </div>
              {uploading && (
                <div className="flex items-center gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant">
                  <Icon name="progress_activity" className="text-light-primary text-[18px] animate-spin" />
                  <span className="font-label text-label-sm text-light-on-surface truncate">Uploading {uploading}…</span>
                </div>
              )}
              <div
                className={`flex items-center justify-between p-gutter-sm rounded ${photos.length >= 3 ? 'bg-success-container text-on-success-container' : 'bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant'}`}
              >
                <span className="font-label text-label-md">
                  {photos.length} of 5 photos added
                  {photos.length >= 3 ? '' : `, ${3 - photos.length} more needed`}
                </span>
              </div>
              <div className="p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between gap-gutter-sm">
                <div className="flex flex-col">
                  <span className="font-label text-label-md text-light-on-surface">Walkthrough video (optional)</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">Up to 60 seconds. Needed later for a Verified badge.</span>
                </div>
                {video ? (
                  <button
                    type="button"
                    onClick={() => void removeMedia(video.id)}
                    className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-sm text-light-error shrink-0"
                  >
                    Remove video
                  </button>
                ) : (
                  <label className="min-h-[36px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface inline-flex items-center cursor-pointer shrink-0">
                    <Icon name="videocam" className="text-[16px] mr-gutter-xs" />
                    Add video
                    <input
                      type="file"
                      accept="video/mp4,video/quicktime,video/webm"
                      className="sr-only"
                      disabled={Boolean(uploading)}
                      onChange={(e) => void addFiles(e.target.files, 'video').then(() => (e.target.value = ''))}
                    />
                  </label>
                )}
              </div>
            </section>
          )}

          {step === 5 && (
            <section className="flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-on-surface">How people reach you</h2>
              <Labelled label="Phone number">
                <input type="tel" value={user.phone} readOnly className={`${field} px-gutter-md font-mono text-mono-md bg-light-surface-container-low text-light-on-surface-variant`} />
              </Labelled>
              <Labelled label="WhatsApp number (if different)">
                <input
                  type="tel"
                  inputMode="tel"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="Same as my phone"
                  className={`${field} px-gutter-md font-mono text-mono-md`}
                />
              </Labelled>
              <div className="p-gutter-sm rounded bg-success-container text-on-success-container flex items-center gap-gutter-xs">
                <Icon name="verified_user" className="text-[18px] shrink-0" />
                <span className="font-label text-label-md">Phone confirmed by SMS code for {user.phone}</span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">Your number shows only to signed-in people who tap Call or WhatsApp. It is never printed on the listing page.</p>
            </section>
          )}

          {step === 6 && listing && <Preview listing={listing} form={form} fields={fields} phone={user.phone} ownerPhone={forOwner ? ownerForm.phone.trim() : undefined} categoryLabel={category?.label ?? listing.category.label} submittable={submittable} />}
          {step === 6 && listing && listing.status === 'draft' && user.roles.includes('field_agent') && (
            <section aria-label="Who owns this place" data-owner-choice className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
              <h2 className="font-title text-title-md text-light-on-surface">Who owns this place?</h2>
              <div className="flex flex-wrap gap-gutter-xs">
                {([[false, 'I own or manage it'], [true, 'For an owner I am helping']] as Array<[boolean, string]>).map(([value, label]) => (
                  <label key={label} className={`flex items-center gap-gutter-xs min-h-[40px] px-gutter-sm rounded border cursor-pointer font-label text-label-md ${forOwner === value ? 'border-light-primary bg-light-surface-container-low' : 'border-light-outline-variant'}`}>
                    <input type="radio" name="owner-choice" checked={forOwner === value} onChange={() => setForOwner(value)} />
                    {label}
                  </label>
                ))}
              </div>
              {forOwner && (
                <>
                  <Labelled label="Owner's phone number" hint="They get an SMS to confirm">
                    <input type="tel" inputMode="tel" name="ownerPhone" value={ownerForm.phone} onChange={(e) => setOwnerForm({ ...ownerForm, phone: e.target.value })} placeholder="0770 123 456" className={`${field} px-gutter-md font-mono text-mono-md`} />
                  </Labelled>
                  <Labelled label="Owner's name">
                    <input type="text" name="ownerName" maxLength={60} value={ownerForm.name} onChange={(e) => setOwnerForm({ ...ownerForm, name: e.target.value })} className={`${field} px-gutter-md font-body text-body-md`} />
                  </Labelled>
                  <Labelled label="How did the owner agree?">
                    <select name="consentMethod" value={ownerForm.method} onChange={(e) => setOwnerForm({ ...ownerForm, method: e.target.value as ConsentMethod })} className={`${field} px-gutter-md font-body text-body-md`}>
                      <option value="in_person">In person, at the property</option>
                      <option value="phone_call">On a phone call</option>
                      <option value="written">Written or signed note</option>
                    </select>
                  </Labelled>
                  <Labelled label="Note (optional)">
                    <input type="text" name="consentNote" maxLength={500} value={ownerForm.note} onChange={(e) => setOwnerForm({ ...ownerForm, note: e.target.value })} placeholder="For example: met him at the gate with his son" className={`${field} px-gutter-md font-body text-body-md`} />
                  </Labelled>
                  <label className="flex items-start gap-gutter-xs font-body text-body-md text-light-on-surface">
                    <input type="checkbox" name="ownerConsent" className="mt-1" checked={ownerForm.consent} onChange={(e) => setOwnerForm({ ...ownerForm, consent: e.target.checked })} />
                    The owner agreed that MonKpa may list this place and show their number to people who sign in.
                  </label>
                  <p className="font-body text-body-sm text-light-on-surface-variant">The listing becomes theirs. It goes live only after they confirm by the SMS link and MonKpa approves it.</p>
                </>
              )}
            </section>
          )}

          {step === 7 && listing && ownerSent && (
            <section data-owner-sent className="md:border-0 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg text-center flex flex-col items-center gap-gutter-sm animate-fade-up">
              <span className="w-12 h-12 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
                <Icon name="sms" className="text-[28px]" />
              </span>
              <h2 className="font-headline text-headline-md text-light-on-surface">Sent to the owner to confirm</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {ownerSent.name} gets an SMS at {ownerSent.phone} with a link to confirm. MonKpa reviews the listing meanwhile, and it goes live once they confirm.
              </p>
              <Link to="/admin" className="press w-full md:w-auto md:px-gutter-xl min-h-[44px] rounded bg-light-primary text-light-on-primary inline-flex items-center justify-center font-label text-label-lg mt-gutter-xs">
                Back to Field work
              </Link>
            </section>
          )}

          {step === 7 && listing && !ownerSent && (
            <section className="md:border-0 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg text-center flex flex-col items-center gap-gutter-sm animate-fade-up">
              <span className="w-12 h-12 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
                <Icon name="hourglass_top" className="text-[28px]" />
              </span>
              <span className="px-gutter-sm py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-md">
                {listing.status === 'queued' ? 'In line for review' : 'Pending review'}
              </span>
              <h2 className="font-headline text-headline-md text-light-on-surface">Listing sent for review</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {listing.status === 'queued'
                  ? `Today's review places are full, so your listing is ${submittedLabel.toLowerCase() || 'in line for review'} and will be checked next. `
                  : `MonKpa will review your ${photos.length} photos and details. `}
                Once approved it goes live, and you confirm it is still available every 14 days.
              </p>
              <Link
                to="/my-listings"
                className="press w-full md:w-auto md:px-gutter-xl min-h-[44px] rounded hover:bg-light-primary-container bg-light-primary text-light-on-primary inline-flex items-center justify-center font-label text-label-lg mt-gutter-xs"
              >
                View in My Listings
              </Link>
            </section>
          )}

          {error && (
            <div role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container flex items-center gap-gutter-xs animate-fade-up">
              <Icon name="error" className="text-[18px] shrink-0" />
              <span className="font-body text-body-sm">{error}</span>
            </div>
          )}

          {step < 7 && (
            <div className="hidden md:flex items-center justify-between gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
              <button
                type="button"
                disabled={step === 1 || (step === 2 && !canChangeCategory) || busy}
                onClick={() => goTo(step - 1)}
                className="press min-h-[44px] px-gutter-lg rounded border border-light-outline-variant text-light-on-surface font-label text-label-lg hover:bg-light-surface-container-low disabled:opacity-40 disabled:pointer-events-none"
              >
                Back
              </button>
              <button
                type="button"
                disabled={busy || Boolean(uploading)}
                onClick={() => void next()}
                className="press min-h-[44px] px-gutter-xl rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container hover:shadow-card transition disabled:opacity-60"
              >
                {busy ? 'Saving…' : step === 6 ? (submittable ? (forOwner ? 'Send to the owner' : 'Submit for review') : 'Done') : step === 3 && !listing ? 'Save draft and add photos' : 'Continue'}
              </button>
            </div>
          )}
        </main>
      </div>

      {step < 7 && (
        <div className="md:hidden fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
          <button
            type="button"
            disabled={step === 1 || (step === 2 && !canChangeCategory) || busy}
            onClick={() => goTo(step - 1)}
            className="press min-h-[44px] px-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant font-label text-label-lg disabled:opacity-50"
          >
            Back
          </button>
          <button
            type="button"
            disabled={busy || Boolean(uploading)}
            onClick={() => void next()}
            className="press flex-1 min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60"
          >
            {busy ? 'Saving…' : step === 6 ? (submittable ? (forOwner ? 'Send to the owner' : 'Submit for review') : 'Done') : step === 3 && !listing ? 'Save draft and add photos' : 'Next step'}
          </button>
        </div>
      )}
    </Page>
  );
}

function Labelled({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-gutter-xs">
      <span className="font-label text-label-md text-light-on-surface flex items-center justify-between">
        {label}
        {hint && <span className="font-body text-body-sm text-light-on-surface-variant">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

const ADVANCE_CHOICES = [0, 1, 2, 3, 6, 12];

/** One category field, drawn from its type (REQ-CAT-001). */
function DetailInput({ field: item, value, onChange }: { field: CategoryField; value: DetailValue | undefined; onChange: (value: DetailValue) => void }) {
  const label = `${item.label}${UNITS[item.key] ? ` (${UNITS[item.key]})` : ''}${item.required ? '' : ' (optional)'}`;
  const wide = item.type === 'text';
  const wrap = (child: ReactNode) => <div className={wide ? 'col-span-2 lg:col-span-3' : ''}>{child}</div>;
  if (item.type === 'select') {
    return wrap(
      <Labelled label={label}>
        <select value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || null)} className={field}>
          <option value="">Choose…</option>
          {item.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Labelled>,
    );
  }
  if (item.type === 'boolean') {
    const yes = item.key === 'hasFence' ? 'Yes, fenced' : item.key === 'furnished' ? 'Furnished' : 'Yes';
    const no = item.key === 'hasFence' ? 'No' : item.key === 'furnished' ? 'Unfurnished' : 'No';
    return wrap(
      <Labelled label={label}>
        <select value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={(e) => onChange(e.target.value === 'yes' ? true : e.target.value === 'no' ? false : null)} className={field}>
          <option value="">Choose…</option>
          <option value="yes">{yes}</option>
          <option value="no">{no}</option>
        </select>
      </Labelled>,
    );
  }
  if (item.type === 'integer') {
    if (item.key === 'advanceMonths') {
      return wrap(
        <Labelled label={label}>
          <select value={typeof value === 'number' ? String(value) : ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} className={field}>
            <option value="">Choose…</option>
            {ADVANCE_CHOICES.map((months) => (
              <option key={months} value={months}>
                {months === 0 ? 'None' : `${months} month${months === 1 ? '' : 's'}`}
              </option>
            ))}
          </select>
        </Labelled>,
      );
    }
    return wrap(
      <Labelled label={label}>
        <input
          type="number"
          inputMode="numeric"
          min={item.min}
          max={item.max}
          placeholder={PLACEHOLDERS[item.key]}
          value={typeof value === 'number' ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Math.trunc(Number(e.target.value)))}
          className={field}
        />
      </Labelled>,
    );
  }
  return wrap(
    <Labelled label={label}>
      <input
        type="text"
        maxLength={item.maxLength}
        placeholder={PLACEHOLDERS[item.key]}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        className={`${field} px-gutter-md`}
      />
    </Labelled>,
  );
}

/** County › District › Community from the gazetteer, plus the map pin (checked inside the county). */
function LocationStep({ form, set }: { form: Form; set: <K extends keyof Form>(key: K, value: Form[K]) => void }) {
  const [counties, setCounties] = useState<County[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [adjust, setAdjust] = useState(false);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');
  const userMoved = useRef(false);
  const pilot = usePilot();

  useEffect(() => {
    getCounties()
      .then(setCounties)
      .catch(() => setNote('Counties could not load.'));
  }, []);
  // During the pilot every listing is in the pilot county, so it is chosen for the lister.
  useEffect(() => {
    if (pilot && form.countyId !== pilot.id) {
      set('countyId', pilot.id);
      set('districtId', '');
      set('communityId', '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pilot]);
  useEffect(() => {
    setDistricts([]);
    if (form.countyId)
      getDistricts(form.countyId)
        .then(setDistricts)
        .catch(() => undefined);
  }, [form.countyId]);
  useEffect(() => {
    setCommunities([]);
    if (form.districtId)
      getCommunities(form.districtId)
        .then(setCommunities)
        .catch(() => undefined);
  }, [form.districtId]);

  // Until the lister places it, the pin follows the most precise place chosen.
  const centre = useMemo(() => {
    const place = communities.find((item) => item.id === form.communityId) ?? districts.find((item) => item.id === form.districtId) ?? counties.find((item) => item.id === form.countyId);
    return place && place.lat !== null && place.lng !== null ? { lat: place.lat, lng: place.lng, name: place.name } : null;
  }, [communities, districts, counties, form.communityId, form.districtId, form.countyId]);
  useEffect(() => {
    if (!userMoved.current && centre) {
      set('lat', centre.lat.toFixed(6));
      set('lng', centre.lng.toFixed(6));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centre]);

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setNote('This phone cannot share its location. Type the pin instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        userMoved.current = true;
        set('lat', position.coords.latitude.toFixed(6));
        set('lng', position.coords.longitude.toFixed(6));
        setNote('Pin set where you are standing. Stand at the property for the best result.');
        setLocating(false);
      },
      () => {
        setNote('Location was not shared. Use the community centre or type the pin.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const lat = Number(form.lat);
  const lng = Number(form.lng);
  const pinSet = form.lat !== '' && form.lng !== '' && !Number.isNaN(lat) && !Number.isNaN(lng);
  const needsCommunity = Boolean(form.districtId) && communities.length > 0;

  return (
    <section className="flex flex-col gap-gutter-sm">
      <h2 className="font-headline text-headline-md text-light-on-surface">Where is it?</h2>
      {pilot ? (
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">County</span>
          <div className="min-h-[44px] px-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex items-center gap-gutter-xs font-body text-body-md text-light-on-surface">
            <Icon name="location_on" className="text-light-primary text-[18px]" />
            {pilot.name} County
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant">MonKpa is starting in {pilot.name} County. Other counties will open later.</p>
        </div>
      ) : (
      <Labelled label="County">
        <select
          value={form.countyId}
          onChange={(e) => {
            set('countyId', e.target.value);
            set('districtId', '');
            set('communityId', '');
          }}
          className={field}
        >
          <option value="">Choose county…</option>
          {counties.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Labelled>
      )}
      <Labelled label="District">
        <select
          value={form.districtId}
          disabled={!form.countyId}
          onChange={(e) => {
            set('districtId', e.target.value);
            set('communityId', '');
          }}
          className={field}
        >
          <option value="">Choose district…</option>
          {districts.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Labelled>
      <CommunityPicker
        districtId={form.districtId}
        communities={communities}
        value={form.communityId}
        disabled={!form.districtId}
        label={needsCommunity || !form.districtId ? 'Community' : 'Community (optional)'}
        placeholder={form.districtId ? 'Type to search, or add yours' : 'Choose a district first'}
        onChange={(id) => set('communityId', id)}
        onAdded={(item) => setCommunities((current) => (current.some((c) => c.id === item.id) ? current : [...current, item].sort((x, y) => x.name.localeCompare(y.name))))}
      />
      {form.districtId && communities.length === 0 && (
        <p className="font-body text-body-sm text-light-on-surface-variant animate-fade-in">
          No communities are listed for this district yet. Type yours to add it, or leave it empty and the listing will show under the district.
        </p>
      )}
      <div className="p-gutter-md rounded-md bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-gutter-sm">
        <div className="flex items-center justify-between gap-gutter-sm">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-body text-body-sm text-light-on-surface">
              Map pin
              {centre && !userMoved.current ? `: ${centre.name} area` : ''}
            </span>
            <span
              className={`inline-flex self-start px-gutter-sm py-0.5 rounded-sm font-label text-label-sm ${pinSet ? 'bg-success-container text-on-success-container' : 'bg-warning-container text-on-warning-container'}`}
            >
              {pinSet ? `Pin set (${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'})` : 'Pin not set'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAdjust((value) => !value)}
            className="min-h-[36px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface shrink-0"
          >
            Adjust pin
          </button>
        </div>
        {adjust && (
          <div className="flex flex-col gap-gutter-sm">
            <button
              type="button"
              onClick={useMyLocation}
              disabled={locating}
              className="min-h-[40px] rounded bg-light-primary text-light-on-primary font-label text-label-md inline-flex items-center justify-center gap-gutter-xs disabled:opacity-60"
            >
              <Icon name="pin_drop" className="text-[18px]" />
              {locating ? 'Finding you…' : 'Use my location (stand at the property)'}
            </button>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <Labelled label="Latitude">
                <input
                  type="number"
                  step="0.000001"
                  value={form.lat}
                  onChange={(e) => {
                    userMoved.current = true;
                    set('lat', e.target.value);
                  }}
                  className={`${field} font-mono text-mono-md`}
                />
              </Labelled>
              <Labelled label="Longitude">
                <input
                  type="number"
                  step="0.000001"
                  value={form.lng}
                  onChange={(e) => {
                    userMoved.current = true;
                    set('lng', e.target.value);
                  }}
                  className={`${field} font-mono text-mono-md`}
                />
              </Labelled>
            </div>
          </div>
        )}
        <span className="font-body text-body-sm text-light-on-surface-variant">
          {note || 'People see the pin within about 200 m, never the exact door. The pin must be inside the county you chose.'}
        </span>
      </div>
    </section>
  );
}

function Preview({
  listing,
  form,
  fields,
  phone,
  ownerPhone,
  categoryLabel,
  submittable,
}: {
  listing: OwnerListing;
  form: Form;
  fields: CategoryField[];
  phone: string;
  /** Field agents listing for an owner: the owner's number as typed (shown instead of the agent's). */
  ownerPhone?: string;
  categoryLabel: string;
  submittable: boolean;
}) {
  const photos = listing.media.filter((item) => item.kind === 'photo');
  const describe = describeDetail;
  const place = [listing.community?.name, listing.district?.name].filter(Boolean).join(', ');
  return (
    <section className="flex flex-col gap-gutter-sm">
      <h2 className="font-headline text-headline-md text-light-on-surface">Preview your listing</h2>
      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
        <div className="relative h-44 bg-light-surface-container-high">
          {photos[0]?.thumbUrl && <img src={photos[0].thumbUrl} alt="Listing preview" className="h-44 w-full object-cover" />}
          <span className="absolute top-2 left-2 px-gutter-sm py-0.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm">{categoryLabel}</span>
          <span className="absolute bottom-2 right-2 px-gutter-sm py-0.5 rounded-sm bg-light-inverse-surface text-light-inverse-on-surface font-label text-label-sm">{photos.length} photos</span>
        </div>
        <div className="p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-headline text-headline-md text-light-primary tabular-nums">{priceLabel(Math.round(Number(form.price) * 100), form.currency, form.pricePeriod)}</span>
          <h3 className="font-title text-title-md text-light-on-surface">{listing.title}</h3>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {place ? `${place} · ` : ''}
            {listing.county.name}
          </p>
          <div className="grid grid-cols-2 gap-gutter-xs pt-gutter-xs border-t border-light-outline-variant font-body text-body-sm text-light-on-surface">
            {fields.map((item) => {
              const text = describe(item, form.details[item.key]);
              return text ? (
                <span key={item.key} className={item.type === 'text' ? 'col-span-2' : ''}>
                  {item.label}: {text}
                </span>
              ) : null;
            })}
          </div>
          <p className="font-body text-body-sm text-light-on-surface-variant pt-gutter-xs border-t border-light-outline-variant whitespace-pre-line">{listing.description}</p>
          <div className="pt-gutter-xs border-t border-light-outline-variant flex items-center justify-between">
            <span className="font-mono text-mono-md text-light-on-surface">{ownerPhone !== undefined ? ownerPhone || 'The owner’s number' : phone}</span>
            {ownerPhone !== undefined ? (
              <span className="px-gutter-sm py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">Owner confirms by SMS</span>
            ) : (
              <span className="px-gutter-sm py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">Phone confirmed</span>
            )}
          </div>
        </div>
      </div>
      <div className="p-gutter-sm rounded bg-warning-container text-on-warning-container flex items-start gap-gutter-xs">
        <Icon name="shield" className="text-[18px] shrink-0 mt-0.5" />
        <span className="font-body text-body-sm">Never pay before you see the place and meet the owner. MonKpa never asks you to send money.</span>
      </div>
      <div className="p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant font-body text-body-sm">
        {submittable ? 'Every new listing goes to MonKpa review before publishing.' : 'Changes to price, location or photos go back to MonKpa review before they show.'}
      </div>
    </section>
  );
}

/**
 * REQ-CUR-001: "≈ L$4,750 at MonKpa's rate" under the price. Only a hint: the price is saved
 * exactly as typed, in the currency chosen (no silent conversion).
 */
function PriceHint({ price, currency }: { price: string; currency: 'USD' | 'LRD' }) {
  const [rate, setRate] = useState<{ rate: number; effectiveAt: string } | null>(null);
  useEffect(() => {
    getLatestRate().then(setRate).catch(() => setRate(null));
  }, []);
  const amount = Number(price);
  if (!rate || !Number.isFinite(amount) || amount <= 0) return null;
  const converted = currency === 'USD' ? amount * rate.rate : amount / rate.rate;
  return (
    <p className="font-body text-body-sm text-light-on-surface-variant" aria-live="polite" data-price-hint>
      ≈ {money(Math.round(converted) * 100, currency === 'USD' ? 'LRD' : 'USD')} at MonKpa’s rate of US$1 = L${rate.rate.toLocaleString('en-US')} ({shortDate(rate.effectiveAt)}). Seekers see your price as you typed it.
    </p>
  );
}
