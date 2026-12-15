"use client";

import { FormEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle, MapPin, Minus, Plus, Search } from "lucide-react";

type Point = { latitude: number; longitude: number };
type Props = Point & { onSelect: (latitude: number, longitude: number) => void };
type SearchResult = Point & { displayName: string; city: string; region: string; postalCode: string; country: string };

const TILE_SIZE = 256;
const clampLatitude = (latitude: number) => Math.max(-85.05112878, Math.min(85.05112878, latitude));

function toWorld(point: Point, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const latitude = clampLatitude(point.latitude) * Math.PI / 180;
  return {
    x: ((point.longitude + 180) / 360) * scale,
    y: (1 - Math.log(Math.tan(latitude) + 1 / Math.cos(latitude)) / Math.PI) / 2 * scale,
  };
}

function fromWorld(x: number, y: number, zoom: number): Point {
  const scale = TILE_SIZE * 2 ** zoom;
  const wrappedX = ((x % scale) + scale) % scale;
  const longitude = wrappedX / scale * 360 - 180;
  const n = Math.PI - 2 * Math.PI * y / scale;
  return { latitude: Math.atan(Math.sinh(n)) * 180 / Math.PI, longitude };
}

/** A lightweight, keyboard accessible OSM tile map. Drag the map to place the center pin. */
export function LocationMapPicker({ latitude, longitude, onSelect }: Props) {
  const mapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; startWorld: { x: number; y: number }; moved: boolean } | null>(null);
  const [center, setCenter] = useState<Point>({ latitude, longitude });
  const [zoom, setZoom] = useState(17);
  const [size, setSize] = useState({ width: 800, height: 280 });
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  useEffect(() => setCenter({ latitude, longitude }), [latitude, longitude]);
  useEffect(() => {
    const element = mapRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const tiles = useMemo(() => {
    const world = toWorld(center, zoom);
    const left = world.x - size.width / 2;
    const top = world.y - size.height / 2;
    const firstX = Math.floor(left / TILE_SIZE);
    const lastX = Math.floor((left + size.width) / TILE_SIZE);
    const firstY = Math.floor(top / TILE_SIZE);
    const lastY = Math.floor((top + size.height) / TILE_SIZE);
    const count = 2 ** zoom;
    const output: { key: string; src: string; left: number; top: number }[] = [];
    for (let y = firstY; y <= lastY; y++) {
      if (y < 0 || y >= count) continue;
      for (let x = firstX; x <= lastX; x++) {
        const wrappedX = ((x % count) + count) % count;
        output.push({ key: `${zoom}/${wrappedX}/${y}`, src: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`, left: x * TILE_SIZE - left, top: y * TILE_SIZE - top });
      }
    }
    return output;
  }, [center, size, zoom]);

  function moveTo(point: Point) {
    const next = { latitude: clampLatitude(point.latitude), longitude: point.longitude };
    setCenter(next);
    onSelect(next.latitude, next.longitude);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, startWorld: toWorld(center, zoom), moved: false };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) setCenter(fromWorld(drag.startWorld.x - dx, drag.startWorld.y - dy, zoom));
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const point = drag.moved
      ? fromWorld(drag.startWorld.x - dx, drag.startWorld.y - dy, zoom)
      : fromWorld(drag.startWorld.x + (event.clientX - event.currentTarget.getBoundingClientRect().left - size.width / 2), drag.startWorld.y + (event.clientY - event.currentTarget.getBoundingClientRect().top - size.height / 2), zoom);
    dragRef.current = null;
    moveTo(point);
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const offset = 32;
    const world = toWorld(center, zoom);
    const delta = event.key === "ArrowLeft" ? { x: -offset, y: 0 }
      : event.key === "ArrowRight" ? { x: offset, y: 0 }
      : event.key === "ArrowUp" ? { x: 0, y: -offset }
      : event.key === "ArrowDown" ? { x: 0, y: offset } : null;
    if (!delta) return;
    event.preventDefault();
    moveTo(fromWorld(world.x + delta.x, world.y + delta.y, zoom));
  }
  async function searchLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (value.length < 3) { setSearchError("Enter a place, full address, or postal code."); return; }
    setSearching(true);
    setSearchError("");
    try {
      let response = await fetch(`/api/geocode/reverse?q=${encodeURIComponent(value)}`, { cache: "no-store" });
      if (response.status === 429) {
        await new Promise((resolve) => window.setTimeout(resolve, 1100));
        response = await fetch(`/api/geocode/reverse?q=${encodeURIComponent(value)}`, { cache: "no-store" });
      }
      const data = await response.json() as { results?: SearchResult[]; error?: string };
      if (!response.ok) throw new Error(data.error || "Place search failed.");
      setSearchResults(data.results || []);
      if (!(data.results?.length)) setSearchError("No map results. Try a fuller address or a nearby landmark.");
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Place search is unavailable.");
    } finally { setSearching(false); }
  }
  function chooseSearchResult(result: SearchResult) {
    setSearchResults([]);
    setCenter({ latitude: result.latitude, longitude: result.longitude });
    setZoom(18);
    onSelect(result.latitude, result.longitude);
  }

  return <div className="location-map-picker">
    <form className="location-map-search" onSubmit={searchLocation}>
      <label htmlFor="location-map-search-input"><Search size={15} /><input id="location-map-search-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search address, landmark, or PIN code" maxLength={120} /></label>
      <button type="submit" className="button button-light" disabled={searching || query.trim().length < 3}>{searching ? <><LoaderCircle size={14} className="spin" /> Searching</> : "Search map"}</button>
    </form>
    {searchError && <p className="location-map-search-feedback" role="status">{searchError}</p>}
    {searchResults.length > 0 && <div className="location-map-search-results" role="list" aria-label="Map search results">{searchResults.map((result, index) => <button key={`${result.latitude}:${result.longitude}:${index}`} type="button" role="listitem" onClick={() => chooseSearchResult(result)}><MapPin size={15} /><span><strong>{[result.city, result.region, result.postalCode, result.country].filter(Boolean).join(", ") || result.displayName.split(",").slice(0, 3).join(", ")}</strong><small>{result.displayName}</small></span></button>)}</div>}
    <div ref={mapRef} className="location-map-canvas" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { dragRef.current = null; }} onKeyDown={onKeyDown} tabIndex={0} role="application" aria-label="Map. Drag to move the pin, press arrow keys to adjust it, and release or press an arrow key to look up the location.">
      {tiles.map((tile) => <img key={tile.key} src={tile.src} alt="" draggable={false} className="location-map-tile" style={{ left: tile.left, top: tile.top }} />)}
      <div className="location-map-crosshair" aria-hidden="true"><span /></div>
      <div className="location-map-zoom" aria-label="Map zoom controls"><button type="button" aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(19, value + 1))}><Plus size={17} /></button><button type="button" aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(3, value - 1))}><Minus size={17} /></button></div>
      <div className="location-map-instructions">Drag map to move the pin · release to look up address</div>
    </div>
    <div className="location-map-attribution">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · {center.latitude.toFixed(6)}, {center.longitude.toFixed(6)}</div>
  </div>;
}
