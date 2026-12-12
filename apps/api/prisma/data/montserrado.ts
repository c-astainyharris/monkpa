/**
 * Montserrado County towns and communities outside the Greater Monrovia list, and the
 * Johnsonville Township communities missing from it. Montserrado is the launch pilot county.
 *
 * Source: National Elections Commission (NEC), "Voter Registration Centers / Voting Precincts,
 * Montserrado County" for the 2023-2028 electoral period (March and July 2023 editions). Each row
 * there gives a centre's locality, its zone or clan, its city or township, and its statutory
 * district. Copies: https://necliberia.org/pg_img/Montserrado_VRCs_Updated_20230728.pdf and
 * https://www.eisa.org/pdf/lib2023vrc1.pdf (NEC, 3 March 2023). Spellings follow NEC; other
 * spellings seen in NEC's 2011 list are kept as aliases.
 *
 * How NEC areas map to MonKpa's districts:
 * - Careysburg: Careysburg City, Bentol City (Bensonville, the district capital), the townships NEC
 *   lists under "Careysburg Statutory District" (Crozierville, Harrisburg, Kingsville, White
 *   Plains), and Louisiana Township, which NEC groups with them in Electoral District 1.
 * - Todee: everything NEC lists under "Todee Administrative District", including Mount Coffee.
 * - St. Paul River: Electoral District 17 (Arthington, Brewerville and Clay-Ashland cities;
 *   Cheesemanburg, Millsburg, Royesville and Virginia townships). Wikipedia's Montserrado-17 page
 *   gives the same coverage.
 * - Commonwealth: NEC lists no localities under it and no public source gives its boundary, so it
 *   has none here. Listers can add their community; staff review additions.
 *
 * `area` is the city, township or clan; it is also stored as an alias so that typing
 * "Brewerville" finds every Brewerville community.
 */
export type MontserradoPlace = { district: 'Careysburg' | 'Todee' | 'St. Paul River' | 'Greater Monrovia'; area: string; name: string; aliases?: string[]; lat?: number; lng?: number };

const careysburg = (area: string, name: string, aliases: string[] = []): MontserradoPlace => ({ district: 'Careysburg', area, name, aliases });
const todee = (area: string, name: string, aliases: string[] = []): MontserradoPlace => ({ district: 'Todee', area, name, aliases });
const stPaul = (area: string, name: string, aliases: string[] = []): MontserradoPlace => ({ district: 'St. Paul River', area, name, aliases });
const monrovia = (area: string, name: string, aliases: string[] = []): MontserradoPlace => ({ district: 'Greater Monrovia', area, name, aliases });

