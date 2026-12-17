// Dhaka areas for the donor's home pin, when they don't share their exact location.
// Coordinates are the rough centre of each area; the search only needs about a kilometre of accuracy.
// `name` stays the canonical English value (it is what the select stores and what the API receives);
// `bn` is only for the label the reader sees, so a Bangla picker never shows an English place name.
export type Area = { name: string; bn: string; lat: number; lng: number };

export const AREAS: Area[] = [
  { name: "Azimpur / Lalbagh", bn: "আজিমপুর / লালবাগ", lat: 23.7275, lng: 90.385 },
  { name: "Badda", bn: "বাড্ডা", lat: 23.7805, lng: 90.4265 },
  { name: "Banani", bn: "বনানী", lat: 23.7937, lng: 90.4066 },
  { name: "Bashundhara", bn: "বসুন্ধরা", lat: 23.8193, lng: 90.4526 },
  { name: "Dhanmondi", bn: "ধানমন্ডি", lat: 23.7465, lng: 90.376 },
  { name: "Farmgate", bn: "ফার্মগেট", lat: 23.7577, lng: 90.3897 },
  { name: "Gazipur (Board Bazar)", bn: "গাজীপুর (বোর্ড বাজার)", lat: 23.948, lng: 90.3792 },
  { name: "Gulshan", bn: "গুলশান", lat: 23.7925, lng: 90.4078 },
  { name: "Jatrabari", bn: "যাত্রাবাড়ী", lat: 23.7104, lng: 90.4349 },
  { name: "Keraniganj", bn: "কেরানীগঞ্জ", lat: 23.698, lng: 90.345 },
  { name: "Khilgaon", bn: "খিলগাঁও", lat: 23.7516, lng: 90.4256 },
  { name: "Mirpur", bn: "মিরপুর", lat: 23.8069, lng: 90.3687 },
  { name: "Mohakhali", bn: "মহাখালী", lat: 23.778, lng: 90.405 },
  { name: "Mohammadpur", bn: "মোহাম্মদপুর", lat: 23.7662, lng: 90.3589 },
  { name: "Motijheel", bn: "মতিঝিল", lat: 23.733, lng: 90.4172 },
  { name: "Old Dhaka (Sadarghat)", bn: "পুরান ঢাকা (সদরঘাট)", lat: 23.7086, lng: 90.4108 },
  { name: "Rampura", bn: "রামপুরা", lat: 23.7612, lng: 90.4207 },
  { name: "Savar", bn: "সাভার", lat: 23.8583, lng: 90.2667 },
  { name: "Shahbagh / Nilkhet", bn: "শাহবাগ / নীলক্ষেত", lat: 23.7389, lng: 90.3958 },
  { name: "Tejgaon", bn: "তেজগাঁও", lat: 23.759, lng: 90.3926 },
  { name: "Uttara", bn: "উত্তরা", lat: 23.8759, lng: 90.3795 },
];

/** The label for one area in the reader's language. Unknown names stay as they arrived. */
export function areaLabel(name: string, lang: "en" | "bn"): string {
  if (lang !== "bn") return name;
  return AREAS.find((a) => a.name === name)?.bn ?? name;
}
