# HCM Routes

Route planning for field inspection businesses, as a white-label web app on Supabase.

- `index.html`: sign in and business registration
- `command.html`: Command Centre for the platform owner (activate businesses, features, branding)
- `admin.html`: business admin (inspectors, claims import, route optimisation, sending, live progress, reports, settings)
- `driver.html`: the inspector's route page, opened from a personal link

Plain HTML and JavaScript, no build step. Hosted with GitHub Pages. Database schema and security rules: `supabase/migrations/`. Setup steps: `SETUP.md`.
