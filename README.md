# SamaBulletin

Système de gestion des bulletins scolaires pour collèges et lycées privés du Sénégal.

## Fonctionnalités

- Gestion multi-établissements
- Calcul automatique des moyennes, rangs et mentions
- Génération de bulletins PDF conformes aux programmes sénégalais
- Saisie résiliente avec sauvegarde locale
- Verrouillage des périodes et journal d'audit
- Gestion des absences et séances de cours

## Déploiement sur Fly.io

### Prérequis

- Compte Fly.io (gratuit avec carte de crédit requise pour l'inscription)
- CLI Fly.io installée
- Repository GitHub (privé ou public)

### Installation de la CLI Fly.io

```bash
# Sur Windows avec PowerShell
iwr https://fly.io/install.ps1 -useb | iex

# Ou avec Chocolatey
choco install flyctl
```

### Étapes

1. **Pousser le code sur GitHub**

   ```bash
   git add .
   git commit -m "Configuration pour Fly.io"
   git push
   ```

2. **Se connecter à Fly.io**

   ```bash
   flyctl auth login
   ```

3. **Créer l'application**

   ```bash
   flyctl launch
   ```

   - Sélectionnez ou créez une organisation
   - Nommez l'application `samabulletin`
   - Sélectionnez la région (ex: `iad` pour Virginie)
   - Fly détectera automatiquement le fichier `fly.toml`

4. **Créer le volume persistant pour SQLite**

   ```bash
   flyctl volumes create data --size 1GB
   ```

5. **Déployer**

   ```bash
   flyctl deploy
   ```

### Configuration automatique (via fly.toml)

Le fichier `fly.toml` configure :
- Build : `heroku/builder:22`
- Start : `npm start`
- Volume persistant de 1 Go pour SQLite
- Port : 3000
- Auto-stop/start pour économiser les crédits

### Variables d'environnement

Les variables sont déjà configurées dans `fly.toml` :
- `NODE_ENV` = `production`
- `PORT` = `3000`

### Premier démarrage

Au premier lancement, l'application détectera qu'il n'y a pas d'utilisateurs et affichera l'écran d'initialisation. Créez le compte super-administrateur.

### Limites du plan gratuit Fly.io

- 3 machines avec 256 MB RAM chacune
- 160 Go de transfert de données par mois
- 3 Go de stockage de volumes
- Nécessite une carte de crédit pour s'inscrire (mais pas débitée si vous restez dans les limites)
- Timeout : 1 heure par requête
- Supporte les repositories privés GitHub

### Sauvegarde de la base de données

La base de données SQLite est stockée dans le volume persistant Fly.io. Pour sauvegarder :

```bash
# Copier le fichier depuis le volume
flyctl ssh s6 -c "cp /data/samabulletin.sqlite /tmp/"
flyctl s6 cp s6:/tmp/samabulletin.sqlite ./backup.sqlite
```

## Développement local

```bash
# Installation
npm install

# Développement
npm run dev

# Build
npm run build

# Production locale
NODE_ENV=production npm start
```

## Structure du projet

- `server.ts` - Serveur Express
- `server/db.ts` - Configuration SQLite
- `server/routes.ts` - Routes API
- `server/auth.ts` - Authentification JWT
- `src/` - Application React (Vite)
