# Wazo Digital

Plateforme SaaS mobile-first pour aider les petits commerces à gérer produits, ventes et vitrine en ligne, avec un pilote prioritaire au Togo et au Bénin. Agriculture, santé, logistique, éducation et traçabilité restent des modules complémentaires, pas des promesses de lancement équivalentes. PWA hors ligne avec synchronisation Supabase.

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
3. Pour une base neuve, examinez puis appliquez les migrations de `supabase/migrations/` avec Supabase CLI. Le dépôt contient des identifiants historiques (`001`–`023`) et des versions horodatées; ne supposez pas une plage continue `001` → `029`.
4. Pour une base existante, liez le bon projet, comparez d’abord `npx supabase migration list --remote` avec les migrations locales, puis n’appliquez que les nouvelles migrations relues et approuvées. Ne rejouez pas manuellement le SQL historique et n’utilisez pas `migration repair` pour masquer un écart de schéma.
5. Activez **Realtime** sur la table `messages`.
6. Si le CAPTCHA Supabase Auth est activé, renseignez `NEXT_PUBLIC_TURNSTILE_SITE_KEY` et autorisez `app.wazo-digital.com` dans le widget Turnstile.

### Mesure du pilote commerce

Après avoir appliqué et vérifié la migration du pays boutique sur l'environnement concerné, lancez `npm run launch:stats`. Le rapport ne publie que des totaux agrégés par pays, sans nom de boutique, slug, identifiant, adresse email ou téléphone. Les boutiques de test `test-roles` sont exclues.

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
git status --short
git add -p
git diff --cached --check
git commit -m "feat: ma modification"
git push origin master
```

N’ajoutez pas tout le dépôt à l’aveugle : vérifiez que les `.env*`, exports de prospects, rapports de test et autres données personnelles ne sont pas inclus.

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
