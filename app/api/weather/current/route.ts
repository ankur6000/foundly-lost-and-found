import { z } from "zod";
import { distanceKm } from "@/lib/geography";

export const runtime = "nodejs";

const Coordinates = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

type MetarRecord = {
  icaoId?: string;
  obsTime?: number | string;
  temp?: number | null;
  dewp?: number | null;
  wdir?: number | string | null;
  wspd?: number | null;
  wgst?: number | null;
  visib?: number | string | null;
  wxString?: string | null;
  rawOb?: string | null;
  lat?: number;
  lon?: number;
  name?: string | null;
  cover?: string | null;
  clouds?: { cover?: string | null; base?: number | null }[];
};

type StationObservation = {
  stationId: string;
  stationName: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  observedAt: string;
  temperatureC: number | null;
  dewpointC: number | null;
  windDirection: number | string | null;
  windSpeedKmh: number | null;
  windGustKmh: number | null;
  visibilityKm: number | null;
  visibilityLabel: string;
  weatherPhenomenon: string;
  skyCover: string;
  cloudLayers: string[];
  rawObservation: string;
};

type CacheEntry = { storedAt: number; observation: StationObservation | null };
const stationCache = new Map<string, CacheEntry>();
const CACHE_MS = 5 * 60 * 1000;
const MAX_DISTANCE_KM = 210;
const MAX_AGE_MS = 2 * 60 * 60 * 1000;

function observationTimestamp(value: MetarRecord["obsTime"]) {
  if (typeof value === "number") return new Date(value < 10_000_000_000 ? value * 1000 : value);
  if (typeof value === "string") return new Date(value);
  return new Date(Number.NaN);
}

function kmhFromKnots(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value * 1.852 : null;
}

function visibilityKm(value: number | string | null | undefined) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed * 1.609344 : null;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = Coordinates.safeParse({ lat: searchParams.get("lat"), lon: searchParams.get("lon") });
  if (!parsed.success) return Response.json({ error: "Valid latitude and longitude are required." }, { status: 400 });

  const { lat, lon } = parsed.data;
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = stationCache.get(cacheKey);
  if (cached && Date.now() - cached.storedAt < CACHE_MS) {
    return Response.json({ available: Boolean(cached.observation), source: "METAR_STATION", observation: cached.observation, reason: cached.observation ? undefined : "No recent physical station observation is available within 210 km." }, { headers: { "Cache-Control": "private, no-store" } });
  }

  // AWC's METAR feed is worldwide, but returns terminal (mostly airport) observations.
  // Query a broad box, then use the actual station coordinates to select the nearest
  // sufficiently recent observation. Coordinates are not stored in the database.
  const latitudeSpan = 1.5;
  const longitudeSpan = Math.min(6, latitudeSpan / Math.max(0.15, Math.cos(lat * Math.PI / 180)));
  // AWC's bbox parser rejects high-precision coordinate strings, so keep the
  // four bounds at four decimal places (roughly 11 m precision).
  const bbox = [Math.max(-90, lat - latitudeSpan), Math.max(-180, lon - longitudeSpan), Math.min(90, lat + latitudeSpan), Math.min(180, lon + longitudeSpan)].map((value) => value.toFixed(4)).join(",");
  const endpoint = new URL("https://aviationweather.gov/api/data/metar");
  // The AWC endpoint requires zoom and density alongside bbox, despite the
  // public query examples sometimes omitting them. Density 1 retains nearby
  // station reports while zoom 6 keeps the query focused on a regional area.
  endpoint.search = `?bbox=${bbox}&zoom=6&density=1&format=json&hours=2`;

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: "application/json", "User-Agent": "Foundly local weather panel" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 204) {
      stationCache.set(cacheKey, { storedAt: Date.now(), observation: null });
      return Response.json({ available: false, source: "METAR_STATION", observation: null, reason: "No recent physical station observation is available within 210 km." }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (!response.ok) return Response.json({ error: "The physical weather station feed is temporarily unavailable." }, { status: 502 });

    const records = await response.json() as MetarRecord[];
    const now = Date.now();
    const latestByStation = new Map<string, { row: MetarRecord; observedAt: Date; distance: number }>();
    for (const row of Array.isArray(records) ? records : []) {
      if (typeof row.lat !== "number" || typeof row.lon !== "number" || !row.icaoId) continue;
      const observedAt = observationTimestamp(row.obsTime);
      const age = now - observedAt.getTime();
      if (!Number.isFinite(age) || age < -10 * 60 * 1000 || age > MAX_AGE_MS) continue;
      const distance = distanceKm(lat, lon, row.lat, row.lon);
      if (distance > MAX_DISTANCE_KM) continue;
      const previous = latestByStation.get(row.icaoId);
      if (!previous || observedAt > previous.observedAt) latestByStation.set(row.icaoId, { row, observedAt, distance });
    }

    const nearest = [...latestByStation.values()].sort((a, b) => a.distance - b.distance || b.observedAt.getTime() - a.observedAt.getTime())[0];
    if (!nearest) {
      stationCache.set(cacheKey, { storedAt: Date.now(), observation: null });
      return Response.json({ available: false, source: "METAR_STATION", observation: null, reason: "No recent physical station observation is available within 210 km." }, { headers: { "Cache-Control": "private, no-store" } });
    }

    const row = nearest.row;
    const visibility = visibilityKm(row.visib);
    const cloudLayers = (row.clouds ?? []).map((cloud) => cloud.cover).filter((cover): cover is string => Boolean(cover));
    const observation: StationObservation = {
      stationId: row.icaoId!,
      stationName: row.name || row.icaoId!,
      latitude: row.lat!,
      longitude: row.lon!,
      distanceKm: Math.round(nearest.distance * 10) / 10,
      observedAt: nearest.observedAt.toISOString(),
      temperatureC: typeof row.temp === "number" ? row.temp : null,
      dewpointC: typeof row.dewp === "number" ? row.dewp : null,
      windDirection: row.wdir ?? null,
      windSpeedKmh: kmhFromKnots(row.wspd),
      windGustKmh: kmhFromKnots(row.wgst),
      visibilityKm: visibility,
      visibilityLabel: visibility === null ? "Not reported" : `${visibility.toFixed(1)} km`,
      weatherPhenomenon: row.wxString || "No significant weather reported",
      skyCover: row.cover || "Not reported",
      cloudLayers,
      rawObservation: row.rawOb || "",
    };
    stationCache.set(cacheKey, { storedAt: Date.now(), observation });
    return Response.json({ available: true, source: "METAR_STATION", observation }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[weather] AviationWeather METAR request failed", error);
    return Response.json({
      error: "The physical weather station feed could not be reached. Try again shortly.",
      ...(process.env.NODE_ENV === "development" && error instanceof Error ? { detail: error.message } : {}),
    }, { status: 502 });
  }
}
