/**
 * REQ-CAT-001: categories are data. Each category stores its field list as JSON
 * ({ key, label, type, required, filterable, options }); this file holds the launch field
 * lists the seed writes, and the checks the API runs against whatever the database holds.
 *
 * Room details live in their own Listing columns (searchable); other category fields
 * (opening hours, dishes) go in Listing.attributes.
 */

export type FieldType = 'select' | 'boolean' | 'integer' | 'text';

export type CategoryField = {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  filterable: boolean;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  maxLength?: number;
};

/** Fields stored as Listing columns (searchable); every other key is stored in Listing.attributes. */
export const COLUMN_FIELDS = ['dealType', 'bedrooms', 'bathrooms', 'bathroomType', 'kitchen', 'waterSource', 'power', 'hasFence', 'furnished', 'advanceMonths'] as const;
export type ColumnField = (typeof COLUMN_FIELDS)[number];

const yesNo = (key: string, label: string, required = false, filterable = true): CategoryField => ({ key, label, type: 'boolean', required, filterable });
const opt = (value: string, label: string) => ({ value, label });

const roomType: CategoryField = {
  key: 'roomType',
  label: 'Type of room',
  type: 'select',
  required: true,
  filterable: true,
  options: [opt('single_room', 'Single room'), opt('shared_bathroom', 'Room with shared bathroom'), opt('self_contained', 'Self-contained room')],
};
const dealType = (sale = true): CategoryField => ({
  key: 'dealType',
  label: 'For rent or sale',
  type: 'select',
  required: true,
  filterable: true,
  options: [opt('rent', 'For rent'), opt('lease', 'For lease'), ...(sale ? [opt('sale', 'For sale')] : [])],
});
const bathroom = (label = 'Bathroom', required = true): CategoryField => ({
  key: 'bathroomType',
  label,
  type: 'select',
  required,
  filterable: true,
  options: [opt('private', 'Private'), opt('shared', 'Shared')],
});
const kitchen: CategoryField = {
  key: 'kitchen',
  label: 'Kitchen',
  type: 'select',
  required: false,
  filterable: true,
  options: [opt('private', 'Private kitchen'), opt('shared', 'Shared kitchen'), opt('none', 'No kitchen')],
};
const water = (required = true): CategoryField => ({
  key: 'waterSource',
  label: 'Water source',
  type: 'select',
  required,
  filterable: true,
  options: [opt('pipe', 'Pipe water'), opt('well', 'Well water'), opt('pump', 'Hand pump'), opt('none', 'No water')],
});
const power = (required = true): CategoryField => ({
  key: 'power',
  label: 'Electricity',
  type: 'select',
  required,
  filterable: true,
  options: [opt('lec', 'LEC'), opt('solar', 'Solar'), opt('generator', 'Generator'), opt('none', 'No current')],
});
const fence = yesNo('hasFence', 'Fence or gate');
const furnished = yesNo('furnished', 'Furnished');
const parking = yesNo('parking', 'Parking space', false, false);
const advance: CategoryField = { key: 'advanceMonths', label: 'Months of rent paid in advance', type: 'integer', required: false, filterable: false, min: 0, max: 24 };
const bedrooms: CategoryField = { key: 'bedrooms', label: 'Bedrooms', type: 'integer', required: true, filterable: true, min: 0, max: 20 };
const bathrooms: CategoryField = { key: 'bathrooms', label: 'Bathrooms', type: 'integer', required: false, filterable: false, min: 0, max: 20 };
const floorArea: CategoryField = { key: 'floorArea', label: 'Floor space (square feet)', type: 'integer', required: false, filterable: false, min: 1, max: 100000 };
const optional = (field: CategoryField): CategoryField => ({ ...field, required: false });

const ROOM = [roomType, bathroom(), kitchen, water(), power(), fence, furnished, advance];
const HOUSING = [dealType(), bedrooms, bathrooms, kitchen, water(false), power(false), fence, furnished, parking, advance];
const SHOP = [dealType(), floorArea, yesNo('roadside', 'On the main road', false, false), power(false), water(false), fence, advance];
const OFFICE = [
  dealType(),
  { key: 'rooms', label: 'Number of rooms', type: 'integer', required: true, filterable: false, min: 1, max: 200 } as CategoryField,
  floorArea,
  power(false),
  water(false),
  furnished,
  parking,
  advance,
];
const STAY = [
  { key: 'rooms', label: 'Rooms available', type: 'integer', required: false, filterable: false, min: 1, max: 500 } as CategoryField,
  bathroom('Bathroom in the room', false),
  yesNo('airCon', 'Air conditioning', false, false),
  yesNo('wifi', 'Wi-Fi', false, false),
  power(false),
  yesNo('breakfast', 'Breakfast included', false, false),
  parking,
  { key: 'checkIn', label: 'Check-in time', type: 'text', required: false, filterable: false, maxLength: 40 } as CategoryField,
];
const FOOD: CategoryField[] = [
  { key: 'openingHours', label: 'Opening hours', type: 'text', required: true, filterable: false, maxLength: 120 },
  { key: 'dishes', label: 'Main dishes', type: 'text', required: false, filterable: false, maxLength: 300 },
  yesNo('dineIn', 'Seats to eat in', false, false),
  yesNo('takeaway', 'Takeaway', false, false),
  yesNo('delivery', 'Delivery', false, false),
];

