# Setting up this POS for a new restaurant

This is a clean copy of the POS. It has no passwords, keys, menu, tables, staff or
bills from any other restaurant. Each restaurant needs its **own** Supabase project
and its **own** website address.

## 1. Install
1. Install Node.js 20 or newer.
2. Unzip this folder, open a terminal in it and run:
   ```
   npm install
   ```

## 2. Create the database (Supabase)
1. Make a **new** project at https://supabase.com (pick a region near the restaurant, e.g. Mumbai).
2. Open **SQL Editor → New query**, paste all of `supabase/full-setup.sql`, then click **Run**.

## 3. Fill in the settings
1. Copy `.env.example` and name the copy `.env.local`.
2. Fill in the empty values:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`:
     from Supabase → Project Settings → API.
   - `CUSTOMER_SESSION_SECRET`: a new random string. Make one with
     `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - Wi-Fi, Google review link and Instagram: for the new restaurant (or leave empty).
   - `SEED_...`: the restaurant name, owner email, admin email and admin password.
3. Never share `.env.local` and never put it in a zip.

## 4. Create the restaurant and admin login
```
npm run create-admin
```

## 5. Run it
```
npm run dev
```
Open http://localhost:3000 and log in with the admin email and password from step 3.
Then, in the app, add the menu, tables, staff, GST and receipt details.

## 6. Put in the new restaurant's logo and photos
Replace these with the new restaurant's own pictures, keeping the same names and sizes:
- `public/brand/hero.webp`: the logo/photo at the top of the guest pages (941 × 472)
- `public/brand/leaf-tl.png`, `leaf-tr.png`, `leaf-bl.png`, `leaf-br.png`: corner decorations
- `public/favicon.ico`, `favicon-48x48.png`, `favicon-96x96.png`, `favicon-144x144.png`,
  `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`: browser and phone icons
- The page titles of the guest pages say "Restaurant". To show the new name in Google and
  browser tabs, change `title` in `src/app/menu`, `special`, `welcome`, `terms`, `privacy` (`page.jsx`).

## 7. Put it online
See `DEPLOYMENT.md` (Vercel). Add the same values from `.env.local` in Vercel's
Environment Variables. Set `NEXT_PUBLIC_APP_URL` to the new site address so the table QR codes open it.

## 8. Kitchen printer (optional)
See `print-agent/README.md` and `docs/KOT-PRINTER-SETUP.md`. Copy
`print-agent/config.example.json` to `config.json`, then put in the new site address and the print key from POS Settings.
