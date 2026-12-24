export default function Loading() {
  return <main className="route-preloader" role="status" aria-live="polite" aria-label="Loading Foundly">
    <strong>foundly</strong>
    <span className="route-preloader-track" aria-hidden="true"><i /></span>
    <small>Loading the next page</small>
  </main>;
}
