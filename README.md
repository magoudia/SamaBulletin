# SamaBulletin

Système de gestion des bulletins scolaires pour collèges et lycées privés du Sénégal.

## Fonctionnalités

- Gestion multi-établissements
- Calcul automatique des moyennes, rangs et mentions
- Génération de bulletins PDF conformes aux programmes sénégalais
- Saisie résiliente avec sauvegarde locale
- Verrouillage des périodes et journal d'audit
- Gestion des absences et séances de cours

## Déploiement sur Render.com

### Prérequis

- Compte Render.com (gratuit)
- Repository Git (GitHub, GitLab, Bitbucket)

### Étapes

1. **Pousser le code sur Git**

   ```bash
   git add .
   git commit -m "Configuration pour Render.com"
   git push
   ```

2. **Créer un service Web sur Render**

   - Allez sur [dashboard.render.com](https://dashboard.render.com)
   - Cliquez sur "New +" → "Web Service"
   - Connectez votre repository Git
   - Render détectera automatiquement le fichier `render.yaml`

3. **Configuration automatique (via render.yaml)**

   Le fichier `render.yaml` configure :
   - Build : `npm install && npm run build`
   - Start : `npm start`
   - Disque persistant de 1 Go pour SQLite
   - Port : 10000

4. **Variables d'environnement**

   Ajoutez dans les Environment Variables du service Render :
   - `NODE_ENV` = `production`
   - `PORT` = `10000`
   - `SESSION_SECRET` = (clé secrète pour JWT, optionnel - généré automatiquement si vide)

5. **Premier démarrage**

   Au premier lancement, l'application détectera qu'il n'y a pas d'utilisateurs et affichera l'écran d'initialisation. Créez le compte super-administrateur.

### Limites du plan gratuit Render

- 750 heures/mois de temps d'exécution
- 512 MB RAM
- Disque persistant : 1 Go (suffisant pour SQLite)
- Timeout : 15 secondes par requête

### Sauvegarde de la base de données

La base de données SQLite est stockée sur le disque persistant de Render. Pour sauvegarder :

1. Connectez-vous via SSH au service Render
2. Copiez le fichier `/opt/render/project/data/samabulletin.sqlite`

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
