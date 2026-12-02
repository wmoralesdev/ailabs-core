/**
 * Feature flag for `/recap`. Off unless `VITE_RECAP_ENABLED` is "true" at
 * build time: while it is off both recap routes answer 404 and the server
 * functions return nothing. Vite inlines the value, so the client and the
 * server agree without a request.
 */
export function isRecapEnabled(): boolean {
  return import.meta.env.VITE_RECAP_ENABLED === "true"
}
