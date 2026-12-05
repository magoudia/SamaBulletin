import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Utiliser le disque persistant de Render, Railway ou Fly.io si disponible, sinon le dossier local
const DATA_DIR = process.env.RENDER
  ? '/opt/render/project/data'
  : process.env.RAILWAY_VOLUME_ID
    ? '/app/data'
    : process.env.FLY_VM_ID
      ? '/data'
      : path.resolve(process.cwd(), 'data');
const PDF_DIR = path.resolve(DATA_DIR, 'bulletins');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(PDF_DIR)) {
  fs.mkdirSync(PDF_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'samabulletin.sqlite');
export const BULLETINS_DIR = PDF_DIR;

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS etablissement (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nom TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      statut TEXT NOT NULL DEFAULT 'ACTIF' CHECK (statut IN ('ACTIF', 'SUSPENDU')),
      logo TEXT DEFAULT '',
      logo_secondaire TEXT DEFAULT '',
      cachet TEXT DEFAULT '',
      signature_chef TEXT DEFAULT '',
      nom_chef TEXT DEFAULT 'Le Chef d''Établissement',
      titre_chef TEXT DEFAULT 'Le Proviseur',
      devise TEXT DEFAULT 'Discipline · Travail · Excellence',
      tutelle TEXT DEFAULT 'Ministère de l''Éducation Nationale',
      adresse TEXT DEFAULT '',
      telephone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      poids_devoirs REAL NOT NULL DEFAULT 1,
      poids_composition REAL NOT NULL DEFAULT 1,
      regle_absence TEXT NOT NULL DEFAULT 'ABSENT_ZERO' CHECK (regle_absence IN ('ABSENT_ZERO', 'ABSENT_EXCLU')),
      calcul_moyenne_annuelle INTEGER NOT NULL DEFAULT 1,
      seuils_mentions_json TEXT NOT NULL DEFAULT '[{"min":16,"label":"Félicitations"},{"min":14,"label":"Encouragements"},{"min":12,"label":"Tableau d''honneur"},{"min":10,"label":"Passable"},{"min":8,"label":"Avertissement"},{"min":0,"label":"Blâme"}]',
      modele_bulletin_defaut TEXT NOT NULL DEFAULT 'LYCEE' CHECK (modele_bulletin_defaut IN ('COLLEGE', 'LYCEE')),
      style_bulletin TEXT NOT NULL DEFAULT 'MODERNE' CHECK (style_bulletin IN ('CLASSIQUE', 'MODERNE', 'COMPACT', 'PRESTIGE')),
      couleur_bulletin TEXT NOT NULL DEFAULT '#0F766E',
      options_bulletin_json TEXT NOT NULL DEFAULT '{"afficher_min_max":true,"afficher_enseignant":true,"afficher_moyenne_annuelle":true,"afficher_cachet":true,"afficher_rang_matiere":true,"afficher_devoirs_compo":true,"afficher_moy_coeff":true,"afficher_absences":true,"afficher_filigrane_logo":false}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS utilisateur (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER REFERENCES etablissement(id) ON DELETE CASCADE,
      nom TEXT NOT NULL,
      email TEXT,
      telephone TEXT,
      mot_de_passe_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN', 'ADMIN_ETABLISSEMENT', 'ENSEIGNANT')),
      actif INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_utilisateur_email ON utilisateur(email) WHERE email IS NOT NULL AND email != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_utilisateur_tel ON utilisateur(telephone) WHERE telephone IS NOT NULL AND telephone != '';

    CREATE TABLE IF NOT EXISTS annee_scolaire (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      libelle TEXT NOT NULL,
      date_debut TEXT NOT NULL,
      date_fin TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS periode (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      annee_id INTEGER NOT NULL REFERENCES annee_scolaire(id) ON DELETE CASCADE,
      nom TEXT NOT NULL,
      type_decoupage TEXT NOT NULL DEFAULT 'SEMESTRE' CHECK (type_decoupage IN ('SEMESTRE', 'TRIMESTRE')),
      ordre INTEGER NOT NULL,
      date_debut TEXT NOT NULL,
      date_fin TEXT NOT NULL,
      validee INTEGER NOT NULL DEFAULT 0,
      verrouillee INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS niveau (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      nom TEXT NOT NULL,
      cycle TEXT NOT NULL CHECK (cycle IN ('COLLEGE', 'LYCEE')),
      ordre INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS serie (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      nom TEXT NOT NULL,
      code TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classe (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      annee_id INTEGER NOT NULL REFERENCES annee_scolaire(id) ON DELETE CASCADE,
      niveau_id INTEGER NOT NULL REFERENCES niveau(id) ON DELETE CASCADE,
      serie_id INTEGER REFERENCES serie(id) ON DELETE SET NULL,
      nom TEXT NOT NULL,
      prof_principal_id INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS matiere (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      nom TEXT NOT NULL,
      code TEXT NOT NULL,
      categorie TEXT NOT NULL DEFAULT 'Générale'
    );

    CREATE TABLE IF NOT EXISTS programme_matiere (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      niveau_id INTEGER NOT NULL REFERENCES niveau(id) ON DELETE CASCADE,
      serie_id INTEGER REFERENCES serie(id) ON DELETE CASCADE,
      matiere_id INTEGER NOT NULL REFERENCES matiere(id) ON DELETE CASCADE,
      coefficient REAL NOT NULL DEFAULT 1,
      note_max REAL NOT NULL DEFAULT 20
    );

    CREATE TABLE IF NOT EXISTS affectation (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      enseignant_id INTEGER NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
      classe_id INTEGER NOT NULL REFERENCES classe(id) ON DELETE CASCADE,
      matiere_id INTEGER NOT NULL REFERENCES matiere(id) ON DELETE CASCADE,
      UNIQUE (classe_id, matiere_id)
    );

    CREATE TABLE IF NOT EXISTS eleve (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      matricule TEXT NOT NULL,
      nom TEXT NOT NULL,
      prenom TEXT NOT NULL,
      date_naissance TEXT NOT NULL,
      sexe TEXT NOT NULL CHECK (sexe IN ('M', 'F')),
      archive INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (etablissement_id, matricule)
    );

    CREATE TABLE IF NOT EXISTS inscription (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      eleve_id INTEGER NOT NULL REFERENCES eleve(id) ON DELETE CASCADE,
      classe_id INTEGER NOT NULL REFERENCES classe(id) ON DELETE CASCADE,
      annee_id INTEGER NOT NULL REFERENCES annee_scolaire(id) ON DELETE CASCADE,
      statut TEXT NOT NULL DEFAULT 'NOUVEAU' CHECK (statut IN ('NOUVEAU', 'REDOUBLANT', 'TRANSFERE', 'ARRIVE_EN_COURS')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (eleve_id, annee_id)
    );

    CREATE TABLE IF NOT EXISTS evaluation (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      classe_id INTEGER NOT NULL REFERENCES classe(id) ON DELETE CASCADE,
      matiere_id INTEGER NOT NULL REFERENCES matiere(id) ON DELETE CASCADE,
      periode_id INTEGER NOT NULL REFERENCES periode(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('DEVOIR', 'COMPOSITION')),
      titre TEXT NOT NULL,
      date TEXT NOT NULL,
      note_max REAL NOT NULL DEFAULT 20,
      created_by INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS note (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      evaluation_id INTEGER NOT NULL REFERENCES evaluation(id) ON DELETE CASCADE,
      inscription_id INTEGER NOT NULL REFERENCES inscription(id) ON DELETE CASCADE,
      valeur REAL,
      statut_note TEXT NOT NULL DEFAULT 'SAISIE' CHECK (statut_note IN ('SAISIE', 'ABSENT', 'NON_NOTE', 'DISPENSE')),
      updated_by INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (evaluation_id, inscription_id)
    );

    CREATE TABLE IF NOT EXISTS resultat_matiere (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      inscription_id INTEGER NOT NULL REFERENCES inscription(id) ON DELETE CASCADE,
      matiere_id INTEGER NOT NULL REFERENCES matiere(id) ON DELETE CASCADE,
      periode_id INTEGER NOT NULL REFERENCES periode(id) ON DELETE CASCADE,
      moyenne_devoirs REAL,
      note_composition REAL,
      moyenne REAL,
      coefficient REAL NOT NULL DEFAULT 1,
      rang INTEGER,
      appreciation TEXT DEFAULT '',
      enseignant_nom TEXT DEFAULT '',
      UNIQUE (inscription_id, matiere_id, periode_id)
    );

    CREATE TABLE IF NOT EXISTS resultat_periode (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      inscription_id INTEGER NOT NULL REFERENCES inscription(id) ON DELETE CASCADE,
      periode_id INTEGER NOT NULL REFERENCES periode(id) ON DELETE CASCADE,
      moyenne_generale REAL,
      total_points REAL NOT NULL DEFAULT 0,
      total_coefficients REAL NOT NULL DEFAULT 0,
      rang INTEGER,
      effectif INTEGER NOT NULL DEFAULT 0,
      mention TEXT DEFAULT '',
      appreciation_conseil TEXT DEFAULT '',
      decision_conseil TEXT DEFAULT '',
      UNIQUE (inscription_id, periode_id)
    );

    CREATE TABLE IF NOT EXISTS absence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      inscription_id INTEGER NOT NULL REFERENCES inscription(id) ON DELETE CASCADE,
      periode_id INTEGER NOT NULL REFERENCES periode(id) ON DELETE CASCADE,
      heures_justifiees REAL NOT NULL DEFAULT 0,
      heures_non_justifiees REAL NOT NULL DEFAULT 0,
      retards INTEGER NOT NULL DEFAULT 0,
      UNIQUE (inscription_id, periode_id)
    );

    CREATE TABLE IF NOT EXISTS journal_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER REFERENCES etablissement(id) ON DELETE CASCADE,
      utilisateur_id INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
      utilisateur_nom TEXT NOT NULL,
      action TEXT NOT NULL,
      table_cible TEXT NOT NULL,
      cible_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      valeur_avant TEXT DEFAULT '',
      valeur_apres TEXT DEFAULT '',
      motif TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS batch_job (
      id TEXT PRIMARY KEY,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      classe_id INTEGER NOT NULL REFERENCES classe(id) ON DELETE CASCADE,
      periode_id INTEGER NOT NULL REFERENCES periode(id) ON DELETE CASCADE,
      utilisateur_id INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
      statut TEXT NOT NULL DEFAULT 'EN_ATTENTE' CHECK (statut IN ('EN_ATTENTE', 'EN_COURS', 'TERMINE', 'ERREUR')),
      total INTEGER NOT NULL DEFAULT 0,
      traite INTEGER NOT NULL DEFAULT 0,
      fichier_path TEXT DEFAULT '',
      erreur TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS seance_cours (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      classe_id INTEGER NOT NULL REFERENCES classe(id) ON DELETE CASCADE,
      matiere_id INTEGER NOT NULL REFERENCES matiere(id) ON DELETE CASCADE,
      periode_id INTEGER NOT NULL REFERENCES periode(id) ON DELETE CASCADE,
      enseignant_id INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
      date_cours TEXT NOT NULL,
      heure_debut TEXT DEFAULT '',
      duree_heures REAL NOT NULL DEFAULT 2,
      theme TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS absence_cours (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      etablissement_id INTEGER NOT NULL REFERENCES etablissement(id) ON DELETE CASCADE,
      seance_id INTEGER NOT NULL REFERENCES seance_cours(id) ON DELETE CASCADE,
      inscription_id INTEGER NOT NULL REFERENCES inscription(id) ON DELETE CASCADE,
      statut TEXT NOT NULL DEFAULT 'PRESENT' CHECK (statut IN ('PRESENT', 'ABSENT_NJ', 'ABSENT_J', 'RETARD')),
      duree_heures REAL NOT NULL DEFAULT 0,
      commentaire TEXT DEFAULT '',
      UNIQUE (seance_id, inscription_id)
    );

    CREATE INDEX IF NOT EXISTS idx_eleve_etab ON eleve(etablissement_id);
    CREATE INDEX IF NOT EXISTS idx_inscription_classe ON inscription(classe_id, annee_id);
    CREATE INDEX IF NOT EXISTS idx_eval_classe_periode ON evaluation(classe_id, periode_id);
    CREATE INDEX IF NOT EXISTS idx_note_eval ON note(evaluation_id);
    CREATE INDEX IF NOT EXISTS idx_audit_etab_date ON journal_audit(etablissement_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_seance_classe_mat_per ON seance_cours(classe_id, matiere_id, periode_id);
    CREATE INDEX IF NOT EXISTS idx_absence_cours_insc ON absence_cours(inscription_id);
  `);

  // Safe migrations for existing SQLite databases
  const etabCols = db.prepare("PRAGMA table_info('etablissement')").all() as Array<{ name: string }>;
  const colNames = new Set(etabCols.map((c) => c.name));
  if (!colNames.has('logo_secondaire')) {
    db.exec("ALTER TABLE etablissement ADD COLUMN logo_secondaire TEXT DEFAULT ''");
  }
  if (!colNames.has('devise')) {
    db.exec("ALTER TABLE etablissement ADD COLUMN devise TEXT DEFAULT 'Discipline · Travail · Excellence'");
  }
  if (!colNames.has('tutelle')) {
    db.exec("ALTER TABLE etablissement ADD COLUMN tutelle TEXT DEFAULT 'Ministère de l''Éducation Nationale'");
  }
  if (!colNames.has('style_bulletin')) {
    db.exec("ALTER TABLE etablissement ADD COLUMN style_bulletin TEXT NOT NULL DEFAULT 'MODERNE'");
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

export function logAudit(params: {
  etablissementId: number | null;
  utilisateurId: number | null;
  utilisateurNom: string;
  action: string;
  tableCible: string;
  cibleId?: string | number;
  details?: string;
  valeurAvant?: string;
  valeurApres?: string;
  motif?: string;
}): void {
  db.prepare(`
    INSERT INTO journal_audit (
      etablissement_id, utilisateur_id, utilisateur_nom, action,
      table_cible, cible_id, details, valeur_avant, valeur_apres, motif
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.etablissementId,
    params.utilisateurId,
    params.utilisateurNom,
    params.action,
    params.tableCible,
    params.cibleId !== undefined ? String(params.cibleId) : '',
    params.details ?? '',
    params.valeurAvant ?? '',
    params.valeurApres ?? '',
    params.motif ?? ''
  );
}
