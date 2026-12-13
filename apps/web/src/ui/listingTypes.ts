import { useEffect, useState } from 'react';
import { getCategories, type CategoryField, type CategoryInfo, type DetailValue } from '../api';
import type { IconName } from './Icon';

/**
 * How each kind of listing is presented: the words, examples and photo tips the form and the
 * listing pages use. The fields themselves come from the category registry (REQ-CAT-001).
 */
export type TypeCopy = {
  name: string;
  noun: string;
  icon: IconName;
  note: string;
  detailsHeading: string;
  specsHeading: string;
  titleExample: string;
  descriptionExample: string;
  photoTips: string;
};

const ROOM: TypeCopy = {
  name: 'Empty room',
  noun: 'room',
  icon: 'single_bed',
  note: 'Single, shared-bath or self-contained room',
  detailsHeading: 'About the room',
  specsHeading: 'Room details',
  titleExample: 'Self-contained room near Red Light market',
  descriptionExample: 'Freshly painted room in a fenced yard. Pipe water, LEC current, five minutes from the main road.',
  photoTips: 'Take one photo inside the room, one of the outside of the building, and one of the bathroom or toilet.',
};

const COPY: Record<string, TypeCopy> = {
  empty_single_room: ROOM,
  // Categories that start switched off (spec: land, schools, parks, event centres), worded for
  // when the super admin switches them on.
  land: {
    name: 'Land',
    noun: 'land',
    icon: 'map',
    note: 'Plot of dry or wet land to rent, lease or buy',
    detailsHeading: 'About the land',
    specsHeading: 'Land details',
    titleExample: 'Fenced quarter plot near the Duport Road junction',
    descriptionExample: 'Dry land, fenced on three sides, five minutes from the main road. Deed available to see.',
    photoTips: 'Show the whole plot, its corners or fence, and the road that reaches it.',
  },
  school: {
    name: 'School',
    noun: 'school',
    icon: 'home_pin',
    note: 'School building or classrooms',
    detailsHeading: 'About the school',
    specsHeading: 'School details',
    titleExample: 'Classrooms for rent in Paynesville',
    descriptionExample: 'Six classrooms, toilets and a fenced yard. Water inside the compound.',
    photoTips: 'Show the classrooms, the toilets and the outside of the building.',
  },
  park: {
    name: 'Park',
    noun: 'park',
    icon: 'map',
    note: 'Park or open space',
    detailsHeading: 'About the park',
    specsHeading: 'Park details',
    titleExample: 'Open green space for events near the beach',
    descriptionExample: 'Grass field with shade trees, open every day.',
    photoTips: 'Show the open space, the entrance and any shade or seating.',
  },
  event_centre: {
    name: 'Event centre',
    noun: 'event centre',
    icon: 'storefront',
    note: 'Hall for weddings, programs and meetings',
    detailsHeading: 'About the event centre',
    specsHeading: 'Event centre details',
    titleExample: 'Event hall for 200 people in Congo Town',
    descriptionExample: 'Hall with chairs for 200, generator, parking and a kitchen.',
    photoTips: 'Show the hall full of chairs, the outside and the parking.',
  },
  apartment: {
    name: 'Apartment',
    noun: 'apartment',
    icon: 'apartment',
    note: 'Flat with its own rooms and kitchen',
    detailsHeading: 'About the apartment',
    specsHeading: 'Apartment details',
    titleExample: 'Two-bedroom apartment in Sinkor',
    descriptionExample: 'Second floor, two bedrooms, sitting room, own kitchen and toilet. Water inside, generator backup.',
    photoTips: 'Show the sitting room, a bedroom, the kitchen and the outside of the building.',
  },
  whole_house: {
    name: 'Whole house',
    noun: 'house',
    icon: 'house',
    note: 'A full house for rent or for sale',
    detailsHeading: 'About the house',
    specsHeading: 'House details',
    titleExample: 'Three-bedroom house with yard in Paynesville',
    descriptionExample: 'Concrete house with three bedrooms, two toilets, a fenced yard and space to park a car.',
    photoTips: 'Show the front of the house, the yard, the sitting room and one bedroom.',
  },
  shop: {
    name: 'Shop',
    noun: 'shop',
    icon: 'storefront',
    note: 'Shop or store space',
    detailsHeading: 'About the shop',
    specsHeading: 'Shop details',
    titleExample: 'Shop on the main road at ELWA Junction',
    descriptionExample: 'Ground-floor shop facing the main road, with a metal door, shelves and LEC current.',
    photoTips: 'Show the front of the shop from the road, the inside, and the street around it.',
  },
  office: {
    name: 'Office space',
    noun: 'office',
    icon: 'apartment',
    note: 'Rooms for an office or business',
    detailsHeading: 'About the office',
    specsHeading: 'Office details',
    titleExample: 'Five-room office space on Tubman Boulevard',
    descriptionExample: 'Five rooms on the first floor, a meeting room, two toilets and parking for four cars.',
    photoTips: 'Show the entrance, the main rooms and the parking area.',
  },
  hotel: {
    name: 'Hotel',
    noun: 'hotel',
    icon: 'hotel',
    note: 'Rooms by the night',
    detailsHeading: 'About the hotel',
    specsHeading: 'What the hotel offers',
    titleExample: 'Quiet hotel with air-conditioned rooms in Gbarnga',
    descriptionExample: 'Twenty rooms with private bathrooms, air conditioning and Wi-Fi. Breakfast is included.',
    photoTips: 'Show a guest room, the bathroom, the reception and the outside of the building.',
  },
  guest_house: {
    name: 'Guest house',
    noun: 'guest house',
    icon: 'hotel',
    note: 'Small place to stay by the night',
    detailsHeading: 'About the guest house',
    specsHeading: 'What the guest house offers',
    titleExample: 'Family guest house near Buchanan beach',
    descriptionExample: 'Six clean rooms, shared kitchen, generator at night. Ten minutes walk to the beach.',
    photoTips: 'Show a room, the bathroom and the outside of the house.',
  },
  restaurant: {
    name: 'Restaurant',
    noun: 'restaurant',
    icon: 'restaurant',
    note: 'Place to eat, with seats',
    detailsHeading: 'About the restaurant',
    specsHeading: 'Restaurant details',
    titleExample: 'Local food restaurant at Red Light',
    descriptionExample: 'Jollof rice, palm butter, fufu and soup every day. Seats inside and takeaway.',
    photoTips: 'Show the food you sell, the inside and the front of the restaurant.',
  },
  cook_shop: {
    name: 'Cook shop',
    noun: 'cook shop',
    icon: 'restaurant',
    note: 'Small cook shop or food stand',
    detailsHeading: 'About the cook shop',
    specsHeading: 'Cook shop details',
    titleExample: 'Cook shop with rice and soup near the market',
    descriptionExample: 'Rice and soup, cassava leaf and potato greens every day from 7 am. Takeaway only.',
    photoTips: 'Show your food, the stand or shop, and where it is on the street.',
  },
};

