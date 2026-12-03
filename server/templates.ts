import type Database from 'better-sqlite3';
import { hashPassword } from './db.ts';
import { recalculerAbsencesClassePeriode, recalculerClassePeriode } from './calculations.ts';

export interface CurriculumTemplateItem {
  nom: string;
  code: string;
  categorie: string;
  coefficient: number;
  noteMax: number;
}

export interface CurriculumTemplate {
  key: string;
  label: string;
  cycle: 'COLLEGE' | 'LYCEE';
  description: string;
  items: CurriculumTemplateItem[];
}

export const SENEGAL_TEMPLATES: CurriculumTemplate[] = [
  {
    key: 'COLLEGE_6_5',
    label: 'Collège — 6e / 5e (Cycle d\'observation)',
    cycle: 'COLLEGE',
    description: 'Programme sénégalais standard de 6e et 5e (8 disciplines principales).',
    items: [
      { nom: 'Français', code: 'FR', categorie: 'Lettres', coefficient: 4, noteMax: 20 },
      { nom: 'Mathématiques', code: 'MATH', categorie: 'Sciences', coefficient: 4, noteMax: 20 },
      { nom: 'Anglais', code: 'ANG', categorie: 'Langues', coefficient: 3, noteMax: 20 },
      { nom: 'Sciences de la Vie et de la Terre', code: 'SVT', categorie: 'Sciences', coefficient: 2, noteMax: 20 },
      { nom: 'Histoire-Géographie', code: 'HG', categorie: 'Sciences Humaines', coefficient: 2, noteMax: 20 },
      { nom: 'Éducation Civique', code: 'EC', categorie: 'Sciences Humaines', coefficient: 1, noteMax: 20 },
      { nom: 'Éducation Physique et Sportive', code: 'EPS', categorie: 'Sport', coefficient: 1, noteMax: 20 },
      { nom: 'Économie Familiale et Sociale', code: 'EFS', categorie: 'Pratique', coefficient: 1, noteMax: 20 },
    ],
  },
  {
    key: 'COLLEGE_4_3',
    label: 'Collège — 4e / 3e (Préparation BFEM)',
    cycle: 'COLLEGE',
    description: 'Programme officiel du BFEM avec Sciences Physiques et LV2.',
    items: [
      { nom: 'Français', code: 'FR', categorie: 'Lettres', coefficient: 4, noteMax: 20 },
      { nom: 'Mathématiques', code: 'MATH', categorie: 'Sciences', coefficient: 4, noteMax: 20 },
      { nom: 'Anglais', code: 'ANG', categorie: 'Langues', coefficient: 3, noteMax: 20 },
      { nom: 'Sciences Physiques', code: 'PC', categorie: 'Sciences', coefficient: 2, noteMax: 20 },
      { nom: 'Sciences de la Vie et de la Terre', code: 'SVT', categorie: 'Sciences', coefficient: 2, noteMax: 20 },
      { nom: 'Histoire-Géographie', code: 'HG', categorie: 'Sciences Humaines', coefficient: 2, noteMax: 20 },
      { nom: 'LV2 (Espagnol / Arabe)', code: 'LV2', categorie: 'Langues', coefficient: 2, noteMax: 20 },
      { nom: 'Éducation Civique', code: 'EC', categorie: 'Sciences Humaines', coefficient: 1, noteMax: 20 },
      { nom: 'Éducation Physique et Sportive', code: 'EPS', categorie: 'Sport', coefficient: 1, noteMax: 20 },
    ],
  },
  {
    key: 'LYCEE_2NDE_S',
    label: 'Lycée — Seconde Scientifique (2nde S)',
    cycle: 'LYCEE',
    description: 'Programme de Seconde S (Mathématiques, PC, SVT renforcés).',
    items: [
      { nom: 'Mathématiques', code: 'MATH', categorie: 'Sciences', coefficient: 5, noteMax: 20 },
      { nom: 'Sciences Physiques', code: 'PC', categorie: 'Sciences', coefficient: 5, noteMax: 20 },
      { nom: 'Sciences de la Vie et de la Terre', code: 'SVT', categorie: 'Sciences', coefficient: 3, noteMax: 20 },
      { nom: 'Français', code: 'FR', categorie: 'Lettres', coefficient: 3, noteMax: 20 },
      { nom: 'Anglais', code: 'ANG', categorie: 'Langues', coefficient: 2, noteMax: 20 },
      { nom: 'Histoire-Géographie', code: 'HG', categorie: 'Sciences Humaines', coefficient: 2, noteMax: 20 },
      { nom: 'Éducation Physique et Sportive', code: 'EPS', categorie: 'Sport', coefficient: 1, noteMax: 20 },
    ],
  },
  {
    key: 'LYCEE_S1',
    label: 'Lycée — 1ère / Terminale S1 (Maths & Physique)',
    cycle: 'LYCEE',
    description: 'Série S1 : Mathématiques (8), Sciences Physiques (8).',
    items: [
      { nom: 'Mathématiques', code: 'MATH', categorie: 'Sciences', coefficient: 8, noteMax: 20 },
      { nom: 'Sciences Physiques', code: 'PC', categorie: 'Sciences', coefficient: 8, noteMax: 20 },
      { nom: 'Français', code: 'FR', categorie: 'Lettres', coefficient: 3, noteMax: 20 },
      { nom: 'Sciences de la Vie et de la Terre', code: 'SVT', categorie: 'Sciences', coefficient: 2, noteMax: 20 },
      { nom: 'Philosophie', code: 'PHILO', categorie: 'Lettres', coefficient: 2, noteMax: 20 },
      { nom: 'Anglais', code: 'ANG', categorie: 'Langues', coefficient: 2, noteMax: 20 },
      { nom: 'Histoire-Géographie', code: 'HG', categorie: 'Sciences Humaines', coefficient: 2, noteMax: 20 },
      { nom: 'Éducation Physique et Sportive', code: 'EPS', categorie: 'Sport', coefficient: 1, noteMax: 20 },
    ],
  },
  {
    key: 'LYCEE_S2',
    label: 'Lycée — 1ère / Terminale S2 (Sciences Expérimentales)',
    cycle: 'LYCEE',
    description: 'Série S2 : SVT (6), Sciences Physiques (6), Mathématiques (5).',
    items: [
      { nom: 'Sciences de la Vie et de la Terre', code: 'SVT', categorie: 'Sciences', coefficient: 6, noteMax: 20 },
      { nom: 'Sciences Physiques', code: 'PC', categorie: 'Sciences', coefficient: 6, noteMax: 20 },
      { nom: 'Mathématiques', code: 'MATH', categorie: 'Sciences', coefficient: 5, noteMax: 20 },
      { nom: 'Français', code: 'FR', categorie: 'Lettres', coefficient: 3, noteMax: 20 },
      { nom: 'Philosophie', code: 'PHILO', categorie: 'Lettres', coefficient: 2, noteMax: 20 },
      { nom: 'Anglais', code: 'ANG', categorie: 'Langues', coefficient: 2, noteMax: 20 },
      { nom: 'Histoire-Géographie', code: 'HG', categorie: 'Sciences Humaines', coefficient: 2, noteMax: 20 },
      { nom: 'Éducation Physique et Sportive', code: 'EPS', categorie: 'Sport', coefficient: 1, noteMax: 20 },
    ],
  },
  {
    key: 'LYCEE_L2',
    label: 'Lycée — 1ère / Terminale L2 (Lettres & Sciences Humaines)',
    cycle: 'LYCEE',
    description: 'Série L2 : Philosophie (6), Histoire-Géo (6), Français (5), Anglais (4).',
    items: [
      { nom: 'Philosophie', code: 'PHILO', categorie: 'Lettres', coefficient: 6, noteMax: 20 },
      { nom: 'Histoire-Géographie', code: 'HG', categorie: 'Sciences Humaines', coefficient: 6, noteMax: 20 },
      { nom: 'Français', code: 'FR', categorie: 'Lettres', coefficient: 5, noteMax: 20 },
      { nom: 'Anglais', code: 'ANG', categorie: 'Langues', coefficient: 4, noteMax: 20 },
      { nom: 'LV2 (Espagnol / Arabe)', code: 'LV2', categorie: 'Langues', coefficient: 3, noteMax: 20 },
      { nom: 'Mathématiques', code: 'MATH', categorie: 'Sciences', coefficient: 2, noteMax: 20 },
      { nom: 'Sciences de la Vie et de la Terre', code: 'SVT', categorie: 'Sciences', coefficient: 2, noteMax: 20 },
      { nom: 'Éducation Physique et Sportive', code: 'EPS', categorie: 'Sport', coefficient: 1, noteMax: 20 },
    ],
  },
];

