# RestoFlow SaaS

Application SaaS multi-tenant de gestion complète destinée aux **restaurants, bars, brasseries, fast-foods et établissements de restauration**.

Conçue pour une utilisation quotidienne rapide en plein service sur **ordinateur, tablette et smartphone**.

## Fonctionnalités principales

- **Multi-Tenant natif** : chaque établissement dispose de son propre espace isolé (menus, tables, commandes, stocks, équipe, factures et statistiques). Onboarding en ligne inclus pour créer de nouveaux restaurants.
- **Abonnements mensuels SaaS** : 3 forfaits configurés avec contrôle des fonctionnalités et du nombre d'utilisateurs actifs :
  - **Starter (39 €/mois)** : jusqu'à 5 utilisateurs, 15 tables, POS, Menus, Cuisine KDS, Paiements, Statistiques du jour.
  - **Pro (89 €/mois)** : jusqu'à 15 utilisateurs, 60 tables, Réservations, À emporter & Livraison, Stocks & Alertes, Fournisseurs & Approvisionnements, Statistiques hebdo/mensuelles.
  - **Enterprise (179 €/mois)** : utilisateurs & tables illimités, Rapports de performance & export CSV, Analyse de rentabilité/marges.
- **Prise de commande tactile (POS)** : sur place (liaison table ou ajout sur table ouverte), à emporter et en livraison, notes de cuisson, envoi direct en cuisine.
- **Écran Cuisine (KDS)** : suivi temps réel par poste (`cuisine`, `froid`, `bar`, `comptoir`), chronomètre d'attente avec alertes de retard, validation plat par plat ou par commande.
- **Plan de salle & Réservations** : gestion des zones (`Salle principale`, `Terrasse`, `Bar`, `VIP`), statuts des tables et installation des réservations.
- **Paiements & Factures** : CB, espèces (avec calcul automatique du rendu monnaie), titres-restaurant, virement/mobile, paiement mixte, pourboires, remises et tickets/factures imprimables.
- **Stocks, Alertes & Fournisseurs** : déduction automatique selon les fiches recettes, alertes de stock bas / rupture, mouvements de stock, annuaire fournisseurs et réception de bons d'approvisionnement.
- **Équipe & Profils RBAC (5 rôles)** : `OWNER` (Propriétaire), `ADMIN` (Administrateur), `CASHIER` (Caissier), `WAITER` (Serveur) et `KITCHEN` (Responsable de cuisine), avec changement rapide d'employé par code PIN à 4 chiffres.
- **Statistiques & Rapports** : suivi du CA TTC/HT, coût matière (COGS), bénéfice brut, panier moyen, graphiques quotidiens/hebdomadaires/mensuels et rapports exportables en CSV.

## Stack technique

- **Frontend** : React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons
- **Backend** : Node.js (≥ 24), Express 5, TypeScript (`tsx`)
- **Base de données** : SQLite embarqué via `node:sqlite` (`DatabaseSync`, mode WAL)

## Prérequis & Installation

- **Node.js 24+** (requis pour le module natif `node:sqlite`)

```bash
git clone https://github.com/BeCleverCoder22/RestoFlow-SaaS.git
cd restoflow-saas
npm install
cp .env.example .env
```

## Commandes

- **Développement** (API sur `http://localhost:3001` + Vite HMR sur `http://localhost:5173`) :
  ```bash
  npm run dev
  ```
- **Build de production** :
  ```bash
  npm run build
  ```
- **Démarrer en production** (sert l'API et le frontend compilé sur `http://localhost:3001`) :
  ```bash
  npm start
  ```
- **Exécuter les tests d'intégration API** :
  ```bash
  npm test
  ```

## Données de démonstration

Au premier démarrage, la base SQLite est automatiquement initialisée avec deux établissements isolés (mot de passe commun `demo1234`, ou connexion directe en 1 clic / PIN depuis l'écran d'accueil) :

1. **Le Bistrot Lumière** (Paris — Forfait *Enterprise*) :
   - Propriétaire (`1111`), Administrateur (`2222`), Caissier (`3333`), Serveur (`4444`), Responsable de cuisine (`5555`).
2. **Burger Flash Lyon** (Lyon — Forfait *Starter*) :
   - Propriétaire (`1111`), Caissier (`3333`), Cuisine (`5555`).

## Structure du projet

```text
├── server/
│   ├── index.ts              # Point d'entrée Express + static dist
│   ├── db.ts                 # Schéma SQLite (node:sqlite)
│   ├── seed.ts               # Données de démonstration multi-tenant
│   ├── auth.ts               # Hash scrypt, jetons HMAC, middlewares RBAC & SaaS
│   ├── plans.ts              # Définition des forfaits & permissions par rôle
│   ├── test-api.ts           # Suite de tests d'intégration API
│   └── routes/               # Routes auth, opérations, stocks/fournisseurs, gestion/stats
├── src/
│   ├── App.tsx               # Shell applicatif responsive + Switch PIN
│   ├── api.ts                # Client HTTP typé
│   ├── types.ts              # Types partagés frontend
│   └── components/           # Vues métier (POS, KDS, Tables, Menu, Stocks, Stats, etc.)
└── .github/workflows/ci.yml  # Pipeline CI (typecheck, build, tests)
```

## Licence

MIT — voir [LICENSE](LICENSE).
