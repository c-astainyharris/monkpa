import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ApiError,
  createListing,
  deleteMedia,
  getCategories,
  getCommunities,
  getCounties,
  getDistricts,
  getMyListing,
  reorderMedia,
  submitListing,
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
import { Page } from '../ui/Shell';
import { priceLabel } from '../ui/format';
import { MediaProblem, preparePhoto, prepareVideo } from '../ui/media';
import { useToast } from '../ui/state';

const STEPS = ['Choose category', 'Details & price', 'Location', 'Photos', 'Contact', 'Preview', 'Submitted'];
const LOCAL_KEY = 'monkpa_listing_draft';
const field =
  'min-h-[44px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline font-body text-body-md text-light-on-surface focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none disabled:opacity-60';

// Mockup order: Empty Room first and largest.
const CATEGORY_NOTES: Record<string, string> = { empty_single_room: 'Single or self-contained room (main product)' };

const PERIODS: Array<[PricePeriod, string]> = [
  ['per_month', 'Monthly'],
  ['per_year', 'Yearly'],
  ['per_night', 'Per night'],
  ['one_time', 'One-time'],
];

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
  const [form, setForm] = useState<Form>(() => (editId ? EMPTY : readLocal() ?? EMPTY));
  const [listing, setListing] = useState<OwnerListing | null>(null);
  const [step, setStep] = useState(editId ? 2 : 1);
  const [reached, setReached] = useState(editId ? 6 : 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notices, setNotices] = useState<string[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const [whatsapp, setWhatsapp] = useState('');
  const [submittedLabel, setSubmittedLabel] = useState('');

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
  const canChangeCategory = !listing || listing.status === 'draft' || listing.status === 'rejected';
  const submittable = !listing || listing.status === 'draft' || listing.status === 'rejected';
  const photos = (listing?.media ?? []).filter((item) => item.kind === 'photo');
  const video = (listing?.media ?? []).find((item) => item.kind === 'video');

  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname)}`} replace />;

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));
  const setDetail = (key: string, value: DetailValue) => setForm((current) => ({ ...current, details: { ...current.details, [key]: value } }));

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
        if (listing && listing.category.key !== form.categoryKey) {
          await save({ categoryKey: form.categoryKey });
          set('details', {});
        }
        goTo(2);
      } else if (step === 2) {
        const title = form.title.trim();
        const description = form.description.trim();
        if (title.length < 10 || title.length > 80) throw new MediaProblem('The title needs 10 to 80 characters.');
        if (!(Number(form.price) > 0)) throw new MediaProblem('Enter the price.');
        if (description.length < 30) throw new MediaProblem('The description needs at least 30 characters. Say what the room has and what is nearby.');
        const missing = fields.filter((item) => item.required && (form.details[item.key] === undefined || form.details[item.key] === null || form.details[item.key] === ''));
        if (missing.length) throw new MediaProblem(`Choose: ${missing.map((item) => item.label).join(', ')}.`);
        if (listing) {
          const data = input();
          await save({ title: data.title, description: data.description, priceAmountMinor: data.priceAmountMinor, currency: data.currency, pricePeriod: data.pricePeriod, details: data.details });
        }
        goTo(3);
      } else if (step === 3) {
        if (!form.countyId) throw new MediaProblem('Choose the county.');
        if (!form.lat || !form.lng || Number.isNaN(Number(form.lat)) || Number.isNaN(Number(form.lng))) throw new MediaProblem('Set the map pin.');
        if (listing) {
          const data = input();
          await save({ countyId: data.countyId, districtId: data.districtId, communityId: data.communityId, lat: data.lat, lng: data.lng });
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
        if (photos.length < 3) throw new MediaProblem('Please upload at least 3 photos before continuing.');
        goTo(5);
      } else if (step === 5) {
        const wa = whatsapp.trim();
        if (wa !== (user!.whatsappPhone ?? '')) {
          const result = await updateProfile({ whatsappPhone: wa || null });
          setUser(result.user);
        }
        goTo(6);
      } else if (step === 6) {
        if (submittable && listing) {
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
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm">
          <button type="button" onClick={close} className="w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low" aria-label="Close">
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
      <div className="w-full h-1.5 bg-light-surface-container-high">
        <div className="h-full bg-light-primary transition-all duration-surface-enter" style={{ width: `${(step / 7) * 100}%` }} />
      </div>
      <nav aria-label="Wizard steps" className="px-gutter-md pt-gutter-sm flex items-center justify-between gap-gutter-xs">
        {STEPS.map((label, index) => {
          const number = index + 1;
          const allowed = number <= reached && step < 7 && number < 7 && (number !== 1 || canChangeCategory) && (number < 4 || Boolean(listing));
          return (
            <button
              key={label}
              type="button"
              disabled={!allowed}
              onClick={() => goTo(number)}
              aria-current={number === step ? 'step' : undefined}
              aria-label={`Step ${number}: ${label}`}
              className={`flex-1 min-h-[32px] rounded-full font-label text-label-sm ${
                number === step ? 'bg-light-primary text-light-on-primary' : number <= reached ? 'bg-light-primary-container text-light-on-primary-container' : 'bg-light-surface-container-low text-light-on-surface-variant'
              }`}
            >
              {number}
            </button>
          );
        })}
      </nav>

      <main className="flex-1 px-gutter-md pt-gutter-md pb-gutter-md flex flex-col gap-gutter-md">
        {listing?.status === 'rejected' && listing.rejection && step < 7 && (
          <div className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
            Not approved: {listing.rejection.note || listing.rejection.reasonCode}. Fix it and submit again.
          </div>
        )}
        {notices.map((notice) => (
          <div key={notice} role="status" className="p-gutter-sm rounded bg-warning-container text-on-warning-container font-body text-body-sm">
            {notice}
          </div>
        ))}

        {step === 1 && (
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-light-on-surface">What are you listing?</h2>
            <div className="grid grid-cols-2 gap-gutter-sm">
              {categories.map((item, index) => {
                const on = item.key === form.categoryKey;
                return index === 0 ? (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set('categoryKey', item.key)}
                    className={`col-span-2 p-gutter-md rounded-md text-left flex items-center justify-between border-2 ${
                      on ? 'bg-light-primary text-light-on-primary border-light-primary' : 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant'
                    }`}
                  >
                    <div className="flex flex-col">
                      <span className="font-title text-title-md">{item.label}</span>
                      <span className={`font-body text-body-sm ${on ? 'text-light-on-primary-container' : 'text-light-on-surface-variant'}`}>{CATEGORY_NOTES[item.key] ?? ''}</span>
                    </div>
                    {on && <Icon name="check_circle" className="text-[22px]" />}
                  </button>
                ) : (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set('categoryKey', item.key)}
                    className={`min-h-[44px] p-gutter-sm rounded-md text-left font-title text-label-lg flex items-center justify-between ${
                      on ? 'bg-light-primary text-light-on-primary border border-light-primary' : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    <span>{item.label}</span>
                    {on && <Icon name="check_circle" className="text-[18px]" />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-light-on-surface">{form.categoryKey === 'empty_single_room' ? 'Room details & price' : 'Details & price'}</h2>
            <Labelled label="Listing title" hint={`${form.title.trim().length}/80`}>
              <input type="text" value={form.title} maxLength={80} onChange={(e) => set('title', e.target.value)} placeholder="Clean empty room near Red Light" className={`${field} px-gutter-md`} />
            </Labelled>
            <div className="grid grid-cols-3 gap-gutter-sm">
              <Labelled label="Price">
                <input type="number" inputMode="decimal" min={0} value={form.price} onChange={(e) => set('price', e.target.value)} className={field} />
              </Labelled>
              <Labelled label="Currency">
                <select value={form.currency} onChange={(e) => set('currency', e.target.value as Form['currency'])} className={`${field} px-gutter-xs`}>
                  <option value="USD">USD ($)</option>
                  <option value="LRD">LRD (L$)</option>
                </select>
              </Labelled>
              <Labelled label="Period">
                <select value={form.pricePeriod} onChange={(e) => set('pricePeriod', e.target.value as PricePeriod)} className={`${field} px-gutter-xs`}>
                  {PERIODS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Labelled>
            </div>
            {fields.length > 0 && (
              <div className="grid grid-cols-2 gap-gutter-sm">
                {fields.map((item) => (
                  <DetailInput key={item.key} field={item} value={form.details[item.key]} onChange={(value) => setDetail(item.key, value)} />
                ))}
              </div>
            )}
            <Labelled label="Description" hint={`${form.description.trim().length}/2000`}>
              <textarea
                rows={4}
                value={form.description}
                maxLength={2000}
                onChange={(e) => set('description', e.target.value)}
                placeholder="Freshly painted room in a fenced compound with well water and an LEC line. Five minutes from the main road."
                className={`${field} p-gutter-sm`}
              />
            </Labelled>
            <p className="font-body text-body-sm text-light-on-surface-variant">Do not write phone numbers or links: they are removed. Seekers reach you with the Call and WhatsApp buttons.</p>
          </section>
        )}

        {step === 3 && <LocationStep form={form} set={set} />}

        {step === 4 && listing && (
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-light-on-surface">Upload 3–5 photographs</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">Recommended: 1) Inside the room, 2) Outside the building, 3) Bathroom or toilet. The first photo is the cover.</p>
            <div className="grid grid-cols-3 gap-gutter-xs">
              {photos.map((photo, index) => (
                <div key={photo.id} className="relative h-24 rounded overflow-hidden border border-light-outline-variant bg-light-surface-container-high">
                  {photo.thumbUrl && <img src={photo.thumbUrl} alt={`Photo ${index + 1}`} className="w-full h-full object-cover" />}
                  {index === 0 ? (
                    <span className="absolute bottom-1 left-1 px-gutter-xs rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm">Cover</span>
                  ) : (
                    <button type="button" onClick={() => void makeCover(photo.id)} className="absolute bottom-1 left-1 px-gutter-xs rounded-sm bg-light-surface-container-lowest/90 text-light-on-surface font-label text-label-sm">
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
                <label className="h-24 rounded border-2 border-dashed border-light-outline text-light-primary flex flex-col items-center justify-center gap-gutter-xs cursor-pointer">
                  <Icon name="add" className="text-[24px]" />
                  <span className="font-label text-label-sm">Add photo</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple className="sr-only" disabled={Boolean(uploading)} onChange={(e) => void addFiles(e.target.files, 'photo').then(() => (e.target.value = ''))} />
                </label>
              )}
            </div>
            {uploading && (
              <div className="flex items-center gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant">
                <Icon name="progress_activity" className="text-light-primary text-[18px] animate-spin" />
                <span className="font-label text-label-sm text-light-on-surface truncate">Uploading {uploading}…</span>
              </div>
            )}
            <div className={`flex items-center justify-between p-gutter-sm rounded ${photos.length >= 3 ? 'bg-success-container text-on-success-container' : 'bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant'}`}>
              <span className="font-label text-label-md">
                {photos.length} of 5 photos uploaded{photos.length >= 3 ? ' (Minimum met)' : ` (need ${3 - photos.length} more)`}
              </span>
            </div>
            <div className="p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between gap-gutter-sm">
              <div className="flex flex-col">
                <span className="font-label text-label-md text-light-on-surface">Walkthrough video (optional)</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">Up to 60 seconds. Needed later for a Verified badge.</span>
              </div>
              {video ? (
                <button type="button" onClick={() => void removeMedia(video.id)} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-sm text-light-error shrink-0">
                  Remove video
                </button>
              ) : (
                <label className="min-h-[36px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface inline-flex items-center cursor-pointer shrink-0">
                  <Icon name="videocam" className="text-[16px] mr-gutter-xs" />
                  Add video
                  <input type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" disabled={Boolean(uploading)} onChange={(e) => void addFiles(e.target.files, 'video').then(() => (e.target.value = ''))} />
                </label>
              )}
            </div>
          </section>
        )}

        {step === 5 && (
          <section className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-light-on-surface">Owner contact details</h2>
            <Labelled label="Phone number">
              <input type="tel" value={user.phone} readOnly className={`${field} px-gutter-md font-mono text-mono-md bg-light-surface-container-low text-light-on-surface-variant`} />
            </Labelled>
            <Labelled label="WhatsApp number (if different)">
              <input type="tel" inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Same as my phone" className={`${field} px-gutter-md font-mono text-mono-md`} />
            </Labelled>
            <div className="p-gutter-sm rounded bg-success-container text-on-success-container flex items-center gap-gutter-xs">
              <Icon name="verified_user" className="text-[18px] shrink-0" />
              <span className="font-label text-label-md">Phone confirmed by SMS code for {user.phone}</span>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant">Your number is shown only to signed-in seekers who tap Call or WhatsApp, never on the listing page.</p>
          </section>
        )}

        {step === 6 && listing && <Preview listing={listing} form={form} fields={fields} phone={user.phone} categoryLabel={category?.label ?? listing.category.label} submittable={submittable} />}

        {step === 7 && listing && (
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg text-center flex flex-col items-center gap-gutter-sm">
            <span className="w-12 h-12 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
              <Icon name="hourglass_top" className="text-[28px]" />
            </span>
            <span className="px-gutter-sm py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-md">
              {listing.status === 'queued' ? 'In line for review' : 'Pending Review'}
            </span>
            <h2 className="font-headline text-headline-md text-light-on-surface">Listing submitted!</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              {listing.status === 'queued'
                ? `Today's review places are full, so your listing is ${submittedLabel.toLowerCase() || 'in line for review'} and will be checked next. `
                : `MonKpa will review your ${photos.length} photos and details. `}
              Once approved it goes live, and you confirm it is still available every 14 days.
            </p>
            <Link to="/my-listings" className="w-full min-h-[44px] rounded bg-light-primary text-light-on-primary inline-flex items-center justify-center font-label text-label-lg mt-gutter-xs">
              View in My Listings
            </Link>
          </section>
        )}

        {error && (
          <div role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container flex items-center gap-gutter-xs">
            <Icon name="error" className="text-[18px] shrink-0" />
            <span className="font-body text-body-sm">{error}</span>
          </div>
        )}
      </main>

      {step < 7 && (
        <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
          <button
            type="button"
            disabled={step === 1 || (step === 2 && !canChangeCategory) || busy}
            onClick={() => goTo(step - 1)}
            className="min-h-[44px] px-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant font-label text-label-lg disabled:opacity-50"
          >
            Back
          </button>
          <button type="button" disabled={busy || Boolean(uploading)} onClick={() => void next()} className="flex-1 min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
            {busy ? 'Saving…' : step === 6 ? (submittable ? 'Submit for review' : 'Done') : step === 3 && !listing ? 'Save draft & add photos' : 'Next step'}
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
  const label = `${item.label}${item.required ? '' : ' (optional)'}`;
  const wide = item.type === 'text' || item.key === 'advanceMonths';
  const wrap = (child: ReactNode) => <div className={wide ? 'col-span-2' : ''}>{child}</div>;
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
    const yes = item.key === 'hasFence' ? 'Yes (gated)' : item.key === 'furnished' ? 'Furnished' : 'Yes';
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
          value={typeof value === 'number' ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Math.trunc(Number(e.target.value)))}
          className={field}
        />
      </Labelled>,
    );
  }
  return wrap(
    <Labelled label={label}>
      <input type="text" maxLength={item.maxLength} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} className={`${field} px-gutter-md`} />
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

  useEffect(() => {
    getCounties().then(setCounties).catch(() => setNote('Counties could not load.'));
  }, []);
  useEffect(() => {
    setDistricts([]);
    if (form.countyId) getDistricts(form.countyId).then(setDistricts).catch(() => undefined);
  }, [form.countyId]);
  useEffect(() => {
    setCommunities([]);
    if (form.districtId) getCommunities(form.districtId).then(setCommunities).catch(() => undefined);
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
      <h2 className="font-headline text-headline-md text-light-on-surface">Where is the property?</h2>
      <Labelled label="County (All 15 counties of Liberia)">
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
      <Labelled label={needsCommunity ? 'Community' : 'Community (none listed for this district yet)'}>
        <select value={form.communityId} disabled={!needsCommunity} onChange={(e) => set('communityId', e.target.value)} className={field}>
          <option value="">{needsCommunity ? 'Choose community…' : '—'}</option>
          {communities.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Labelled>
      <div className="p-gutter-md rounded-md bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-gutter-sm">
        <div className="flex items-center justify-between gap-gutter-sm">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-body text-body-sm text-light-on-surface">Map pin{centre && !userMoved.current ? `: ${centre.name} area` : ''}</span>
            <span className={`inline-flex self-start px-gutter-sm py-0.5 rounded-sm font-label text-label-sm ${pinSet ? 'bg-success-container text-on-success-container' : 'bg-warning-container text-on-warning-container'}`}>
              {pinSet ? `Pin set (${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'})` : 'Pin not set'}
            </span>
          </div>
          <button type="button" onClick={() => setAdjust((value) => !value)} className="min-h-[36px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-label text-label-sm text-light-on-surface shrink-0">
            Adjust pin
          </button>
        </div>
        {adjust && (
          <div className="flex flex-col gap-gutter-sm">
            <button type="button" onClick={useMyLocation} disabled={locating} className="min-h-[40px] rounded bg-light-primary text-light-on-primary font-label text-label-md inline-flex items-center justify-center gap-gutter-xs disabled:opacity-60">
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
          {note || 'Seekers see room pins within about 200 m, never the exact door. The pin must be inside the county you chose.'}
        </span>
      </div>
    </section>
  );
}

function Preview({ listing, form, fields, phone, categoryLabel, submittable }: { listing: OwnerListing; form: Form; fields: CategoryField[]; phone: string; categoryLabel: string; submittable: boolean }) {
  const photos = listing.media.filter((item) => item.kind === 'photo');
  const describe = (item: CategoryField, value: DetailValue | undefined) => {
    if (value === undefined || value === null || value === '') return null;
    if (item.type === 'select') return item.options?.find((option) => option.value === value)?.label ?? String(value);
    if (item.type === 'boolean') return item.key === 'furnished' ? (value ? 'Furnished' : 'Unfurnished') : value ? 'Yes' : 'No';
    if (item.key === 'advanceMonths') return value === 0 ? 'None' : `${value} month${value === 1 ? '' : 's'}`;
    return String(value);
  };
  const place = [listing.community?.name, listing.district?.name].filter(Boolean).join(', ');
  return (
    <section className="flex flex-col gap-gutter-sm">
      <h2 className="font-headline text-headline-md text-light-on-surface">Preview your listing</h2>
      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
        <div className="relative h-44 bg-light-surface-container-high">
          {photos[0]?.thumbUrl && <img src={photos[0].thumbUrl} alt="Listing preview" className="h-44 w-full object-cover" />}
          <span className="absolute top-2 left-2 px-gutter-sm py-0.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm">{categoryLabel}</span>
          <span className="absolute bottom-2 right-2 px-gutter-sm py-0.5 rounded-sm bg-light-inverse-surface text-light-inverse-on-surface font-label text-label-sm">
            {photos.length} photos
          </span>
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
            <span className="font-mono text-mono-md text-light-on-surface">{phone}</span>
            <span className="px-gutter-sm py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">OTP verified</span>
          </div>
        </div>
      </div>
      <div className="p-gutter-sm rounded bg-warning-container text-on-warning-container flex items-start gap-gutter-xs">
        <Icon name="shield" className="text-[18px] shrink-0 mt-0.5" />
        <span className="font-body text-body-sm">Never pay before you see the room and meet the owner. MonKpa never asks you to send money.</span>
      </div>
      <div className="p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant font-body text-body-sm">
        {submittable ? 'Every new listing goes to MonKpa review before publishing.' : 'Changes to price, location or photos go back to MonKpa review before they show.'}
      </div>
    </section>
  );
}
