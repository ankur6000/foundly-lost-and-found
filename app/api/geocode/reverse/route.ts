import { z } from "zod";

export const runtime = "nodejs";
const Query = z.object({ lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180), accuracy: z.coerce.number().min(0).max(1_000_000).optional() });
let lastRequestAt = 0;
const addressCache = new Map<string, { savedAt: number; result: Record<string, string | boolean | number> }>();
const postalLocalityCache = new Map<string, { city: string; region: string; verified: boolean }>();

type GoogleAddressComponent = { long_name: string; short_name: string; types: string[] };
type GoogleGeocodeResult = { formatted_address?: string; types?: string[]; address_components?: GoogleAddressComponent[]; geometry?: { location?: { lat?: number; lng?: number }; location_type?: string } };
type GoogleGeocodeResponse = { status?: string; error_message?: string; results?: GoogleGeocodeResult[] };

function googleComponent(components: GoogleAddressComponent[], ...types: string[]) {
  return components.find((component) => types.some((type) => component.types.includes(type)));
}

function googleLocality(components: GoogleAddressComponent[], isIndia: boolean) {
  const orderedTypes = isIndia
    ? ["postal_town", "locality", "sublocality_level_1", "administrative_area_level_3", "administrative_area_level_2", "administrative_area_level_1"]
    : ["locality", "postal_town", "sublocality_level_1", "administrative_area_level_3", "administrative_area_level_2"];
  return googleComponent(components, ...orderedTypes)?.long_name || "";
}