export const typeCopy = (key: string | undefined): TypeCopy => (key && COPY[key]) || ROOM;

// ---------- Category registry, cached for the visit ----------

let pending: Promise<CategoryInfo[]> | null = null;
const load = () => {
  if (!pending) pending = getCategories().catch((error) => ((pending = null), Promise.reject(error)));
  return pending;
};

/** Enabled categories with their fields and pricing (null while loading). */
export function useCategories(): CategoryInfo[] | null {
  const [items, setItems] = useState<CategoryInfo[] | null>(null);
  useEffect(() => {
    let live = true;
    load()
      .then((result) => live && setItems(result))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, []);
  return items;
}

// ---------- Showing detail values ----------

const ADVANCE = (months: number) => (months === 0 ? 'None' : `${months} month${months === 1 ? '' : 's'}`);

/** A detail value in words, or null when it was not given. */
export function describeDetail(field: CategoryField, value: DetailValue | undefined): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (field.type === 'select') return field.options?.find((option) => option.value === value)?.label ?? String(value);
  if (field.type === 'boolean') {
    if (field.key === 'furnished') return value ? 'Furnished' : 'Not furnished';
    if (field.key === 'hasFence') return value ? 'Yes, fenced or gated' : 'Open yard';
    return value ? 'Yes' : 'No';
  }
  if (field.key === 'advanceMonths' && typeof value === 'number') return ADVANCE(value);
  if (field.key === 'floorArea' && typeof value === 'number') return `${value.toLocaleString('en-US')} sq ft`;
  return String(value);
}

