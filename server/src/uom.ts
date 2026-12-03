export function isMeters(uomName: string) {
  return /\bm(?:t|ts|etro|etros)?\b/i.test(uomName)
}
