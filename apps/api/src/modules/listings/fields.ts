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

/** Fields stored as Listing columns; every other key is stored in Listing.attributes. */
export const COLUMN_FIELDS = ['bedrooms', 'bathrooms', 'bathroomType', 'kitchen', 'waterSource', 'power', 'hasFence', 'furnished', 'advanceMonths'] as const;
export type ColumnField = (typeof COLUMN_FIELDS)[number];

const bathroom: CategoryField = {
  key: 'bathroomType',
  label: 'Bathroom',
  type: 'select',
  required: true,
  filterable: true,
  options: [
    { value: 'private', label: 'Private' },
    { value: 'shared', label: 'Shared' },
  ],
};
const kitchen: CategoryField = {
  key: 'kitchen',
  label: 'Kitchen',
  type: 'select',
  required: false,
  filterable: true,
  options: [
    { value: 'private', label: 'Private kitchen' },
    { value: 'shared', label: 'Shared kitchen' },
    { value: 'none', label: 'None' },
  ],
};
const water: CategoryField = {
  key: 'waterSource',
  label: 'Water source',
  type: 'select',
  required: true,
  filterable: true,
  options: [
    { value: 'pipe', label: 'Pipe water' },
    { value: 'well', label: 'Well water' },
    { value: 'pump', label: 'Hand pump' },
    { value: 'none', label: 'None' },
  ],
};
const power: CategoryField = {
  key: 'power',
  label: 'Electricity',
  type: 'select',
  required: true,
  filterable: true,
  options: [
    { value: 'lec', label: 'LEC' },
    { value: 'solar', label: 'Solar' },
    { value: 'generator', label: 'Generator' },
    { value: 'none', label: 'None' },
  ],
};
const fence: CategoryField = { key: 'hasFence', label: 'Fence / gate', type: 'boolean', required: false, filterable: true };
const furnished: CategoryField = { key: 'furnished', label: 'Furnished', type: 'boolean', required: false, filterable: true };
const advance: CategoryField = { key: 'advanceMonths', label: 'Months of advance rent', type: 'integer', required: false, filterable: false, min: 0, max: 24 };
const bedrooms: CategoryField = { key: 'bedrooms', label: 'Bedrooms', type: 'integer', required: true, filterable: true, min: 0, max: 20 };
const bathrooms: CategoryField = { key: 'bathrooms', label: 'Bathrooms', type: 'integer', required: false, filterable: false, min: 0, max: 20 };
const optional = (field: CategoryField): CategoryField => ({ ...field, required: false });

const ROOM = [bathroom, kitchen, water, power, fence, furnished, advance];
const HOUSING = [bedrooms, bathrooms, kitchen, water, power, fence, furnished, advance];
const COMMERCIAL = [optional(water), optional(power), fence];
const STAY = [optional(water), optional(power), fence];
const FOOD: CategoryField[] = [
  { key: 'openingHours', label: 'Opening hours', type: 'text', required: true, filterable: false, maxLength: 120 },
  { key: 'dishes', label: 'Typical dishes', type: 'text', required: false, filterable: false, maxLength: 300 },
];

/** Launch field lists by category key, written by the seed (spec "Phase 1 categories"). */
export const CATEGORY_FIELDS: Record<string, { group: string; fields: CategoryField[] }> = {
  empty_single_room: { group: 'room', fields: ROOM },
  apartment: { group: 'housing', fields: HOUSING },
  whole_house: { group: 'housing', fields: HOUSING },
  shop: { group: 'housing', fields: COMMERCIAL },
  office: { group: 'housing', fields: COMMERCIAL },
  hotel: { group: 'hospitality', fields: STAY },
  guest_house: { group: 'hospitality', fields: STAY },
  restaurant: { group: 'food', fields: FOOD },
  cook_shop: { group: 'food', fields: FOOD },
  land: { group: 'land', fields: [] },
  school: { group: 'education', fields: [] },
  park: { group: 'leisure', fields: [] },
  event_centre: { group: 'leisure', fields: [] },
};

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