export const MONTSERRADO: MontserradoPlace[] = [
  // ---------- Careysburg District ----------
  // Careysburg City
  { ...careysburg('Careysburg City', 'Careysburg', ['Central Careysburg', 'Careysburg City']), lat: 6.4033, lng: -10.5486 },
  careysburg('Careysburg City', 'Fendall New Jerusalem', ['New Jerusalem']),
  careysburg('Careysburg City', 'Sarah Johnson Quarter', ['15 Gate', '15th Gate', 'Fifteen Gate']),
  careysburg('Careysburg City', "King's Farm", ['Kings Farm', 'Lower Careysburg']),
  careysburg('Careysburg City', 'Miller Hill', ['Upper Careysburg']),
  careysburg('Careysburg City', 'Frank Town'),
  // Bentol City (Bensonville)
  { ...careysburg('Bentol City', 'Bensonville', ['Bentol', 'Bentol City', 'Central Bensonville', 'Tolbert']), lat: 6.4461, lng: -10.6125 },
  careysburg('Bentol City', 'Children Home'),
  careysburg('Bentol City', 'Youth Camp', ['Gomoshu']),
  careysburg('Bentol City', 'Kpayaquelleh', ['Kpayaquelle']),
  careysburg('Bentol City', 'Gbokolleh', ['Gbokolleh Town', 'Kolliemai']),
  // Townships of Careysburg Statutory District
  careysburg('Crozierville Township', 'Crozierville', ['Central Crozierville', 'Croizierville', 'Crozerville']),
  careysburg('Harrisburg Township', 'Harrisburg'),
  careysburg('Harrisburg Township', 'Raymond Camp'),
  careysburg('Harrisburg Township', 'Varney Town'),
  careysburg('Kingsville Township', 'Kingsville', ['Central Kingsville']),
  careysburg('Kingsville Township', 'Mende Town', ['Mende']),
  careysburg('White Plains Township', 'White Plains', ['Central White Plains']),
  careysburg('White Plains Township', 'Harts', ['Hart Town']),
  // Louisiana Township
  careysburg('Louisiana Township', 'Louisiana', ['Central Louisiana', 'Louisiana Waterside']),
  careysburg('Louisiana Township', 'Fendall', ['Fendell', 'Fendall Campus', 'Fendell Main Campus']),
  careysburg('Louisiana Township', 'Dennis Town'),
  careysburg('Louisiana Township', 'Sasstown', ['Sasstown Louisiana']),
  careysburg('Louisiana Township', 'Gbowee'),

  // ---------- Todee District ----------
  todee('Fahn-Seh Clan', 'Goba Town', ['Bahr']),
  todee('Fahn-Seh Clan', 'Bahr Town'),
  todee('Fahn-Seh Clan', 'Sackie Town', ['Yoe']),
  todee('Fahn-Seh Clan', 'Morrison Farm Village', ['Morrison Farm', 'Morris Farm']),
  todee('Fahn-Seh Clan', 'Block-Pad Town', ['Blopa', 'Block Pad Town']),
  todee('Fahn-Seh Clan', 'Fahn-Seh', ['Fahn Seh']),
  todee('Fahn-Seh Clan', 'Freeman Reserve', ['Freeman Reserved', 'Goyah']),
  todee('Fahn-Seh Clan', 'Gwee Town', ['Gwee']),
  todee('Fahn-Seh Clan', 'Zinc Camp 2', ['Grimes']),
  todee("D'lng Clan", 'Mary Farm', ['Mary Paye Farm', "Lower D'lng", 'Lower Ding']),
  todee("D'lng Clan", 'Clean Town', ["Upper D'lng", 'Upper Ding']),
  todee('Marquoi Clan', 'Tarquoi Town', ['Tarquoi', 'Upper Marquoi', 'Upper Markoi']),
  todee('Marquoi Clan', 'Yarkai Town', ['Yeakpai Town', 'Lower Marquoi', 'Lower Markoi']),
  todee('Mein Clan', 'Koon Town', ['Lower Mein']),
  todee('Mein Clan', 'Yeagbah', ['Yeagbah Town', 'Central Mein']),
  todee('Nyehn Clan', 'Manamu Town', ['Lower Nyehn']),
  todee('Nyehn Clan', 'Nyehn Town', ['Upper Nyehn']),
  todee('Kpo', 'Zannah Town', ['Central Kpo']),
  todee('Kpo', 'Morsee Town', ['Moisee Town', 'Morcee Town']),
  todee('Pleemu Clan', "Kartoe's Town", ['Kartoe Town', 'Kartoe']),
  todee('Pleemu Clan', 'Yarkpazuah'),
  todee('Pleemu Clan', 'Pleemu Town', ['Pleemu']),
  todee('Pleemu Clan', 'Keigai Town', ['Kpannahlolo']),
  todee('Mount Coffee', 'Mount Coffee'),
  todee('Mount Coffee', 'Zingbor', ['Zingbor Town', 'Upper Mount Coffee']),
  todee('Mount Coffee', 'Goupolor', ['Lower Mount Coffee']),

  // ---------- St. Paul River District ----------
  // Arthington City
  stPaul('Arthington City', 'Arthington', ['Central Arthington', 'Arthington Main Street']),
  stPaul('Arthington City', 'Neekon Town', ['Neekon']),
  stPaul('Arthington City', 'Jalabah Town', ['Jallabah', 'Bonodee']),
  stPaul('Arthington City', "Jartu's Town (Arthington)"),
  stPaul('Arthington City', 'Gbarveah', ["Gboglee's Gbarveah"]),
  stPaul('Arthington City', 'Zagama Field'),
  // Brewerville City
  stPaul('Brewerville City', 'Brewerville', ['Brewersville']),
  stPaul('Brewerville City', 'VOA', ['VOA 1', 'VOA Junction']),
  stPaul('Brewerville City', 'Mango Town'),
  stPaul('Brewerville City', 'Christopolic'),
  stPaul('Brewerville City', 'Chase Town', ['Chase']),
  stPaul('Brewerville City', 'Zuanna Town', ['Zunnah Town']),
  stPaul('Brewerville City', 'Bible College'),
  stPaul('Brewerville City', 'Kpapor', ['Kpapor Dusty Road', 'Dusty Road']),
  stPaul('Brewerville City', 'Jah Tondo Town', ['Isaac Tondo']),
  stPaul('Brewerville City', 'Moulton Corner'),
  stPaul('Brewerville City', 'Kpallah', ['Kpalla']),
  stPaul('Brewerville City', 'Wilson Corner'),
  stPaul('Brewerville City', 'Blamasee', ['Bamasee']),
  stPaul('Brewerville City', 'Ricks Junction', ['Ricks Institute', 'Ricks']),
  stPaul('Brewerville City', 'Billey Town'),
  stPaul('Brewerville City', 'Kubono'),
  stPaul('Brewerville City', 'Sawegbeh Town', ['Sawegbeh']),
  stPaul('Brewerville City', 'Kperkor Town', ['Kperkor']),
  stPaul('Brewerville City', 'Gendema', ['Gandema']),
  stPaul('Brewerville City', 'Parker Corner', ['Mulley Square']),
  stPaul('Brewerville City', 'NASSCORP Village'),
  stPaul('Brewerville City', 'Gbene Hill'),
  stPaul('Brewerville City', 'Kamara Town'),
  // Clay-Ashland City
  stPaul('Clay-Ashland City', 'Clay-Ashland', ['Clay Ashland', 'Central Clay-Ashland']),
  stPaul('Clay-Ashland City', 'New Kormah', ['Komah']),
  stPaul('Clay-Ashland City', 'Pingie', ['Pingi Town']),
  stPaul('Clay-Ashland City', 'Zinc Camp (Clay-Ashland)', ['Zinc Camp']),
  // Townships
  stPaul('Cheesemanburg Township', 'Cheesemanburg'),
  stPaul('Cheesemanburg Township', 'Quenyondee'),
  stPaul('Millsburg Township', 'Millsburg', ['Millsburg Community']),
  stPaul('Millsburg Township', 'Sammie Town', ['Samie Town']),
  stPaul('Royesville Township', 'Royesville', ['Central Royesville']),
  stPaul('Royesville Township', 'Blahn Town', ['Blahn', 'Across the Creek']),
  stPaul('Virginia Township', 'Virginia', ['Central Virginia']),
  stPaul('Virginia Township', 'Back Settlement'),
  stPaul('Virginia Township', 'Bamboo Town'),
  stPaul('Virginia Township', 'Saye Town (Virginia)'),
  stPaul('Virginia Township', 'Plumkor (Virginia)', ['Hotel Africa Road']),
  stPaul('Virginia Township', 'Hotel Africa'),
  stPaul('Virginia Township', 'Tokpah Town'),
  stPaul('Virginia Township', 'Jartu Town (Virginia)'),
  stPaul('Virginia Township', 'Red Hill Field'),
  stPaul('Virginia Township', 'Gbateah', ['Gbarteah']),
  stPaul('Virginia Township', 'Sam Gibson Road'),
  stPaul('Virginia Township', 'Gbandoi', ['Gbondoi', 'Upper Virginia']),
  stPaul('Virginia Township', 'Freetown (Virginia)', ['Freetown']),
  stPaul('Virginia Township', 'Parkesia'),
  stPaul('Virginia Township', 'Faith Clinic'),
  stPaul('Virginia Township', 'Banjor'),

  // ---------- Greater Monrovia: Johnsonville Township (missing from the Wikipedia list) ----------
  monrovia('Johnsonville Township', 'Up Town (Johnsonville)', ['Central Johnsonville']),
  monrovia('Johnsonville Township', 'Lower Red Hill'),
  monrovia('Johnsonville Township', 'City View (Johnsonville)'),
  monrovia('Johnsonville Township', '1501 Community'),
  monrovia('Johnsonville Township', 'Nicklay Town'),
  monrovia('Johnsonville Township', 'Mount Barclay'),
  monrovia('Johnsonville Township', 'New Israel'),
  monrovia('Johnsonville Township', 'Johnsonville Road'),
];
