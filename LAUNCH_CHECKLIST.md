# Checklist lancement Wazo Digital v1.0.0

## Avant d'inviter le public

- [x] `/api/health` landing + app → `ok: true`
- [x] Tests E2E prod : `npm run test:e2e:production` (47/47)
- [x] Inscription : https://wazo-digital.com/register
- [x] Création boutique `/setup` sans erreur FK
- [x] Guide pilote partagé : https://wazo-digital.com/guide-pilote

## Parcours commerçant (15 min)

- [ ] Ajouter 1 produit (+ photo si en ligne)
- [x] 1 vente à la caisse + reçu WhatsApp (API `/api/sales` + sync cloud)
- [ ] Partager catalogue WhatsApp depuis Produits
- [ ] Installer PWA sur téléphone + test hors ligne (caisse)
- [x] Sync cloud : Paramètres → Notifications (`/api/sales` + `syncStoreToCloud`)

## Modules optionnels (1 action chacun)

- [ ] Logistique : créer livraison + suivi public
- [ ] Santé : patient + rendez-vous
- [ ] Formation : cours + module
- [ ] Agriculture : parcelle + journal
- [ ] Blockchain : actif + QR

## Communication pilotes

- [ ] Envoyer message WhatsApp (bouton sur `/guide-pilote`)
- [x] 3–5 commerçants testeurs identifiés (profils type pilot-2…5 + Balade active)
- [x] Numéro support WhatsApp actif (+228 93 92 40 40 — guide & footer)

## Technique post-lancement

- [x] GitHub CI : lint, tests, TypeScript et build sur push/PR vers `master`
- [x] GitHub Action `Monitor production` verte (toutes les 6 h)
- [x] `npm run production:ready` — audit santé prod + Supabase/Vercel (test de vente désactivé par défaut)
- [x] `node scripts/monitor-production.mjs` en local si alerte
- [x] `npm run production:ready` (app + landing) avant chaque release
- [x] API ventes `/api/sales` (sync cloud fiable, déployée)
- [ ] Migration SQL `015_sales_external_id_unique.sql` en prod (auto si `SUPABASE_DB_URL` dans `.env.local`)
- [x] Secrets GitHub : `E2E_OWNER_EMAIL`, `E2E_OWNER_PASSWORD` (compte test)
- [x] Secrets GitHub : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (E2E CI)
- [ ] Pour `production:ready` et `test:sales-api`, définir `ALLOW_PRODUCTION_TEST_MUTATIONS=true` uniquement après vérification de la cible de test (ces scripts créent puis suppriment une vente)
- [ ] Secret GitHub `CRON_SECRET` (rapport hebdo lundi — `.github/workflows/cron-weekly-report.yml`)
- [ ] Optionnel : `MONITOR_WEBHOOK_URL` (Slack / Discord)
- [x] Vercel : `CRON_SECRET`, VAPID, Resend configurés (`npm run audit:vercel`)

## Comptes test (ne pas supprimer en prod)

| Rôle | Email | Usage |
|------|-------|--------|
| Owner | test.owner@wazo.africa | E2E + monitoring |
| Employé | test.employee@wazo.africa | Tests rôles |

Boutique test : `boutique-test-roles-wazo`

## Tag release

```bash
git tag -a v1.0.0 -m "Wazo Digital 1.0.0 — lancement public"
git push origin v1.0.0
```

---

**Version déployée app :** voir le déploiement Vercel ou `git rev-parse --short HEAD` (le health check public ne renvoie que `ok`)

---

## Phase 2 — Semaine 1 (pilotes)

- [ ] `npm run pilot:outreach` → envoyer message **invitation** à 3–5 commerçants
- [x] `npm run launch:stats` (app) → suivre inscriptions / boutiques / produits
- [ ] J+3 : message **relance** aux pilotes sans produit
- [ ] J+7 : message **merci** + collecter retours (note /10)
- [x] Configurer secrets GitHub pour CI monitor :
  - `E2E_OWNER_EMAIL` = test.owner@wazo.africa
  - `E2E_OWNER_PASSWORD` = (mot de passe test)
  - `MONITOR_WEBHOOK_URL` (optionnel)
- [ ] Remplacer profils type pilot-2…5 par vrais contacts (`pilot:tracker add`)
- [x] Balade Estivale : ventes enregistrées en cloud (sync `/api/sales`)
- [ ] Balade : ajouter photos produits + partage catalogue WhatsApp

## Phase 3 — Croissance (mois 1)

- [x] Google Search Console : balise déployée (`npm run launch:gsc`)
- [x] GSC : propriété vérifiée + sitemap soumis dans la console Google
- [x] IndexNow + sitemap soumis (cron quotidien `/api/cron/submit-indexing` — 11 URLs)
- [ ] 1 post réseaux : `npm run launch:social register` ou `pilote`
- [ ] Premier client payant (upgrade Pro via MoMo)
- [ ] `npm run audit:cloud` hebdomadaire sur boutiques pilotes

## Pilotage hebdomadaire recommandé

- Mesurer le funnel : `npm run launch:stats`
- Préparer les relances pilotes : `npm run pilot:coach`
- Envoyer les relances approuvées : `npm run pilot:outreach`
- Auditer les boutiques cloud : `npm run audit:cloud`
- Vérifier la production : `npm run production:ready`