async function verifiedIndiaPostalLocality(postcode: string) {
  const cached = postalLocalityCache.get(postcode);
  if (cached) return cached;
  try {
    const response = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(postcode)}`, { cache: "no-store", signal: AbortSignal.timeout(2600) });
    if (response.ok) {
      const data = await response.json() as Array<{ Status?: string; PostOffice?: Array<{ Name?: string; State?: string; BranchType?: string }> | null }>;
      const offices = data[0]?.Status === "Success" ? data[0]?.PostOffice?.filter((office) => office.Name) || [] : [];
      const office = offices.find((entry) => /head office/i.test(entry.BranchType || "")) || offices[0];
      const result = { city: office?.Name?.replace(/\s+(?:head|sub|branch)?\s*office\s*$/i, "").replace(/\s+(?:H\.O\.|S\.O\.|B\.O\.|HO|SO|BO)$/i, "").trim() || "", region: office?.State?.trim() || "", verified: offices.length > 0 };
      postalLocalityCache.set(postcode, result);
      return result;
    }
  } catch { /* An unavailable postal directory must never make a PIN appear verified. */ }
  return { city: "", region: "", verified: false };
}

export async function GET(request: Request) {
  const origin = request.headers.get("origin");
  const appOrigin = process.env.NEXT_PUBLIC_APP_URL;
  if (origin && appOrigin && new URL(origin).origin !== new URL(appOrigin).origin) return Response.json({ error: "Address lookup must start from this Foundly site." }, { status: 403 });
  const { searchParams } = new URL(request.url);
  const searchText = searchParams.get("q")?.trim() || "";
  if (searchText) {
    if (searchText.length < 3 || searchText.length > 120) return Response.json({ error: "Enter at least 3 characters and no more than 120." }, { status: 400 });
    if (Date.now() - lastRequestAt < 1000) return Response.json({ error: "Location search is busy. Try again in a moment." }, { status: 429 });
    lastRequestAt = Date.now();
    const googleKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
    if (googleKey) {
      try {
        const lookup = new URL("https://maps.googleapis.com/maps/api/geocode/json");
        lookup.searchParams.set("address", searchText);
        lookup.searchParams.set("key", googleKey);
        if (/^\d{6}$/.test(searchText)) lookup.searchParams.set("components", `postal_code:${searchText}|country:IN`);
        const response = await fetch(lookup, { cache: "no-store", signal: AbortSignal.timeout(7000) });
        if (!response.ok) return Response.json({ error: "Google Maps location search is temporarily unavailable." }, { status: 502 });
        const data = await response.json() as GoogleGeocodeResponse;
        if (data.status !== "OK" || !data.results?.length) return Response.json({ error: data.status === "ZERO_RESULTS" ? "Google Maps found no result. Try the complete address or a nearby landmark." : data.error_message || `Google Maps search failed (${data.status || "unknown status"}).` }, { status: data.status === "ZERO_RESULTS" ? 404 : 502 });
        const locations = data.results.flatMap((result) => {
          const components = result.address_components || [];
          const location = result.geometry?.location;
          const lat = Number(location?.lat);
          const lon = Number(location?.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
          const country = googleComponent(components, "country");
          const isIndia = country?.short_name.toUpperCase() === "IN";
          return [{ latitude: lat, longitude: lon, displayName: result.formatted_address || "Google Maps result", city: googleLocality(components, isIndia), region: googleComponent(components, "administrative_area_level_1")?.long_name || "", postalCode: googleComponent(components, "postal_code")?.long_name || "", country: country?.long_name || "" }];
        });
        return Response.json({ results: locations, geocoderProvider: "Google Maps" }, { headers: { "Cache-Control": "no-store" } });
      } catch {
        return Response.json({ error: "Google Maps location search timed out. Try again." }, { status: 502 });
      }
    }
    const configured = process.env.GEOCODER_BASE_URL || "https://nominatim.openstreetmap.org";
    try {
      const base = new URL(configured);
      if (base.protocol !== "https:" && base.hostname !== "localhost") return Response.json({ error: "The configured geocoder must use HTTPS." }, { status: 503 });
      const lookup = new URL(`${base.toString().replace(/\/$/, "")}/search`);
      lookup.search = new URLSearchParams({ format: "jsonv2", q: searchText, limit: "6", addressdetails: "1", "accept-language": "en", ...( /^\d{6}$/.test(searchText) ? { countrycodes: "in" } : {}) }).toString();
      const headers: Record<string, string> = { "User-Agent": "Foundly/1.0 address lookup", "Accept-Language": "en" };
      if (process.env.GEOCODER_API_KEY) headers.Authorization = `Bearer ${process.env.GEOCODER_API_KEY}`;
      const response = await fetch(lookup, { headers, cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!response.ok) return Response.json({ error: "Place search is temporarily unavailable." }, { status: 502 });
      const results = await response.json() as Array<{ lat?: string; lon?: string; display_name?: string; address?: Record<string, string> }>;
      const locations = results.flatMap((item) => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || !item.address) return [];
        const address = item.address;
        const isIndia = /^(?:india|in)$/i.test(address.country_code || "") || /^india$/i.test(address.country || "");
        const locality = isIndia
          ? address.town || address.village || address.municipality || address.city_district || address.city || address.suburb || address.locality || ""
          : address.city || address.town || address.village || address.municipality || address.city_district || address.suburb || address.locality || "";
        return [{ latitude: lat, longitude: lon, displayName: item.display_name || "Selected map result", city: locality, region: address.state || address.region || "", postalCode: address.postcode || "", country: address.country || "" }];
      });
      return Response.json({ results: locations }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return Response.json({ error: "Place search is temporarily unavailable." }, { status: 502 });
    }
  }
  const coords = Query.safeParse({ lat: searchParams.get("lat"), lon: searchParams.get("lon"), accuracy: searchParams.get("accuracy") || undefined });
  if (!coords.success) return Response.json({ error: "Valid coordinates are required." }, { status: 400 });
  const accuracyMeters = coords.data.accuracy ?? null;
  const coarseGps = accuracyMeters !== null && accuracyMeters > 50;
  // Version the key when lookup behavior changes so incomplete labels cannot
  // survive a hot reload.
  const cacheKey = `v9:${coords.data.lat.toFixed(5)},${coords.data.lon.toFixed(5)}:${coarseGps ? "coarse" : "usable"}`;
  const cached = addressCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < 24 * 60 * 60 * 1000) return Response.json(cached.result, { headers: { "Cache-Control": "no-store" } });
  if (Date.now() - lastRequestAt < 1000) return Response.json({ error: "Address lookup is busy. Try again in a moment." }, { status: 429 });
  lastRequestAt = Date.now();
  const googleKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
  let googleFallbackReason = "";
  if (googleKey) {
    try {
      const lookup = new URL("https://maps.googleapis.com/maps/api/geocode/json");
      lookup.searchParams.set("latlng", `${coords.data.lat},${coords.data.lon}`);
      lookup.searchParams.set("key", googleKey);
      const response = await fetch(lookup, { cache: "no-store", signal: AbortSignal.timeout(7000) });
      if (response.ok) {
        const data = await response.json() as GoogleGeocodeResponse;
        if (data.status === "OK" && data.results?.length) {
          const result = data.results.find((candidate) => candidate.types?.some((type) => ["street_address", "premise", "subpremise"].includes(type))) || data.results.find((candidate) => candidate.types?.includes("postal_code")) || data.results[0];
          const components = result.address_components || [];
          const country = googleComponent(components, "country");
          const isIndia = country?.short_name.toUpperCase() === "IN";
          const candidatePostcode = googleComponent(components, "postal_code")?.long_name || "";
          const postalOffice = isIndia && /^\d{6}$/.test(candidatePostcode) ? await verifiedIndiaPostalLocality(candidatePostcode) : null;
          const postcodeExists = isIndia ? Boolean(postalOffice?.verified) : Boolean(candidatePostcode);
          // Google may return a valid nearby PIN for coarse coordinates. Do not
          // call it the member's PIN until the device reports a suitably precise fix.
          const postalCodeVerified = postcodeExists && !coarseGps;
          const address = {
            addressLine1: [googleComponent(components, "street_number")?.long_name, googleComponent(components, "route")?.long_name].filter(Boolean).join(" "),
            placeName: googleLocality(components, isIndia),
            city: postalOffice?.city || googleLocality(components, isIndia),
            district: googleComponent(components, "administrative_area_level_2")?.long_name || "",
            postalCode: postalCodeVerified ? candidatePostcode : "",
            postalCodeVerified,
            postalCodeSource: coarseGps ? "withheld because GPS accuracy is approximate" : isIndia ? postalCodeVerified ? "Google Maps + India Post" : "not verified" : "Google Maps",
            region: googleComponent(components, "administrative_area_level_1")?.long_name || postalOffice?.region || "",
            country: country?.long_name || "",
            displayName: result.formatted_address || "",
            geocoderProvider: "Google Maps",
            locationType: result.geometry?.location_type || "UNKNOWN",
          };
          addressCache.set(cacheKey, { savedAt: Date.now(), result: address });
          return Response.json(address, { headers: { "Cache-Control": "no-store" } });
        }
        googleFallbackReason = data.status === "REQUEST_DENIED" && /billing/i.test(data.error_message || "")
          ? "Google Maps billing is unavailable"
          : data.status === "ZERO_RESULTS" ? "Google Maps found no address" : "Google Maps did not resolve this location";
      } else {
        googleFallbackReason = "Google Maps address lookup is unavailable";
      }
    } catch {
      googleFallbackReason = "Google Maps address lookup timed out";
    }
  }
  const configured = process.env.GEOCODER_BASE_URL || "https://nominatim.openstreetmap.org";
  try {
    const base = new URL(configured);
    if (base.protocol !== "https:" && base.hostname !== "localhost") return Response.json({ error: "The configured geocoder must use HTTPS." }, { status: 503 });
    const endpoint = `${base.toString().replace(/\/$/, "")}/reverse`;
    const lookup = new URL(endpoint);
    lookup.search = new URLSearchParams({ format: "jsonv2", lat: String(coords.data.lat), lon: String(coords.data.lon), zoom: "18", addressdetails: "1" }).toString();
    const headers: Record<string, string> = { "User-Agent": "Foundly/1.0 address lookup", "Accept-Language": "en" };
    if (process.env.GEOCODER_API_KEY) headers.Authorization = `Bearer ${process.env.GEOCODER_API_KEY}`;
    const response = await fetch(lookup, {
      headers,
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return Response.json({ error: `${googleFallbackReason ? `${googleFallbackReason}; ` : ""}backup address lookup is temporarily unavailable. You can enter the address manually.` }, { status: 502 });
    const result = await response.json() as { address?: Record<string, string>; display_name?: string };
    const address = result.address || {};
    const placeName = address.neighbourhood || address.suburb || address.quarter || address.village || address.hamlet || address.locality || address.town || address.city_district || address.city || address.municipality || address.borough || "";
    const isIndia = /^(?:india|in)$/i.test(address.country_code || "") || /^india$/i.test(address.country || "");
    // In Indian reverse-geocode responses, `city` can be a postal locality
    // (for example, “City Centre”) while `city_district` names the actual town
    // or subdivision. Prefer the administrative/local town fields there.
    const reverseCity = isIndia
      ? address.town || address.village || address.municipality || address.city_district || address.city || address.borough || address.suburb || address.locality || address.hamlet || address.quarter || ""
      : address.city || address.town || address.village || address.municipality || address.borough || address.city_district || address.suburb || address.locality || address.hamlet || address.quarter || "";
    const resolvedPlace = (placeName || result.display_name?.split(",")[0] || "").replace(/\s+(?:tahsil|tehsil)$/i, "");
    let postalLocality = "";
    let postalRegion = "";
    let postalCodeVerified = !isIndia;
    const postcode = address.postcode || "";
    // In India, use the postal-office locality associated with the returned
    // PIN. Reverse-geocoder administrative labels can otherwise pair a PIN
    // such as 713216 with a nearby village name such as Kanksa.
    if (isIndia && /^\d{6}$/.test(postcode)) {
      const cachedPostal = postalLocalityCache.get(postcode);
      if (cachedPostal) {
        postalLocality = cachedPostal.city;
        postalRegion = cachedPostal.region;
        postalCodeVerified = cachedPostal.verified;
      } else {
        try {
          const postalResponse = await fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(postcode)}`, {
            headers: { "User-Agent": "Foundly/1.0 address lookup", "Accept-Language": "en" },
            cache: "no-store",
            signal: AbortSignal.timeout(2600),
          });
          if (postalResponse.ok) {
            const postal = await postalResponse.json() as Array<{ Status?: string; PostOffice?: Array<{ Name?: string; State?: string; BranchType?: string }> | null }>;
            const offices = postal[0]?.Status === "Success" ? postal[0]?.PostOffice?.filter((office) => office.Name) || [] : [];
            const office = offices.find((entry) => /head office/i.test(entry.BranchType || "")) || offices[0];
            postalLocality = office?.Name?.replace(/\s+(?:head|sub|branch)?\s*office\s*$/i, "").replace(/\s+(?:H\.O\.|S\.O\.|B\.O\.|HO|SO|BO)$/i, "").trim() || "";
            postalRegion = office?.State?.trim() || postalRegion;
            postalCodeVerified = offices.length > 0;
            postalLocalityCache.set(postcode, { city: postalLocality, region: postalRegion, verified: postalCodeVerified });
          }
        } catch { /* Keep the reverse-geocoder locality if postal lookup is unavailable. */ }
      }
    }
    const resolvedCity = postalLocality || (reverseCity || "").replace(/\s+(?:tahsil|tehsil)$/i, "") || resolvedPlace;
    const resolved = {
      addressLine1: [address.house_number, address.road || address.pedestrian || address.footway || address.path].filter(Boolean).join(" "),
      placeName: resolvedPlace,
      city: resolvedCity,
      district: address.state_district || address.county || address.district || "",
      // India PINs are only returned when the postal directory confirms them.
      // Nearby GPS coordinates can still cross postal boundaries, so the UI
      // separately asks the user to review approximate fixes.
      postalCode: coarseGps ? "" : isIndia ? postalCodeVerified ? postcode : "" : postcode,
      postalCodeVerified: postalCodeVerified && !coarseGps,
      postalCodeSource: coarseGps ? "withheld because GPS accuracy is approximate" : isIndia ? postalCodeVerified ? "India Post directory" : "not verified" : "OpenStreetMap",
      region: address.state || address.region || postalRegion || address.state_district || "",
      country: address.country || "",
      displayName: result.display_name || "",
      geocoderProvider: "OpenStreetMap",
    };
    addressCache.set(cacheKey, { savedAt: Date.now(), result: resolved });
    return Response.json(resolved, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: `${googleFallbackReason ? `${googleFallbackReason}; ` : ""}backup address lookup is temporarily unavailable. You can enter the address manually.` }, { status: 502 });
  }
}
