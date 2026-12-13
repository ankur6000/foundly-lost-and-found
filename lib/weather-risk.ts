type WeatherPoint = {
  label: string;
  latitude: number | null;
  longitude: number | null;
};

type WeatherCheckResult = {
  thunderstormLocations: string[];
  checkedLocations: number;
  unavailableLocations: number;
};

type CurrentWeather = { current?: { weather_code?: number } };

const STORM_CODES = new Set([95, 96, 99]);
const weatherCache = new Map<string, { checkedAt: number; weatherCode: number | null }>();
const CACHE_TTL_MS = 5 * 60_000;

async function currentWeatherCode(point: WeatherPoint): Promise<number | null> {
  if (point.latitude === null || point.longitude === null) return null;
  const key = `${point.latitude.toFixed(3)},${point.longitude.toFixed(3)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.checkedAt < CACHE_TTL_MS) return cached.weatherCode;

  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: point.latitude.toFixed(5),
    longitude: point.longitude.toFixed(5),
    current: "weather_code",
    forecast_days: "1",
    timezone: "auto",
  }).toString();
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3500) });
    if (!response.ok) throw new Error(`weather service returned ${response.status}`);
    const result = await response.json() as CurrentWeather;
    const code = typeof result.current?.weather_code === "number" ? result.current.weather_code : null;
    weatherCache.set(key, { checkedAt: Date.now(), weatherCode: code });
    return code;
  } catch {
    return null;
  }
}

/** Checks live model conditions near each report coordinate; cached briefly to avoid duplicate requests. */
export async function checkThunderstormRisk(points: WeatherPoint[]): Promise<WeatherCheckResult> {
  const availablePoints = points.filter((point) => point.latitude !== null && point.longitude !== null);
  const results = await Promise.all(availablePoints.map(async (point) => ({ point, code: await currentWeatherCode(point) })));
  return {
    thunderstormLocations: results.filter(({ code }) => code !== null && STORM_CODES.has(code)).map(({ point }) => point.label),
    checkedLocations: results.filter(({ code }) => code !== null).length,
    unavailableLocations: results.filter(({ code }) => code === null).length + points.length - availablePoints.length,
  };
}
