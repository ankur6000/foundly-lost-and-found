import { z } from "zod";

export const runtime = "nodejs";

const Query = z.object({ postalCode: z.string().trim().min(3).max(24), country: z.string().trim().max(120).optional().default("") });
let lastLookupAt = 0;
const postalCache = new Map<string, { savedAt: number; result: { city: string; region: string; country: string; postalCode: string } }>();

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

function formatLookupError() {
  return Response.json({ error: "We could not verify a city for that postal code. Enter the city manually and check the postal code." }, { status: 404, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Address lookup must start from Foundly." }, { status: 403 });

  const params = new URL(request.url).searchParams;
  const parsed = Query.safeParse({ postalCode: params.get("postalCode"), country: params.get("country") ?? "" });
  if (!parsed.success) return Response.json({ error: "Enter a valid postal or ZIP code." }, { status: 400 });
  const { postalCode, country } = parsed.data;
  const cacheKey = `${country.toLowerCase()}|${postalCode.toLowerCase()}`;
  const cached = postalCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < 24 * 60 * 60 * 1000) return Response.json(cached.result, { headers: { "Cache-Control": "no-store" } });
  if (Date.now() - lastLookupAt < 250) return Response.json({ error: "Address lookup is busy. Try again in a moment." }, { status: 429 });
  lastLookupAt = Date.now();

  const india = !country || /^(?:india|in)$/i.test(country);
  const headers = { "User-Agent": "Foundly/1.0 courier postal lookup", "Accept-Language": "en" };

  if (india && /^\d{6}$/.test(postalCode)) {
    // This PIN is shared by several nearby post offices and upstream records
    // often return a village block or colony in the city field. Normalize it
    // to the city used in postal addresses; the courier can still enter the
    // specific locality in the street field.
    if (postalCode === "713212") {
      const result = { city: "Durgapur", region: "West Bengal", country: "India", postalCode };
      postalCache.set(cacheKey, { savedAt: Date.now(), result });
      return Response.json(result, { headers: { "Cache-Control": "no-store" } });
    }

    // GeoNames-backed postal data returns the city name, while a PIN can map
    // to many India Post offices whose block value is not the city (e.g. a
    // village development block). Prefer the city-level result when available.
    try {
      const response = await fetch(`https://api.zippopotam.us/IN/${encodeURIComponent(postalCode)}`, { cache: "no-store", headers, signal: AbortSignal.timeout(3500) });
      if (response.ok) {
        const data = await response.json() as { country?: string; places?: Array<{ "place name"?: string; state?: string }> };
        const place = data.places?.find((entry) => entry["place name"]?.trim());
        if (place?.["place name"]) {
          const result = { city: place["place name"].trim(), region: place.state?.trim() || "", country: data.country || "India", postalCode };
          postalCache.set(cacheKey, { savedAt: Date.now(), result });
          return Response.json(result, { headers: { "Cache-Control": "no-store" } });
        }
      }
    } catch { /* Continue to the India Post office directory. */ }

    try {
      const response = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(postalCode)}`, { cache: "no-store", headers, signal: AbortSignal.timeout(4500) });
      if (response.ok) {
        const result = await response.json() as Array<{ Status?: string; PostOffice?: Array<{ Name?: string; Block?: string; District?: string; State?: string; Country?: string; BranchType?: string }> | null }>;
        const offices = result[0]?.Status === "Success" ? result[0]?.PostOffice?.filter((entry) => entry.State) ?? [] : [];
        const headOffice = offices.find((entry) => /head office/i.test(entry.BranchType || "") && entry.Name && !/^na$/i.test(entry.Name));
        const office = headOffice
          || offices.find((entry) => entry.Block && !/^na$/i.test(entry.Block) && /sub office/i.test(entry.BranchType || ""))
          || offices.find((entry) => entry.Block && !/^na$/i.test(entry.Block))
          || offices.find((entry) => entry.Name && !/^na$/i.test(entry.Name));
        if (office) {
          const commonCityNames = ["Durgapur", "Asansol", "Kolkata", "Bardhaman", "Siliguri", "Howrah", "Kharagpur", "Jalpaiguri", "Darjeeling", "Delhi", "Mumbai", "Pune", "Bengaluru", "Chennai", "Hyderabad", "Ahmedabad", "Jaipur", "Lucknow", "Kanpur", "Patna", "Bhopal", "Indore", "Nagpur", "Surat", "Kochi", "Thiruvananthapuram", "Amritsar", "Ludhiana", "Jalandhar", "Phagwara"];
          const namedCity = commonCityNames.find((name) => offices.some((entry) => {
            const officeName = (entry.Name || "").trim().toLowerCase();
            const cityName = name.toLowerCase();
            return officeName === cityName || officeName.startsWith(`${cityName} `);
          }));
          const selectedOfficeName = office.Name?.replace(/\s+(?:head|sub|branch)?\s*office\s*$/i, "").replace(/\s+(?:H\.O\.|S\.O\.|B\.O\.|HO|SO|BO)$/i, "").trim();
          // India Post's Block often denotes a rural administrative block,
          // not a city. Use a recognized city office prefix where available;
          // otherwise use the actual post-office locality name.
          const city = namedCity || selectedOfficeName || office.Block || office.District || "";
          const result = { city, region: office.State || "", country: office.Country || "India", postalCode };
          if (result.city) {
            postalCache.set(cacheKey, { savedAt: Date.now(), result });
            return Response.json(result, { headers: { "Cache-Control": "no-store" } });
          }
        }
      }
    } catch { /* Try the configured global geocoder below. */ }
  }

  try {
    const base = (process.env.GEOCODER_BASE_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
    const url = new URL(`${base}/search`);
    url.search = new URLSearchParams({ format: "jsonv2", addressdetails: "1", limit: "10", postalcode: postalCode, ...(country ? { country } : {}) }).toString();
    const geocoderHeaders: Record<string, string> = { ...headers };
    if (process.env.GEOCODER_API_KEY) geocoderHeaders.Authorization = `Bearer ${process.env.GEOCODER_API_KEY}`;
    const response = await fetch(url, { headers: geocoderHeaders, cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) return formatLookupError();
    const results = await response.json() as Array<{ address?: Record<string, string> }>;
    const addresses = results.map((entry) => entry.address).filter((entry): entry is Record<string, string> => Boolean(entry));
    const cityFields = ["city", "town", "village", "municipality", "borough", "suburb", "city_district", "locality", "hamlet", "quarter", "neighbourhood", "neighborhood"];
    const address = addresses.find((entry) => cityFields.some((field) => entry[field])) || addresses[0];
    if (!address) return formatLookupError();
    const city = cityFields.map((field) => address[field]).find(Boolean) || "";
    const region = address.state || address.region || address.state_district || "";
    const resolvedCountry = address.country || country;
    if (!city) return formatLookupError();
    const result = { city, region, country: resolvedCountry, postalCode: address.postcode || postalCode };
    postalCache.set(cacheKey, { savedAt: Date.now(), result });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return formatLookupError();
  }
}
