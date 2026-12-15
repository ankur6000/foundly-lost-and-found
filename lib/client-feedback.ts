export function notifySuccess(message: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("foundly:success", { detail: { message } }));
}
