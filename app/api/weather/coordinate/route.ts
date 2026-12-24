import { z } from "zod";

export const runtime = "nodejs";

const Coordinates = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

type OpenMeteoResponse = {
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone?: string;
  current?: {
    time?: string;
    temperature_2m?: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    is_day?: number;
    precipitation?: number;
    rain?: number;
    showers?: number;
    snowfall?: number;
    weather_code?: number;
    cloud_cover?: number;
    pressure_msl?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: (number | null)[];
    apparent_temperature?: (number | null)[];
    relative_humidity_2m?: (number | null)[];
    precipitation_probability?: (number | null)[];
    precipitation?: (number | null)[];
    snowfall?: (number | null)[];
    weather_code?: (number | null)[];
    is_day?: (number | null)[];
    wind_speed_10m?: (number | null)[];
    wind_direction_10m?: (number | null)[];
    cloud_cover?: (number | null)[];
  };
  daily?: {
    time?: string[];
    temperature_2m_max?: (number | null)[];
    temperature_2m_min?: (number | null)[];
    precipitation_probability_max?: (number | null)[];
    weather_code?: (number | null)[];
    sunrise?: string[];
    sunset?: string[];
    uv_index_max?: (number | null)[];
  };
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = Coordinates.safeParse({ lat: searchParams.get("lat"), lon: searchParams.get("lon") });
  if (!parsed.success) return Response.json({ error: "Valid latitude and longitude are required." }, { status: 400 });

  const { lat, lon } = parsed.data;
  const endpoint = new URL("https://api.open-meteo.com/v1/forecast");
  endpoint.search = new URLSearchParams({
    latitude: lat.toFixed(5),
    longitude: lon.toFixed(5),
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m",
    hourly: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,snowfall,weather_code,is_day,wind_speed_10m,wind_direction_10m,cloud_cover",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,sunrise,sunset,uv_index_max",
    forecast_hours: "30",
    forecast_days: "6",
    timezone: "Asia/Kolkata",
  }).toString();

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return Response.json({ error: "The coordinate weather service is temporarily unavailable." }, { status: 502 });

    const data = await response.json() as OpenMeteoResponse;
    if (!data.current || typeof data.current.temperature_2m !== "number") {
      return Response.json({ error: "The coordinate weather service returned no current reading." }, { status: 502 });
    }

    return Response.json({
      available: true,
      source: "OPEN_METEO_COORDINATE_ESTIMATE",
      weather: {
        requestedCoordinates: { latitude: lat, longitude: lon },
        gridCoordinates: { latitude: data.latitude, longitude: data.longitude },
        gridElevationMeters: data.elevation ?? null,
        timezone: data.timezone ?? "Asia/Kolkata",
        current: data.current,
        hourly: data.hourly ?? null,
        daily: data.daily ?? null,
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[weather] Coordinate weather request failed", error);
    return Response.json({
      error: "The coordinate weather service could not be reached. Try again shortly.",
      ...(process.env.NODE_ENV === "development" && error instanceof Error ? { detail: error.message } : {}),
    }, { status: 502 });
  }
}