export function applyCurriculumTemplate(
  db: Database.Database,
  etablissementId: number,
  templateKey: string,
  niveauId: number,
  serieId: number | null
): number {
  const tpl = SENEGAL_TEMPLATES.find((t) => t.key === templateKey);
  if (!tpl) {
    throw new Error('Modèle de programme introuvable.');
  }

  const findMatiere = db.prepare(
    'SELECT id FROM matiere WHERE etablissement_id = ? AND (LOWER(code) = LOWER(?) OR LOWER(nom) = LOWER(?))'
  );
  const insertMatiere = db.prepare(
    'INSERT INTO matiere (etablissement_id, nom, code, categorie) VALUES (?, ?, ?, ?)'
  );
  const findProg = serieId
    ? db.prepare('SELECT id FROM programme_matiere WHERE etablissement_id = ? AND niveau_id = ? AND serie_id = ? AND matiere_id = ?')
    : db.prepare('SELECT id FROM programme_matiere WHERE etablissement_id = ? AND niveau_id = ? AND serie_id IS NULL AND matiere_id = ?');
  const insertProg = db.prepare(
    'INSERT INTO programme_matiere (etablissement_id, niveau_id, serie_id, matiere_id, coefficient, note_max) VALUES (?, ?, ?, ?, ?, ?)'
  );

  let added = 0;
  const tx = db.transaction(() => {
    for (const item of tpl.items) {
      let mat = findMatiere.get(etablissementId, item.code, item.nom) as { id: number } | undefined;
      if (!mat) {
        const res = insertMatiere.run(etablissementId, item.nom, item.code, item.categorie);
        mat = { id: Number(res.lastInsertRowid) };
      }
      const existing = serieId
        ? findProg.get(etablissementId, niveauId, serieId, mat.id)
        : findProg.get(etablissementId, niveauId, mat.id);
      if (!existing) {
        insertProg.run(etablissementId, niveauId, serieId, mat.id, item.coefficient, item.noteMax);
        added++;
      }
    }
  });
  tx();
  return added;
}

