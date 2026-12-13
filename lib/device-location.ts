/** Wait for the browser's best fresh location fix instead of accepting its first coarse network estimate. */
export function getBestDeviceLocation(
  timeoutMs = 35_000,
  targetAccuracyMeters = 20,
  onImprovedFix?: (position: GeolocationPosition) => void,
): Promise<GeolocationPosition> {
  if (!navigator.geolocation) return Promise.reject(new Error("This browser does not provide device location."));

  return new Promise((resolve, reject) => {
    let watchId: number | null = null;
    let best: GeolocationPosition | null = null;
    let settled = false;
    const timer = window.setTimeout(() => {
      if (best) finish(best);
      else fail(new Error("No device location fix arrived. Check location services and try again."));
    }, timeoutMs);

    function cleanup() {
      window.clearTimeout(timer);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    }
    function finish(position: GeolocationPosition) {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(position);
    }
    function fail(error: GeolocationPositionError | Error) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    }

    watchId = navigator.geolocation.watchPosition((position) => {
      if (!best || position.coords.accuracy < best.coords.accuracy) {
        best = position;
        onImprovedFix?.(position);
      }
      if (position.coords.accuracy <= targetAccuracyMeters) finish(best);
    }, (error) => {
      if (error.code === error.PERMISSION_DENIED) fail(error);
      // Some browsers report POSITION_UNAVAILABLE while they keep acquiring a
      // fix. Keep watching until a better fix arrives or the overall timeout.
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs });
  });
}
