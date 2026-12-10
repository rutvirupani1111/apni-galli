// The one public host every printed link uses: emails, .ics files, canonical and OG tags, the sitemap.
// PUBLIC_URL is set in the Vercel project; previews fall back to the production host Vercel reports.
export const baseUrl = () => process.env.PUBLIC_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3690");
