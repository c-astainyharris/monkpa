/**
 * Gazetteer seed data (REQ-LOC-001). Keep names exactly as the sources spell them; put local
 * spellings in `aliases`. The super admin adds and corrects places through the admin API.
 *
 * Sources:
 * - Districts: PCGN, "Liberia: Administrative Divisions" (UK Government, March 2015), compiled from the
 *   LISGIS 2008 National Population and Housing Census:
 *   https://assets.publishing.service.gov.uk/media/5a81506ee5274a2e87dbcf2e/Liberia_Administrative_Divisions.pdf
 *   Grand Kru, Nimba and Sinoe district names, and Bomi Tehr, Gbarpolu Bopolu, River Cess Central River Cess
 *   and River Gee Webbo, from Wikipedia "Districts of Liberia": https://en.wikipedia.org/wiki/Districts_of_Liberia
 *   Sources disagree on the total (136-139); check against the 2022 census lists before launch.
 * - Greater Monrovia communities: Wikipedia "Communities of the Greater Monrovia District" (the page counts 164; 165 names are extracted here, by
 *   city, township or borough): https://en.wikipedia.org/wiki/Communities_of_the_Greater_Monrovia_District
 *   Each community's city/township is also an alias, so "Paynesville" finds all Paynesville communities.
 *   Two names occur in two townships and carry the township in brackets.
 * - County reference points: Natural Earth 1:10m Admin 1 label points (public domain).
 */
// 15 counties, 139 districts, 165 Greater Monrovia communities.

export type SeedPlace = { name: string; aliases: string[] };
export type SeedCounty = SeedPlace & { districts: SeedPlace[] };
export type SeedCommunity = SeedPlace & { area: string };

