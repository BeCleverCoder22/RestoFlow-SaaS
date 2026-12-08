# Déploiement, Sauvegardes & Évaluation PostgreSQL — RestoFlow SaaS

## 1. Évaluation SQLite vs PostgreSQL

- **SQLite (`node:sqlite`, mode WAL + `BEGIN IMMEDIATE`)** :
  - *Avantages* : latence ultra-faible en mono-instance, zéro service externe, sauvegardes simples, parfait jusqu'à plusieurs dizaines de restaurants simultanés sur un VPS dédié.
  - *Limites* : verrou d'écriture unique au niveau du fichier ; inadapté au déploiement horizontal (plusieurs conteneurs/réplicas derrière un load-balancer).
- **Stratégie retenue** :
  - Conservation intégrale de SQLite comme moteur opérationnel sécurisé et migré (`schema_migrations`).
  - Script d'export SQL PostgreSQL ([export-postgres-sql.ts](file:///C:/Users/jeanl/.gemini/antigravity/scratch/restoflow-saas/server/scripts/export-postgres-sql.ts)) et service PostgreSQL prêt dans [docker-compose.yml](file:///C:/Users/jeanl/.gemini/antigravity/scratch/restoflow-saas/docker-compose.yml) (`--profile postgres`) pour transférer toutes les données existantes sans perte lors du passage multi-instances.

## 2. Déploiement Docker & HTTPS

1. Configurer `.env` avec un `RESTOFLOW_SECRET` aléatoire d'au moins 32 caractères (`openssl rand -hex 32`) et `CORS_ORIGINS=https://votre-domaine.com`.
2. Lancer le conteneur :
   ```bash
   docker compose up -d --build
   ```
3. Placer un reverse-proxy HTTPS (Caddy ou Nginx + Let's Encrypt) devant le port `3001` avec support WebSocket (`/socket.io/`).

## 3. Sauvegardes & Restauration

- **Sauvegarde à chaud SQLite** :
  ```bash
  node server/scripts/backup-sqlite.mjs ./backups
  ```
- **Restauration** : stopper le conteneur, remplacer `/app/data/restoflow.sqlite` par la sauvegarde validée, puis redémarrer `docker compose up -d`.
- **Procédure de retour arrière (Rollback)** : tagger chaque image Docker (`restoflow:vX.Y.Z`), sauvegarder la base avant déploiement, et en cas de régression restaurer le snapshot SQLite et redémarrer le tag précédent.