/** Launch field lists by category key, written by the seed (spec "Phase 1 categories"). */
export const CATEGORY_FIELDS: Record<string, { group: string; fields: CategoryField[] }> = {
  empty_single_room: { group: 'room', fields: ROOM },
  apartment: { group: 'housing', fields: HOUSING },
  whole_house: { group: 'housing', fields: HOUSING },
  shop: { group: 'housing', fields: SHOP },
  office: { group: 'housing', fields: OFFICE },
  hotel: { group: 'hospitality', fields: STAY },
  guest_house: { group: 'hospitality', fields: STAY },
  restaurant: { group: 'food', fields: FOOD },
  cook_shop: { group: 'food', fields: FOOD },
  land: { group: 'land', fields: [dealType(), optional(floorArea)] },
  school: { group: 'education', fields: [] },
  park: { group: 'leisure', fields: [] },
  event_centre: { group: 'leisure', fields: [] },
};

export type PricePeriod = 'per_month' | 'per_year' | 'per_night' | 'one_time';
export type Pricing = { label: string; periods: PricePeriod[]; default: PricePeriod };

/**
 * How each kind of listing is priced: rooms and rentals by the month or year, a sale once,
 * hotels by the night, food places by a typical meal.
 */
export function pricingFor(groupKey: string, deal?: unknown): Pricing {
  if (deal === 'sale') return { label: 'Sale price', periods: ['one_time'], default: 'one_time' };
  switch (groupKey) {
    case 'hospitality':
      return { label: 'Price', periods: ['per_night', 'per_month'], default: 'per_night' };
    case 'food':
      return { label: 'Typical meal price', periods: ['one_time'], default: 'one_time' };
    default:
      return { label: 'Rent', periods: ['per_month', 'per_year'], default: 'per_month' };
  }
}

/** Read a category's field list from its JSON column, dropping anything malformed. */
export function parseFields(raw: unknown): CategoryField[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (field): field is CategoryField =>
      Boolean(field) && typeof field === 'object' && typeof (field as CategoryField).key === 'string' && typeof (field as CategoryField).type === 'string',
  );
}

export type FieldError = { field: string; code: string; message: string };

const isColumn = (key: string): key is ColumnField => (COLUMN_FIELDS as readonly string[]).includes(key);

/** A listing's value for a field, from its column or from attributes. */
export function fieldValue(listing: Record<string, unknown>, key: string): unknown {
  if (isColumn(key)) return listing[key];
  const attributes = listing.attributes;
  return attributes && typeof attributes === 'object' ? (attributes as Record<string, unknown>)[key] : undefined;
}

/** Check one value against its field rule; undefined/null means "not given". */
export function checkValue(field: CategoryField, value: unknown): FieldError | null {
  if (value === undefined || value === null || value === '') return null;
  const bad = (message: string) => ({ field: field.key, code: 'field.invalid', message });
  switch (field.type) {
    case 'select':
      return field.options?.some((option) => option.value === value) ? null : bad(`Choose one of the ${field.label.toLowerCase()} options.`);
    case 'boolean':
      return typeof value === 'boolean' ? null : bad(`${field.label} must be yes or no.`);
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) return bad(`${field.label} must be a whole number.`);
      if (field.min !== undefined && value < field.min) return bad(`${field.label} must be at least ${field.min}.`);
      if (field.max !== undefined && value > field.max) return bad(`${field.label} must be at most ${field.max}.`);
      return null;
    case 'text':
      if (typeof value !== 'string') return bad(`${field.label} must be text.`);
      return field.maxLength && value.length > field.maxLength ? bad(`${field.label} must be ${field.maxLength} characters or fewer.`) : null;
    default:
      return null;
  }
}

/** Required fields that are missing, each named (REQ-CAT-001: "422 with that field named"). */
export function missingRequired(fields: CategoryField[], listing: Record<string, unknown>): FieldError[] {
  return fields
    .filter((field) => field.required)
    .filter((field) => {
      const value = fieldValue(listing, field.key);
      return value === undefined || value === null || value === '';
    })
    .map((field) => ({ field: field.key, code: 'field.required', message: `${field.label} is required for this category.` }));
}

/**
 * Split submitted details into Listing columns and attributes, checking each against the
 * category's field list. Keys the category does not define are refused.
 */
export function splitDetails(fields: CategoryField[], details: Record<string, unknown>) {
  const columns: Partial<Record<ColumnField, unknown>> = {};
  const attributes: Record<string, unknown> = {};
  const errors: FieldError[] = [];
  for (const [key, value] of Object.entries(details)) {
    const field = fields.find((item) => item.key === key);
    if (!field) {
      errors.push({ field: key, code: 'field.unknown', message: 'This field does not apply to the chosen category.' });
      continue;
    }
    const problem = checkValue(field, value);
    if (problem) {
      errors.push(problem);
      continue;
    }
    const stored = value === '' ? null : value;
    if (isColumn(key)) columns[key] = stored;
    else attributes[key] = stored;
  }
  return { columns, attributes, errors };
}
