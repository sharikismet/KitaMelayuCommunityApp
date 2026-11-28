/** Resolve a file in /public against Vite's base URL (works on web, PWA and Capacitor). */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`

export const cn = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ')