export const COUNTIES: SeedCounty[] = [
 {
  "name": "Bomi",
  "aliases": [],
  "districts": [
   {
    "name": "Dowein",
    "aliases": [
     "Dewein"
    ]
   },
   {
    "name": "Klay",
    "aliases": []
   },
   {
    "name": "Senjeh",
    "aliases": []
   },
   {
    "name": "Suehn Mecca",
    "aliases": []
   },
   {
    "name": "Tehr",
    "aliases": []
   }
  ]
 },
 {
  "name": "Bong",
  "aliases": [],
  "districts": [
   {
    "name": "Boinsen",
    "aliases": []
   },
   {
    "name": "Fuamah",
    "aliases": []
   },
   {
    "name": "Jorquelleh",
    "aliases": []
   },
   {
    "name": "Kokoyah",
    "aliases": []
   },
   {
    "name": "Kpaai",
    "aliases": []
   },
   {
    "name": "Panta",
    "aliases": [
     "Panta-Kpa"
    ]
   },
   {
    "name": "Salala",
    "aliases": []
   },
   {
    "name": "Sanoyeah",
    "aliases": [
     "Sanayea"
    ]
   },
   {
    "name": "Suakoko",
    "aliases": []
   },
   {
    "name": "Tukpahblee",
    "aliases": []
   },
   {
    "name": "Yeallequelleh",
    "aliases": []
   },
   {
    "name": "Zota",
    "aliases": []
   }
  ]
 },
 {
  "name": "Gbarpolu",
  "aliases": [
   "Gbapolu"
  ],
  "districts": [
   {
    "name": "Belleh",
    "aliases": []
   },
   {
    "name": "Bokomu",
    "aliases": []
   },
   {
    "name": "Bopolu",
    "aliases": []
   },
   {
    "name": "Gbarma",
    "aliases": []
   },
   {
    "name": "Gounwolaila",
    "aliases": []
   },
   {
    "name": "Kongba",
    "aliases": []
   }
  ]
 },
 {
  "name": "Grand Bassa",
  "aliases": [],
  "districts": [
   {
    "name": "Commonwealth",
    "aliases": []
   },
   {
    "name": "District #1",
    "aliases": [
     "District 1"
    ]
   },
   {
    "name": "District #2",
    "aliases": [
     "District 2"
    ]
   },
   {
    "name": "District #3",
    "aliases": [
     "District 3"
    ]
   },
   {
    "name": "District #4",
    "aliases": [
     "District 4"
    ]
   },
   {
    "name": "Neekreen",
    "aliases": [
     "Nekreen"
    ]
   },
   {
    "name": "Owensgrove",
    "aliases": []
   },
   {
    "name": "St. John River City",
    "aliases": [
     "St. John River"
    ]
   }
  ]
 },
 {
  "name": "Grand Cape Mount",
  "aliases": [
   "Cape Mount"
  ],
  "districts": [
   {
    "name": "Commonwealth",
    "aliases": []
   },
   {
    "name": "Garwula",
    "aliases": []
   },
   {
    "name": "Gola Konneh",
    "aliases": []
   },
   {
    "name": "Porkpa",
    "aliases": []
   },
   {
    "name": "Tewor",
    "aliases": []
   }
  ]
 },
 {
  "name": "Grand Gedeh",
  "aliases": [],
  "districts": [
   {
    "name": "B'hai",
    "aliases": [
     "Bhai"
    ]
   },
   {
    "name": "Cavala",
    "aliases": [
     "Cavalla"
    ]
   },
   {
    "name": "Gbao",
    "aliases": []
   },
   {
    "name": "Gboe-Ploe",
    "aliases": []
   },
   {
    "name": "Glio-Twarbo",
    "aliases": []
   },
   {
    "name": "Konobo",
    "aliases": []
   },
   {
    "name": "Putu",
    "aliases": []
   },
   {
    "name": "Tchien",
    "aliases": []
   }
  ]
 },
 {
  "name": "Grand Kru",
  "aliases": [],
  "districts": [
   {
    "name": "Barclayville",
    "aliases": []
   },
   {
    "name": "Bleebo",
    "aliases": []
   },
   {
    "name": "Bolloh",
    "aliases": []
   },
   {
    "name": "Buah",
    "aliases": []
   },
   {
    "name": "Dorbor",
    "aliases": []
   },
   {
    "name": "Dweh",
    "aliases": []
   },
   {
    "name": "Felo-Jekwi",
    "aliases": []
   },
   {
    "name": "Fenetoe",
    "aliases": []
   },
   {
    "name": "Forpoh",
    "aliases": []
   },
   {
    "name": "Garraway",
    "aliases": []
   },
   {
    "name": "Gee",
    "aliases": []
   },
   {
    "name": "Grand Cess Wedabo",
    "aliases": []
   },
   {
    "name": "Kpi",
    "aliases": []
   },
   {
    "name": "Lower Jloh",
    "aliases": []
   },
   {
    "name": "Nrokwia-Wesldow",
    "aliases": []
   },
   {
    "name": "Penicess",
    "aliases": []
   },
   {
    "name": "Trenbo",
    "aliases": []
   },
   {
    "name": "Upper Jloh",
    "aliases": []
   },
   {
    "name": "Wlogba",
    "aliases": []
   }
  ]
 },
 {
  "name": "Lofa",
  "aliases": [],
  "districts": [
   {
    "name": "Foya",
    "aliases": []
   },
   {
    "name": "Kolahun",
    "aliases": []
   },
   {
    "name": "Quardu Gboni",
    "aliases": []
   },
   {
    "name": "Salayea",
    "aliases": []
   },
   {
    "name": "Vahun",
    "aliases": []
   },
   {
    "name": "Voinjama",
    "aliases": []
   },
   {
    "name": "Zorzor",
    "aliases": []
   }
  ]
 },
 {
  "name": "Margibi",
  "aliases": [],
  "districts": [
   {
    "name": "Firestone",
    "aliases": []
   },
   {
    "name": "Gibi",
    "aliases": []
   },
   {
    "name": "Kakata",
    "aliases": []
   },
   {
    "name": "Mambah Kaba",
    "aliases": [
     "Mambah-Kaba"
    ]
   }
  ]
 },
 {
  "name": "Maryland",
  "aliases": [],
  "districts": [
   {
    "name": "Gwelekpoken",
    "aliases": []
   },
   {
    "name": "Harper",
    "aliases": []
   },
   {
    "name": "Karluway #1",
    "aliases": [
     "Karluway 1",
     "Karluway"
    ]
   },
   {
    "name": "Karluway #2",
    "aliases": [
     "Karluway 2"
    ]
   },
   {
    "name": "Nyorken",
    "aliases": []
   },
   {
    "name": "Pleebo/Sodoken",
    "aliases": [
     "Pleebo/Sodeken",
     "Pleebo",
     "Sodoken"
    ]
   },
   {
    "name": "Whojah",
    "aliases": []
   }
  ]
 },
 {
  "name": "Montserrado",
  "aliases": [],
  "districts": [
   {
    "name": "Careysburg",
    "aliases": []
   },
   {
    "name": "Commonwealth",
    "aliases": []
   },
   {
    "name": "Greater Monrovia",
    "aliases": [
     "Monrovia"
    ]
   },
   {
    "name": "St. Paul River",
    "aliases": []
   },
   {
    "name": "Todee",
    "aliases": []
   }
  ]
 },
 {
  "name": "Nimba",
  "aliases": [],
  "districts": [
   {
    "name": "Boe & Quilla",
    "aliases": [
     "Boe and Quilla"
    ]
   },
   {
    "name": "Buu-Yao",
    "aliases": []
   },
   {
    "name": "Doe",
    "aliases": []
   },
   {
    "name": "Garr Bain",
    "aliases": []
   },
   {
    "name": "Gbehlageh",
    "aliases": []
   },
   {
    "name": "Gbi & Doru",
    "aliases": [
     "Gbi and Doru"
    ]
   },
   {
    "name": "Gbor",
    "aliases": []
   },
   {
    "name": "Kparblee",
    "aliases": []
   },
   {
    "name": "Leewehpea-Mahn",
    "aliases": []
   },
   {
    "name": "Meinpea-Mahn",
    "aliases": []
   },
   {
    "name": "Sanniquellie-Mahn",
    "aliases": [
     "Sanniquellie"
    ]
   },
   {
    "name": "Twan River",
    "aliases": []
   },
   {
    "name": "Wee-Gbehy-Mahn",
    "aliases": []
   },
   {
    "name": "Yarmein",
    "aliases": []
   },
   {
    "name": "Yarpea Mahn",
    "aliases": []
   },
   {
    "name": "Yarwein Mehnsonnoh",
    "aliases": []
   },
   {
    "name": "Zoe-Gbao",
    "aliases": []
   }
  ]
 },
 {
  "name": "River Cess",
  "aliases": [
   "Rivercess"
  ],
  "districts": [
   {
    "name": "Beawor",
    "aliases": [
     "Bearwor"
    ]
   },
   {
    "name": "Central River Cess",
    "aliases": [
     "Central RiverCess",
     "Central Rivercess"
    ]
   },
   {
    "name": "Doedain",
    "aliases": []
   },
   {
    "name": "Fen River",
    "aliases": []
   },
   {
    "name": "Jo River",
    "aliases": []
   },
   {
    "name": "Norwein",
    "aliases": []
   },
   {
    "name": "Sam Gbalor",
    "aliases": []
   },
   {
    "name": "Zarflahn",
    "aliases": [
     "Zartlahn"
    ]
   }
  ]
 },
 {
  "name": "River Gee",
  "aliases": [],
  "districts": [
   {
    "name": "Chedepo",
    "aliases": []
   },
   {
    "name": "Gbeapo",
    "aliases": []
   },
   {
    "name": "Glaro",
    "aliases": []
   },
   {
    "name": "Karforh",
    "aliases": []
   },
   {
    "name": "Nanee",
    "aliases": []
   },
   {
    "name": "Nyenawliken",
    "aliases": []
   },
   {
    "name": "Nyenebo",
    "aliases": []
   },
   {
    "name": "Potupo",
    "aliases": []
   },
   {
    "name": "Sarbo",
    "aliases": []
   },
   {
    "name": "Tuobo",
    "aliases": []
   },
   {
    "name": "Webbo",
    "aliases": []
   }
  ]
 },
 {
  "name": "Sinoe",
  "aliases": [],
  "districts": [
   {
    "name": "Bodae",
    "aliases": []
   },
   {
    "name": "Bokon",
    "aliases": []
   },
   {
    "name": "Butaw",
    "aliases": []
   },
   {
    "name": "Dugbe River",
    "aliases": []
   },
   {
    "name": "Greenville",
    "aliases": []
   },
   {
    "name": "Jaedae",
    "aliases": []
   },
   {
    "name": "Jaedepo",
    "aliases": []
   },
   {
    "name": "Juarzon",
    "aliases": []
   },
   {
    "name": "Kpayan",
    "aliases": []
   },
   {
    "name": "Kulu Shaw Boe",
    "aliases": []
   },
   {
    "name": "Plahn Nyarn",
    "aliases": []
   },
   {
    "name": "Pynes Town",
    "aliases": []
   },
   {
    "name": "Sanquin District #1",
    "aliases": [
     "Sanquin District 1"
    ]
   },
   {
    "name": "Sanquin District #2",
    "aliases": [
     "Sanquin District 2"
    ]
   },
   {
    "name": "Sanquin District #3",
    "aliases": [
     "Sanquin District 3"
    ]
   },
   {
    "name": "Seekon",
    "aliases": []
   },
   {
    "name": "Wedjah",
    "aliases": []
   }
  ]
 }
];