/** A listing's value for a field, from its columns or its attributes. */
export function detailValue(listing: Record<string, unknown>, key: string): DetailValue | undefined {
  if (key in listing && listing[key] !== undefined) return listing[key] as DetailValue;
  const attributes = listing.attributes as Record<string, DetailValue> | null | undefined;
  return attributes?.[key];
}

/** Label and value rows for a listing's details, in the category's order. */
export function detailRows(listing: Record<string, unknown>, fields: CategoryField[]): Array<[string, string]> {
  return fields
    .map((field) => {
      const text = describeDetail(field, detailValue(listing, field.key));
      return text ? ([field.label, text] as [string, string]) : null;
    })
    .filter((row): row is [string, string] => row !== null);
}

/** Two to four short facts for a listing card, chosen by listing type. */
export function cardFacts(listing: Record<string, unknown>, categoryKey: string | undefined, fields: CategoryField[]): string[] {
  const value = (key: string) => detailValue(listing, key);
  const label = (key: string) => {
    const field = fields.find((item) => item.key === key);
    return field ? describeDetail(field, value(key)) : null;
  };
  const facts: Array<string | null> = [];
  switch (categoryKey) {
    case 'empty_single_room':
      facts.push(label('roomType'), value('bathroomType') ? `${label('bathroomType')} bathroom` : null, label('waterSource'), label('power'));
      break;
    case 'apartment':
    case 'whole_house': {
      const beds = value('bedrooms');
      facts.push(typeof beds === 'number' ? `${beds} bedroom${beds === 1 ? '' : 's'}` : null, label('dealType'), label('power'), value('parking') ? 'Parking' : null);
      break;
    }
    case 'shop':
    case 'office': {
      const rooms = value('rooms');
      facts.push(label('dealType'), typeof rooms === 'number' ? `${rooms} rooms` : null, label('floorArea'), value('roadside') ? 'On the main road' : null);
      break;
    }
    case 'hotel':
    case 'guest_house':
      facts.push(value('airCon') ? 'Air conditioning' : null, value('wifi') ? 'Wi-Fi' : null, value('breakfast') ? 'Breakfast' : null, label('power'));
      break;
    case 'restaurant':
    case 'cook_shop':
      facts.push(label('openingHours'), value('delivery') ? 'Delivery' : null, value('takeaway') ? 'Takeaway' : null);
      break;
    default:
      facts.push(label('power'), label('waterSource'));
  }
  return facts.filter((fact): fact is string => Boolean(fact)).slice(0, 4);
}

/** Search filters that make sense for each type (columns the API can filter on). */
export type FilterKey = 'bathroomType' | 'waterSource' | 'power' | 'hasFence' | 'furnished' | 'dealType' | 'bedrooms';

export function filtersFor(category: string): FilterKey[] {
  if (category === 'empty_single_room') return ['bathroomType', 'waterSource', 'power', 'hasFence', 'furnished'];
  if (category === 'apartment' || category === 'whole_house' || category === 'apartment,whole_house') return ['dealType', 'bedrooms', 'waterSource', 'power', 'hasFence', 'furnished'];
  if (category === 'shop,office' || category === 'shop' || category === 'office') return ['dealType', 'power'];
  if (category === 'land') return ['dealType'];
  if (category === 'hotel,guest_house' || category === 'hotel' || category === 'guest_house') return ['power'];
  if (category === 'all') return ['power', 'waterSource', 'furnished'];
  return [];
}
