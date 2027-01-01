# Wazo Digital

Plateforme SaaS modulaire mobile-first pour digitaliser les activités en Afrique : commerce, blockchain, agriculture, santé, logistique et éducation. PWA hors ligne avec synchronisation Supabase.

## Modules

| Module | Fonctionnalités |
|--------|-----------------|
| **Commerce** | Produits, caisse, vitrine `/boutique/[slug]`, graphiques |
| **Blockchain** | Tokenisation SHA-256, grand livre, contrats coopératifs, GPS |
| **Agriculture** | Parcelles, intrants, conseils régionaux, météo, rendement |
| **Santé** | Dossiers patients, vitaux, ordonnances PDF, WhatsApp |
| **Logistique** | Tracking, statuts temps réel, signature canvas |
| **Éducation** | Cours, inscriptions, certificats PDF |

## Stack

- Next.js 16 (App Router), TypeScript, TailwindCSS, shadcn/ui
- Supabase (Auth email + Google via Landing, PostgreSQL, Storage, Realtime)
- Cloudflare Turnstile (CAPTCHA Supabase Auth, optionnel via `NEXT_PUBLIC_TURNSTILE_SITE_KEY`)
- Dexie.js (IndexedDB offline)
- Service worker personnalisé (`public/sw.js`)

## Installation

```bash
git clone <repo> wazo-digital
cd wazo-digital
npm install
cp .env.example .env.local
```

### Supabase

1. Créez un projet sur [supabase.com](https://supabase.com).
2. Configurez l’auth sur la vitrine **Landing** (email, Google) — voir `Landing/SUPABASE_SETUP.md`.
3. Appliquez les migrations de `supabase/migrations/` dans l’ordre (`001` → `029`).
4. Activez **Realtime** sur la table `messages`.
5. Si le CAPTCHA Supabase Auth est activé, renseignez `NEXT_PUBLIC_TURNSTILE_SITE_KEY` et autorisez `app.wazo-digital.com` dans le widget Turnstile.

### Lancement

```bash
npm run dev
```

Parcours : connexion sur `Landing/login` → handoff vers l’app → `/setup` (GPS + slug) → `/dashboard`.

## Navigation (5 onglets)

- **Accueil** — Dashboard widgets par module
- **Module** — Hub du module principal activé
- **Ajouter** — Action rapide (vente, actif, parcelle…)
- **Messages** — Chat Realtime
- **Profil** — Langue, mode sombre, modules, déconnexion

## API internes

| Route | Description |
|-------|-------------|
| `POST /api/payments/momo` | Mobile Money (simulation / PayDunya / CinetPay) |
| `GET/POST /api/blockchain/assets` | Actifs tokenisés |
| `GET /api/agriculture/tips` | Conseils agricoles JSON |
| `GET /api/agriculture/weather` | Météo (mock ou OpenWeatherMap) |
| `POST /api/health/prescriptions` | Ordonnances |
| `GET/POST/PATCH /api/logistics/deliveries` | Livraisons |
| `GET/POST /api/education/courses` | Cours |

## Hooks

- `useAuth()` — session Supabase + cache local hors ligne
- `useOnlineStatus()` — Connexion réseau
- `useSync()` — File de sync Dexie → Supabase
- `useModule()` — Modules activés par boutique

## Déploiement Vercel (Git + auto-deploy)

| | |
|---|---|
| **Repo GitHub** | [github.com/jacques99e/jacques99e](https://github.com/jacques99e/jacques99e) |
| **Projet Vercel** | `wazo-digital` |
| **URL prod** | https://app.wazo-digital.com |
| **Branche prod** | `master` |

Le dépôt est connecté à Vercel : chaque `git push origin master` déploie en production.

```bash
git add .
git commit -m "feat: ma modification"
git push origin master
```

Variables : voir `.env.example` (Supabase, `CRON_SECRET`, VAPID, `PAYMENT_CALLBACK_SECRET`, etc.).

Déploiement manuel de secours : `vercel deploy --prod --yes` (dossier lié via `vercel link`).

## Vérifications avant déploiement

```bash
npm run lint && npm test && npx tsc --noEmit && npm run build
npm run production:ready   # santé prod + audits Supabase / Vercel
```

Crons Vercel (`vercel.json`) : réconciliation des paiements, alertes push et soumission IndexNow,
quotidiens (plan Hobby). Le rapport hebdomadaire est déclenché chaque lundi par
`.github/workflows/cron-weekly-report.yml` (secret de dépôt `CRON_SECRET` requis).

## PWA

```bash
npm run build && npm start
```

Installez depuis le navigateur. Le bandeau d’installation apparaît si supporté.

## Licence

MIT
