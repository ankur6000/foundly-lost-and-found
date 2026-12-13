import { z } from "zod";
import { distanceKm } from "@/lib/geography";

export const runtime = "nodejs";

const Coordinates = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

type AirportRecord = {
  icaoId?: string | null;
  iataId?: string | null;
  faaId?: string | null;
  name?: string | null;
  lat?: number | string;
  lon?: number | string;
};

type Airport = {
  name: string;
  identifier: string | null;
  latitude: number;
  longitude: number;
  distanceKm: number;
};

type CacheEntry = { storedAt: number; airport: Airport | null };
const airportCache = new Map<string, CacheEntry>();
const CACHE_MS = 15 * 60 * 1000;
const MAX_DISTANCE_KM = 210;

function airportFromRecord(record: AirportRecord, lat: number, lon: number): Airport | null {
  const latitude = typeof record.lat === "number" ? record.lat : Number(record.lat);
  const longitude = typeof record.lon === "number" ? record.lon : Number(record.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const identifier = record.icaoId || record.iataId || record.faaId || null;
  const name = record.name?.trim() || (identifier ? `Airport ${identifier}` : "");
  if (!name) return null;

  const distance = distanceKm(lat, lon, latitude, longitude);
  if (distance > MAX_DISTANCE_KM) return null;

  return {
    name,
    identifier,
    latitude,
    longitude,
    distanceKm: Math.round(distance * 10) / 10,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = Coordinates.safeParse({ lat: searchParams.get("lat"), lon: searchParams.get("lon") });
  if (!parsed.success) return Response.json({ error: "Valid latitude and longitude are required." }, { status: 400 });

  const { lat, lon } = parsed.data;
  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  const cached = airportCache.get(cacheKey);
  if (cached && Date.now() - cached.storedAt < CACHE_MS) {
    return Response.json({ available: Boolean(cached.airport), source: "AVIATIONWEATHER_AIRPORT", airport: cached.airport, reason: cached.airport ? undefined : "No airport was found within 210 km." }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const latitudeSpan = 2;
  const longitudeSpan = Math.min(180, latitudeSpan / Math.max(0.01, Math.cos(lat * Math.PI / 180)));
  const bbox = [
    Math.max(-90, lat - latitudeSpan),
    Math.max(-180, lon - longitudeSpan),
    Math.min(90, lat + latitudeSpan),
    Math.min(180, lon + longitudeSpan),
  ].map((value) => value.toFixed(3)).join(",");
  const endpoint = new URL("https://aviationweather.gov/api/data/airport");
  endpoint.search = new URLSearchParams({ bbox, zoom: "14", density: "1", format: "json" }).toString();

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: "application/json", "User-Agent": "Foundly local weather panel" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 204) {
      airportCache.set(cacheKey, { storedAt: Date.now(), airport: null });
      return Response.json({ available: false, source: "AVIATIONWEATHER_AIRPORT", airport: null, reason: "No airport was found within 210 km." }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (!response.ok) return Response.json({ error: "The airport lookup is temporarily unavailable." }, { status: 502 });

    const records = await response.json() as AirportRecord[];
    const airport = (Array.isArray(records) ? records : [])
      .map((record) => airportFromRecord(record, lat, lon))
      .filter((candidate): candidate is Airport => Boolean(candidate))
      .sort((a, b) => a.distanceKm - b.distanceKm || a.name.localeCompare(b.name))[0] ?? null;

    airportCache.set(cacheKey, { storedAt: Date.now(), airport });
    return Response.json({ available: Boolean(airport), source: "AVIATIONWEATHER_AIRPORT", airport, reason: airport ? undefined : "No airport was found within 210 km." }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[weather] AviationWeather airport lookup failed", error);
    return Response.json({
      error: "The airport lookup could not be reached. Try again shortly.",
      ...(process.env.NODE_ENV === "development" && error instanceof Error ? { detail: error.message } : {}),
    }, { status: 502 });
  }
}
