/* The site is a static export (plain files in out/) served by Firebase Hosting: there is no Next.js server.
   The older VITE_ names still work, so an existing .env and the GitHub secrets do not have to be renamed. */
const pick = (name) => process.env["NEXT_PUBLIC_" + name] || process.env["VITE_" + name] || "";

export default {
  output: "export",
  images: { unoptimized: true },
  env: {
    NEXT_PUBLIC_SUPABASE_URL: pick("SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: pick("SUPABASE_ANON_KEY"),
  },
};