export function seedPilotData(
  db: Database.Database,
  pilotPassword: string
): {
  etablissements: Array<{ id: number; nom: string; adminEmail: string; teacherEmails: string[] }>;
} {
  const passwordHash = hashPassword(pilotPassword);
  const createdInfo: Array<{ id: number; nom: string; adminEmail: string; teacherEmails: string[] }> = [];

  const tx = db.transaction(() => {
    // 1. Etablissement Pilote Dakar
    const etab1Res = db
      .prepare(`
        INSERT INTO etablissement (
          nom, code, statut, nom_chef, titre_chef, adresse, telephone, email,
          poids_devoirs, poids_composition, regle_absence, calcul_moyenne_annuelle,
          modele_bulletin_defaut, couleur_bulletin
        ) VALUES (?, ?, 'ACTIF', ?, ?, ?, ?, ?, 1, 1, 'ABSENT_ZERO', 1, 'LYCEE', '#0F766E')
      `)
      .run(
        'Institution Privée Cheikh Anta Diop',
        'IPCAD-DKR',
        'M. Mamadou Lamine Ndiaye',
        'Le Proviseur',
        'Sacré-Cœur 3 Pyrotechnie, Dakar',
        '+221 33 824 55 10',
        'direction@ipcad-dakar.sn'
      );
    const etab1Id = Number(etab1Res.lastInsertRowid);

    // Admin & Enseignants Dakar
    const admin1Email = 'proviseur@ipcad-dakar.sn';
    db.prepare(`
      INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role)
      VALUES (?, ?, ?, ?, ?, 'ADMIN_ETABLISSEMENT')
    `).run(etab1Id, 'Mamadou Lamine Ndiaye', admin1Email, '771001010', passwordHash);

    const prof1Res = db
      .prepare(`
        INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role)
        VALUES (?, ?, ?, ?, ?, 'ENSEIGNANT')
      `)
      .run(etab1Id, 'Ibrahima Fall (Maths)', 'fall.maths@ipcad-dakar.sn', '772002020', passwordHash);
    const prof1Id = Number(prof1Res.lastInsertRowid);

    const prof2Res = db
      .prepare(`
        INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role)
        VALUES (?, ?, ?, ?, ?, 'ENSEIGNANT')
      `)
      .run(etab1Id, 'Aïssatou Diop (Lettres)', 'diop.lettres@ipcad-dakar.sn', '773003030', passwordHash);
    const prof2Id = Number(prof2Res.lastInsertRowid);

    const prof3Res = db
      .prepare(`
        INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role)
        VALUES (?, ?, ?, ?, ?, 'ENSEIGNANT')
      `)
      .run(etab1Id, 'Ousmane Sow (Sciences)', 'sow.sciences@ipcad-dakar.sn', '774004040', passwordHash);
    const prof3Id = Number(prof3Res.lastInsertRowid);

    // Année scolaire & Semestres
    const annee1Res = db
      .prepare(`INSERT INTO annee_scolaire (etablissement_id, libelle, date_debut, date_fin, active) VALUES (?, '2025-2026', '2025-10-06', '2026-07-15', 1)`)
      .run(etab1Id);
    const annee1Id = Number(annee1Res.lastInsertRowid);

    const sem1Res = db
      .prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin, validee, verrouillee) VALUES (?, ?, 'Semestre 1', 'SEMESTRE', 1, '2025-10-06', '2026-02-20', 1, 0)`)
      .run(etab1Id, annee1Id);
    const sem1Id = Number(sem1Res.lastInsertRowid);

    db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin, validee, verrouillee) VALUES (?, ?, 'Semestre 2', 'SEMESTRE', 2, '2026-02-23', '2026-07-15', 0, 0)`)
      .run(etab1Id, annee1Id);

    // Niveaux & Séries
    const niv3e = Number(
      db.prepare(`INSERT INTO niveau (etablissement_id, nom, cycle, ordre) VALUES (?, '3e', 'COLLEGE', 4)`).run(etab1Id).lastInsertRowid
    );
    const niv2nde = Number(
      db.prepare(`INSERT INTO niveau (etablissement_id, nom, cycle, ordre) VALUES (?, '2nde', 'LYCEE', 5)`).run(etab1Id).lastInsertRowid
    );
    const nivTle = Number(
      db.prepare(`INSERT INTO niveau (etablissement_id, nom, cycle, ordre) VALUES (?, 'Terminale', 'LYCEE', 7)`).run(etab1Id).lastInsertRowid
    );

    const serieS = Number(db.prepare(`INSERT INTO serie (etablissement_id, nom, code) VALUES (?, 'Série S', 'S')`).run(etab1Id).lastInsertRowid);
    const serieS2 = Number(db.prepare(`INSERT INTO serie (etablissement_id, nom, code) VALUES (?, 'Série S2', 'S2')`).run(etab1Id).lastInsertRowid);
    const serieL2 = Number(db.prepare(`INSERT INTO serie (etablissement_id, nom, code) VALUES (?, 'Série L2', 'L2')`).run(etab1Id).lastInsertRowid);

    // Programmes
    applyCurriculumTemplate(db, etab1Id, 'COLLEGE_4_3', niv3e, null);
    applyCurriculumTemplate(db, etab1Id, 'LYCEE_2NDE_S', niv2nde, serieS);
    applyCurriculumTemplate(db, etab1Id, 'LYCEE_S2', nivTle, serieS2);
    applyCurriculumTemplate(db, etab1Id, 'LYCEE_L2', nivTle, serieL2);

    // Classes
    const cl3eA = Number(
      db.prepare(`INSERT INTO classe (etablissement_id, annee_id, niveau_id, serie_id, nom, prof_principal_id) VALUES (?, ?, ?, NULL, '3e A', ?)`).run(etab1Id, annee1Id, niv3e, prof2Id).lastInsertRowid
    );
    const clTleS2 = Number(
      db.prepare(`INSERT INTO classe (etablissement_id, annee_id, niveau_id, serie_id, nom, prof_principal_id) VALUES (?, ?, ?, ?, 'Terminale S2 A', ?)`).run(etab1Id, annee1Id, nivTle, serieS2, prof1Id).lastInsertRowid
    );
    const clTleL2 = Number(
      db.prepare(`INSERT INTO classe (etablissement_id, annee_id, niveau_id, serie_id, nom, prof_principal_id) VALUES (?, ?, ?, ?, 'Terminale L2 A', ?)`).run(etab1Id, annee1Id, nivTle, serieL2, prof2Id).lastInsertRowid
    );

    const matieres = db
      .prepare('SELECT id, code FROM matiere WHERE etablissement_id = ?')
      .all(etab1Id) as Array<{ id: number; code: string }>;
    const matMap = new Map(matieres.map((m) => [m.code, m.id]));

    // Affectations
    const assign = (profId: number, classeId: number, codes: string[]) => {
      for (const c of codes) {
        const mId = matMap.get(c);
        if (mId) {
          db.prepare('INSERT OR IGNORE INTO affectation (etablissement_id, enseignant_id, classe_id, matiere_id) VALUES (?, ?, ?, ?)').run(
            etab1Id,
            profId,
            classeId,
            mId
          );
        }
      }
    };
    assign(prof1Id, clTleS2, ['MATH']);
    assign(prof1Id, cl3eA, ['MATH']);
    assign(prof1Id, clTleL2, ['MATH']);
    assign(prof2Id, clTleS2, ['FR', 'PHILO', 'ANG', 'HG']);
    assign(prof2Id, cl3eA, ['FR', 'ANG', 'HG', 'EC', 'LV2']);
    assign(prof2Id, clTleL2, ['FR', 'PHILO', 'ANG', 'HG', 'LV2']);
    assign(prof3Id, clTleS2, ['SVT', 'PC', 'EPS']);
    assign(prof3Id, cl3eA, ['SVT', 'PC', 'EPS']);
    assign(prof3Id, clTleL2, ['SVT', 'EPS']);

    // Élèves réalistes sénégalais (Terminale S2 & 3e A)
    const studentsTleS2 = [
      { m: 'IP-2025-001', nom: 'DIOP', prenom: 'Fatou Kiné', dob: '2007-04-12', sexe: 'F', statut: 'NOUVEAU' },
      { m: 'IP-2025-002', nom: 'NDIAYE', prenom: 'Cheikh Tidiane', dob: '2007-09-21', sexe: 'M', statut: 'NOUVEAU' },
      { m: 'IP-2025-003', nom: 'FALL', prenom: 'Aminata', dob: '2008-01-08', sexe: 'F', statut: 'NOUVEAU' },
      { m: 'IP-2025-004', nom: 'SOW', prenom: 'Moussa', dob: '2006-11-15', sexe: 'M', statut: 'REDOUBLANT' },
      { m: 'IP-2025-005', nom: 'DIALLO', prenom: 'Mariama', dob: '2007-06-30', sexe: 'F', statut: 'NOUVEAU' },
      { m: 'IP-2025-006', nom: 'BA', prenom: 'Abdoulaye', dob: '2007-03-19', sexe: 'M', statut: 'NOUVEAU' },
      { m: 'IP-2025-007', nom: 'GUEYE', prenom: 'Khady', dob: '2007-12-03', sexe: 'F', statut: 'NOUVEAU' },
      { m: 'IP-2025-008', nom: 'MBAYE', prenom: 'Pape Omar', dob: '2007-07-25', sexe: 'M', statut: 'NOUVEAU' },
      { m: 'IP-2025-009', nom: 'SARR', prenom: 'Ndèye Coumba', dob: '2008-02-14', sexe: 'F', statut: 'NOUVEAU' },
      { m: 'IP-2025-010', nom: 'FAYE', prenom: 'Modou', dob: '2006-08-11', sexe: 'M', statut: 'ARRIVE_EN_COURS' },
    ];

    const inscTleS2: number[] = [];
    for (const s of studentsTleS2) {
      const eId = Number(
        db.prepare('INSERT INTO eleve (etablissement_id, matricule, nom, prenom, date_naissance, sexe) VALUES (?, ?, ?, ?, ?, ?)').run(
          etab1Id,
          s.m,
          s.nom,
          s.prenom,
          s.dob,
          s.sexe
        ).lastInsertRowid
      );
      const iId = Number(
        db.prepare('INSERT INTO inscription (etablissement_id, eleve_id, classe_id, annee_id, statut) VALUES (?, ?, ?, ?, ?)').run(
          etab1Id,
          eId,
          clTleS2,
          annee1Id,
          s.statut
        ).lastInsertRowid
      );
      inscTleS2.push(iId);
    }

    const students3eA = [
      { m: 'IP-2025-101', nom: 'CISSE', prenom: 'Seynabou', dob: '2011-05-10', sexe: 'F', statut: 'NOUVEAU' },
      { m: 'IP-2025-102', nom: 'SECK', prenom: 'Babacar', dob: '2011-02-22', sexe: 'M', statut: 'NOUVEAU' },
      { m: 'IP-2025-103', nom: 'THIAM', prenom: 'Awa', dob: '2010-10-17', sexe: 'F', statut: 'REDOUBLANT' },
      { m: 'IP-2025-104', nom: 'KANE', prenom: 'Serigne Saliou', dob: '2011-08-04', sexe: 'M', statut: 'NOUVEAU' },
      { m: 'IP-2025-105', nom: 'TOURE', prenom: 'Mame Diarra', dob: '2011-03-29', sexe: 'F', statut: 'NOUVEAU' },
      { m: 'IP-2025-106', nom: 'SY', prenom: 'Alioune Badara', dob: '2011-11-12', sexe: 'M', statut: 'NOUVEAU' },
    ];

    const insc3eA: number[] = [];
    for (const s of students3eA) {
      const eId = Number(
        db.prepare('INSERT INTO eleve (etablissement_id, matricule, nom, prenom, date_naissance, sexe) VALUES (?, ?, ?, ?, ?, ?)').run(
          etab1Id,
          s.m,
          s.nom,
          s.prenom,
          s.dob,
          s.sexe
        ).lastInsertRowid
      );
      const iId = Number(
        db.prepare('INSERT INTO inscription (etablissement_id, eleve_id, classe_id, annee_id, statut) VALUES (?, ?, ?, ?, ?)').run(
          etab1Id,
          eId,
          cl3eA,
          annee1Id,
          s.statut
        ).lastInsertRowid
      );
      insc3eA.push(iId);
    }

    // Seed Évaluations & Notes for Terminale S2 Semestre 1
    const tleS2Codes = ['SVT', 'PC', 'MATH', 'FR', 'PHILO', 'ANG', 'HG', 'EPS'];
    const baseProfiles = [16.5, 15.2, 13.8, 9.4, 14.5, 11.8, 12.6, 8.2, 15.2, 11.0];

    for (const code of tleS2Codes) {
      const mId = matMap.get(code);
      if (!mId) continue;
      const evD1 = Number(
        db.prepare(`INSERT INTO evaluation (etablissement_id, classe_id, matiere_id, periode_id, type, titre, date, note_max, created_by) VALUES (?, ?, ?, ?, 'DEVOIR', 'Devoir n°1', '2025-11-18', 20, ?)`).run(
          etab1Id,
          clTleS2,
          mId,
          sem1Id,
          prof1Id
        ).lastInsertRowid
      );
      const evD2 = Number(
        db.prepare(`INSERT INTO evaluation (etablissement_id, classe_id, matiere_id, periode_id, type, titre, date, note_max, created_by) VALUES (?, ?, ?, ?, 'DEVOIR', 'Devoir n°2', '2025-12-16', 20, ?)`).run(
          etab1Id,
          clTleS2,
          mId,
          sem1Id,
          prof1Id
        ).lastInsertRowid
      );
      const evComp = Number(
        db.prepare(`INSERT INTO evaluation (etablissement_id, classe_id, matiere_id, periode_id, type, titre, date, note_max, created_by) VALUES (?, ?, ?, ?, 'COMPOSITION', 'Composition du 1er Semestre', '2026-02-05', 20, ?)`).run(
          etab1Id,
          clTleS2,
          mId,
          sem1Id,
          prof1Id
        ).lastInsertRowid
      );

      inscTleS2.forEach((inscId, idx) => {
        const offset = ((code.charCodeAt(0) + idx * 3) % 5) - 2;
        const clamp = (v: number) => Math.max(3, Math.min(19.5, Math.round(v * 2) / 2));

        // Realistic special cases: student idx 9 arrived mid-period (missing D1), student idx 7 absent at D2
        if (idx === 9) {
          db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, NULL, ?, ?)').run(
            etab1Id,
            evD1,
            inscId,
            'NON_NOTE',
            prof1Id
          );
        } else {
          db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, ?, ?, ?)').run(
            etab1Id,
            evD1,
            inscId,
            clamp(baseProfiles[idx] + offset * 0.5),
            'SAISIE',
            prof1Id
          );
        }

        if (idx === 7 && code === 'PC') {
          db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, NULL, ?, ?)').run(
            etab1Id,
            evD2,
            inscId,
            'ABSENT',
            prof3Id
          );
        } else if (idx === 3 && code === 'EPS') {
          db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, NULL, ?, ?)').run(
            etab1Id,
            evD2,
            inscId,
            'DISPENSE',
            prof3Id
          );
        } else {
          db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, ?, ?, ?)').run(
            etab1Id,
            evD2,
            inscId,
            clamp(baseProfiles[idx] + offset * 0.4 + 0.5),
            'SAISIE',
            prof1Id
          );
        }

        if (idx === 3 && code === 'EPS') {
          db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, NULL, ?, ?)').run(
            etab1Id,
            evComp,
            inscId,
            'DISPENSE',
            prof3Id
          );
        } else {
          db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, ?, ?, ?)').run(
            etab1Id,
            evComp,
            inscId,
            clamp(baseProfiles[idx] + offset * 0.6),
            'SAISIE',
            prof1Id
          );
        }
      });
    }

    // Seed Course Sessions & Absences for Tle S2 (Maths & PC)
    const mathId = matMap.get('MATH');
    const pcId = matMap.get('PC');
    if (mathId) {
      const sc1 = Number(
        db.prepare(`INSERT INTO seance_cours (etablissement_id, classe_id, matiere_id, periode_id, enseignant_id, date_cours, heure_debut, duree_heures, theme) VALUES (?, ?, ?, ?, ?, '2025-11-12', '08:00', 2, 'Nombres complexes & géométrie')`).run(
          etab1Id,
          clTleS2,
          mathId,
          sem1Id,
          prof1Id
        ).lastInsertRowid
      );
      inscTleS2.forEach((inscId, idx) => {
        const statut = idx === 7 ? 'ABSENT_NJ' : idx === 3 ? 'ABSENT_J' : idx === 2 ? 'RETARD' : 'PRESENT';
        const dur = statut === 'ABSENT_NJ' || statut === 'ABSENT_J' ? 2 : 0;
        db.prepare(`INSERT INTO absence_cours (etablissement_id, seance_id, inscription_id, statut, duree_heures, commentaire) VALUES (?, ?, ?, ?, ?, ?)`).run(
          etab1Id,
          sc1,
          inscId,
          statut,
          dur,
          statut === 'RETARD' ? 'Arrivé 10 min après le début' : ''
        );
      });
    }
    if (pcId) {
      const sc2 = Number(
        db.prepare(`INSERT INTO seance_cours (etablissement_id, classe_id, matiere_id, periode_id, enseignant_id, date_cours, heure_debut, duree_heures, theme) VALUES (?, ?, ?, ?, ?, '2025-12-04', '10:00', 2, 'Cinétique chimique')`).run(
          etab1Id,
          clTleS2,
          pcId,
          sem1Id,
          prof3Id
        ).lastInsertRowid
      );
      inscTleS2.forEach((inscId, idx) => {
        const statut = idx === 7 || idx === 3 ? 'ABSENT_NJ' : idx === 0 ? 'RETARD' : 'PRESENT';
        const dur = statut === 'ABSENT_NJ' ? 2 : 0;
        db.prepare(`INSERT INTO absence_cours (etablissement_id, seance_id, inscription_id, statut, duree_heures, commentaire) VALUES (?, ?, ?, ?, ?, ?)`).run(
          etab1Id,
          sc2,
          inscId,
          statut,
          dur,
          ''
        );
      });
    }
    recalculerAbsencesClassePeriode(db, etab1Id, clTleS2, sem1Id);

    // Seed 3e A evaluations (FR & MATH)
    for (const code of ['FR', 'MATH', 'ANG', 'SVT', 'PC', 'HG']) {
      const mId = matMap.get(code);
      if (!mId) continue;
      const evD1 = Number(
        db.prepare(`INSERT INTO evaluation (etablissement_id, classe_id, matiere_id, periode_id, type, titre, date, note_max, created_by) VALUES (?, ?, ?, ?, 'DEVOIR', 'Devoir n°1', '2025-11-20', 20, ?)`).run(
          etab1Id,
          cl3eA,
          mId,
          sem1Id,
          prof2Id
        ).lastInsertRowid
      );
      const evComp = Number(
        db.prepare(`INSERT INTO evaluation (etablissement_id, classe_id, matiere_id, periode_id, type, titre, date, note_max, created_by) VALUES (?, ?, ?, ?, 'COMPOSITION', 'Composition S1', '2026-02-06', 20, ?)`).run(
          etab1Id,
          cl3eA,
          mId,
          sem1Id,
          prof2Id
        ).lastInsertRowid
      );
      insc3eA.forEach((inscId, idx) => {
        const base = 10 + ((idx * 3 + code.charCodeAt(0)) % 8);
        db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, ?, ?, ?)').run(
          etab1Id,
          evD1,
          inscId,
          base,
          'SAISIE',
          prof2Id
        );
        db.prepare('INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by) VALUES (?, ?, ?, ?, ?, ?)').run(
          etab1Id,
          evComp,
          inscId,
          Math.min(19, base + 1),
          'SAISIE',
          prof2Id
        );
      });
    }

    recalculerClassePeriode(db, etab1Id, clTleS2, sem1Id);
    recalculerClassePeriode(db, etab1Id, cl3eA, sem1Id);

    // Add realistic subject & council appreciations on Tle S2
    const matResRows = db
      .prepare('SELECT id, moyenne FROM resultat_matiere WHERE etablissement_id = ? AND periode_id = ?')
      .all(etab1Id, sem1Id) as Array<{ id: number; moyenne: number | null }>;
    for (const r of matResRows) {
      if (r.moyenne === null) continue;
      let app = 'Travail satisfaisant.';
      if (r.moyenne >= 16) app = 'Excellent travail, félicitations.';
      else if (r.moyenne >= 14) app = 'Très bon ensemble, continuez.';
      else if (r.moyenne >= 12) app = 'Bon travail, élève sérieux.';
      else if (r.moyenne >= 10) app = 'Assez bien, peut encore progresser.';
      else app = 'Résultats insuffisants, efforts attendus.';
      db.prepare('UPDATE resultat_matiere SET appreciation = ? WHERE id = ? AND (appreciation IS NULL OR appreciation = \'\')').run(app, r.id);
    }

    const perResRows = db
      .prepare('SELECT id, moyenne_generale FROM resultat_periode WHERE etablissement_id = ? AND periode_id = ?')
      .all(etab1Id, sem1Id) as Array<{ id: number; moyenne_generale: number | null }>;
    for (const r of perResRows) {
      if (r.moyenne_generale === null) continue;
      const app =
        r.moyenne_generale >= 14
          ? 'Excellent semestre. Attitude exemplaire en classe.'
          : r.moyenne_generale >= 10
          ? 'Semestre correct. Poursuivez vos efforts avec régularité.'
          : 'Semestre fragile. Un travail plus soutenu est indispensable au second semestre.';
      const dec = r.moyenne_generale >= 12 ? 'Encouragements du conseil' : r.moyenne_generale >= 10 ? 'Peut mieux faire' : 'Mise en garde travail';
      db.prepare('UPDATE resultat_periode SET appreciation_conseil = ?, decision_conseil = ? WHERE id = ?').run(app, dec, r.id);
    }

    createdInfo.push({
      id: etab1Id,
      nom: 'Institution Privée Cheikh Anta Diop',
      adminEmail: admin1Email,
      teacherEmails: ['fall.maths@ipcad-dakar.sn', 'diop.lettres@ipcad-dakar.sn', 'sow.sciences@ipcad-dakar.sn'],
    });

    // 2. Second Etablissement Pilote Saint-Louis (proving strict multi-tenant isolation F-01)
    const etab2Res = db
      .prepare(`
        INSERT INTO etablissement (
          nom, code, statut, nom_chef, titre_chef, adresse, telephone, email,
          poids_devoirs, poids_composition, regle_absence, calcul_moyenne_annuelle,
          modele_bulletin_defaut, couleur_bulletin
        ) VALUES (?, ?, 'ACTIF', ?, ?, ?, ?, ?, 1, 2, 'ABSENT_ZERO', 1, 'COLLEGE', '#1D4ED8')
      `)
      .run(
        'Cours Privé Les Flamboyants',
        'CPLF-SL',
        'Mme Ndèye Fatou Mbengue',
        'La Directrice',
        'Quartier Sud, Saint-Louis',
        '+221 33 961 18 42',
        'contact@flamboyants-sl.sn'
      );
    const etab2Id = Number(etab2Res.lastInsertRowid);

    const admin2Email = 'direction@flamboyants-sl.sn';
    db.prepare(`
      INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role)
      VALUES (?, ?, ?, ?, ?, 'ADMIN_ETABLISSEMENT')
    `).run(etab2Id, 'Ndèye Fatou Mbengue', admin2Email, '775551122', passwordHash);

    const annee2Id = Number(
      db.prepare(`INSERT INTO annee_scolaire (etablissement_id, libelle, date_debut, date_fin, active) VALUES (?, '2025-2026', '2025-10-06', '2026-07-15', 1)`).run(etab2Id).lastInsertRowid
    );
    const trim1Id = Number(
      db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin, validee, verrouillee) VALUES (?, ?, 'Trimestre 1', 'TRIMESTRE', 1, '2025-10-06', '2025-12-23', 1, 1)`).run(etab2Id, annee2Id).lastInsertRowid
    );
    db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin, validee, verrouillee) VALUES (?, ?, 'Trimestre 2', 'TRIMESTRE', 2, '2026-01-05', '2026-03-31', 0, 0)`).run(etab2Id, annee2Id);
    db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin, validee, verrouillee) VALUES (?, ?, 'Trimestre 3', 'TRIMESTRE', 3, '2026-04-13', '2026-07-15', 0, 0)`).run(etab2Id, annee2Id);

    const niv6eSL = Number(
      db.prepare(`INSERT INTO niveau (etablissement_id, nom, cycle, ordre) VALUES (?, '6e', 'COLLEGE', 1)`).run(etab2Id).lastInsertRowid
    );
    applyCurriculumTemplate(db, etab2Id, 'COLLEGE_6_5', niv6eSL, null);
    const cl6eSL = Number(
      db.prepare(`INSERT INTO classe (etablissement_id, annee_id, niveau_id, serie_id, nom) VALUES (?, ?, ?, NULL, '6e A')`).run(etab2Id, annee2Id, niv6eSL).lastInsertRowid
    );

    const slStudents = [
      { m: 'SL-2025-01', nom: 'MBODJ', prenom: 'Sokhna', dob: '2014-01-15', sexe: 'F' },
      { m: 'SL-2025-02', nom: 'NIANG', prenom: 'El Hadji Malick', dob: '2014-05-09', sexe: 'M' },
      { m: 'SL-2025-03', nom: 'WADE', prenom: 'Coumba', dob: '2013-11-28', sexe: 'F' },
    ];
    for (const st of slStudents) {
      const eId = Number(
        db.prepare('INSERT INTO eleve (etablissement_id, matricule, nom, prenom, date_naissance, sexe) VALUES (?, ?, ?, ?, ?, ?)').run(
          etab2Id,
          st.m,
          st.nom,
          st.prenom,
          st.dob,
          st.sexe
        ).lastInsertRowid
      );
      db.prepare('INSERT INTO inscription (etablissement_id, eleve_id, classe_id, annee_id, statut) VALUES (?, ?, ?, ?, ?)').run(
        etab2Id,
        eId,
        cl6eSL,
        annee2Id,
        'NOUVEAU'
      );
    }
    recalculerClassePeriode(db, etab2Id, cl6eSL, trim1Id);

    createdInfo.push({
      id: etab2Id,
      nom: 'Cours Privé Les Flamboyants (Saint-Louis)',
      adminEmail: admin2Email,
      teacherEmails: [],
    });
  });

  tx();
  return { etablissements: createdInfo };
}
