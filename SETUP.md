# HCM Routes: setup

## 1. Create the database (once)
1. In Supabase, open your **HCM** project and click **SQL Editor** in the left menu.
2. Click **New query**, then open `setup.sql`, copy all of it and paste it in.
3. Click **Run**. It should finish with "Success. No rows returned".

This creates the tables, the security rules (each business only sees its own data), the driver-link functions, the logo storage and the starting feature list.

## 2. Put the app online
The app is a folder of plain web files (`hcm-routes-web.zip`). Either:
- **GitHub Pages** (free): once GitHub is connected, Claude publishes it for you.
- **Netlify Drop** (free, no GitHub): go to app.netlify.com/drop, sign in, and drag the unzipped folder onto the page. You get an address like `https://hcm-routes.netlify.app`.

## 3. Tell Supabase where the app lives
Authentication > URL Configuration:
- **Site URL**: the app's address, e.g. `https://hcm-routes.netlify.app/index.html`
- **Redirect URLs**: add the same address followed by `**`.

This makes the confirmation and password-reset emails link back to your app.

## 4. Make yourself the Command Centre user
You own the platform, so your login is separate from any client business (including HCM).
1. Open the app, click **Register your business**, and register with your own email (business name "Platform owner").
2. Confirm your email from the message Supabase sends.
3. In the SQL Editor, run this line with your email:
   `update profiles set role = 'creator' where email = 'you@example.com';`
4. Sign in again. You'll go straight to the Command Centre.

## 5. Set up HCM as the first client
1. Register HCM with a **different email** (for example an HCM office address). One email can only be one login.
2. In the Command Centre, click **Activate** on HCM, then **Branding**:
   - App name: HCM Routes
   - Words used: **Inspector** and **Claim** (these replace "Driver" and "Stop" everywhere HCM and its inspectors look)
   - Colours: Main `#1f5fa8` (blue), Accent `#5aa0e6` (light blue), Background `#eef1f5` (light grey), or type "light grey and blue, professional" and click Generate colours
   - Logo: upload HCM's logo, or click Generate logo
3. Sign in with the HCM email to use HCM's admin.

## 6. Day to day
- Send businesses the **registration link** shown at the top of the Command Centre.
- New businesses appear under **Waiting**. Click **Activate**, then send the activation email.
- **Branding** sets each business's name, app name, colours and logo. **Features** switches features per business.
- Business owners sign in, add drivers, import the Excel template, plan, and send each driver their personal link.

## Keys
- The Project URL and publishable key are public by design and live in `js/config.js`.
- Never put the **secret** or **service_role** key, or the database password, in the app.
- Free plan note: Supabase pauses a free project after 7 days without any use. Daily use keeps it awake.
