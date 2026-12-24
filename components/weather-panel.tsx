"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Droplets, Gauge, LocateFixed, RefreshCw, Sun, Sunrise, Sunset, Thermometer, Wind } from "lucide-react";
import styles from "./weather-panel.module.css";
import { formatISTDate, formatISTDateTime } from "@/lib/time-format";

type Coordinates = { latitude: number; longitude: number; source: "device" | "profile"; accuracyMeters?: number };
type HourlyWeather = {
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
type DailyWeather = {
  time?: string[];
  temperature_2m_max?: (number | null)[];
  temperature_2m_min?: (number | null)[];
  precipitation_probability_max?: (number | null)[];
  weather_code?: (number | null)[];
  sunrise?: string[];
  sunset?: string[];
  uv_index_max?: (number | null)[];
};
type CoordinateWeather = {
  requestedCoordinates: { latitude: number; longitude: number };
  gridCoordinates: { latitude: number; longitude: number };
  timezone: string;
  current: {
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
  hourly?: HourlyWeather | null;
  daily?: DailyWeather | null;
};
type StationObservation = {
  stationId: string;
  stationName: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  observedAt: string;
  temperatureC: number | null;
  weatherPhenomenon: string;
  rawObservation: string;
};
type NearestAirport = {
  name: string;
  identifier: string | null;
  latitude: number;
  longitude: number;
  distanceKm: number;
};
type CoordinateResponse = { available?: boolean; weather?: CoordinateWeather; error?: string };
type StationResponse = { available?: boolean; observation?: StationObservation | null };
type AirportResponse = { available?: boolean; airport?: NearestAirport | null };

function describeCode(code: number | undefined, isDay: number | undefined) {
  if (code === 0) return isDay === 0 ? { title: "Clear night", scene: "night", Icon: CloudSun } : { title: "Clear sky", scene: "sunny", Icon: Sun };
  if (code === 1) return { title: "Mostly clear", scene: isDay === 0 ? "night" : "sunny", Icon: CloudSun };
  if (code === 2) return { title: "Partly cloudy", scene: "partly", Icon: CloudSun };
  if (code === 3) return { title: "Overcast", scene: "cloudy", Icon: Cloud };
  if (code === 45) return { title: "Fog and mist", scene: "fog", Icon: CloudFog };
  if (code === 48) return { title: "Rime fog", scene: "fog", Icon: CloudFog };
  if (code !== undefined && code >= 51 && code <= 55) return { title: code === 51 ? "Light drizzle" : code === 53 ? "Drizzle" : "Dense drizzle", scene: "rain", Icon: CloudRain };
  if (code === 56 || code === 57) return { title: "Freezing drizzle", scene: "snow", Icon: CloudSnow };
  if (code !== undefined && code >= 61 && code <= 65) return { title: code === 61 ? "Light rain" : code === 63 ? "Rain" : "Heavy rain", scene: "rain", Icon: CloudRain };
  if (code === 66 || code === 67) return { title: "Freezing rain", scene: "snow", Icon: CloudSnow };
  if (code === 71) return { title: "Light snowfall", scene: "snow", Icon: CloudSnow };
  if (code === 73) return { title: "Snowfall", scene: "snow", Icon: CloudSnow };
  if (code === 75) return { title: "Heavy snowfall", scene: "snow", Icon: CloudSnow };
  if (code === 77) return { title: "Snow grains", scene: "snow", Icon: CloudSnow };
  if (code !== undefined && code >= 80 && code <= 82) return { title: "Rain showers", scene: "rain", Icon: CloudRain };
  if (code === 85) return { title: "Light snow showers", scene: "snow", Icon: CloudSnow };
  if (code === 86) return { title: "Heavy snow showers", scene: "snow", Icon: CloudSnow };
  if (code === 95) return { title: "Thunderstorm", scene: "storm", Icon: CloudLightning };
  if (code === 96) return { title: "Thunderstorm with hail", scene: "storm", Icon: CloudLightning };
  if (code === 97) return { title: "Severe thunderstorm", scene: "storm", Icon: CloudLightning };
  if (code === 99) return { title: "Thunderstorm with heavy hail", scene: "storm", Icon: CloudLightning };
  return { title: "Conditions unavailable", scene: "waiting", Icon: CloudSun };
}

function describeStationWeather(observation: StationObservation) {
  const raw = `${observation.weatherPhenomenon} ${observation.rawObservation}`.toUpperCase();
  if (/\b(TS|VCTS|TSRA|TSGR|TSGS)\b/.test(raw)) return "Thunderstorm";
  if (/\b(SN|SHSN|BLSN)\b/.test(raw)) return "Snow";
  if (/\b(RA|SHRA|FZRA)\b/.test(raw)) return "Rain";
  if (/\b(DZ|FZDZ)\b/.test(raw)) return "Drizzle";
  if (/\b(FG)\b/.test(raw)) return "Fog";
  if (/\b(BR)\b/.test(raw)) return "Mist";
  if (/\b(HZ)\b/.test(raw)) return "Haze";
  if (/\b(FU)\b/.test(raw)) return "Smoke";
  if (/\b(DS|SS|DU|SA)\b/.test(raw)) return "Dust or sand";
  return observation.weatherPhenomenon || "No significant weather";
}

function isThunderstormCode(code: number | null | undefined) {
  return typeof code === "number" && code >= 95 && code <= 99;
}

function stationReportsThunderstorm(observation: StationObservation | null) {
  if (!observation || observation.distanceKm > 50) return false;
  return /\b(THUNDERSTORM|TS|VCTS|TSRA|TSGR|TSGS)\b/i.test(`${observation.weatherPhenomenon} ${observation.rawObservation}`);
}

type ForecastHour = {
  time: string;
  temperature: number | null;
  feelsLike: number | null;
  precipitationProbability: number | null;
  precipitationMm: number | null;
  snowfallCm: number | null;
  windSpeed: number | null;
  windDirection: number | null;
  weatherCode: number | null;
  isDay: number | null;
};

function thunderstormEcgPath(hours: ForecastHour[]) {
  const slots = hours.length || 24;
  const width = 960;
  const baseline = 60;
  const slotWidth = width / slots;
  const points: string[] = [`M0 ${baseline}`];
  for (let index = 0; index < slots; index += 1) {
    const x = index * slotWidth;
    const stormForecast = isThunderstormCode(hours[index]?.weatherCode);
    const peak = stormForecast ? 52 : 44;
    points.push(
      `L${(x + slotWidth * 0.08).toFixed(1)} ${baseline}`,
      `L${(x + slotWidth * 0.12).toFixed(1)} ${baseline - 4}`,
      `L${(x + slotWidth * 0.17).toFixed(1)} ${baseline}`,
      `L${(x + slotWidth * 0.25).toFixed(1)} ${baseline}`,
      `L${(x + slotWidth * 0.29).toFixed(1)} ${baseline + 9}`,
      `L${(x + slotWidth * 0.34).toFixed(1)} ${baseline - peak}`,
      `L${(x + slotWidth * 0.39).toFixed(1)} ${baseline + 31}`,
      `L${(x + slotWidth * 0.44).toFixed(1)} ${baseline - 8}`,
      `L${(x + slotWidth * 0.50).toFixed(1)} ${baseline}`,
      `L${(x + slotWidth * 0.59).toFixed(1)} ${baseline}`,
      `L${(x + slotWidth * 0.65).toFixed(1)} ${baseline - 8}`,
      `L${(x + slotWidth * 0.71).toFixed(1)} ${baseline - 10}`,
      `L${(x + slotWidth * 0.77).toFixed(1)} ${baseline}`,
      `L${(x + slotWidth).toFixed(1)} ${baseline}`,
    );
  }
  return points.join(" ");
}

function TemperatureChart({ hours }: { hours: ForecastHour[] }) {
  const valid = hours.map((hour) => hour.temperature).filter((value): value is number => typeof value === "number");
  if (valid.length < 2) return null;
  const low = Math.floor(Math.min(...valid)) - 1;
  const high = Math.ceil(Math.max(...valid)) + 1;
  const range = Math.max(2, high - low);
  const points = hours.map((hour, index) => {
    const x = 20 + index * (680 / Math.max(1, hours.length - 1));
    const temperature = hour.temperature ?? low;
    const y = 84 - ((temperature - low) / range) * 56;
    return { x, y, temperature, time: hour.time };
  });
  const line = points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
  const area = `${line} L 700 100 L 20 100 Z`;
  const labelIndexes = [...new Set([0, 6, 12, 18, points.length - 1].filter((index) => index >= 0 && index < points.length))];
  return <div className={styles.temperatureChart}>
    <svg viewBox="0 0 720 112" role="img" aria-label="Hourly temperature trend for the next 24 hours" preserveAspectRatio="none">
      {[28, 54, 80].map((y) => <line key={y} x1="20" x2="700" y1={y} y2={y} className={styles.chartGrid} />)}
      <defs><linearGradient id="temperature-area-gradient" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#8068e7" stopOpacity=".28" /><stop offset="100%" stopColor="#8068e7" stopOpacity=".015" /></linearGradient></defs>
      <path d={area} fill="url(#temperature-area-gradient)" />
      <path d={line} pathLength="100" className={styles.chartLine} />
      {labelIndexes.map((index) => {
        const point = points[index];
        return <g key={point.time}>
          <circle cx={point.x} cy={point.y} r="3.5" className={styles.chartDot} />
          <text x={point.x} y={Math.max(13, point.y - 9)} textAnchor="middle" className={styles.chartValue}>{Math.round(point.temperature)}°</text>
        </g>;
      })}
    </svg>
    <div className={styles.chartLabels}>{labelIndexes.map((index) => <span key={points[index].time}>{points[index].time.slice(11, 16)} IST</span>)}</div>
  </div>;
}

function clockLabel(time: string) {
  const hour = Number(time.slice(11, 13));
  if (!Number.isFinite(hour)) return `${time.slice(11, 16)} IST`;
  const suffix = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12} ${suffix} IST`;
}

function weekdayLabel(date: string, index: number) {
  if (index === 0) return "Today";
  return formatISTDate(new Date(`${date}T12:00:00+05:30`), { weekday: "short" });
}

function compass(degrees: number | undefined) {
  if (typeof degrees !== "number" || !Number.isFinite(degrees)) return "";
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

function localObservationTime(value: string | undefined) {
  if (!value) return "Time unavailable";
  return `${value.replace("T", " ")} IST`;
}

function coordinateOffsetKm(first: { latitude: number; longitude: number }, second: { latitude: number; longitude: number }) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const deltaLat = radians(second.latitude - first.latitude);
  const deltaLon = radians(second.longitude - first.longitude);
  const arc = Math.sin(deltaLat / 2) ** 2 + Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) * Math.sin(deltaLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

export function WeatherPanel({ savedLatitude, savedLongitude, savedLocation }: { savedLatitude?: number | null; savedLongitude?: number | null; savedLocation?: string | null }) {
  const hasSavedLocation = Number.isFinite(savedLatitude) && Number.isFinite(savedLongitude);
  const [coordinates, setCoordinates] = useState<Coordinates | null>(() => hasSavedLocation ? { latitude: Number(savedLatitude), longitude: Number(savedLongitude), source: "profile" } : null);
  const [locationLabel, setLocationLabel] = useState(savedLocation?.trim() || "");
  const [locationState, setLocationState] = useState<"locating" | "ready" | "fallback" | "denied">("locating");
  const [weather, setWeather] = useState<CoordinateWeather | null>(null);
  const [station, setStation] = useState<StationObservation | null>(null);
  const [airport, setAirport] = useState<NearestAirport | null>(null);
  const [weatherState, setWeatherState] = useState<"loading" | "ready" | "error">("loading");
  const [stationState, setStationState] = useState<"loading" | "ready" | "missing">("loading");
  const [airportState, setAirportState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [weatherError, setWeatherError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const geolocationRequest = useRef(0);

  const requestDeviceLocation = useCallback(() => {
    const requestId = ++geolocationRequest.current;
    if (!navigator.geolocation) {
      setLocationState(hasSavedLocation ? "fallback" : "denied");
      if (!hasSavedLocation) { setWeatherState("error"); setWeatherError("This browser does not provide location access."); }
      return;
    }
    setLocationState("locating");
    setWeatherError("");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (requestId !== geolocationRequest.current) return;
      setLocationLabel("");
      setCoordinates({ latitude: coords.latitude, longitude: coords.longitude, source: "device", accuracyMeters: coords.accuracy });
      setLocationState("ready");
    }, (error) => {
      if (requestId !== geolocationRequest.current) return;
      if (hasSavedLocation) {
        setLocationState("fallback");
        setWeatherError(error.code === error.PERMISSION_DENIED ? "Location permission was declined. Showing weather for the saved profile coordinates." : "Device location is unavailable. Showing weather for the saved profile coordinates.");
      } else {
        setLocationState("denied");
        setWeatherState("error");
        setWeatherError(error.code === error.PERMISSION_DENIED ? "Allow browser location access to get weather for your current coordinates." : error.code === error.TIMEOUT ? "Device location timed out. Try again or use saved profile coordinates." : "Device location is unavailable. Check browser location settings.");
      }
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }, [hasSavedLocation]);

  useEffect(() => {
    requestDeviceLocation();
    return () => { geolocationRequest.current += 1; };
  }, [requestDeviceLocation]);

  useEffect(() => {
    if (!coordinates) return;
    const controller = new AbortController();
    let active = true;
    const query = new URLSearchParams({ lat: String(coordinates.latitude), lon: String(coordinates.longitude) });
    setAirportState("loading");

    const loadCoordinateWeather = async () => {
      if (!weather) setWeatherState("loading");
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!active || controller.signal.aborted) return;
        try {
          const response = await fetch(`/api/weather/coordinate?${query}`, { cache: "no-store", signal: controller.signal });
          const result = await response.json() as CoordinateResponse;
          if (!response.ok || !result.weather) {
            const message = typeof result.error === "string" ? result.error.trim() : "";
            throw new Error(message || "Coordinate weather is unavailable.");
          }
          if (!active) return;
          setWeather(result.weather);
          setWeatherState("ready");
          setWeatherError("");
          return;
        } catch (error) {
          if (!active || controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
          lastError = error;
        }
        if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 800));
      }
      if (!active) return;
      setWeatherState("error");
      const message = lastError instanceof Error ? lastError.message.trim() : "";
      setWeatherError(message || "Local weather is temporarily unavailable. Try again shortly.");
    };

    const loadNearestPhysicalStation = async () => {
      if (!station) setStationState("loading");
      try {
        const response = await fetch(`/api/weather/current?${query}`, { cache: "no-store", signal: controller.signal });
        const result = await response.json() as StationResponse;
        if (!active) return;
        setStation(result.available && result.observation ? result.observation : null);
        setStationState(result.available && result.observation ? "ready" : "missing");
      } catch {
        if (!active) return;
        setStation(null);
        setStationState("missing");
      }
    };

    const loadNearestAirport = async () => {
      try {
        const response = await fetch(`/api/weather/airport?${query}`, { cache: "no-store", signal: controller.signal });
        const result = await response.json() as AirportResponse;
        if (!active) return;
        setAirport(result.available && result.airport ? result.airport : null);
        if (!response.ok) setAirportState("error");
        else if (result.available && result.airport) setAirportState("ready");
        else setAirportState("missing");
      } catch {
        if (!active) return;
        setAirport(null);
        setAirportState("error");
      }
    };

    void loadCoordinateWeather();
    void loadNearestPhysicalStation();
    void loadNearestAirport();
    if (!locationLabel) {
      const reverseQuery = new URLSearchParams(query);
      if (coordinates.accuracyMeters !== undefined) reverseQuery.set("accuracy", String(coordinates.accuracyMeters));
      void fetch(`/api/geocode/reverse?${reverseQuery}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => response.ok ? response.json() as Promise<{ placeName?: string; city?: string; district?: string; region?: string; country?: string }> : null)
        .then((place) => {
          if (!active || !place) return;
          const label = [place.placeName || place.city, place.district, place.region, place.country].filter(Boolean).filter((part, index, all) => all.indexOf(part) === index).join(", ");
          if (label) setLocationLabel(label);
        }).catch(() => undefined);
    }

    const interval = window.setInterval(() => {
      void loadCoordinateWeather();
      void loadNearestPhysicalStation();
      void loadNearestAirport();
    }, 15 * 60 * 1000);
    return () => { active = false; window.clearInterval(interval); controller.abort(); };
    // Loaded data is retained while periodic refreshes run; coordinates trigger a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates?.latitude, coordinates?.longitude, coordinates?.source, refreshVersion]);

  const condition = useMemo(() => describeCode(weather?.current.weather_code, weather?.current.is_day), [weather?.current.weather_code, weather?.current.is_day]);
  const ConditionIcon = condition?.Icon ?? CloudSun;
  const locationText = locationLabel || (coordinates ? `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}` : "Waiting for device location");
  const current = weather?.current;
  const thunderstormDetected = isThunderstormCode(current?.weather_code) || stationReportsThunderstorm(station);
  const thunderstormSignalAvailable = Boolean(current) || (stationState === "ready" && Boolean(station) && station.distanceKm <= 50);
  const modelGridOffset = weather ? coordinateOffsetKm(weather.requestedCoordinates, weather.gridCoordinates) : null;
  const hourlyForecast = useMemo(() => {
    const hourly = weather?.hourly;
    const times = hourly?.time ?? [];
    const now = current?.time ?? "";
    const valueAt = (values: (number | null)[] | undefined, index: number) => typeof values?.[index] === "number" ? values[index]! : null;
    return times.map((time, index): ForecastHour => ({
      time,
      temperature: valueAt(hourly?.temperature_2m, index),
      feelsLike: valueAt(hourly?.apparent_temperature, index),
      precipitationProbability: valueAt(hourly?.precipitation_probability, index),
      precipitationMm: valueAt(hourly?.precipitation, index),
      snowfallCm: valueAt(hourly?.snowfall, index),
      windSpeed: valueAt(hourly?.wind_speed_10m, index),
      windDirection: valueAt(hourly?.wind_direction_10m, index),
      weatherCode: valueAt(hourly?.weather_code, index),
      isDay: valueAt(hourly?.is_day, index),
    })).filter((hour) => !now || hour.time >= now).slice(0, 24);
  }, [weather, current?.time]);
  const thunderstormHours = hourlyForecast.filter((hour) => isThunderstormCode(hour.weatherCode));
  const thunderstormEcg = thunderstormEcgPath(hourlyForecast);
  const dailyForecast = useMemo(() => {
    const daily = weather?.daily;
    const firstDate = current?.time?.slice(0, 10) ?? "";
    return (daily?.time ?? []).map((date, index) => ({
      date,
      high: daily?.temperature_2m_max?.[index] ?? null,
      low: daily?.temperature_2m_min?.[index] ?? null,
      precipitationProbability: daily?.precipitation_probability_max?.[index] ?? null,
      weatherCode: daily?.weather_code?.[index] ?? undefined,
      sunrise: daily?.sunrise?.[index] ?? "",
      sunset: daily?.sunset?.[index] ?? "",
      uvIndex: daily?.uv_index_max?.[index] ?? null,
    })).filter((day) => !firstDate || day.date >= firstDate).slice(0, 5);
  }, [weather, current?.time]);

  return <section className={styles.panel} aria-label="Current weather for your coordinates">
    <header className={styles.header}>
      <div><span className={styles.kicker}>WEATHER AT YOUR COORDINATES</span><h2>Local weather</h2><p>Uses your device GPS coordinates when available; updates every 15 minutes</p></div>
      <button className={styles.refresh} type="button" onClick={() => setRefreshVersion((version) => version + 1)} disabled={!coordinates || weatherState === "loading"} aria-label="Refresh local weather"><RefreshCw size={14} className={weatherState === "loading" ? styles.spinning : ""} /> Refresh</button>
    </header>

    <div className={`${styles.hero} ${condition ? styles[condition.scene] : styles.waiting}`}>
      <div className={styles.scene} aria-hidden="true">
        {(condition?.scene === "sunny" || condition?.scene === "partly") && <span className={styles.sun} />}
        {condition?.scene === "night" && <span className={styles.moon} />}
        {["partly", "cloudy", "fog", "rain", "snow", "storm"].includes(condition?.scene ?? "") && <span className={`${styles.cloud} ${styles.cloudMain}`} />}
        {condition?.scene === "partly" && <span className={`${styles.cloud} ${styles.cloudSmall}`} />}
        {condition?.scene === "fog" && <span className={styles.fogLines}><i /><i /><i /></span>}
        {(condition?.scene === "rain" || condition?.scene === "storm") && <span className={styles.raindrops}>{Array.from({ length: 24 }, (_, index) => <i key={index} style={{ right: `${4 + index * 4}%`, animationDelay: `${index * -0.13}s` }} />)}</span>}
        {condition?.scene === "storm" && <span className={styles.lightning} />}
        {condition?.scene === "snow" && <span className={styles.snowflakes}>{Array.from({ length: 24 }, (_, index) => <i key={index} style={{ right: `${3 + index * 4}%`, animationDuration: `${4 + index * 0.18}s`, animationDelay: `${index * -0.53}s` }} />)}</span>}
        {typeof current?.wind_speed_10m === "number" && current.wind_speed_10m > 1 && <span className={`${styles.windlines} ${current.wind_speed_10m >= 18 ? styles.fastWind : current.wind_speed_10m <= 5 ? styles.softWind : ""}`} aria-hidden="true"><i /><i /><i /></span>}
      </div>
      <div className={styles.weatherCopy}>
        <div className={styles.place}><LocateFixed size={13} /><span>{coordinates?.source === "device" ? "Current device location" : coordinates?.source === "profile" ? "Saved profile location" : "Finding device location"} · {locationText}</span></div>
        {current && condition ? <>
          <div className={styles.tempRow}><strong>{typeof current.temperature_2m === "number" ? `${Math.round(current.temperature_2m)}°C` : "--"}</strong><div><span>{condition.title}</span><small>Feels like {typeof current.apparent_temperature === "number" ? `${Math.round(current.apparent_temperature)}°C` : "--"}</small></div></div>
          <p className={styles.summary}>GPS {coordinates?.latitude.toFixed(5)}, {coordinates?.longitude.toFixed(5)}{coordinates?.accuracyMeters ? ` · ±${Math.round(coordinates.accuracyMeters)} m` : ""} · Updated {localObservationTime(current.time)}</p>
          <span className={styles.estimateBadge}>Local estimate · nearest data grid {modelGridOffset?.toFixed(1) ?? "—"} km from GPS point</span>
        </> : <div className={styles.locationPrompt}><ConditionIcon size={24} /><strong>{locationState === "locating" ? "Finding your location" : weatherState === "loading" ? "Loading local weather" : "Weather unavailable"}</strong><span>{weatherError || "Allow location access to show weather for your current coordinates."}</span></div>}
      </div>
      <div className={styles.heroIcon}><ConditionIcon size={27} strokeWidth={1.7} /></div>
    </div>

    {current && <div className={styles.metrics}>
      <div className={styles.metric}><span><Droplets size={14} /> Humidity</span><strong>{typeof current.relative_humidity_2m === "number" ? `${current.relative_humidity_2m}%` : "--"}</strong></div>
      <div className={styles.metric}><span><Wind size={14} className={styles.windAnimated} /> Wind</span><strong>{typeof current.wind_speed_10m === "number" ? `${Math.round(current.wind_speed_10m)} km/h ${compass(current.wind_direction_10m)}` : "--"}</strong></div>
      <div className={styles.metric}><span><Thermometer size={14} /> Precipitation</span><strong>{typeof current.precipitation === "number" ? `${current.precipitation.toFixed(1)} mm` : "--"}</strong></div>
      <div className={styles.metric}><span><Gauge size={14} /> Cloud cover</span><strong>{typeof current.cloud_cover === "number" ? `${current.cloud_cover}%` : "--"}</strong></div>
    </div>}

    <section className={`${styles.thunderstormCard} ${!thunderstormSignalAvailable ? styles.thunderstormWaiting : thunderstormDetected ? styles.thunderstormAlert : styles.thunderstormClear}`} aria-label="Live thunderstorm monitor">
      <div className={styles.thunderstormHeading}>
        <div className={styles.thunderstormTitle}><span className={styles.thunderstormIcon}><CloudLightning size={17} /></span><div><span className={styles.sectionEyebrow}>LIVE WEATHER WATCH</span><h3>Thunderstorm activity</h3></div></div>
        <span className={styles.thunderstormStatus}><i />{!thunderstormSignalAvailable ? weatherState === "error" ? "Weather feed unavailable" : "Checking weather feed" : thunderstormDetected ? "Thunderstorm detected" : "No thunderstorm detected"}</span>
      </div>
      <div className={styles.thunderstormChartHeading}><strong>Next 24 hours</strong><span>{hourlyForecast.length ? `${thunderstormHours.length} forecast hour${thunderstormHours.length === 1 ? "" : "s"} with thunderstorm conditions` : "Hourly forecast unavailable"}</span></div>
      <div className={styles.thunderstormChart} role="img" aria-label={hourlyForecast.length ? `ECG-style thunderstorm activity graph. ${thunderstormDetected ? "Thunderstorm detected now." : "No thunderstorm detected now."} ${thunderstormHours.length} forecast hours with thunderstorms in the next 24 hours.` : "ECG-style thunderstorm monitor; hourly forecast unavailable."}>
        <svg viewBox="0 0 960 120" preserveAspectRatio="none" aria-hidden="true">
          {[14, 36, 59, 82, 104].map((y) => <line key={`h-${y}`} x1="0" x2="960" y1={y} y2={y} className={styles.ecgGrid} />)}
          {[0, 240, 480, 720, 960].map((x) => <line key={`v-${x}`} x1={x} x2={x} y1="0" y2="120" className={styles.ecgGrid} />)}
          <path d={thunderstormEcg} pathLength="100" className={styles.ecgTrace} />
          <path d={thunderstormEcg} pathLength="100" className={styles.ecgTracer} />
          {hourlyForecast.map((hour, index) => isThunderstormCode(hour.weatherCode) && <circle key={hour.time} cx={((index + 0.5) / hourlyForecast.length) * 960} cy="96" r="3.5" className={styles.ecgForecastMarker}><title>{clockLabel(hour.time)}: Thunderstorm forecast</title></circle>)}
          {[0, 6, 12, 18, 23].map((index, tickIndex) => {
            const hour = hourlyForecast[index];
            const label = index === 0 ? `Now${hour ? ` · ${clockLabel(hour.time)}` : ""}` : `+${tickIndex * 6}h${hour ? ` · ${clockLabel(hour.time)}` : ""}`;
            const x = [4, 240, 480, 720, 956][tickIndex];
            return <text key={index} x={x} y="116" textAnchor={tickIndex === 0 ? "start" : tickIndex === 4 ? "end" : "middle"} className={styles.ecgTimeLabel}>{label}</text>;
          })}
        </svg>
      </div>
      <p className={styles.thunderstormFootnote}>{station && `Station check: ${station.stationName}, ${station.distanceKm.toFixed(1)} km away · observed ${formatISTDateTime(station.observedAt)} IST. Station alerts beyond 50 km are not treated as local. `}Auto-refreshes with weather data every 15 minutes.</p>
    </section>

    {hourlyForecast.length > 0 && <section className={styles.forecastSection} aria-label="Hourly weather forecast">
      <div className={styles.forecastHeading}><div><span className={styles.sectionEyebrow}>HOUR BY HOUR</span><h3>Next 24 hours</h3></div><span className={styles.forecastHint}>Temperature, rain chance & wind</span></div>
      <div className={styles.trendHeader}><strong>Temperature trend</strong><span>{Math.round(Math.min(...hourlyForecast.map((hour) => hour.temperature ?? 0)))}°  to  {Math.round(Math.max(...hourlyForecast.map((hour) => hour.temperature ?? 0)))}°C</span></div>
      <TemperatureChart hours={hourlyForecast} />
      <div className={styles.hourlyScroll} role="list" aria-label="Hourly temperature and wind readings">
        {hourlyForecast.map((hour, index) => {
          const hourCondition = describeCode(hour.weatherCode ?? undefined, hour.isDay ?? undefined);
          const HourIcon = hourCondition.Icon;
          return <article className={`${styles.hourCard} ${hourCondition.scene === "snow" ? styles.snowHour : hourCondition.scene === "rain" ? styles.rainHour : ""}`} role="listitem" key={hour.time} style={{ animationDelay: `${Math.min(index, 12) * 24}ms` }}>
            <span className={styles.hourTime}>{index === 0 ? "Next" : clockLabel(hour.time)}</span>
            <HourIcon className={styles.hourIcon} size={17} aria-label={hourCondition.title} />
            <strong className={styles.hourTemperature}>{hour.temperature === null ? "--" : `${Math.round(hour.temperature)}°`}</strong>
            {hour.feelsLike !== null && <span className={styles.hourFeels}>Feels {Math.round(hour.feelsLike)}°</span>}
            <span className={styles.rainChance}><Droplets size={11} /> {hour.precipitationProbability === null ? "--" : `${Math.round(hour.precipitationProbability)}%`}</span>
            {hourCondition.scene === "snow" && (hour.snowfallCm ?? 0) > 0 && <span className={styles.hourPrecip}>{hour.snowfallCm?.toFixed(1)} cm snow</span>}
            {hourCondition.scene !== "snow" && (hour.precipitationMm ?? 0) > 0 && <span className={styles.hourPrecip}>{hour.precipitationMm?.toFixed(1)} mm rain</span>}
            <span className={styles.hourWind}><Wind className={styles.hourWindIcon} size={12} style={{ transform: `rotate(${hour.windDirection ?? 0}deg)` }} /> {hour.windSpeed === null ? "--" : `${Math.round(hour.windSpeed)} km/h`}</span>
          </article>;
        })}
      </div>
    </section>}

    {dailyForecast.length > 0 && <section className={styles.forecastSection} aria-label="Five day weather outlook">
      <div className={styles.forecastHeading}><div><span className={styles.sectionEyebrow}>PLAN AHEAD</span><h3>5-day outlook</h3></div><span className={styles.forecastHint}>Daily high, low & conditions</span></div>
      <div className={styles.dailyGrid}>
        {dailyForecast.map((day, index) => {
          const dayCondition = describeCode(day.weatherCode, 1);
          const DayIcon = dayCondition.Icon;
          return <article className={styles.dayCard} key={day.date} style={{ animationDelay: `${index * 60}ms` }}>
            <span className={styles.dayName}>{weekdayLabel(day.date, index)}</span>
            <DayIcon className={styles.dayIcon} size={20} aria-label={dayCondition.title} />
            <span className={styles.dayCondition}>{dayCondition.title}</span>
            <strong>{day.high === null ? "--" : `${Math.round(day.high)}°`} <span>{day.low === null ? "--" : `${Math.round(day.low)}°`}</span></strong>
            <span className={styles.dayRain}><Droplets size={11} /> {day.precipitationProbability === null ? "--" : `${Math.round(day.precipitationProbability)}%`}</span>
          </article>;
        })}
      </div>
      {dailyForecast[0] && <div className={styles.daylightBar}>
        <span><Sunrise size={14} /> Sunrise <strong>{dailyForecast[0].sunrise.slice(11, 16) || "--:--"} IST</strong></span>
        <span><Sunset size={14} /> Sunset <strong>{dailyForecast[0].sunset.slice(11, 16) || "--:--"} IST</strong></span>
        <span><Sun size={14} /> Max UV <strong>{typeof dailyForecast[0].uvIndex === "number" ? dailyForecast[0].uvIndex.toFixed(1) : "--"}</strong></span>
      </div>}
    </section>}

    <section className={`${styles.stationCard} ${airport ? styles.stationReady : ""}`} aria-label="Nearest airport and recent weather station">
      <div className={styles.stationMark}><LocateFixed size={15} /></div>
      <div className={styles.stationCopy}>
        <span className={styles.stationEyebrow}>NEAREST AIRPORT</span>
        {airport ? <><strong>{airport.name} {airport.identifier && <span>({airport.identifier})</span>}</strong><small>{airport.distanceKm.toFixed(1)} km from your location</small></> : <><strong>{airportState === "loading" ? "Finding nearby airports…" : airportState === "error" ? "Airport lookup unavailable" : "No airport found nearby"}</strong><small>{airportState === "error" ? "Try refreshing in a few minutes." : "No airport was found within 210 km."}</small></>}
      </div>
      {station ? <div className={styles.stationReading}><strong>{station.temperatureC === null ? "--" : `${station.temperatureC}°C`}</strong><span>METAR station: {station.stationName} · {station.distanceKm.toFixed(1)} km</span><a className={styles.stationMetaLink} href={`https://www.openstreetmap.org/?mlat=${station.latitude}&mlon=${station.longitude}#map=10/${station.latitude}/${station.longitude}`} target="_blank" rel="noreferrer">View station</a></div> : <div className={styles.stationReading}><strong>--</strong><span>{stationState === "loading" ? "Checking recent METAR…" : "No recent METAR report"}</span></div>}
      {airport && <a className={styles.stationLink} href={`https://www.openstreetmap.org/?mlat=${airport.latitude}&mlon=${airport.longitude}#map=10/${airport.latitude}/${airport.longitude}`} target="_blank" rel="noreferrer">View airport</a>}
      {station && station.distanceKm > 50 && <p className={styles.stationNote}>Nearest recent METAR station is {station.stationName}, {station.distanceKm.toFixed(1)} km away. Local weather above uses the nearest forecast grid to your GPS point.</p>}
    </section>

    <footer className={styles.footer}>
      <span className={styles.source}>Location-specific weather estimate · Grid resolution varies by provider</span>
      <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer">Source: Open-Meteo</a>
    </footer>
    {coordinates?.source === "profile" && locationState === "fallback" && <p className={styles.notice} role="status">{weatherError || "Showing weather at the saved profile coordinates. Allow location access to use this device’s current coordinates."}</p>}
    {weatherState === "error" && <div className={styles.error} role="alert"><span>{weatherError || "Local weather is temporarily unavailable. Try again shortly."}</span><button className={styles.errorRetry} type="button" onClick={() => setRefreshVersion((version) => version + 1)}>Try again</button></div>}
    <div className={styles.actions}>
      <button className={styles.locationButton} type="button" onClick={requestDeviceLocation} disabled={locationState === "locating"}><LocateFixed size={14} /> {locationState === "locating" ? "Finding location..." : locationState === "ready" ? "Update device location" : "Use current location"}</button>
      {hasSavedLocation && coordinates?.source !== "profile" && <button className={styles.savedButton} type="button" onClick={() => { setLocationLabel(savedLocation?.trim() || ""); setCoordinates({ latitude: Number(savedLatitude), longitude: Number(savedLongitude), source: "profile" }); setLocationState("fallback"); setWeatherError(""); }}>Use saved profile location</button>}
    </div>
  </section>;
}