export const GREATER_MONROVIA_COMMUNITIES: SeedCommunity[] = [
 {
  "name": "72nd Community",
  "aliases": [
   "72nd",
   "Seventy-Second",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "A.B Tolbert Road",
  "aliases": [
   "AB Tolbert",
   "A.B. Tolbert",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Barnard Farm",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Bassa Town (Paynesville)",
  "aliases": [
   "Bassa Town",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Double Bridge",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Duport Road N. East",
  "aliases": [
   "Duport Road",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Duport Road North",
  "aliases": [
   "Duport Road",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Duport Road South",
  "aliases": [
   "Duport Road",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "GSA Road Rockville",
  "aliases": [
   "GSA Road",
   "Rockville",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Jacob Town",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Kemah Town/Omega",
  "aliases": [
   "Omega",
   "Kemah Town",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Kende-jah",
  "aliases": [
   "Kendeja",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "King Gray-ELWA",
  "aliases": [
   "ELWA",
   "ELWA Junction",
   "King Gray",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Kpelle Town",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Morris Farm",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Neezoe",
  "aliases": [
   "Nizohn",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Paynesville Joe Bar",
  "aliases": [
   "Joe Bar",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Pipeline A",
  "aliases": [
   "Pipeline",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Pipeline B",
  "aliases": [
   "Pipeline",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Police Academy",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Red Light",
  "aliases": [
   "Redlight",
   "Red-Light",
   "Red Light Market",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Rehab/Borbor Town",
  "aliases": [
   "Rehab",
   "Rehab Road",
   "Borbor Town",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "S.D. Cooper",
  "aliases": [
   "SD Cooper",
   "SD Cooper Road",
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Soul Clinic",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Town Hall",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Wood Camp",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Zinc Factory",
  "aliases": [
   "Paynesville"
  ],
  "area": "Paynesville City Corporation"
 },
 {
  "name": "Catholic Hospital",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Chugbor",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Divine-Togba Camp",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Gaye Town Community",
  "aliases": [
   "Gaye Town",
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Key & Death Hole",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Nippay Town",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Smythe Road",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Tarr Town",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Yekpee Town",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Barchue Town",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Congo Town",
  "aliases": [],
  "area": "Congo Town"
 },
 {
  "name": "Congo Town Old Rd",
  "aliases": [
   "Old Road",
   "Congo Town Old Road",
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Oldest Congo Town",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Pagos Island",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Peace Island",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Swankamore",
  "aliases": [
   "Congo Town"
  ],
  "area": "Congo Town"
 },
 {
  "name": "Barnersville Road",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Chicken Soup Factory",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Day Break Mouth Open",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Grass Field",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "J.E Marshall",
  "aliases": [
   "JE Marshall",
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "JJY / Snow Hill",
  "aliases": [
   "JJY",
   "Snow Hill",
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Kesselly Boulevard",
  "aliases": [
   "Kesselly Booulevard",
   "Kesselly Blvd",
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "River View (Gardnersville)",
  "aliases": [
   "River View",
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "MTA",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Mangrove Island",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Shoe Factory",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Stephen Tolbert Estate",
  "aliases": [
   "Gardnersville"
  ],
  "area": "Gardnersville"
 },
 {
  "name": "Barnersville Estate",
  "aliases": [
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Behwein Community",
  "aliases": [
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Dabwe Town",
  "aliases": [
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Duan Town",
  "aliases": [
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Johnsonville Road A",
  "aliases": [
   "Johnsonville Road",
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Johnsonville Road B",
  "aliases": [
   "Johnsonville Road",
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Kaba Town",
  "aliases": [
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Old Field South",
  "aliases": [
   "Old Field",
   "Barnersville"
  ],
  "area": "Barnersville"
 },
 {
  "name": "Centennial Area",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Lynch / Center Streets",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Mamba Point",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Randall / Newport Streets",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Randall / Lynch Streets",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Rock Crusher",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Snapper Hill",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Sports Commission",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "BTC Area",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Bassa Community",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Bernard Quarters",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Bishop Brooks",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Buzzi Quarters",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Capitol Hill",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Crown Hill",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Jallah Town",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Maternity Community",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Rock Spring Valley",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Slipway",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Soniwein",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Warwein",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Cooper Clinic",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Fiama",
  "aliases": [
   "Fiamah",
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Fish Market",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "ICA Camp",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Ocean View",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Plumkor",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Pyne People",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Saye Town",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Central Lakpazee",
  "aliases": [
   "Lakpazee",
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Fiama East",
  "aliases": [
   "Fiamah East",
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Gbangaye Town",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "New Matadi",
  "aliases": [
   "Matadi",
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Old Matadi",
  "aliases": [
   "Matadi",
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Raymond Field",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Wroto Town",
  "aliases": [
   "Monrovia"
  ],
  "area": "Monrovia City Corporation"
 },
 {
  "name": "Central West Point",
  "aliases": [
   "West Point"
  ],
  "area": "West Point"
 },
 {
  "name": "Fish Town",
  "aliases": [
   "West Point"
  ],
  "area": "West Point"
 },
 {
  "name": "Grandcess Yard",
  "aliases": [
   "West Point"
  ],
  "area": "West Point"
 },
 {
  "name": "Police Station",
  "aliases": [
   "West Point"
  ],
  "area": "West Point"
 },
 {
  "name": "Power Plant",
  "aliases": [
   "West Point"
  ],
  "area": "West Point"
 },
 {
  "name": "West Point",
  "aliases": [],
  "area": "West Point"
 },
 {
  "name": "Bong Mines Bridge",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Central New Kru Town",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Crab Hole",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Duala Market",
  "aliases": [
   "Duala",
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Duala Mombo Town-East",
  "aliases": [
   "Duala",
   "Mombo Town",
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Fundaye",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Lagoon East",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Lagoon West",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Monboe Town West",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Nyuan Town",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Point Four",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Popo Beach A",
  "aliases": [
   "Popo Beach",
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Popo Beach B",
  "aliases": [
   "Popo Beach",
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "Tweh Farm",
  "aliases": [
   "New Kru Town"
  ],
  "area": "New Kru Town"
 },
 {
  "name": "City View",
  "aliases": [
   "Johnsonville"
  ],
  "area": "Johnsonville"
 },
 {
  "name": "Rock Hill",
  "aliases": [
   "Johnsonville"
  ],
  "area": "Johnsonville"
 },
 {
  "name": "Dixville A",
  "aliases": [
   "Dixville"
  ],
  "area": "Dixville"
 },
 {
  "name": "Dixville B",
  "aliases": [
   "Dixville"
  ],
  "area": "Dixville"
 },
 {
  "name": "Blamo Town",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Central Logan Town",
  "aliases": [
   "Logan Town",
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Free Port Development",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Gbandi Town",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Jamaica Road",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "King Peter Town",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Little White Chapel",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Stockton Creek",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Vicky Spot",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Zinc Camp",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Zondo Town",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Central Clara Town I",
  "aliases": [
   "Clara Town",
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Central Clara Town II",
  "aliases": [
   "Clara Town",
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Cow Factory",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Free Port Community",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Giblata",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Hope Community",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Paity Town",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Peugeot Garage",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "River View (Garwolon)",
  "aliases": [
   "River View",
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Struggle Community",
  "aliases": [
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Vai Town A",
  "aliases": [
   "Vai Town",
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Vai Town B",
  "aliases": [
   "Vai Town",
   "Garwolon"
  ],
  "area": "Garwolon"
 },
 {
  "name": "Bassa Town (New Georgia)",
  "aliases": [
   "Bassa Town",
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Battery Factory",
  "aliases": [
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Chocolate City A",
  "aliases": [
   "Chocolate City",
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Chocolate City B",
  "aliases": [
   "Chocolate City",
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Flahn Town",
  "aliases": [
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Iron Factory",
  "aliases": [
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "New Georgia",
  "aliases": [],
  "area": "New Georgia"
 },
 {
  "name": "New Georgia Estate",
  "aliases": [
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Old Field Gulf Sign Board",
  "aliases": [
   "Old Field",
   "Gulf Sign Board",
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "SOS Transit",
  "aliases": [
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Topoe Village",
  "aliases": [
   "New Georgia"
  ],
  "area": "New Georgia"
 },
 {
  "name": "Caldwell Community",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 },
 {
  "name": "Caldwell Market",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 },
 {
  "name": "Cassava Hill",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 },
 {
  "name": "Central Caldwell",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 },
 {
  "name": "Dixville Water Side",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 },
 {
  "name": "New Georgia Road",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 },
 {
  "name": "Samukai Town",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 },
 {
  "name": "Upper Caldwell",
  "aliases": [
   "Caldwell"
  ],
  "area": "Caldwell"
 }
];
