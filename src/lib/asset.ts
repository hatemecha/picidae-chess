/** Address of a file in public/, also when the app lives in a subfolder (GitHub Pages). */
export const asset = (path: string): string => import.meta.env.BASE_URL + path
