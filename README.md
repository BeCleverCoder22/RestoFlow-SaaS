# RestoFlow SaaS

Application SaaS multi-tenant de gestion complète destinée aux **restaurants, bars, brasseries, fast-foods et établissements de restauration** sur les marchés internationaux (Afrique, Europe, Amérique).

Conçue pour une utilisation quotidienne rapide en plein service sur **ordinateur, tablette et smartphone**.

## Nouveautés & Architecture V2

- **Sécurité renforcée** :
  - Hachage `scrypt` des mots de passe **et** des codes PIN (aucun PIN retourné par l'API).
  - Sessions révocables (`sessions`) + refresh tokens + cookies `HttpOnly`/`SameSite` + verrouillage anti-brute-force + rate limiting + Helmet + CORS configurable + validation Zod.
  - Endpoints démo strictement désactivés en production (`RESTOFLOW_DEMO_MODE=false`).
  - Transactions SQLite atomiques (`BEGIN IMMEDIATE` via `withTransaction`) et migrations versionnées (`schema_migrations`).
  - **Journal d'audit (`audit_logs`)** consultable pour tracer connexions, prix, remboursements, stocks, devises, abonnements et livraisons.
- **Système Multidevise ISO 4217** :
  - Support natif : `XOF`, `XAF`, `EUR`, `USD`, `GBP`, `CAD`, `NGN`, `GHS`, `MAD`, `CNY`, `CHF`.
  - Précision adaptée par devise (`0` décimales pour `XOF`/`XAF`).
  - Conservation stricte de la devise historique sur chaque commande, paiement et bon d'approvisionnement lors d'un changement de devise.
  - Séparation stricte entre devise commerciale du restaurant et facturation SaaS (EUR).
- **Livraisons avec Suivi GPS Temps Réel (inspiré de Gozem)** :
  - Gestion des livreurs & rôle dédié `DELIVERY_DRIVER` à permissions restreintes.
  - Attribution manuelle ou automatique (proximité Haversine), acceptation/refus, incidents horodatés, zones et tarifs au km.
  - Interface mobile-first livreur avec partage GPS actif uniquement pendant une mission en cours.
  - Page publique sécurisée `/track/:trackingToken` (ou `?track=<token>`) avec timeline 8 étapes, carte interactive **Leaflet / OpenStreetMap**, position temps réel via **Socket.IO** et ETA calculée.
- **POS, Cuisine, Abonnements & Super Admin** :
  - Variantes, suppléments, édition de fiches recettes, paiements mixtes ventilés, remboursements/avoirs et clôture de caisse Z.
  - KDS temps réel via **Socket.IO** avec resynchronisation automatique.
  - Factures SaaS téléchargeables en **PDF** (`pdfkit`), webhooks Stripe / Mobile Money signés et idempotents, et portail **Super Admin** plateforme.

## Stack technique

- **Frontend** : React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons, Leaflet, Socket.IO Client
- **Backend** : Node.js (≥ 24), Express 5, TypeScript, Socket.IO, Zod, Helmet, Rate Limit, PDFKit
- **Base de données** : SQLite embarqué via `node:sqlite` (`DatabaseSync`, mode WAL) + outillage de migration PostgreSQL

## Prérequis & Commandes

- **Node.js 24+**

```bash
git clone https://github.com/BeCleverCoder22/RestoFlow-SaaS.git
cd restoflow-saas
npm install
cp .env.example .env
npm run dev      # Dev: API (:3001) + Vite (:5173)
npm run build    # Build frontend + backend
npm start        # Production (:3001)
npm test         # Suite complète tests unitaires, sécurité & intégration
```

Voir [POSTGRES_MIGRATION_AND_DEPLOYMENT.md](file:///C:/Users/jeanl/.gemini/antigravity/scratch/restoflow-saas/docs/POSTGRES_MIGRATION_AND_DEPLOYMENT.md) pour Docker, HTTPS, sauvegardes et PostgreSQL.

## Comptes de démonstration (développement uniquement)

Mot de passe commun : `demo1234` (ou connexion rapide depuis l'écran d'accueil en mode démo) :
- **Le Bistrot Lumière** (Paris — *Enterprise*, `EUR`) : `claire@bistrot-lumiere.fr` (`OWNER`, PIN `1111`), `thomas@bistrot-lumiere.fr` (`ADMIN`, `2222`), `sarah@bistrot-lumiere.fr` (`CASHIER`, `3333`), `lucas@bistrot-lumiere.fr` (`WAITER`, `4444`), `marc@bistrot-lumiere.fr` (`KITCHEN`, `5555`), `moussa@bistrot-lumiere.fr` (`DELIVERY_DRIVER`, `6666`).
- **Burger Flash Lyon** (Lyon — *Starter*, `EUR`) : `karim@burgerflash.fr` (`OWNER`, `1111`), `ines@burgerflash.fr` (`CASHIER`, `3333`).
- **Chez Amina Grill** (Abidjan — *Pro*, `XOF`) : `amina@chezamina.ci` (`OWNER`, `1111`), `ibrahim@chezamina.ci` (`DELIVERY_DRIVER`, `6666`).
- **Super Admin Plateforme** : `superadmin@restoflow.io` / `superadmin1234`.
