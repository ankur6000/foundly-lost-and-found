export type CourierBookingRequest = {
  dispatchId: string;
  foundlyReference: string;
  courierId: string;
  courierCompany: string;
  serviceEmail: string;
  itemTitle: string;
  pickup: { name: string; phone: string | null; address: string; latitude: number | null; longitude: number | null };
  delivery: { name: string; phone: string | null; address: string; latitude: number | null; longitude: number | null };
};

export type CourierBookingResult =
  | { booked: true; awb: string; trackingUrl: string | null }
  | { booked: false; reason: string };

/**
 * Optional adapter contract for a carrier aggregator or a small in-house gateway.
 * The configured endpoint must return { awb: string, trackingUrl?: string } only
 * after the carrier confirms a shipment booking.
 */
export async function bookCourierShipment(input: CourierBookingRequest): Promise<CourierBookingResult> {
  const endpoint = process.env.COURIER_API_URL?.trim();
  const token = process.env.COURIER_API_TOKEN?.trim();
  if (!endpoint || !token) return { booked: false, reason: "Carrier booking is not configured; the dispatch remains queued." };

  let url: URL;
  try {
    url = new URL(endpoint);
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) return { booked: false, reason: "Carrier endpoint must use HTTPS." };
  } catch {
    return { booked: false, reason: "Carrier endpoint URL is invalid." };
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify(input),
    });
    if (!response.ok) return { booked: false, reason: "Carrier booking returned HTTP " + response.status + "." };
    const result = await response.json().catch(() => null) as { awb?: unknown; trackingUrl?: unknown } | null;
    const awb = typeof result?.awb === "string" ? result.awb.trim().slice(0, 120) : "";
    if (!awb) return { booked: false, reason: "Carrier did not return a confirmed AWB; the dispatch remains queued." };

    let trackingUrl: string | null = null;
    if (typeof result?.trackingUrl === "string") {
      try {
        const candidate = new URL(result.trackingUrl);
        if (candidate.protocol === "https:") trackingUrl = candidate.toString().slice(0, 1000);
      } catch { /* A tracking link is optional; the AWB remains usable. */ }
    }
    return { booked: true, awb, trackingUrl };
  } catch (error) {
    return { booked: false, reason: error instanceof Error ? error.message.slice(0, 160) : "Carrier service could not be reached." };
  }
}
