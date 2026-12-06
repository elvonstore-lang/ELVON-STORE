# ELVON GROUPE

Smartphone-accessories store (Tangier, Morocco). Arabic RTL, cash on delivery, WhatsApp ordering.
The whole storefront and admin panel live in a single static file, `index.html`
(Tailwind CDN + vanilla JS + Firebase Firestore/Auth loaded from CDN).

## Project files

| File | Purpose |
|---|---|
| `index.html` | The complete store (frontend, admin panel, ELVON AI). |
| `api/ai.js` | Optional Vercel serverless function that hides the Gemini key. |
| `firestore.rules` | Firestore security rules (publish them in the Firebase console). |
| `vercel.json` | Vercel config: security headers, function timeout. |
| `.env.example` | Names of the environment variables (no values). |
| `.gitignore` | Keeps secrets and junk out of Git. |

## 1. Upload to GitHub
1. github.com > **New repository** > name `elvon-store` > Private > do not add a README.
2. On the empty repo page click **uploading an existing file**.
3. Unzip the archive, open the `elvon-store` folder, select **everything inside it** (including the `api` folder and the hidden `.gitignore` / `.env.example`) and drag it into the page.
4. Click **Commit changes**. `index.html` must be at the repo root.

Or with Git:
```
cd elvon-store
git init && git add . && git commit -m "ELVON GROUPE"
git branch -M main
git remote add origin https://github.com/YOUR-USER/elvon-store.git
git push -u origin main
```

## 2. Deploy on Vercel
1. vercel.com > **Add New > Project** > import the repo.
2. Framework Preset: **Other**. Build command: empty. Output directory: empty (root).
3. Deploy. The store works immediately in local mode (products saved in the browser only).

## 3. Turn on the cloud (products visible to everyone, order tracking, admin)
You must create this yourself; no credentials are included in this repo.
1. console.firebase.google.com > create a project (free Spark plan is enough).
2. **Build > Firestore Database** > create database.
3. **Build > Authentication** > Sign-in method > enable **Email/Password**, then add your own admin user (your email + a strong password).
4. **Project settings > Your apps > Web (`</>`)** > copy the config object.
5. In `index.html`, find `ELVON_FIREBASE_CONFIG` (near line 51) and fill `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`. Set `ELVON_ADMIN_EMAIL` to your admin email. (Web config values are public by design; security comes from the rules.)
6. In `firestore.rules`, replace `ضع-بريدك-هنا@gmail.com` with the same admin email, then paste the file into **Firestore > Rules > Publish**.
7. Firebase **Authentication > Settings > Authorized domains**: add your Vercel domain (e.g. `elvon-store.vercel.app`) and your custom domain if any.
8. Commit the edited `index.html`; Vercel redeploys automatically.

## 4. Admin (ELVON Marketing)
The store has no admin panel anymore. Everything (orders, products & stock, coin codes, reviews, store settings, campaigns, AI team) lives in `marketing.html` (ELVON Marketing). Sign in there with the Firebase admin email and its password.

## 5. Smart ELVON AI — answers any question
Without a key, ELVON AI uses its local engine (order tracking, comparison, store info, accessory tips).
With a key it becomes a full smart assistant: general knowledge, tech, math, translation, writing, advice,
plus everything about your store (products, prices, delivery).

**Free option (recommended): Groq**
1. Create a free account and key at https://console.groq.com/keys (no card needed).
2. Vercel > Project > Settings > Environment Variables: add `GROQ_API_KEY`, then Redeploy.
   Optional: `GROQ_MODEL` (default `openai/gpt-oss-120b`).

**Optional: Gemini** (needs billing on some Google accounts; adds Google Search for fresh info)
- Key from https://aistudio.google.com/apikey, saved as `GEMINI_API_KEY`. Optional: `GEMINI_MODEL`, `AI_WEB_SEARCH=false`.
- If both keys are set, Groq is tried first, then Gemini.

Check that it works: open `https://YOUR-DOMAIN/api/ai` in the browser; `"ok": true` means the AI is live.
The site calls `/api/ai` on its own domain automatically (the admin AI server URL is only for a server on another domain).

Order tracking by phone number and repair booking always stay local; every other message goes to the AI with the full catalog and store info.

## Notes
- `AI_FOCUS` in `index.html` is now `false` (all features on). Set it to `true` to limit the local engine to tracking and comparison.
- Never put the Gemini key or any password in `index.html` or commit a `.env` file.
