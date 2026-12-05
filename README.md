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
- Repository GitHub (privé ou public)
- Application Render installée sur GitHub

### Étapes

1. **Installer l'application Render sur GitHub**

   - Allez sur [github.com/settings/installations](https://github.com/settings/installations)
   - Cliquez sur "Render"
   - Sélectionnez "All repositories" ou "Only select repositories"
   - Sélectionnez `magoudia/SamaBulletin`
   - Cliquez "Install"

2. **Pousser le code sur GitHub**

   ```bash
   git add .
   git commit -m "Configuration pour Render.com"
   git push
   ```

3. **Créer un service Web sur Render**

   - Allez sur [dashboard.render.com](https://dashboard.render.com)
   - Cliquez sur "New +" → "Web Service"
   - Cliquez sur "GitHub" pour connecter votre compte
   - Sélectionnez le repository `magoudia/SamaBulletin`
   - Render détectera automatiquement le fichier `render.yaml`

4. **Configuration automatique (via render.yaml)**

   Le fichier `render.yaml` configure :
   - Build : `npm install && npm run build`
   - Start : `npm start`
   - Disque persistant de 1 Go pour SQLite
   - Port : 10000

5. **Variables d'environnement**

   Ajoutez dans les Environment Variables du service Render :
   - `NODE_ENV` = `production`
   - `PORT` = `10000`
   - `SESSION_SECRET` = (clé secrète pour JWT, optionnel - généré automatiquement si vide)

6. **Premier démarrage**

   Au premier lancement, l'application détectera qu'il n'y a pas d'utilisateurs et affichera l'écran d'initialisation. Créez le compte super-administrateur.

### Résolution des problèmes de connexion GitHub

Si Render ne voit pas vos repositories :

1. Vérifiez que l'application Render est installée sur GitHub
2. Allez sur [dashboard.render.com](https://dashboard.render.com)
3. Cliquez sur votre avatar → "Account Settings" → "Access Control"
4. Déconnectez et reconnectez votre compte GitHub
5. Revenez créer le Web Service

### Limites du plan gratuit Render

- 750 heures/mois de temps d'exécution
- 512 MB RAM
- Disque persistant : 1 Go (suffisant pour SQLite)
- Timeout : 15 secondes par requête
- Supporte les repositories privés GitHub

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
