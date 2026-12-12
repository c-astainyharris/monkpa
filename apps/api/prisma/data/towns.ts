/**
 * Towns and communities outside Greater Monrovia, so every county has places to pick.
 *
 * Sources: county capitals and coordinates from PCGN "Liberia: Administrative Divisions" (UK
 * Government, 2015) and the towns' Wikipedia pages; Mambah-Kaba communities from the Wikipedia
 * pages of electoral districts Margibi-1 and Margibi-2; Bong Mines in Fuamah District from the
 * SDI (2014) China Union report; other placements from national road and town references.
 * This is a starting list: districts with no entry still work ("any community"). Check names
 * against the LISGIS 2022 census locality list and add more through the super-admin API.
 *
 * lat/lng are given only where the town's position is known; the map pin otherwise starts at
 * the county's reference point.
 */
export type SeedTown = { county: string; district: string; name: string; aliases: string[]; lat?: number; lng?: number };

export const TOWNS: SeedTown[] = [
  // Bomi
  { county: 'Bomi', district: 'Klay', name: 'Tubmanburg', aliases: ['Bomi Hills', 'Tubmanburg City'], lat: 6.8706, lng: -10.8172 },
  { county: 'Bomi', district: 'Suehn Mecca', name: 'Suehn', aliases: [] },

  // Bong
  { county: 'Bong', district: 'Jorquelleh', name: 'Gbarnga', aliases: ['Gbarnga City'], lat: 6.9956, lng: -9.4722 },
  { county: 'Bong', district: 'Suakoko', name: 'Suakoko', aliases: ['Suacoco'] },
  { county: 'Bong', district: 'Suakoko', name: 'Phebe', aliases: ['Phebe Hospital'] },
  { county: 'Bong', district: 'Salala', name: 'Totota', aliases: [], lat: 6.817, lng: -9.917 },
  { county: 'Bong', district: 'Salala', name: 'Salala', aliases: ['Saysayla'], lat: 6.7464, lng: -10.1075 },
  { county: 'Bong', district: 'Fuamah', name: 'Bong Mines', aliases: ['Bong Mine'] },
  { county: 'Bong', district: 'Zota', name: 'Belefanai', aliases: ['Belefuanai'] },
  { county: 'Bong', district: 'Sanoyeah', name: 'Sanoyea', aliases: ['Sanayea'] },

  // Gbarpolu
  { county: 'Gbarpolu', district: 'Bopolu', name: 'Bopolu', aliases: ['Bopolu City', 'Bopoolu'], lat: 7.0667, lng: -10.4875 },
  { county: 'Gbarpolu', district: 'Belleh', name: 'Belle Yella', aliases: ['Belleh Yella'] },
  { county: 'Gbarpolu', district: 'Gbarma', name: 'Gbarma', aliases: [] },
  { county: 'Gbarpolu', district: 'Gbarma', name: 'Weasua', aliases: [] },

  // Grand Bassa
  { county: 'Grand Bassa', district: 'Commonwealth', name: 'Buchanan', aliases: ['Buchanan City'], lat: 5.8808, lng: -10.0467 },

  // Grand Cape Mount
  { county: 'Grand Cape Mount', district: 'Commonwealth', name: 'Robertsport', aliases: [], lat: 6.7533, lng: -11.3672 },
  { county: 'Grand Cape Mount', district: 'Garwula', name: 'Sinje', aliases: [] },
  { county: 'Grand Cape Mount', district: 'Tewor', name: 'Bo Waterside', aliases: ['Bo Water Side'] },

  // Grand Gedeh
  { county: 'Grand Gedeh', district: 'Tchien', name: 'Zwedru', aliases: ['Tchien', 'Zwedru City'], lat: 6.0667, lng: -8.1281 },

  // Grand Kru
  { county: 'Grand Kru', district: 'Barclayville', name: 'Barclayville', aliases: [], lat: 4.6744, lng: -8.2331 },
  { county: 'Grand Kru', district: 'Grand Cess Wedabo', name: 'Grand Cess', aliases: [] },
  { county: 'Grand Kru', district: 'Garraway', name: 'Garraway', aliases: [] },
  { county: 'Grand Kru', district: 'Penicess', name: 'Picnicess', aliases: ['Picnic Cess'] },

  // Lofa
  { county: 'Lofa', district: 'Voinjama', name: 'Voinjama', aliases: ['Voinjama City'], lat: 8.4219, lng: -9.7478 },
  { county: 'Lofa', district: 'Foya', name: 'Foya', aliases: ['Foya Kamara'], lat: 8.3579, lng: -10.2083 },
  { county: 'Lofa', district: 'Kolahun', name: 'Kolahun', aliases: [] },
  { county: 'Lofa', district: 'Zorzor', name: 'Zorzor', aliases: [], lat: 7.7731, lng: -9.4325 },
  { county: 'Lofa', district: 'Salayea', name: 'Salayea', aliases: [] },
  { county: 'Lofa', district: 'Vahun', name: 'Vahun', aliases: [] },

  // Margibi
  { county: 'Margibi', district: 'Kakata', name: 'Kakata', aliases: ['Kak City', 'Kakata City'], lat: 6.5306, lng: -10.3517 },
  { county: 'Margibi', district: 'Kakata', name: 'Konala', aliases: [] },
  { county: 'Margibi', district: 'Firestone', name: 'Harbel', aliases: ['Firestone'], lat: 6.2833, lng: -10.35 },
  { county: 'Margibi', district: 'Mambah Kaba', name: 'Marshall', aliases: ['Marshall City'], lat: 6.1486, lng: -10.3836 },
  { county: 'Margibi', district: 'Mambah Kaba', name: 'Dolo Town', aliases: ["Dolo's Town"] },
  { county: 'Margibi', district: 'Mambah Kaba', name: 'Cotton Tree', aliases: [] },
  { county: 'Margibi', district: 'Mambah Kaba', name: 'Unification', aliases: ['Unification Town'] },
  { county: 'Margibi', district: 'Mambah Kaba', name: 'Charlesville', aliases: ['Central Charlesville'] },
  { county: 'Margibi', district: 'Mambah Kaba', name: 'Scheiffelin', aliases: ['Scheiffelin Central', 'Schieffelin'] },
  { county: 'Margibi', district: 'Mambah Kaba', name: 'Lloydsville', aliases: ['Lloydsville Central'] },

  // Maryland
  { county: 'Maryland', district: 'Harper', name: 'Harper', aliases: ['Harper City', 'Cape Palmas'], lat: 4.375, lng: -7.7169 },
  { county: 'Maryland', district: 'Pleebo/Sodoken', name: 'Pleebo', aliases: ['Plibo'], lat: 4.5867, lng: -7.6717 },

  // Montserrado: see montserrado.ts (NEC 2023 list).

  // Nimba
  { county: 'Nimba', district: 'Sanniquellie-Mahn', name: 'Sanniquellie', aliases: ['Sanniquellie City'], lat: 7.3622, lng: -8.7061 },
  { county: 'Nimba', district: 'Garr Bain', name: 'Ganta', aliases: ['Gompa', 'Gahnpa', 'Ganta City'], lat: 7.2375, lng: -8.9814 },
  { county: 'Nimba', district: 'Gbehlageh', name: 'Karnplay', aliases: ['Karnplay City'] },

  // River Cess
  { county: 'River Cess', district: 'Central River Cess', name: 'Cestos City', aliases: ['Cesstos City', 'River Cess City', 'Rivercess'], lat: 5.4569, lng: -9.5817 },

  // Sinoe
  { county: 'Sinoe', district: 'Greenville', name: 'Greenville', aliases: ['Greenville City'], lat: 5.0111, lng: -9.0389 },
  { county: 'Sinoe', district: 'Juarzon', name: 'Juarzon', aliases: [] },
  { county: 'Sinoe', district: 'Butaw', name: 'Butaw', aliases: [] },
  { county: 'Sinoe', district: 'Pynes Town', name: 'Pynes Town', aliases: [] },
];
