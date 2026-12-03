export type PropertyType =
  | "apartment"
  | "house"
  | "villa"
  | "riad"
  | "land"
  | "farm"
  | "commercial"
  | "new_build";

export type TransactionType = "sale" | "rent" | "holiday_rental";

export type City =
  | "casablanca"
  | "rabat"
  | "marrakech"
  | "fes"
  | "tanger"
  | "agadir"
  | "meknes"
  | "oujda"
  | "kenitra"
  | "tetouan"
  | "safi"
  | "eljadida"
  | "benimellal"
  | "nador"
  | "taza"
  | "settat"
  | "sale"
  | "mohammedia"
  | "temara"
  | "khouribga"
  | "essaouira"
  | "alhoceima"
  | "larache"
  | "berrechid"
  | "ifrane"
  | "ouarzazate"
  | "errachidia"
  | "guelmim"
  | "laayoune"
  | "dakhla"
  | "chefchaouen"
  | "taroudant"
  | "khenifra"
  | "sefrou"
  | "asilah"
  | "bouznika"
  | "aitmelloul"
  | "darbouazza"
  | "khemisset"
  | "inezgane"
  | "ksarelkebir"
  | "berkane"
  | "taourirt"
  | "bouskoura"
  | "fquihbensalah"
  | "dcheira"
  | "ouedzem"
  | "kelaasraghna"
  | "sidislimane"
  | "guercif"
  | "ouladteima"
  | "benguerir"
  | "tiflet"
  | "lqliaa"
  | "fnideq"
  | "sidikacem"
  | "tiznit"
  | "tantan"
  | "soukelarbaa"
  | "youssoufia"
  | "lahraouyine"
  | "martil"
  | "ainharrouda"
  | "souksebt"
  | "skhirat"
  | "ouazzane"
  | "benslimane"
  | "beniansar"
  | "mdiq"
  | "sidibennour"
  | "midelt"
  | "azrou"
  | "drargua"
  | "azilal"
  | "demnate"
  | "tinghir"
  | "zagora"
  | "taounate"
  | "azemmour"
  | "saidia"
  | "sidiifni"
  | "tafraout"
  | "chichaoua"
  | "tahannaout"
  | "elhajeb"
  | "imzouren"
  | "driouch"
  | "jerada"
  | "figuig"
  | "boujdour"
  | "smara"
  | "tata"
  | "moulaybousselham"
  | "mehdia"
  | "tamesna"
  | "ainaouda"
  | "biougra"
  | "aitbaha"
  | "taghazout"
  | "mirleft"
  | "oualidia"
  | "kelaatmgouna"
  | "boulemane"
  | "sidiallalbahraoui"
  | "kasbatadla"
  | "ouaouizeght"
  | "zaio"
  | "ahfir"
  | "bouarfa"
  | "other";

export interface Property {
  id: string;
  user_id: string;
  title: string;
  title_ar: string | null;
  description: string | null;
  description_ar: string | null;
  /** Optional seller one-liner (≤ 60 chars, sanitized), shown under the generated title */
  highlight?: string | null;
  price: number;
  currency: string;
  property_type: PropertyType;
  transaction_type: TransactionType;
  city: City;
  neighborhood: string | null;
  area_sqm: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floor: number | null;
  images: string[];
  video_url: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  is_active: boolean;
  is_featured: boolean;
  is_verified_partner?: boolean;
  partner_name?: string | null;
  /** Placeholder listing (not for sale): labelled, can't be contacted, noindex. Only admins can set it. */
  is_example?: boolean;
  source?: "wizard" | "quick" | "import";
  created_at: string;
  updated_at: string;
  /** Last editor (set by the audit trigger); differs from user_id when an admin edited the listing */
  updated_by?: string | null;
}

export interface PropertyFilters {
  city?: City | "";
  property_type?: PropertyType | "";
  transaction_type?: TransactionType | "";
  price_min?: number;
  price_max?: number;
  area_min?: number;
  area_max?: number;
  bedrooms?: number;
  search?: string;
}

export const PROPERTY_TYPES: PropertyType[] = [
  "apartment",
  "house",
  "villa",
  "riad",
  "new_build",
  "land",
  "farm",
  "commercial",
];

export const CITIES: City[] = [
  "casablanca",
  "rabat",
  "marrakech",
  "fes",
  "tanger",
  "agadir",
  "meknes",
  "oujda",
  "kenitra",
  "tetouan",
  "safi",
  "eljadida",
  "benimellal",
  "nador",
  "taza",
  "settat",
  "sale",
  "mohammedia",
  "temara",
  "khouribga",
  "essaouira",
  "alhoceima",
  "larache",
  "berrechid",
  "ifrane",
  "ouarzazate",
  "errachidia",
  "guelmim",
  "laayoune",
  "dakhla",
  "chefchaouen",
  "taroudant",
  "khenifra",
  "sefrou",
  "asilah",
  "bouznika",
  "aitmelloul",
  "darbouazza",
  "khemisset",
  "inezgane",
  "ksarelkebir",
  "berkane",
  "taourirt",
  "bouskoura",
  "fquihbensalah",
  "dcheira",
  "ouedzem",
  "kelaasraghna",
  "sidislimane",
  "guercif",
  "ouladteima",
  "benguerir",
  "tiflet",
  "lqliaa",
  "fnideq",
  "sidikacem",
  "tiznit",
  "tantan",
  "soukelarbaa",
  "youssoufia",
  "lahraouyine",
  "martil",
  "ainharrouda",
  "souksebt",
  "skhirat",
  "ouazzane",
  "benslimane",
  "beniansar",
  "mdiq",
  "sidibennour",
  "midelt",
  "azrou",
  "drargua",
  "azilal",
  "demnate",
  "tinghir",
  "zagora",
  "taounate",
  "azemmour",
  "saidia",
  "sidiifni",
  "tafraout",
  "chichaoua",
  "tahannaout",
  "elhajeb",
  "imzouren",
  "driouch",
  "jerada",
  "figuig",
  "boujdour",
  "smara",
  "tata",
  "moulaybousselham",
  "mehdia",
  "tamesna",
  "ainaouda",
  "biougra",
  "aitbaha",
  "taghazout",
  "mirleft",
  "oualidia",
  "kelaatmgouna",
  "boulemane",
  "sidiallalbahraoui",
  "kasbatadla",
  "ouaouizeght",
  "zaio",
  "ahfir",
  "bouarfa",
  "other",
];
