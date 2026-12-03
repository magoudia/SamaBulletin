import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Response } from 'express';
import ExcelJS from 'exceljs';
import {
  type AuthenticatedRequest,
  checkLoginRateLimit,
  clearFailedLogin,
  recordFailedLogin,
  requireAuth,
  requireRole,
  signAuthToken,
} from './auth.ts';
import { recalculerAbsencesClassePeriode, recalculerClassePeriode } from './calculations.ts';
import { BULLETINS_DIR, db, hashPassword, logAudit, verifyPassword } from './db.ts';
import {
  type BulletinStyle,
  generateClassBatchPdfToFile,
  generatePreviewBulletinBuffer,
  generateStudentBulletinBuffer,
} from './pdfGenerator.ts';
import { applyCurriculumTemplate, seedPilotData, SENEGAL_TEMPLATES } from './templates.ts';

function getEtabId(req: AuthenticatedRequest): number {
  const id = req.user?.etablissement_id;
  if (!id) throw new Error('Établissement non défini.');
  return id;
}

async function buildXlsxBuffer(sheetName: string, aoa: Array<Array<string | number>>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  for (const row of aoa) {
    ws.addRow(row);
  }
  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

async function parseSpreadsheetBuffer(buf: Buffer): Promise<Array<Record<string, unknown>>> {
  const isZip = buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b;
  if (!isZip) {
    const text = buf.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (lines.length < 2) return [];
    const sep = lines[0].includes(';') ? ';' : ',';
    const splitLine = (line: string) =>
      line.split(sep).map((cell) => cell.trim().replace(/^"|"$/g, ''));
    const headers = splitLine(lines[0]);
    return lines.slice(1).map((line) => {
      const vals = splitLine(line);
      const obj: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        obj[h] = vals[i] ?? '';
      });
      return obj;
    });
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const headers: string[] = [];
  const result: Array<Record<string, unknown>> = [];
  ws.eachRow((row, rowNumber) => {
    const vals = row.values as Array<unknown>;
    if (rowNumber === 1) {
      for (let i = 1; i < vals.length; i++) {
        headers[i] = String(vals[i] ?? '').trim();
      }
      return;
    }
    const obj: Record<string, unknown> = {};
    let hasAny = false;
    for (let i = 1; i < headers.length; i++) {
      const h = headers[i];
      if (!h) continue;
      let cellVal = vals[i];
      if (cellVal instanceof Date) {
        cellVal = cellVal.toISOString().slice(0, 10);
      } else if (cellVal && typeof cellVal === 'object' && 'text' in cellVal) {
        cellVal = (cellVal as { text: unknown }).text;
      } else if (cellVal && typeof cellVal === 'object' && 'result' in cellVal) {
        cellVal = (cellVal as { result: unknown }).result;
      }
      const str = cellVal !== undefined && cellVal !== null ? String(cellVal) : '';
      if (str.trim() !== '') hasAny = true;
      obj[h] = str;
    }
    if (hasAny) result.push(obj);
  });
  return result;
}

function isProfPrincipalOf(userId: number, classeId: number, etabId: number): boolean {
  const row = db
    .prepare('SELECT id FROM classe WHERE id = ? AND etablissement_id = ? AND prof_principal_id = ?')
    .get(classeId, etabId, userId);
  return Boolean(row);
}

function assertTeacherAssignmentOrAdmin(
  req: AuthenticatedRequest,
  classeId: number,
  matiereId: number
): boolean {
  if (req.user?.role === 'ADMIN_ETABLISSEMENT') return true;
  if (req.user?.role !== 'ENSEIGNANT') return false;
  const etabId = getEtabId(req);
  const row = db
    .prepare('SELECT id FROM affectation WHERE etablissement_id = ? AND enseignant_id = ? AND classe_id = ? AND matiere_id = ?')
    .get(etabId, req.user.id, classeId, matiereId);
  return Boolean(row);
}

function sanitizeImageDataUrl(val: unknown): string {
  if (typeof val !== 'string' || val.trim() === '') return '';
  if (val.length > 1_500_000) {
    throw new Error('Image trop volumineuse (maximum 1 Mo).');
  }
  if (!/^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(val.trim())) {
    throw new Error('Format d\'image invalide (PNG ou JPEG uniquement).');
  }
  return val.trim();
}

export function registerRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // 1. BOOTSTRAP & AUTHENTICATION
  // ---------------------------------------------------------------------------
  app.get('/api/auth/bootstrap-status', (_req, res: Response) => {
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM utilisateur').get() as { cnt: number };
    res.json({ needsSetup: row.cnt === 0 });
  });

  app.post('/api/auth/bootstrap', (req, res: Response) => {
    const existing = db.prepare('SELECT COUNT(*) AS cnt FROM utilisateur').get() as { cnt: number };
    if (existing.cnt > 0) {
      res.status(409).json({ error: 'L\'application est déjà initialisée.' });
      return;
    }

    const { nom, email, password, loadPilotData, pilotPassword } = req.body as {
      nom?: string;
      email?: string;
      password?: string;
      loadPilotData?: boolean;
      pilotPassword?: string;
    };

    if (!nom?.trim() || !email?.trim() || !password || password.length < 6) {
      res.status(400).json({ error: 'Nom, e-mail et mot de passe (6 caractères min.) requis.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const superHash = hashPassword(password);
    const superRes = db
      .prepare(`
        INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role)
        VALUES (NULL, ?, ?, '', ?, 'SUPER_ADMIN')
      `)
      .run(nom.trim(), cleanEmail, superHash);

    const superUser = db
      .prepare('SELECT id, etablissement_id, nom, email, telephone, role, actif FROM utilisateur WHERE id = ?')
      .get(Number(superRes.lastInsertRowid)) as {
      id: number;
      etablissement_id: number | null;
      nom: string;
      email: string | null;
      telephone: string | null;
      role: 'SUPER_ADMIN';
      actif: number;
    };

    let pilotInfo = null;
    if (loadPilotData) {
      const pPwd = pilotPassword && pilotPassword.length >= 6 ? pilotPassword : password;
      pilotInfo = seedPilotData(db, pPwd);
    }

    const token = signAuthToken(superUser);
    res.json({ token, user: superUser, pilotInfo });
  });

  app.post('/api/auth/login', (req, res: Response) => {
    const { identifiant, password } = req.body as { identifiant?: string; password?: string };
    const cleanId = (identifiant ?? '').trim().toLowerCase();
    const ip = req.ip || 'unknown';
    const rateKey = `${ip}:${cleanId}`;

    const limit = checkLoginRateLimit(rateKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Trop de tentatives de connexion. Réessayez dans ${Math.ceil(limit.retryAfterSec / 60)} minute(s).`,
      });
      return;
    }

    if (!cleanId || !password) {
      res.status(400).json({ error: 'Veuillez saisir votre e-mail ou téléphone et votre mot de passe.' });
      return;
    }

    const user = db
      .prepare(`
        SELECT id, etablissement_id, nom, email, telephone, mot_de_passe_hash, role, actif
        FROM utilisateur
        WHERE LOWER(email) = ? OR telephone = ?
      `)
      .get(cleanId, cleanId) as
      | {
          id: number;
          etablissement_id: number | null;
          nom: string;
          email: string | null;
          telephone: string | null;
          mot_de_passe_hash: string;
          role: 'SUPER_ADMIN' | 'ADMIN_ETABLISSEMENT' | 'ENSEIGNANT';
          actif: number;
        }
      | undefined;

    if (!user || !verifyPassword(password, user.mot_de_passe_hash)) {
      recordFailedLogin(rateKey);
      res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
      return;
    }

    if (!user.actif) {
      res.status(403).json({ error: 'Ce compte utilisateur est désactivé.' });
      return;
    }

    if (user.role !== 'SUPER_ADMIN' && user.etablissement_id) {
      const etab = db
        .prepare('SELECT statut FROM etablissement WHERE id = ?')
        .get(user.etablissement_id) as { statut: string } | undefined;
      if (!etab || etab.statut === 'SUSPENDU') {
        res.status(403).json({ error: 'Cet établissement est suspendu. Contactez l\'éditeur SamaBulletin.' });
        return;
      }
    }

    clearFailedLogin(rateKey);
    const { mot_de_passe_hash: _ignored, ...safeUser } = user;
    const token = signAuthToken(safeUser);
    res.json({ token, user: safeUser });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    let etablissement = null;
    let activeAnnee = null;
    let classesProfPrincipal: Array<{ id: number; nom: string }> = [];

    if (user.etablissement_id) {
      etablissement = db.prepare('SELECT * FROM etablissement WHERE id = ?').get(user.etablissement_id);
      activeAnnee = db
        .prepare('SELECT * FROM annee_scolaire WHERE etablissement_id = ? AND active = 1')
        .get(user.etablissement_id);
      classesProfPrincipal = db
        .prepare('SELECT id, nom FROM classe WHERE etablissement_id = ? AND prof_principal_id = ?')
        .all(user.etablissement_id, user.id) as Array<{ id: number; nom: string }>;
    }

    res.json({ user, etablissement, activeAnnee, classesProfPrincipal });
  });

  // ---------------------------------------------------------------------------
  // 2. SUPER-ADMIN MULTI-TENANT CONSOLE (F-01, F-02)
  // ---------------------------------------------------------------------------
  app.get('/api/super/etablissements', requireAuth, requireRole('SUPER_ADMIN'), (_req, res: Response) => {
    const rows = db
      .prepare(`
        SELECT
          e.*,
          (SELECT COUNT(*) FROM eleve el WHERE el.etablissement_id = e.id AND el.archive = 0) AS nb_eleves,
          (SELECT COUNT(*) FROM utilisateur u WHERE u.etablissement_id = e.id AND u.role = 'ENSEIGNANT' AND u.actif = 1) AS nb_enseignants,
          (SELECT COUNT(*) FROM classe c WHERE c.etablissement_id = e.id) AS nb_classes,
          (SELECT libelle FROM annee_scolaire a WHERE a.etablissement_id = e.id AND a.active = 1 LIMIT 1) AS annee_active
        FROM etablissement e
        ORDER BY e.created_at DESC
      `)
      .all();
    res.json(rows);
  });

  app.post('/api/super/etablissements', requireAuth, requireRole('SUPER_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const {
      nom,
      code,
      adresse,
      telephone,
      email,
      adminNom,
      adminEmail,
      adminPassword,
      typeDecoupage,
      anneeLibelle,
    } = req.body as {
      nom?: string;
      code?: string;
      adresse?: string;
      telephone?: string;
      email?: string;
      adminNom?: string;
      adminEmail?: string;
      adminPassword?: string;
      typeDecoupage?: 'SEMESTRE' | 'TRIMESTRE';
      anneeLibelle?: string;
    };

    if (!nom?.trim() || !code?.trim() || !adminNom?.trim() || !adminEmail?.trim() || !adminPassword || adminPassword.length < 6) {
      res.status(400).json({ error: 'Champs obligatoires manquants (nom, code, administrateur et mot de passe >= 6 car.).' });
      return;
    }

    const cleanCode = code.trim().toUpperCase();
    const cleanAdminEmail = adminEmail.trim().toLowerCase();

    try {
      const created = db.transaction(() => {
        const resEtab = db
          .prepare(`
            INSERT INTO etablissement (nom, code, adresse, telephone, email, nom_chef)
            VALUES (?, ?, ?, ?, ?, ?)
          `)
          .run(nom.trim(), cleanCode, adresse?.trim() ?? '', telephone?.trim() ?? '', email?.trim() ?? '', adminNom.trim());
        const etabId = Number(resEtab.lastInsertRowid);

        db.prepare(`
          INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role)
          VALUES (?, ?, ?, '', ?, 'ADMIN_ETABLISSEMENT')
        `).run(etabId, adminNom.trim(), cleanAdminEmail, hashPassword(adminPassword));

        const libelle = anneeLibelle?.trim() || '2025-2026';
        const anneeRes = db
          .prepare(`INSERT INTO annee_scolaire (etablissement_id, libelle, date_debut, date_fin, active) VALUES (?, ?, '2025-10-06', '2026-07-15', 1)`)
          .run(etabId, libelle);
        const anneeId = Number(anneeRes.lastInsertRowid);

        if (typeDecoupage === 'TRIMESTRE') {
          db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Trimestre 1', 'TRIMESTRE', 1, '2025-10-06', '2025-12-23')`).run(etabId, anneeId);
          db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Trimestre 2', 'TRIMESTRE', 2, '2026-01-05', '2026-03-31')`).run(etabId, anneeId);
          db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Trimestre 3', 'TRIMESTRE', 3, '2026-04-13', '2026-07-15')`).run(etabId, anneeId);
        } else {
          db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Semestre 1', 'SEMESTRE', 1, '2025-10-06', '2026-02-20')`).run(etabId, anneeId);
          db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Semestre 2', 'SEMESTRE', 2, '2026-02-23', '2026-07-15')`).run(etabId, anneeId);
        }

        return db.prepare('SELECT * FROM etablissement WHERE id = ?').get(etabId);
      })();

      logAudit({
        etablissementId: null,
        utilisateurId: req.user!.id,
        utilisateurNom: req.user!.nom,
        action: 'CREATION_ETABLISSEMENT',
        tableCible: 'etablissement',
        details: `Création de ${nom.trim()} (${cleanCode})`,
      });

      res.status(201).json(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la création.';
      res.status(400).json({ error: msg.includes('UNIQUE') ? 'Code établissement ou e-mail administrateur déjà utilisé.' : msg });
    }
  });

  app.patch('/api/super/etablissements/:id/statut', requireAuth, requireRole('SUPER_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const { statut } = req.body as { statut?: 'ACTIF' | 'SUSPENDU' };
    if (statut !== 'ACTIF' && statut !== 'SUSPENDU') {
      res.status(400).json({ error: 'Statut invalide.' });
      return;
    }
    const etab = db.prepare('SELECT id, nom, statut FROM etablissement WHERE id = ?').get(id) as
      | { id: number; nom: string; statut: string }
      | undefined;
    if (!etab) {
      res.status(404).json({ error: 'Établissement introuvable.' });
      return;
    }
    db.prepare('UPDATE etablissement SET statut = ? WHERE id = ?').run(statut, id);
    logAudit({
      etablissementId: id,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: statut === 'SUSPENDU' ? 'SUSPENSION_ETABLISSEMENT' : 'REACTIVATION_ETABLISSEMENT',
      tableCible: 'etablissement',
      cibleId: id,
      valeurAvant: etab.statut,
      valeurApres: statut,
      details: `${etab.nom} passé à ${statut}`,
    });
    res.json({ id, statut });
  });

  app.post('/api/super/etablissements/:id/reset-admin', requireAuth, requireRole('SUPER_ADMIN'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const { newPassword } = req.body as { newPassword?: string };
    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 6 caractères.' });
      return;
    }
    const admin = db
      .prepare('SELECT id, nom FROM utilisateur WHERE etablissement_id = ? AND role = \'ADMIN_ETABLISSEMENT\' LIMIT 1')
      .get(id) as { id: number; nom: string } | undefined;
    if (!admin) {
      res.status(404).json({ error: 'Administrateur introuvable pour cet établissement.' });
      return;
    }
    db.prepare('UPDATE utilisateur SET mot_de_passe_hash = ? WHERE id = ?').run(hashPassword(newPassword), admin.id);
    logAudit({
      etablissementId: id,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: 'RESET_MOT_DE_PASSE_ADMIN',
      tableCible: 'utilisateur',
      cibleId: admin.id,
      details: `Réinitialisation support pour ${admin.nom}`,
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 3. ETABLISSEMENT SETTINGS & ACADEMIC CONFIGURATION (F-03 to F-10)
  // ---------------------------------------------------------------------------
  app.get('/api/etablissement', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.role === 'SUPER_ADMIN') {
      res.status(400).json({ error: 'Route réservée aux utilisateurs d\'un établissement.' });
      return;
    }
    const etabId = getEtabId(req);
    const etab = db.prepare('SELECT * FROM etablissement WHERE id = ?').get(etabId);
    res.json(etab);
  });

  app.put('/api/etablissement', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const body = req.body as {
      nom?: string;
      adresse?: string;
      telephone?: string;
      email?: string;
      nom_chef?: string;
      titre_chef?: string;
      devise?: string;
      tutelle?: string;
      logo?: string;
      logo_secondaire?: string;
      cachet?: string;
      signature_chef?: string;
      poids_devoirs?: number;
      poids_composition?: number;
      regle_absence?: 'ABSENT_ZERO' | 'ABSENT_EXCLU';
      calcul_moyenne_annuelle?: boolean | number;
      seuils_mentions?: Array<{ min: number; label: string }>;
      modele_bulletin_defaut?: 'COLLEGE' | 'LYCEE';
      style_bulletin?: BulletinStyle;
      couleur_bulletin?: string;
      options_bulletin?: Record<string, boolean>;
    };

    try {
      const current = db.prepare('SELECT * FROM etablissement WHERE id = ?').get(etabId) as Record<string, unknown>;
      const logo = body.logo !== undefined ? (body.logo === '' ? '' : sanitizeImageDataUrl(body.logo)) : (current.logo as string);
      const logoSecondaire =
        body.logo_secondaire !== undefined
          ? body.logo_secondaire === ''
            ? ''
            : sanitizeImageDataUrl(body.logo_secondaire)
          : ((current.logo_secondaire as string) || '');
      const cachet = body.cachet !== undefined ? (body.cachet === '' ? '' : sanitizeImageDataUrl(body.cachet)) : (current.cachet as string);
      const signature =
        body.signature_chef !== undefined
          ? body.signature_chef === ''
            ? ''
            : sanitizeImageDataUrl(body.signature_chef)
          : (current.signature_chef as string);

      const pDev = Number(body.poids_devoirs ?? current.poids_devoirs);
      const pComp = Number(body.poids_composition ?? current.poids_composition);
      if (Number.isNaN(pDev) || pDev < 0 || Number.isNaN(pComp) || pComp < 0 || pDev + pComp <= 0) {
        res.status(400).json({ error: 'Pondérations invalides.' });
        return;
      }

      const seuilsJson = body.seuils_mentions ? JSON.stringify(body.seuils_mentions) : (current.seuils_mentions_json as string);
      const optionsJson = body.options_bulletin ? JSON.stringify(body.options_bulletin) : (current.options_bulletin_json as string);
      const color =
        body.couleur_bulletin && /^#[0-9A-Fa-f]{6}$/.test(body.couleur_bulletin)
          ? body.couleur_bulletin
          : (current.couleur_bulletin as string);
      const styleVal: BulletinStyle =
        body.style_bulletin && ['CLASSIQUE', 'MODERNE', 'COMPACT', 'PRESTIGE'].includes(body.style_bulletin)
          ? body.style_bulletin
          : ((current.style_bulletin as BulletinStyle) || 'MODERNE');

      db.prepare(`
        UPDATE etablissement SET
          nom = ?, adresse = ?, telephone = ?, email = ?, nom_chef = ?, titre_chef = ?,
          devise = ?, tutelle = ?,
          logo = ?, logo_secondaire = ?, cachet = ?, signature_chef = ?,
          poids_devoirs = ?, poids_composition = ?, regle_absence = ?,
          calcul_moyenne_annuelle = ?, seuils_mentions_json = ?,
          modele_bulletin_defaut = ?, style_bulletin = ?, couleur_bulletin = ?, options_bulletin_json = ?
        WHERE id = ?
      `).run(
        body.nom?.trim() || current.nom,
        body.adresse ?? current.adresse,
        body.telephone ?? current.telephone,
        body.email ?? current.email,
        body.nom_chef ?? current.nom_chef,
        body.titre_chef ?? current.titre_chef,
        body.devise ?? current.devise ?? '',
        body.tutelle ?? current.tutelle ?? '',
        logo,
        logoSecondaire,
        cachet,
        signature,
        pDev,
        pComp,
        body.regle_absence === 'ABSENT_EXCLU' ? 'ABSENT_EXCLU' : 'ABSENT_ZERO',
        body.calcul_moyenne_annuelle ? 1 : 0,
        seuilsJson,
        body.modele_bulletin_defaut === 'COLLEGE' ? 'COLLEGE' : 'LYCEE',
        styleVal,
        color,
        optionsJson,
        etabId
      );

      // Recalculate active year unlocked periods if grading formula changed
      const activeClasses = db
        .prepare(`
          SELECT c.id AS classe_id, p.id AS periode_id
          FROM classe c
          JOIN annee_scolaire a ON a.id = c.annee_id
          JOIN periode p ON p.annee_id = a.id
          WHERE c.etablissement_id = ? AND a.active = 1 AND p.verrouillee = 0
        `)
        .all(etabId) as Array<{ classe_id: number; periode_id: number }>;
      for (const pair of activeClasses) {
        recalculerClassePeriode(db, etabId, pair.classe_id, pair.periode_id);
      }

      logAudit({
        etablissementId: etabId,
        utilisateurId: req.user!.id,
        utilisateurNom: req.user!.nom,
        action: 'MAJ_PARAMETRES_ETABLISSEMENT',
        tableCible: 'etablissement',
        cibleId: etabId,
        details: 'Mise à jour des paramètres de l\'établissement et des règles de calcul',
      });

      res.json(db.prepare('SELECT * FROM etablissement WHERE id = ?').get(etabId));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur de mise à jour.' });
    }
  });

  // Academic years (F-04)
  app.get('/api/annees', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const rows = db.prepare('SELECT * FROM annee_scolaire WHERE etablissement_id = ? ORDER BY libelle DESC').all(etabId);
    res.json(rows);
  });

  app.post('/api/annees', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { libelle, date_debut, date_fin, active, type_decoupage } = req.body as {
      libelle?: string;
      date_debut?: string;
      date_fin?: string;
      active?: boolean;
      type_decoupage?: 'SEMESTRE' | 'TRIMESTRE';
    };
    if (!libelle?.trim() || !date_debut || !date_fin) {
      res.status(400).json({ error: 'Libellé et dates requis.' });
      return;
    }

    const created = db.transaction(() => {
      if (active) {
        db.prepare('UPDATE annee_scolaire SET active = 0 WHERE etablissement_id = ?').run(etabId);
      }
      const r = db
        .prepare('INSERT INTO annee_scolaire (etablissement_id, libelle, date_debut, date_fin, active) VALUES (?, ?, ?, ?, ?)')
        .run(etabId, libelle.trim(), date_debut, date_fin, active ? 1 : 0);
      const anneeId = Number(r.lastInsertRowid);

      if (type_decoupage === 'TRIMESTRE') {
        db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Trimestre 1', 'TRIMESTRE', 1, ?, ?)`).run(etabId, anneeId, date_debut, date_debut);
        db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Trimestre 2', 'TRIMESTRE', 2, ?, ?)`).run(etabId, anneeId, date_debut, date_fin);
        db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Trimestre 3', 'TRIMESTRE', 3, ?, ?)`).run(etabId, anneeId, date_fin, date_fin);
      } else {
        db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Semestre 1', 'SEMESTRE', 1, ?, ?)`).run(etabId, anneeId, date_debut, date_fin);
        db.prepare(`INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, 'Semestre 2', 'SEMESTRE', 2, ?, ?)`).run(etabId, anneeId, date_debut, date_fin);
      }
      return db.prepare('SELECT * FROM annee_scolaire WHERE id = ?').get(anneeId);
    })();
    res.status(201).json(created);
  });

  app.post('/api/annees/:id/activer', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const row = db.prepare('SELECT id FROM annee_scolaire WHERE id = ? AND etablissement_id = ?').get(id, etabId);
    if (!row) {
      res.status(404).json({ error: 'Année scolaire introuvable.' });
      return;
    }
    db.transaction(() => {
      db.prepare('UPDATE annee_scolaire SET active = 0 WHERE etablissement_id = ?').run(etabId);
      db.prepare('UPDATE annee_scolaire SET active = 1 WHERE id = ? AND etablissement_id = ?').run(id, etabId);
    })();
    res.json({ ok: true });
  });

  // Periods & Lock/Unlock (F-05, F-37, F-38)
  app.get('/api/periodes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const anneeId = req.query.anneeId ? Number(req.query.anneeId) : null;
    const rows = anneeId
      ? db.prepare('SELECT * FROM periode WHERE etablissement_id = ? AND annee_id = ? ORDER BY ordre ASC').all(etabId, anneeId)
      : db
          .prepare(`
            SELECT p.* FROM periode p
            JOIN annee_scolaire a ON a.id = p.annee_id
            WHERE p.etablissement_id = ? AND a.active = 1
            ORDER BY p.ordre ASC
          `)
          .all(etabId);
    res.json(rows);
  });

  app.post('/api/periodes', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { annee_id, nom, type_decoupage, ordre, date_debut, date_fin } = req.body as {
      annee_id?: number;
      nom?: string;
      type_decoupage?: 'SEMESTRE' | 'TRIMESTRE';
      ordre?: number;
      date_debut?: string;
      date_fin?: string;
    };
    const annee = db.prepare('SELECT id FROM annee_scolaire WHERE id = ? AND etablissement_id = ?').get(annee_id, etabId);
    if (!annee || !nom?.trim()) {
      res.status(400).json({ error: 'Année scolaire ou nom de période invalide.' });
      return;
    }
    const r = db
      .prepare('INSERT INTO periode (etablissement_id, annee_id, nom, type_decoupage, ordre, date_debut, date_fin) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(etabId, annee_id, nom.trim(), type_decoupage === 'TRIMESTRE' ? 'TRIMESTRE' : 'SEMESTRE', Number(ordre ?? 1), date_debut ?? '', date_fin ?? '');
    res.status(201).json(db.prepare('SELECT * FROM periode WHERE id = ?').get(Number(r.lastInsertRowid)));
  });

  app.post('/api/periodes/:id/valider', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const { validee } = req.body as { validee?: boolean };
    const p = db.prepare('SELECT * FROM periode WHERE id = ? AND etablissement_id = ?').get(id, etabId) as { id: number; nom: string; validee: number } | undefined;
    if (!p) {
      res.status(404).json({ error: 'Période introuvable.' });
      return;
    }
    const nextVal = validee === false ? 0 : 1;
    db.prepare('UPDATE periode SET validee = ? WHERE id = ? AND etablissement_id = ?').run(nextVal, id, etabId);
    logAudit({
      etablissementId: etabId,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: nextVal ? 'VALIDATION_PERIODE' : 'ANNULATION_VALIDATION_PERIODE',
      tableCible: 'periode',
      cibleId: id,
      valeurAvant: p.validee ? 'Validée' : 'Provisoire',
      valeurApres: nextVal ? 'Validée' : 'Provisoire',
      details: `${p.nom}`,
    });
    res.json({ ok: true, validee: nextVal });
  });

  app.post('/api/periodes/:id/verrouiller', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const p = db.prepare('SELECT * FROM periode WHERE id = ? AND etablissement_id = ?').get(id, etabId) as { id: number; nom: string } | undefined;
    if (!p) {
      res.status(404).json({ error: 'Période introuvable.' });
      return;
    }
    db.prepare('UPDATE periode SET verrouillee = 1, validee = 1 WHERE id = ? AND etablissement_id = ?').run(id, etabId);
    logAudit({
      etablissementId: etabId,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: 'VERROUILLAGE_PERIODE',
      tableCible: 'periode',
      cibleId: id,
      valeurAvant: 'Ouverte',
      valeurApres: 'Verrouillée et validée',
      details: p.nom,
    });
    res.json({ ok: true, verrouillee: 1, validee: 1 });
  });

  app.post('/api/periodes/:id/deverrouiller', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const { motif } = req.body as { motif?: string };
    if (!motif || motif.trim().length < 5) {
      res.status(400).json({ error: 'Un motif détaillé (minimum 5 caractères) est obligatoire pour tout déverrouillage exceptionnel.' });
      return;
    }
    const p = db.prepare('SELECT * FROM periode WHERE id = ? AND etablissement_id = ?').get(id, etabId) as { id: number; nom: string } | undefined;
    if (!p) {
      res.status(404).json({ error: 'Période introuvable.' });
      return;
    }
    db.prepare('UPDATE periode SET verrouillee = 0 WHERE id = ? AND etablissement_id = ?').run(id, etabId);
    logAudit({
      etablissementId: etabId,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: 'DEVERROUILLAGE_EXCEPTIONNEL',
      tableCible: 'periode',
      cibleId: id,
      valeurAvant: 'Verrouillée',
      valeurApres: 'Déverrouillée',
      details: p.nom,
      motif: motif.trim(),
    });
    res.json({ ok: true, verrouillee: 0 });
  });

  // Niveaux, Séries, Classes, Matières, Programmes (F-06 to F-10)
  app.get('/api/academique/structure', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const anneeIdParam = req.query.anneeId ? Number(req.query.anneeId) : null;
    const activeAnnee = anneeIdParam
      ? db.prepare('SELECT * FROM annee_scolaire WHERE id = ? AND etablissement_id = ?').get(anneeIdParam, etabId)
      : db.prepare('SELECT * FROM annee_scolaire WHERE etablissement_id = ? AND active = 1').get(etabId);

    const anneeId = (activeAnnee as { id: number } | undefined)?.id ?? 0;

    const niveaux = db.prepare('SELECT * FROM niveau WHERE etablissement_id = ? ORDER BY ordre ASC, nom ASC').all(etabId);
    const series = db.prepare('SELECT * FROM serie WHERE etablissement_id = ? ORDER BY code ASC').all(etabId);
    const matieres = db.prepare('SELECT * FROM matiere WHERE etablissement_id = ? ORDER BY nom ASC').all(etabId);
    const programme = db
      .prepare(`
        SELECT pm.*, m.nom AS matiere_nom, m.code AS matiere_code, n.nom AS niveau_nom, s.code AS serie_code
        FROM programme_matiere pm
        JOIN matiere m ON m.id = pm.matiere_id
        JOIN niveau n ON n.id = pm.niveau_id
        LEFT JOIN serie s ON s.id = pm.serie_id
        WHERE pm.etablissement_id = ?
        ORDER BY n.ordre ASC, m.nom ASC
      `)
      .all(etabId);

    const classes = db
      .prepare(`
        SELECT
          c.*,
          n.nom AS niveau_nom, n.cycle,
          s.nom AS serie_nom, s.code AS serie_code,
          u.nom AS prof_principal_nom,
          (SELECT COUNT(*) FROM inscription i JOIN eleve el ON el.id = i.eleve_id WHERE i.classe_id = c.id AND el.archive = 0) AS effectif
        FROM classe c
        JOIN niveau n ON n.id = c.niveau_id
        LEFT JOIN serie s ON s.id = c.serie_id
        LEFT JOIN utilisateur u ON u.id = c.prof_principal_id
        WHERE c.etablissement_id = ? AND c.annee_id = ?
        ORDER BY n.ordre ASC, c.nom ASC
      `)
      .all(etabId, anneeId);

    res.json({
      activeAnnee,
      niveaux,
      series,
      matieres,
      programme,
      classes,
      templates: SENEGAL_TEMPLATES.map((t) => ({
        key: t.key,
        label: t.label,
        cycle: t.cycle,
        description: t.description,
        count: t.items.length,
      })),
    });
  });

  app.post('/api/niveaux', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { nom, cycle, ordre } = req.body as { nom?: string; cycle?: 'COLLEGE' | 'LYCEE'; ordre?: number };
    if (!nom?.trim() || (cycle !== 'COLLEGE' && cycle !== 'LYCEE')) {
      res.status(400).json({ error: 'Nom et cycle (COLLEGE ou LYCEE) requis.' });
      return;
    }
    const r = db
      .prepare('INSERT INTO niveau (etablissement_id, nom, cycle, ordre) VALUES (?, ?, ?, ?)')
      .run(etabId, nom.trim(), cycle, Number(ordre ?? 1));
    res.status(201).json(db.prepare('SELECT * FROM niveau WHERE id = ?').get(Number(r.lastInsertRowid)));
  });

  app.delete('/api/niveaux/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    db.prepare('DELETE FROM niveau WHERE id = ? AND etablissement_id = ?').run(Number(req.params.id), etabId);
    res.json({ ok: true });
  });

  app.post('/api/series', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { nom, code } = req.body as { nom?: string; code?: string };
    if (!nom?.trim() || !code?.trim()) {
      res.status(400).json({ error: 'Nom et code de série requis.' });
      return;
    }
    const r = db
      .prepare('INSERT INTO serie (etablissement_id, nom, code) VALUES (?, ?, ?)')
      .run(etabId, nom.trim(), code.trim().toUpperCase());
    res.status(201).json(db.prepare('SELECT * FROM serie WHERE id = ?').get(Number(r.lastInsertRowid)));
  });

  app.delete('/api/series/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    db.prepare('DELETE FROM serie WHERE id = ? AND etablissement_id = ?').run(Number(req.params.id), etabId);
    res.json({ ok: true });
  });

  app.post('/api/classes', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { annee_id, niveau_id, serie_id, nom, prof_principal_id } = req.body as {
      annee_id?: number;
      niveau_id?: number;
      serie_id?: number | null;
      nom?: string;
      prof_principal_id?: number | null;
    };
    if (!annee_id || !niveau_id || !nom?.trim()) {
      res.status(400).json({ error: 'Année, niveau et nom de classe requis.' });
      return;
    }
    const validAnnee = db.prepare('SELECT id FROM annee_scolaire WHERE id = ? AND etablissement_id = ?').get(annee_id, etabId);
    const validNiv = db.prepare('SELECT id FROM niveau WHERE id = ? AND etablissement_id = ?').get(niveau_id, etabId);
    if (!validAnnee || !validNiv) {
      res.status(400).json({ error: 'Référence année ou niveau invalide.' });
      return;
    }
    const r = db
      .prepare('INSERT INTO classe (etablissement_id, annee_id, niveau_id, serie_id, nom, prof_principal_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(etabId, annee_id, niveau_id, serie_id || null, nom.trim(), prof_principal_id || null);
    res.status(201).json(db.prepare('SELECT * FROM classe WHERE id = ?').get(Number(r.lastInsertRowid)));
  });

  app.put('/api/classes/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const { nom, prof_principal_id } = req.body as { nom?: string; prof_principal_id?: number | null };
    if (!nom?.trim()) {
      res.status(400).json({ error: 'Nom de classe requis.' });
      return;
    }
    db.prepare('UPDATE classe SET nom = ?, prof_principal_id = ? WHERE id = ? AND etablissement_id = ?').run(
      nom.trim(),
      prof_principal_id || null,
      id,
      etabId
    );
    res.json({ ok: true });
  });

  app.delete('/api/classes/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    db.prepare('DELETE FROM classe WHERE id = ? AND etablissement_id = ?').run(Number(req.params.id), etabId);
    res.json({ ok: true });
  });

  app.post('/api/matieres', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { nom, code, categorie } = req.body as { nom?: string; code?: string; categorie?: string };
    if (!nom?.trim() || !code?.trim()) {
      res.status(400).json({ error: 'Nom et code de matière requis.' });
      return;
    }
    const r = db
      .prepare('INSERT INTO matiere (etablissement_id, nom, code, categorie) VALUES (?, ?, ?, ?)')
      .run(etabId, nom.trim(), code.trim().toUpperCase(), categorie?.trim() || 'Générale');
    res.status(201).json(db.prepare('SELECT * FROM matiere WHERE id = ?').get(Number(r.lastInsertRowid)));
  });

  app.post('/api/programme', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { niveau_id, serie_id, matiere_id, coefficient, note_max } = req.body as {
      niveau_id?: number;
      serie_id?: number | null;
      matiere_id?: number;
      coefficient?: number;
      note_max?: number;
    };
    if (!niveau_id || !matiere_id || !coefficient || coefficient <= 0) {
      res.status(400).json({ error: 'Niveau, matière et coefficient positif requis.' });
      return;
    }
    const r = db
      .prepare('INSERT INTO programme_matiere (etablissement_id, niveau_id, serie_id, matiere_id, coefficient, note_max) VALUES (?, ?, ?, ?, ?, ?)')
      .run(etabId, niveau_id, serie_id || null, matiere_id, Number(coefficient), Number(note_max ?? 20));
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  app.put('/api/programme/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const { coefficient, note_max } = req.body as { coefficient?: number; note_max?: number };
    if (!coefficient || coefficient <= 0 || !note_max || note_max <= 0) {
      res.status(400).json({ error: 'Coefficient et note maximale positifs requis.' });
      return;
    }
    db.prepare('UPDATE programme_matiere SET coefficient = ?, note_max = ? WHERE id = ? AND etablissement_id = ?').run(
      Number(coefficient),
      Number(note_max),
      id,
      etabId
    );
    res.json({ ok: true });
  });

  app.delete('/api/programme/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    db.prepare('DELETE FROM programme_matiere WHERE id = ? AND etablissement_id = ?').run(Number(req.params.id), etabId);
    res.json({ ok: true });
  });

  app.post('/api/programme/appliquer-modele', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { templateKey, niveau_id, serie_id } = req.body as {
      templateKey?: string;
      niveau_id?: number;
      serie_id?: number | null;
    };
    if (!templateKey || !niveau_id) {
      res.status(400).json({ error: 'Modèle et niveau requis.' });
      return;
    }
    try {
      const added = applyCurriculumTemplate(db, etabId, templateKey, niveau_id, serie_id || null);
      res.json({ added });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur modèle.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. STUDENTS, ENROLLMENT HISTORY & EXCEL IMPORT (F-11, F-12, F-13)
  // ---------------------------------------------------------------------------
  app.get('/api/eleves', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const classeId = req.query.classeId ? Number(req.query.classeId) : null;
    const includeArchived = req.query.includeArchived === '1';

    const activeAnnee = db
      .prepare('SELECT id FROM annee_scolaire WHERE etablissement_id = ? AND active = 1')
      .get(etabId) as { id: number } | undefined;
    const anneeId = activeAnnee?.id ?? 0;

    let sql = `
      SELECT
        e.*,
        i.id AS inscription_id,
        i.classe_id,
        i.statut AS statut_inscription,
        c.nom AS classe_nom
      FROM eleve e
      LEFT JOIN inscription i ON i.eleve_id = e.id AND i.annee_id = ?
      LEFT JOIN classe c ON c.id = i.classe_id
      WHERE e.etablissement_id = ?
    `;
    const params: Array<number | string> = [anneeId, etabId];

    if (!includeArchived) {
      sql += ' AND e.archive = 0';
    }
    if (classeId) {
      sql += ' AND i.classe_id = ?';
      params.push(classeId);
    }
    sql += ' ORDER BY e.nom ASC, e.prenom ASC';

    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/eleves', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { matricule, nom, prenom, date_naissance, sexe, classe_id, annee_id, statut } = req.body as {
      matricule?: string;
      nom?: string;
      prenom?: string;
      date_naissance?: string;
      sexe?: 'M' | 'F';
      classe_id?: number;
      annee_id?: number;
      statut?: 'NOUVEAU' | 'REDOUBLANT' | 'TRANSFERE' | 'ARRIVE_EN_COURS';
    };

    if (!matricule?.trim() || !nom?.trim() || !prenom?.trim() || !date_naissance || (sexe !== 'M' && sexe !== 'F')) {
      res.status(400).json({ error: 'Matricule, nom, prénom, date de naissance et sexe requis.' });
      return;
    }

    try {
      const eleveId = db.transaction(() => {
        const r = db
          .prepare('INSERT INTO eleve (etablissement_id, matricule, nom, prenom, date_naissance, sexe) VALUES (?, ?, ?, ?, ?, ?)')
          .run(etabId, matricule.trim().toUpperCase(), nom.trim().toUpperCase(), prenom.trim(), date_naissance, sexe);
        const eId = Number(r.lastInsertRowid);

        if (classe_id && annee_id) {
          db.prepare('INSERT INTO inscription (etablissement_id, eleve_id, classe_id, annee_id, statut) VALUES (?, ?, ?, ?, ?)').run(
            etabId,
            eId,
            classe_id,
            annee_id,
            statut || 'NOUVEAU'
          );
        }
        return eId;
      })();

      res.status(201).json(db.prepare('SELECT * FROM eleve WHERE id = ?').get(eleveId));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur création élève.';
      res.status(400).json({ error: msg.includes('UNIQUE') ? 'Ce matricule existe déjà dans cet établissement.' : msg });
    }
  });

  app.put('/api/eleves/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const { matricule, nom, prenom, date_naissance, sexe, classe_id, annee_id, statut } = req.body as {
      matricule?: string;
      nom?: string;
      prenom?: string;
      date_naissance?: string;
      sexe?: 'M' | 'F';
      classe_id?: number;
      annee_id?: number;
      statut?: 'NOUVEAU' | 'REDOUBLANT' | 'TRANSFERE' | 'ARRIVE_EN_COURS';
    };

    if (!matricule?.trim() || !nom?.trim() || !prenom?.trim()) {
      res.status(400).json({ error: 'Matricule, nom et prénom requis.' });
      return;
    }

    try {
      db.transaction(() => {
        db.prepare('UPDATE eleve SET matricule = ?, nom = ?, prenom = ?, date_naissance = ?, sexe = ? WHERE id = ? AND etablissement_id = ?').run(
          matricule.trim().toUpperCase(),
          nom.trim().toUpperCase(),
          prenom.trim(),
          date_naissance ?? '',
          sexe === 'F' ? 'F' : 'M',
          id,
          etabId
        );

        if (classe_id && annee_id) {
          db.prepare(`
            INSERT INTO inscription (etablissement_id, eleve_id, classe_id, annee_id, statut)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(eleve_id, annee_id) DO UPDATE SET
              classe_id = excluded.classe_id,
              statut = excluded.statut
          `).run(etabId, id, classe_id, annee_id, statut || 'NOUVEAU');
        }
      })();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour élève.' });
    }
  });

  app.post('/api/eleves/:id/archiver', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const { archive } = req.body as { archive?: boolean };
    db.prepare('UPDATE eleve SET archive = ? WHERE id = ? AND etablissement_id = ?').run(archive === false ? 0 : 1, id, etabId);
    res.json({ ok: true });
  });

  app.get('/api/eleves/:id/historique', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const rows = db
      .prepare(`
        SELECT i.*, a.libelle AS annee_libelle, c.nom AS classe_nom, n.nom AS niveau_nom
        FROM inscription i
        JOIN annee_scolaire a ON a.id = i.annee_id
        JOIN classe c ON c.id = i.classe_id
        JOIN niveau n ON n.id = c.niveau_id
        WHERE i.eleve_id = ? AND i.etablissement_id = ?
        ORDER BY a.libelle DESC
      `)
      .all(id, etabId);
    res.json(rows);
  });

  app.get('/api/eleves/modele-import', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const activeAnnee = db
      .prepare('SELECT id FROM annee_scolaire WHERE etablissement_id = ? AND active = 1')
      .get(etabId) as { id: number } | undefined;
    const sampleClass = activeAnnee
      ? (db.prepare('SELECT nom FROM classe WHERE etablissement_id = ? AND annee_id = ? LIMIT 1').get(etabId, activeAnnee.id) as { nom: string } | undefined)
      : undefined;

    const wsData = [
      ['matricule', 'nom', 'prenom', 'date_naissance', 'sexe', 'classe', 'statut'],
      ['ETU-2025-201', 'DIOP', 'Mame Gor', '2008-03-14', 'M', sampleClass?.nom ?? 'Terminale S2 A', 'NOUVEAU'],
      ['ETU-2025-202', 'NDIAYE', 'Aïda', '2008-07-22', 'F', sampleClass?.nom ?? 'Terminale S2 A', 'REDOUBLANT'],
    ];
    const buf = await buildXlsxBuffer('Modele_Eleves', wsData);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="modele_import_eleves.xlsx"');
    res.send(buf);
  });

  app.post('/api/eleves/import-preview', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), async (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { fileBase64 } = req.body as { fileBase64?: string };
    if (!fileBase64) {
      res.status(400).json({ error: 'Fichier requis.' });
      return;
    }

    try {
      const cleanBase64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      const buf = Buffer.from(cleanBase64, 'base64');
      const rawRows = await parseSpreadsheetBuffer(buf);

      const activeAnnee = db
        .prepare('SELECT id FROM annee_scolaire WHERE etablissement_id = ? AND active = 1')
        .get(etabId) as { id: number } | undefined;
      if (!activeAnnee) {
        res.status(400).json({ error: 'Aucune année scolaire active.' });
        return;
      }

      const classes = db
        .prepare('SELECT id, nom FROM classe WHERE etablissement_id = ? AND annee_id = ?')
        .all(etabId, activeAnnee.id) as Array<{ id: number; nom: string }>;
      const classByName = new Map(classes.map((c) => [c.nom.trim().toLowerCase(), c]));

      const existingMat = db
        .prepare('SELECT matricule FROM eleve WHERE etablissement_id = ?')
        .all(etabId) as Array<{ matricule: string }>;
      const existingSet = new Set(existingMat.map((m) => m.matricule.trim().toUpperCase()));
      const seenInFile = new Set<string>();

      const preview = rawRows.map((row, idx) => {
        const matricule = String(row.matricule ?? row.Matricule ?? '').trim().toUpperCase();
        const nom = String(row.nom ?? row.Nom ?? '').trim().toUpperCase();
        const prenom = String(row.prenom ?? row.Prenom ?? row['Prénom'] ?? '').trim();
        const date_naissance = String(row.date_naissance ?? row['Date de naissance'] ?? '').trim();
        const sexeRaw = String(row.sexe ?? row.Sexe ?? '').trim().toUpperCase();
        const sexe = sexeRaw === 'F' || sexeRaw === 'FEMININ' || sexeRaw === 'FÉMININ' ? 'F' : sexeRaw === 'M' || sexeRaw === 'MASCULIN' ? 'M' : sexeRaw;
        const classeNom = String(row.classe ?? row.Classe ?? '').trim();
        const statutRaw = String(row.statut ?? row.Statut ?? 'NOUVEAU').trim().toUpperCase();
        const statut = ['NOUVEAU', 'REDOUBLANT', 'TRANSFERE', 'ARRIVE_EN_COURS'].includes(statutRaw) ? statutRaw : 'NOUVEAU';

        const errors: string[] = [];
        if (!matricule) errors.push('Matricule manquant');
        else if (existingSet.has(matricule)) errors.push('Matricule déjà existant dans l\'établissement');
        else if (seenInFile.has(matricule)) errors.push('Matricule en doublon dans le fichier');
        if (matricule) seenInFile.add(matricule);

        if (!nom) errors.push('Nom manquant');
        if (!prenom) errors.push('Prénom manquant');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date_naissance)) errors.push('Date invalide (format YYYY-MM-DD attendu)');
        if (sexe !== 'M' && sexe !== 'F') errors.push('Sexe invalide (M ou F attendu)');
        const matchedClass = classByName.get(classeNom.toLowerCase());
        if (!matchedClass) errors.push(`Classe "${classeNom || 'vide'}" introuvable pour l'année active`);

        return {
          lineNumber: idx + 2,
          matricule,
          nom,
          prenom,
          date_naissance,
          sexe,
          classe: matchedClass?.nom ?? classeNom,
          classe_id: matchedClass?.id ?? null,
          statut,
          valid: errors.length === 0,
          errors,
        };
      });

      res.json({ rows: preview, classes });
    } catch {
      res.status(400).json({ error: 'Impossible de lire le fichier Excel/CSV.' });
    }
  });

  app.post('/api/eleves/import-commit', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { rows } = req.body as {
      rows?: Array<{
        matricule: string;
        nom: string;
        prenom: string;
        date_naissance: string;
        sexe: string;
        classe_id: number | null;
        statut: string;
      }>;
    };

    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Aucune ligne valide à importer.' });
      return;
    }

    const activeAnnee = db
      .prepare('SELECT id FROM annee_scolaire WHERE etablissement_id = ? AND active = 1')
      .get(etabId) as { id: number } | undefined;
    if (!activeAnnee) {
      res.status(400).json({ error: 'Aucune année scolaire active.' });
      return;
    }

    let imported = 0;
    const skipped: Array<{ matricule: string; reason: string }> = [];

    const tx = db.transaction(() => {
      for (const r of rows) {
        const mat = (r.matricule ?? '').trim().toUpperCase();
        const nom = (r.nom ?? '').trim().toUpperCase();
        const prenom = (r.prenom ?? '').trim();
        const dob = (r.date_naissance ?? '').trim();
        const sexe = r.sexe === 'F' ? 'F' : r.sexe === 'M' ? 'M' : '';

        if (!mat || !nom || !prenom || !/^\d{4}-\d{2}-\d{2}$/.test(dob) || !sexe || !r.classe_id) {
          skipped.push({ matricule: mat || '?', reason: 'Données incomplètes ou invalides' });
          continue;
        }
        const exists = db.prepare('SELECT id FROM eleve WHERE etablissement_id = ? AND matricule = ?').get(etabId, mat);
        if (exists) {
          skipped.push({ matricule: mat, reason: 'Matricule déjà existant' });
          continue;
        }
        const validClass = db.prepare('SELECT id FROM classe WHERE id = ? AND etablissement_id = ?').get(r.classe_id, etabId);
        if (!validClass) {
          skipped.push({ matricule: mat, reason: 'Classe invalide' });
          continue;
        }

        const eRes = db
          .prepare('INSERT INTO eleve (etablissement_id, matricule, nom, prenom, date_naissance, sexe) VALUES (?, ?, ?, ?, ?, ?)')
          .run(etabId, mat, nom, prenom, dob, sexe);
        const eleveId = Number(eRes.lastInsertRowid);
        const statut = ['NOUVEAU', 'REDOUBLANT', 'TRANSFERE', 'ARRIVE_EN_COURS'].includes(r.statut) ? r.statut : 'NOUVEAU';
        db.prepare('INSERT INTO inscription (etablissement_id, eleve_id, classe_id, annee_id, statut) VALUES (?, ?, ?, ?, ?)').run(
          etabId,
          eleveId,
          r.classe_id,
          activeAnnee.id,
          statut
        );
        imported++;
      }
    });
    tx();

    res.json({ imported, skipped });
  });

  // ---------------------------------------------------------------------------
  // 5. TEACHERS & ASSIGNMENTS (F-14, F-15)
  // ---------------------------------------------------------------------------
  app.get('/api/enseignants', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const teachers = db
      .prepare(`
        SELECT id, nom, email, telephone, role, actif, created_at
        FROM utilisateur
        WHERE etablissement_id = ? AND role = 'ENSEIGNANT'
        ORDER BY nom ASC
      `)
      .all(etabId);

    const affectations = db
      .prepare(`
        SELECT a.*, c.nom AS classe_nom, m.nom AS matiere_nom, m.code AS matiere_code
        FROM affectation a
        JOIN classe c ON c.id = a.classe_id
        JOIN matiere m ON m.id = a.matiere_id
        WHERE a.etablissement_id = ?
        ORDER BY c.nom ASC, m.nom ASC
      `)
      .all(etabId);

    res.json({ teachers, affectations });
  });

  app.post('/api/enseignants', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { nom, email, telephone, password } = req.body as {
      nom?: string;
      email?: string;
      telephone?: string;
      password?: string;
    };
    if (!nom?.trim() || (!email?.trim() && !telephone?.trim()) || !password || password.length < 6) {
      res.status(400).json({ error: 'Nom, e-mail ou téléphone, et mot de passe (>= 6 car.) requis.' });
      return;
    }
    try {
      const r = db
        .prepare('INSERT INTO utilisateur (etablissement_id, nom, email, telephone, mot_de_passe_hash, role) VALUES (?, ?, ?, ?, ?, \'ENSEIGNANT\')')
        .run(etabId, nom.trim(), email?.trim().toLowerCase() || null, telephone?.trim() || null, hashPassword(password));
      const created = db
        .prepare('SELECT id, nom, email, telephone, role, actif, created_at FROM utilisateur WHERE id = ?')
        .get(Number(r.lastInsertRowid));
      res.status(201).json(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur création enseignant.';
      res.status(400).json({ error: msg.includes('UNIQUE') ? 'Cet e-mail ou téléphone est déjà utilisé.' : msg });
    }
  });

  app.post('/api/enseignants/:id/reset-password', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const { password } = req.body as { password?: string };
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Mot de passe minimum 6 caractères.' });
      return;
    }
    const r = db
      .prepare('UPDATE utilisateur SET mot_de_passe_hash = ? WHERE id = ? AND etablissement_id = ? AND role = \'ENSEIGNANT\'')
      .run(hashPassword(password), id, etabId);
    if (r.changes === 0) {
      res.status(404).json({ error: 'Enseignant introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/affectations', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { enseignant_id, classe_id, matiere_id } = req.body as {
      enseignant_id?: number;
      classe_id?: number;
      matiere_id?: number;
    };
    if (!enseignant_id || !classe_id || !matiere_id) {
      res.status(400).json({ error: 'Enseignant, classe et matière requis.' });
      return;
    }
    const validProf = db.prepare('SELECT id FROM utilisateur WHERE id = ? AND etablissement_id = ?').get(enseignant_id, etabId);
    const validClasse = db.prepare('SELECT id FROM classe WHERE id = ? AND etablissement_id = ?').get(classe_id, etabId);
    const validMatiere = db.prepare('SELECT id FROM matiere WHERE id = ? AND etablissement_id = ?').get(matiere_id, etabId);
    if (!validProf || !validClasse || !validMatiere) {
      res.status(400).json({ error: 'Références invalides.' });
      return;
    }

    db.prepare(`
      INSERT INTO affectation (etablissement_id, enseignant_id, classe_id, matiere_id)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(classe_id, matiere_id) DO UPDATE SET enseignant_id = excluded.enseignant_id
    `).run(etabId, enseignant_id, classe_id, matiere_id);

    res.json({ ok: true });
  });

  app.delete('/api/affectations/:id', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    db.prepare('DELETE FROM affectation WHERE id = ? AND etablissement_id = ?').run(Number(req.params.id), etabId);
    res.json({ ok: true });
  });

  // Teacher's own scoped classes/subjects (F-21)
  app.get('/api/mes-affectations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const activeAnnee = db
      .prepare('SELECT id FROM annee_scolaire WHERE etablissement_id = ? AND active = 1')
      .get(etabId) as { id: number } | undefined;
    const anneeId = activeAnnee?.id ?? 0;

    if (req.user!.role === 'ADMIN_ETABLISSEMENT') {
      const rows = db
        .prepare(`
          SELECT
            c.id AS classe_id, c.nom AS classe_nom, n.cycle,
            m.id AS matiere_id, m.nom AS matiere_nom, m.code AS matiere_code,
            pm.coefficient, pm.note_max,
            u.nom AS enseignant_nom
          FROM classe c
          JOIN niveau n ON n.id = c.niveau_id
          JOIN programme_matiere pm ON pm.niveau_id = c.niveau_id AND (pm.serie_id IS c.serie_id) AND pm.etablissement_id = c.etablissement_id
          JOIN matiere m ON m.id = pm.matiere_id
          LEFT JOIN affectation a ON a.classe_id = c.id AND a.matiere_id = m.id
          LEFT JOIN utilisateur u ON u.id = a.enseignant_id
          WHERE c.etablissement_id = ? AND c.annee_id = ?
          ORDER BY c.nom ASC, m.nom ASC
        `)
        .all(etabId, anneeId);
      res.json(rows);
      return;
    }

    const rows = db
      .prepare(`
        SELECT
          a.classe_id, c.nom AS classe_nom, n.cycle,
          a.matiere_id, m.nom AS matiere_nom, m.code AS matiere_code,
          COALESCE(pm.coefficient, 1) AS coefficient,
          COALESCE(pm.note_max, 20) AS note_max
        FROM affectation a
        JOIN classe c ON c.id = a.classe_id
        JOIN niveau n ON n.id = c.niveau_id
        JOIN matiere m ON m.id = a.matiere_id
        LEFT JOIN programme_matiere pm ON pm.niveau_id = c.niveau_id AND (pm.serie_id IS c.serie_id) AND pm.matiere_id = a.matiere_id
        WHERE a.etablissement_id = ? AND a.enseignant_id = ? AND c.annee_id = ?
        ORDER BY c.nom ASC, m.nom ASC
      `)
      .all(etabId, req.user!.id, anneeId);
    res.json(rows);
  });

  // ---------------------------------------------------------------------------
  // 6. EVALUATIONS & GRADE ENTRY (F-16 to F-21, F-37, F-39)
  // ---------------------------------------------------------------------------
  app.get('/api/evaluations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const classeId = Number(req.query.classeId);
    const matiereId = Number(req.query.matiereId);
    const periodeId = Number(req.query.periodeId);

    if (!classeId || !matiereId || !periodeId) {
      res.status(400).json({ error: 'Classe, matière et période requis.' });
      return;
    }

    if (!assertTeacherAssignmentOrAdmin(req, classeId, matiereId)) {
      res.status(403).json({ error: 'Vous n\'êtes pas affecté(e) à cette classe et cette matière.' });
      return;
    }

    const rows = db
      .prepare(`
        SELECT e.*,
          (SELECT COUNT(*) FROM note n WHERE n.evaluation_id = e.id AND n.statut_note != 'NON_NOTE') AS nb_saisies
        FROM evaluation e
        WHERE e.etablissement_id = ? AND e.classe_id = ? AND e.matiere_id = ? AND e.periode_id = ?
        ORDER BY e.type ASC, e.date ASC, e.id ASC
      `)
      .all(etabId, classeId, matiereId, periodeId);

    res.json(rows);
  });

  app.post('/api/evaluations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { classe_id, matiere_id, periode_id, type, titre, date, note_max } = req.body as {
      classe_id?: number;
      matiere_id?: number;
      periode_id?: number;
      type?: 'DEVOIR' | 'COMPOSITION';
      titre?: string;
      date?: string;
      note_max?: number;
    };

    if (!classe_id || !matiere_id || !periode_id || (type !== 'DEVOIR' && type !== 'COMPOSITION') || !titre?.trim()) {
      res.status(400).json({ error: 'Champs de l\'évaluation incomplets.' });
      return;
    }

    if (!assertTeacherAssignmentOrAdmin(req, classe_id, matiere_id)) {
      res.status(403).json({ error: 'Accès refusé : affectation requise.' });
      return;
    }

    const periode = db
      .prepare('SELECT verrouillee FROM periode WHERE id = ? AND etablissement_id = ?')
      .get(periode_id, etabId) as { verrouillee: number } | undefined;
    if (!periode) {
      res.status(404).json({ error: 'Période introuvable.' });
      return;
    }
    if (periode.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée : impossible de créer une évaluation.' });
      return;
    }

    const nMax = Number(note_max ?? 20);
    if (Number.isNaN(nMax) || nMax <= 0 || nMax > 100) {
      res.status(400).json({ error: 'Note maximale invalide.' });
      return;
    }

    const r = db
      .prepare(`
        INSERT INTO evaluation (etablissement_id, classe_id, matiere_id, periode_id, type, titre, date, note_max, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(etabId, classe_id, matiere_id, periode_id, type, titre.trim(), date || new Date().toISOString().slice(0, 10), nMax, req.user!.id);

    const evalId = Number(r.lastInsertRowid);
    logAudit({
      etablissementId: etabId,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: 'CREATION_EVALUATION',
      tableCible: 'evaluation',
      cibleId: evalId,
      valeurApres: `${titre.trim()} (${type}, /${nMax})`,
      details: `Classe #${classe_id} · Matière #${matiere_id}`,
    });

    res.status(201).json(db.prepare('SELECT * FROM evaluation WHERE id = ?').get(evalId));
  });

  app.delete('/api/evaluations/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const id = Number(req.params.id);
    const ev = db
      .prepare('SELECT * FROM evaluation WHERE id = ? AND etablissement_id = ?')
      .get(id, etabId) as { id: number; classe_id: number; matiere_id: number; periode_id: number; titre: string } | undefined;
    if (!ev) {
      res.status(404).json({ error: 'Évaluation introuvable.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, ev.classe_id, ev.matiere_id)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    const periode = db.prepare('SELECT verrouillee FROM periode WHERE id = ?').get(ev.periode_id) as { verrouillee: number };
    if (periode.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée : suppression impossible.' });
      return;
    }

    db.prepare('DELETE FROM evaluation WHERE id = ? AND etablissement_id = ?').run(id, etabId);
    recalculerClassePeriode(db, etabId, ev.classe_id, ev.periode_id);
    logAudit({
      etablissementId: etabId,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: 'SUPPRESSION_EVALUATION',
      tableCible: 'evaluation',
      cibleId: id,
      valeurAvant: ev.titre,
      details: `Suppression évaluation et recalcul de la classe`,
    });
    res.json({ ok: true });
  });

  app.get('/api/evaluations/:id/notes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const evalId = Number(req.params.id);
    const ev = db
      .prepare(`
        SELECT ev.*, c.nom AS classe_nom, c.annee_id, m.nom AS matiere_nom, p.nom AS periode_nom, p.verrouillee
        FROM evaluation ev
        JOIN classe c ON c.id = ev.classe_id
        JOIN matiere m ON m.id = ev.matiere_id
        JOIN periode p ON p.id = ev.periode_id
        WHERE ev.id = ? AND ev.etablissement_id = ?
      `)
      .get(evalId, etabId) as
      | {
          id: number;
          classe_id: number;
          matiere_id: number;
          periode_id: number;
          annee_id: number;
          note_max: number;
          verrouillee: number;
        }
      | undefined;

    if (!ev) {
      res.status(404).json({ error: 'Évaluation introuvable.' });
      return;
    }

    if (!assertTeacherAssignmentOrAdmin(req, ev.classe_id, ev.matiere_id)) {
      res.status(403).json({ error: 'Vous n\'êtes pas autorisé(e) à consulter ces notes.' });
      return;
    }

    const rows = db
      .prepare(`
        SELECT
          i.id AS inscription_id,
          i.statut AS statut_inscription,
          el.matricule, el.nom, el.prenom, el.sexe,
          n.id AS note_id,
          n.valeur,
          COALESCE(n.statut_note, 'NON_NOTE') AS statut_note,
          n.updated_at
        FROM inscription i
        JOIN eleve el ON el.id = i.eleve_id
        LEFT JOIN note n ON n.evaluation_id = ? AND n.inscription_id = i.id
        WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND el.archive = 0
        ORDER BY el.nom ASC, el.prenom ASC
      `)
      .all(evalId, etabId, ev.classe_id, ev.annee_id);

    res.json({ evaluation: ev, eleves: rows });
  });

  app.put('/api/evaluations/:id/notes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const evalId = Number(req.params.id);
    const ev = db
      .prepare(`
        SELECT ev.*, c.nom AS classe_nom, m.nom AS matiere_nom, p.verrouillee
        FROM evaluation ev
        JOIN classe c ON c.id = ev.classe_id
        JOIN matiere m ON m.id = ev.matiere_id
        JOIN periode p ON p.id = ev.periode_id
        WHERE ev.id = ? AND ev.etablissement_id = ?
      `)
      .get(evalId, etabId) as
      | {
          id: number;
          classe_id: number;
          matiere_id: number;
          periode_id: number;
          titre: string;
          classe_nom: string;
          matiere_nom: string;
          note_max: number;
          verrouillee: number;
        }
      | undefined;

    if (!ev) {
      res.status(404).json({ error: 'Évaluation introuvable.' });
      return;
    }

    if (!assertTeacherAssignmentOrAdmin(req, ev.classe_id, ev.matiere_id)) {
      res.status(403).json({ error: 'Accès refusé : vous ne pouvez saisir que vos affectations.' });
      return;
    }

    if (ev.verrouillee) {
      res.status(403).json({ error: 'Cette période est verrouillée. Aucune modification de note n\'est autorisée.' });
      return;
    }

    const { notes } = req.body as {
      notes?: Array<{
        inscription_id: number;
        valeur: number | null;
        statut_note: 'SAISIE' | 'ABSENT' | 'NON_NOTE' | 'DISPENSE';
      }>;
    };

    if (!Array.isArray(notes)) {
      res.status(400).json({ error: 'Format de notes invalide.' });
      return;
    }

    // Validate all values before saving
    for (const item of notes) {
      if (item.statut_note === 'SAISIE') {
        if (item.valeur === null || item.valeur === undefined || Number.isNaN(Number(item.valeur))) {
          res.status(400).json({ error: 'Valeur numérique requise pour une note saisie.' });
          return;
        }
        const v = Number(item.valeur);
        if (v < 0 || v > ev.note_max) {
          res.status(400).json({ error: `Note hors limites : ${v} doit être comprise entre 0 et ${ev.note_max}.` });
          return;
        }
      }
    }

    const getExisting = db.prepare(`
      SELECT n.valeur, n.statut_note, el.nom || ' ' || el.prenom AS eleve_nom
      FROM inscription i
      JOIN eleve el ON el.id = i.eleve_id
      LEFT JOIN note n ON n.evaluation_id = ? AND n.inscription_id = i.id
      WHERE i.id = ? AND i.etablissement_id = ? AND i.classe_id = ?
    `);

    const upsert = db.prepare(`
      INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(evaluation_id, inscription_id) DO UPDATE SET
        valeur = excluded.valeur,
        statut_note = excluded.statut_note,
        updated_by = excluded.updated_by,
        updated_at = datetime('now')
    `);

    const fmtVal = (v: number | null | undefined, st: string | null | undefined) => {
      if (!st || st === 'NON_NOTE') return 'Vide';
      if (st === 'ABSENT') return 'Absent';
      if (st === 'DISPENSE') return 'Dispensé';
      return v !== null && v !== undefined ? String(v) : 'Vide';
    };

    let updatedCount = 0;
    const tx = db.transaction(() => {
      for (const item of notes) {
        const prev = getExisting.get(evalId, item.inscription_id, etabId, ev.classe_id) as
          | { valeur: number | null; statut_note: string | null; eleve_nom: string }
          | undefined;
        if (!prev) continue;

        const cleanVal = item.statut_note === 'SAISIE' ? Number(item.valeur) : null;
        const cleanStatut = item.statut_note;

        const beforeStr = fmtVal(prev.valeur, prev.statut_note);
        const afterStr = fmtVal(cleanVal, cleanStatut);

        if (beforeStr !== afterStr) {
          upsert.run(etabId, evalId, item.inscription_id, cleanVal, cleanStatut, req.user!.id);
          updatedCount++;
          logAudit({
            etablissementId: etabId,
            utilisateurId: req.user!.id,
            utilisateurNom: req.user!.nom,
            action: prev.statut_note ? 'MODIFICATION_NOTE' : 'SAISIE_NOTE',
            tableCible: 'note',
            cibleId: `${evalId}:${item.inscription_id}`,
            details: `${ev.classe_nom} · ${ev.matiere_nom} · ${ev.titre} · ${prev.eleve_nom}`,
            valeurAvant: beforeStr,
            valeurApres: afterStr,
          });
        }
      }
    });
    tx();

    recalculerClassePeriode(db, etabId, ev.classe_id, ev.periode_id);
    res.json({ ok: true, updatedCount });
  });

  // Grade Excel template & import (F-20)
  app.get('/api/evaluations/:id/modele-notes', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const evalId = Number(req.params.id);
    const ev = db
      .prepare(`
        SELECT ev.*, c.annee_id, c.nom AS classe_nom, m.code AS matiere_code
        FROM evaluation ev
        JOIN classe c ON c.id = ev.classe_id
        JOIN matiere m ON m.id = ev.matiere_id
        WHERE ev.id = ? AND ev.etablissement_id = ?
      `)
      .get(evalId, etabId) as { classe_id: number; matiere_id: number; annee_id: number; classe_nom: string; matiere_code: string } | undefined;
    if (!ev || !assertTeacherAssignmentOrAdmin(req, ev.classe_id, ev.matiere_id)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    const students = db
      .prepare(`
        SELECT el.matricule, el.nom, el.prenom, n.valeur, n.statut_note
        FROM inscription i
        JOIN eleve el ON el.id = i.eleve_id
        LEFT JOIN note n ON n.evaluation_id = ? AND n.inscription_id = i.id
        WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND el.archive = 0
        ORDER BY el.nom ASC, el.prenom ASC
      `)
      .all(evalId, etabId, ev.classe_id, ev.annee_id) as Array<{
      matricule: string;
      nom: string;
      prenom: string;
      valeur: number | null;
      statut_note: string | null;
    }>;

    const aoa: Array<Array<string | number>> = [['matricule', 'nom', 'prenom', 'note (ou ABS / DISP)']];
    for (const s of students) {
      let val: string | number = '';
      if (s.statut_note === 'ABSENT') val = 'ABS';
      else if (s.statut_note === 'DISPENSE') val = 'DISP';
      else if (s.statut_note === 'SAISIE' && s.valeur !== null) val = s.valeur;
      aoa.push([s.matricule, s.nom, s.prenom, val]);
    }
    const buf = await buildXlsxBuffer('Notes', aoa);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="notes_${ev.classe_nom}_${ev.matiere_code}.xlsx"`);
    res.send(buf);
  });

  app.post('/api/evaluations/:id/import-notes', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const evalId = Number(req.params.id);
    const { fileBase64 } = req.body as { fileBase64?: string };
    const ev = db
      .prepare(`
        SELECT ev.*, c.annee_id, p.verrouillee
        FROM evaluation ev
        JOIN classe c ON c.id = ev.classe_id
        JOIN periode p ON p.id = ev.periode_id
        WHERE ev.id = ? AND ev.etablissement_id = ?
      `)
      .get(evalId, etabId) as { id: number; classe_id: number; matiere_id: number; periode_id: number; annee_id: number; note_max: number; verrouillee: number } | undefined;

    if (!ev || !assertTeacherAssignmentOrAdmin(req, ev.classe_id, ev.matiere_id)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    if (ev.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée.' });
      return;
    }
    if (!fileBase64) {
      res.status(400).json({ error: 'Fichier requis.' });
      return;
    }

    try {
      const cleanBase64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      const rows = await parseSpreadsheetBuffer(Buffer.from(cleanBase64, 'base64'));

      const roster = db
        .prepare(`
          SELECT i.id AS inscription_id, el.matricule
          FROM inscription i
          JOIN eleve el ON el.id = i.eleve_id
          WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ?
        `)
        .all(etabId, ev.classe_id, ev.annee_id) as Array<{ inscription_id: number; matricule: string }>;
      const inscByMat = new Map(roster.map((r) => [r.matricule.trim().toUpperCase(), r.inscription_id]));

      const upsert = db.prepare(`
        INSERT INTO note (etablissement_id, evaluation_id, inscription_id, valeur, statut_note, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(evaluation_id, inscription_id) DO UPDATE SET
          valeur = excluded.valeur, statut_note = excluded.statut_note, updated_by = excluded.updated_by, updated_at = datetime('now')
      `);

      let imported = 0;
      const errors: string[] = [];

      db.transaction(() => {
        rows.forEach((row, idx) => {
          const mat = String(row.matricule ?? row.Matricule ?? '').trim().toUpperCase();
          const inscId = inscByMat.get(mat);
          if (!inscId) {
            errors.push(`Ligne ${idx + 2} : matricule "${mat}" introuvable dans cette classe.`);
            return;
          }
          const rawVal = String(
            row['note (ou ABS / DISP)'] ?? row.note ?? row.Note ?? row.valeur ?? ''
          )
            .trim()
            .replace(',', '.')
            .toUpperCase();

          if (rawVal === '') return;
          if (rawVal === 'ABS' || rawVal === 'ABSENT') {
            upsert.run(etabId, evalId, inscId, null, 'ABSENT', req.user!.id);
            imported++;
          } else if (rawVal === 'DISP' || rawVal === 'DISPENSE' || rawVal === 'DISPENSÉ') {
            upsert.run(etabId, evalId, inscId, null, 'DISPENSE', req.user!.id);
            imported++;
          } else {
            const num = Number(rawVal);
            if (Number.isNaN(num) || num < 0 || num > ev.note_max) {
              errors.push(`Ligne ${idx + 2} (${mat}) : note "${rawVal}" hors bornes [0, ${ev.note_max}].`);
              return;
            }
            upsert.run(etabId, evalId, inscId, num, 'SAISIE', req.user!.id);
            imported++;
          }
        });
      })();

      recalculerClassePeriode(db, etabId, ev.classe_id, ev.periode_id);
      logAudit({
        etablissementId: etabId,
        utilisateurId: req.user!.id,
        utilisateurNom: req.user!.nom,
        action: 'IMPORT_EXCEL_NOTES',
        tableCible: 'evaluation',
        cibleId: evalId,
        details: `${imported} note(s) importée(s) via Excel`,
      });
      res.json({ imported, errors });
    } catch {
      res.status(400).json({ error: 'Erreur lors de la lecture du fichier Excel.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 7. RESULTS, APPRECIATIONS & ABSENCES (F-22 to F-31)
  // ---------------------------------------------------------------------------
  app.get('/api/resultats/classe/:classeId/periode/:periodeId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const classeId = Number(req.params.classeId);
    const periodeId = Number(req.params.periodeId);

    const classe = db
      .prepare(`
        SELECT c.*, n.nom AS niveau_nom, n.cycle, s.nom AS serie_nom, a.libelle AS annee_libelle
        FROM classe c
        JOIN niveau n ON n.id = c.niveau_id
        LEFT JOIN serie s ON s.id = c.serie_id
        JOIN annee_scolaire a ON a.id = c.annee_id
        WHERE c.id = ? AND c.etablissement_id = ?
      `)
      .get(classeId, etabId) as { id: number; annee_id: number; prof_principal_id: number | null; niveau_id: number; serie_id: number | null } | undefined;

    const periode = db
      .prepare('SELECT * FROM periode WHERE id = ? AND etablissement_id = ?')
      .get(periodeId, etabId);

    if (!classe || !periode) {
      res.status(404).json({ error: 'Classe ou période introuvable.' });
      return;
    }

    // Check teacher access: admin, prof principal of class, or assigned to at least 1 subject in this class
    if (req.user!.role === 'ENSEIGNANT') {
      const assigned = db
        .prepare('SELECT matiere_id FROM affectation WHERE etablissement_id = ? AND enseignant_id = ? AND classe_id = ?')
        .all(etabId, req.user!.id, classeId) as Array<{ matiere_id: number }>;
      if (assigned.length === 0 && classe.prof_principal_id !== req.user!.id) {
        res.status(403).json({ error: 'Accès refusé à cette classe.' });
        return;
      }
    }

    const prog = (
      classe.serie_id
        ? db.prepare(`
            SELECT pm.matiere_id, pm.coefficient, m.nom AS matiere_nom, m.code AS matiere_code
            FROM programme_matiere pm
            JOIN matiere m ON m.id = pm.matiere_id
            WHERE pm.etablissement_id = ? AND pm.niveau_id = ? AND pm.serie_id = ?
            ORDER BY m.nom ASC
          `).all(etabId, classe.niveau_id, classe.serie_id)
        : db.prepare(`
            SELECT pm.matiere_id, pm.coefficient, m.nom AS matiere_nom, m.code AS matiere_code
            FROM programme_matiere pm
            JOIN matiere m ON m.id = pm.matiere_id
            WHERE pm.etablissement_id = ? AND pm.niveau_id = ? AND pm.serie_id IS NULL
            ORDER BY m.nom ASC
          `).all(etabId, classe.niveau_id)
    ) as Array<{ matiere_id: number; coefficient: number; matiere_nom: string; matiere_code: string }>;

    const eleves = db
      .prepare(`
        SELECT
          i.id AS inscription_id, i.statut AS statut_inscription,
          el.id AS eleve_id, el.matricule, el.nom, el.prenom, el.sexe,
          rp.moyenne_generale, rp.total_points, rp.total_coefficients, rp.rang, rp.effectif,
          rp.mention, rp.appreciation_conseil, rp.decision_conseil,
          COALESCE(ab.heures_justifiees, 0) AS heures_justifiees,
          COALESCE(ab.heures_non_justifiees, 0) AS heures_non_justifiees,
          COALESCE(ab.retards, 0) AS retards
        FROM inscription i
        JOIN eleve el ON el.id = i.eleve_id
        LEFT JOIN resultat_periode rp ON rp.inscription_id = i.id AND rp.periode_id = ?
        LEFT JOIN absence ab ON ab.inscription_id = i.id AND ab.periode_id = ?
        WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND el.archive = 0
        ORDER BY COALESCE(rp.rang, 9999) ASC, el.nom ASC, el.prenom ASC
      `)
      .all(periodeId, periodeId, etabId, classeId, classe.annee_id);

    const matieresRes = db
      .prepare(`
        SELECT rm.*
        FROM resultat_matiere rm
        JOIN inscription i ON i.id = rm.inscription_id
        WHERE rm.etablissement_id = ? AND i.classe_id = ? AND rm.periode_id = ?
      `)
      .all(etabId, classeId, periodeId);

    const teacherAffectations =
      req.user!.role === 'ENSEIGNANT'
        ? (db
            .prepare('SELECT matiere_id FROM affectation WHERE etablissement_id = ? AND enseignant_id = ? AND classe_id = ?')
            .all(etabId, req.user!.id, classeId) as Array<{ matiere_id: number }>).map((a) => a.matiere_id)
        : prog.map((p) => p.matiere_id);

    res.json({
      classe,
      periode,
      programme: prog,
      eleves,
      resultatsMatiere: matieresRes,
      editableMatieres: teacherAffectations,
      canEditConseil: req.user!.role === 'ADMIN_ETABLISSEMENT' || classe.prof_principal_id === req.user!.id,
    });
  });

  app.post('/api/resultats/recalculer', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { classe_id, periode_id } = req.body as { classe_id?: number; periode_id?: number };
    if (!classe_id || !periode_id) {
      res.status(400).json({ error: 'Classe et période requis.' });
      return;
    }
    recalculerClassePeriode(db, etabId, classe_id, periode_id);
    res.json({ ok: true });
  });

  app.put('/api/resultats/appreciation-matiere', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { classe_id, matiere_id, periode_id, items } = req.body as {
      classe_id?: number;
      matiere_id?: number;
      periode_id?: number;
      items?: Array<{ inscription_id: number; appreciation: string }>;
    };
    if (!classe_id || !matiere_id || !periode_id || !Array.isArray(items)) {
      res.status(400).json({ error: 'Paramètres invalides.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, classe_id, matiere_id)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    const periode = db.prepare('SELECT verrouillee FROM periode WHERE id = ? AND etablissement_id = ?').get(periode_id, etabId) as
      | { verrouillee: number }
      | undefined;
    if (!periode || periode.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée ou introuvable.' });
      return;
    }

    const upd = db.prepare(`
      UPDATE resultat_matiere SET appreciation = ?
      WHERE etablissement_id = ? AND inscription_id = ? AND matiere_id = ? AND periode_id = ?
    `);
    db.transaction(() => {
      for (const item of items) {
        upd.run((item.appreciation ?? '').trim(), etabId, item.inscription_id, matiere_id, periode_id);
      }
    })();
    res.json({ ok: true });
  });

  app.put('/api/resultats/conseil-classe', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { classe_id, periode_id, items } = req.body as {
      classe_id?: number;
      periode_id?: number;
      items?: Array<{
        inscription_id: number;
        appreciation_conseil: string;
        decision_conseil: string;
        heures_justifiees: number;
        heures_non_justifiees: number;
        retards: number;
      }>;
    };
    if (!classe_id || !periode_id || !Array.isArray(items)) {
      res.status(400).json({ error: 'Paramètres invalides.' });
      return;
    }
    const isAllowed = req.user!.role === 'ADMIN_ETABLISSEMENT' || isProfPrincipalOf(req.user!.id, classe_id, etabId);
    if (!isAllowed) {
      res.status(403).json({ error: 'Réservé à l\'administration ou au professeur principal de la classe.' });
      return;
    }
    const periode = db.prepare('SELECT verrouillee FROM periode WHERE id = ? AND etablissement_id = ?').get(periode_id, etabId) as
      | { verrouillee: number }
      | undefined;
    if (!periode || periode.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée ou introuvable.' });
      return;
    }

    const updRes = db.prepare(`
      UPDATE resultat_periode SET appreciation_conseil = ?, decision_conseil = ?
      WHERE etablissement_id = ? AND inscription_id = ? AND periode_id = ?
    `);
    const upsertAbs = db.prepare(`
      INSERT INTO absence (etablissement_id, inscription_id, periode_id, heures_justifiees, heures_non_justifiees, retards)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(inscription_id, periode_id) DO UPDATE SET
        heures_justifiees = excluded.heures_justifiees,
        heures_non_justifiees = excluded.heures_non_justifiees,
        retards = excluded.retards
    `);

    db.transaction(() => {
      for (const item of items) {
        updRes.run(
          (item.appreciation_conseil ?? '').trim(),
          (item.decision_conseil ?? '').trim(),
          etabId,
          item.inscription_id,
          periode_id
        );
        upsertAbs.run(
          etabId,
          item.inscription_id,
          periode_id,
          Math.max(0, Number(item.heures_justifiees || 0)),
          Math.max(0, Number(item.heures_non_justifiees || 0)),
          Math.max(0, Math.round(Number(item.retards || 0)))
        );
      }
    })();
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 7B. COURSE ATTENDANCE / ROLL CALL PER SUBJECT SESSION
  // ---------------------------------------------------------------------------
  app.get('/api/cours/seances', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const classeId = Number(req.query.classeId);
    const matiereId = Number(req.query.matiereId);
    const periodeId = Number(req.query.periodeId);

    if (!classeId || !matiereId || !periodeId) {
      res.status(400).json({ error: 'Classe, matière et période requis.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, classeId, matiereId)) {
      res.status(403).json({ error: 'Vous n\'êtes pas affecté(e) à ce cours.' });
      return;
    }

    const rows = db
      .prepare(`
        SELECT sc.*,
          u.nom AS enseignant_nom,
          (SELECT COUNT(*) FROM absence_cours ac WHERE ac.seance_id = sc.id AND ac.statut IN ('ABSENT_NJ', 'ABSENT_J')) AS nb_absents,
          (SELECT COUNT(*) FROM absence_cours ac WHERE ac.seance_id = sc.id AND ac.statut = 'RETARD') AS nb_retards
        FROM seance_cours sc
        LEFT JOIN utilisateur u ON u.id = sc.enseignant_id
        WHERE sc.etablissement_id = ? AND sc.classe_id = ? AND sc.matiere_id = ? AND sc.periode_id = ?
        ORDER BY sc.date_cours DESC, sc.id DESC
      `)
      .all(etabId, classeId, matiereId, periodeId);

    res.json(rows);
  });

  app.get('/api/cours/recapitulatif', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const classeId = Number(req.query.classeId);
    const matiereId = Number(req.query.matiereId);
    const periodeId = Number(req.query.periodeId);

    if (!classeId || !matiereId || !periodeId) {
      res.status(400).json({ error: 'Classe, matière et période requis.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, classeId, matiereId)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    const classe = db
      .prepare('SELECT annee_id FROM classe WHERE id = ? AND etablissement_id = ?')
      .get(classeId, etabId) as { annee_id: number } | undefined;
    if (!classe) {
      res.status(404).json({ error: 'Classe introuvable.' });
      return;
    }

    const rows = db
      .prepare(`
        SELECT
          i.id AS inscription_id,
          el.matricule, el.nom, el.prenom,
          COALESCE(SUM(CASE WHEN ac.statut = 'ABSENT_NJ' THEN ac.duree_heures ELSE 0 END), 0) AS heures_nj_cours,
          COALESCE(SUM(CASE WHEN ac.statut = 'ABSENT_J' THEN ac.duree_heures ELSE 0 END), 0) AS heures_j_cours,
          COALESCE(SUM(CASE WHEN ac.statut = 'RETARD' THEN 1 ELSE 0 END), 0) AS retards_cours
        FROM inscription i
        JOIN eleve el ON el.id = i.eleve_id
        LEFT JOIN seance_cours sc ON sc.etablissement_id = i.etablissement_id AND sc.classe_id = i.classe_id AND sc.matiere_id = ? AND sc.periode_id = ?
        LEFT JOIN absence_cours ac ON ac.seance_id = sc.id AND ac.inscription_id = i.id
        WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND el.archive = 0
        GROUP BY i.id, el.matricule, el.nom, el.prenom
        ORDER BY el.nom ASC, el.prenom ASC
      `)
      .all(matiereId, periodeId, etabId, classeId, classe.annee_id);

    res.json(rows);
  });

  app.get('/api/cours/seances/:id/appel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const seanceId = Number(req.params.id);
    const sc = db
      .prepare(`
        SELECT sc.*, c.nom AS classe_nom, c.annee_id, m.nom AS matiere_nom, p.nom AS periode_nom, p.verrouillee
        FROM seance_cours sc
        JOIN classe c ON c.id = sc.classe_id
        JOIN matiere m ON m.id = sc.matiere_id
        JOIN periode p ON p.id = sc.periode_id
        WHERE sc.id = ? AND sc.etablissement_id = ?
      `)
      .get(seanceId, etabId) as
      | {
          id: number;
          classe_id: number;
          matiere_id: number;
          periode_id: number;
          annee_id: number;
          duree_heures: number;
          verrouillee: number;
        }
      | undefined;

    if (!sc) {
      res.status(404).json({ error: 'Séance de cours introuvable.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, sc.classe_id, sc.matiere_id)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    const eleves = db
      .prepare(`
        SELECT
          i.id AS inscription_id,
          el.matricule, el.nom, el.prenom, el.sexe,
          COALESCE(ac.statut, 'PRESENT') AS statut,
          COALESCE(ac.duree_heures, 0) AS duree_heures,
          COALESCE(ac.commentaire, '') AS commentaire
        FROM inscription i
        JOIN eleve el ON el.id = i.eleve_id
        LEFT JOIN absence_cours ac ON ac.seance_id = ? AND ac.inscription_id = i.id
        WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND el.archive = 0
        ORDER BY el.nom ASC, el.prenom ASC
      `)
      .all(seanceId, etabId, sc.classe_id, sc.annee_id);

    res.json({ seance: sc, eleves });
  });

  app.post('/api/cours/seances', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { classe_id, matiere_id, periode_id, date_cours, heure_debut, duree_heures, theme, presences } = req.body as {
      classe_id?: number;
      matiere_id?: number;
      periode_id?: number;
      date_cours?: string;
      heure_debut?: string;
      duree_heures?: number;
      theme?: string;
      presences?: Array<{
        inscription_id: number;
        statut: 'PRESENT' | 'ABSENT_NJ' | 'ABSENT_J' | 'RETARD';
        duree_heures?: number;
        commentaire?: string;
      }>;
    };

    if (!classe_id || !matiere_id || !periode_id || !date_cours) {
      res.status(400).json({ error: 'Classe, matière, période et date du cours requis.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, classe_id, matiere_id)) {
      res.status(403).json({ error: 'Vous n\'êtes pas affecté(e) à ce cours.' });
      return;
    }
    const periode = db
      .prepare('SELECT verrouillee FROM periode WHERE id = ? AND etablissement_id = ?')
      .get(periode_id, etabId) as { verrouillee: number } | undefined;
    if (!periode || periode.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée ou introuvable.' });
      return;
    }

    const duree = Math.max(0.5, Math.min(8, Number(duree_heures ?? 2)));
    const seanceId = db.transaction(() => {
      const r = db
        .prepare(`
          INSERT INTO seance_cours (etablissement_id, classe_id, matiere_id, periode_id, enseignant_id, date_cours, heure_debut, duree_heures, theme)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          etabId,
          classe_id,
          matiere_id,
          periode_id,
          req.user!.id,
          date_cours,
          (heure_debut ?? '').trim(),
          duree,
          (theme ?? '').trim()
        );
      const id = Number(r.lastInsertRowid);

      if (Array.isArray(presences) && presences.length > 0) {
        const insAbs = db.prepare(`
          INSERT INTO absence_cours (etablissement_id, seance_id, inscription_id, statut, duree_heures, commentaire)
          VALUES (?, ?, ?, ?, ?, ?)
        `);
        for (const p of presences) {
          const validStatut = ['PRESENT', 'ABSENT_NJ', 'ABSENT_J', 'RETARD'].includes(p.statut) ? p.statut : 'PRESENT';
          const h = validStatut === 'ABSENT_NJ' || validStatut === 'ABSENT_J' ? Number(p.duree_heures ?? duree) : 0;
          insAbs.run(etabId, id, p.inscription_id, validStatut, h, (p.commentaire ?? '').trim());
        }
      }
      return id;
    })();

    recalculerAbsencesClassePeriode(db, etabId, classe_id, periode_id);
    logAudit({
      etablissementId: etabId,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: 'APPEL_COURS',
      tableCible: 'seance_cours',
      cibleId: seanceId,
      details: `Cours du ${date_cours} (${duree}h) · Classe #${classe_id} · Matière #${matiere_id}`,
    });

    res.status(201).json(db.prepare('SELECT * FROM seance_cours WHERE id = ?').get(seanceId));
  });

  app.put('/api/cours/seances/:id/appel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const seanceId = Number(req.params.id);
    const sc = db
      .prepare(`
        SELECT sc.*, p.verrouillee
        FROM seance_cours sc
        JOIN periode p ON p.id = sc.periode_id
        WHERE sc.id = ? AND sc.etablissement_id = ?
      `)
      .get(seanceId, etabId) as
      | { id: number; classe_id: number; matiere_id: number; periode_id: number; duree_heures: number; verrouillee: number }
      | undefined;

    if (!sc) {
      res.status(404).json({ error: 'Séance introuvable.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, sc.classe_id, sc.matiere_id)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    if (sc.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée : modification impossible.' });
      return;
    }

    const { duree_heures, theme, heure_debut, presences } = req.body as {
      duree_heures?: number;
      theme?: string;
      heure_debut?: string;
      presences?: Array<{
        inscription_id: number;
        statut: 'PRESENT' | 'ABSENT_NJ' | 'ABSENT_J' | 'RETARD';
        duree_heures?: number;
        commentaire?: string;
      }>;
    };

    const duree = Math.max(0.5, Math.min(8, Number(duree_heures ?? sc.duree_heures)));
    const upsert = db.prepare(`
      INSERT INTO absence_cours (etablissement_id, seance_id, inscription_id, statut, duree_heures, commentaire)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(seance_id, inscription_id) DO UPDATE SET
        statut = excluded.statut,
        duree_heures = excluded.duree_heures,
        commentaire = excluded.commentaire
    `);

    db.transaction(() => {
      db.prepare('UPDATE seance_cours SET duree_heures = ?, theme = ?, heure_debut = ? WHERE id = ? AND etablissement_id = ?').run(
        duree,
        (theme ?? '').trim(),
        (heure_debut ?? '').trim(),
        seanceId,
        etabId
      );
      if (Array.isArray(presences)) {
        for (const p of presences) {
          const validStatut = ['PRESENT', 'ABSENT_NJ', 'ABSENT_J', 'RETARD'].includes(p.statut) ? p.statut : 'PRESENT';
          const h = validStatut === 'ABSENT_NJ' || validStatut === 'ABSENT_J' ? Number(p.duree_heures ?? duree) : 0;
          upsert.run(etabId, seanceId, p.inscription_id, validStatut, h, (p.commentaire ?? '').trim());
        }
      }
    })();

    recalculerAbsencesClassePeriode(db, etabId, sc.classe_id, sc.periode_id);
    logAudit({
      etablissementId: etabId,
      utilisateurId: req.user!.id,
      utilisateurNom: req.user!.nom,
      action: 'MAJ_APPEL_COURS',
      tableCible: 'seance_cours',
      cibleId: seanceId,
      details: `Mise à jour appel séance #${seanceId}`,
    });
    res.json({ ok: true });
  });

  app.delete('/api/cours/seances/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const seanceId = Number(req.params.id);
    const sc = db
      .prepare(`
        SELECT sc.*, p.verrouillee
        FROM seance_cours sc
        JOIN periode p ON p.id = sc.periode_id
        WHERE sc.id = ? AND sc.etablissement_id = ?
      `)
      .get(seanceId, etabId) as
      | { id: number; classe_id: number; matiere_id: number; periode_id: number; verrouillee: number }
      | undefined;

    if (!sc) {
      res.status(404).json({ error: 'Séance introuvable.' });
      return;
    }
    if (!assertTeacherAssignmentOrAdmin(req, sc.classe_id, sc.matiere_id)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    if (sc.verrouillee) {
      res.status(403).json({ error: 'Période verrouillée.' });
      return;
    }

    db.prepare('DELETE FROM seance_cours WHERE id = ? AND etablissement_id = ?').run(seanceId, etabId);
    recalculerAbsencesClassePeriode(db, etabId, sc.classe_id, sc.periode_id);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 8. BULLETINS PDF (INDIVIDUAL, PREVIEW & ASYNC BATCH), EXCEL EXPORT, AUDIT, CDP EXPORT
  // ---------------------------------------------------------------------------
  app.get('/api/bulletins/apercu-modele', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), async (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const styleRaw = typeof req.query.style === 'string' ? req.query.style : '';
    const style = ['CLASSIQUE', 'MODERNE', 'COMPACT', 'PRESTIGE'].includes(styleRaw)
      ? (styleRaw as BulletinStyle)
      : undefined;
    const couleur = typeof req.query.couleur === 'string' ? req.query.couleur : undefined;
    const modele = req.query.modele === 'COLLEGE' || req.query.modele === 'LYCEE' ? req.query.modele : undefined;

    try {
      const pdfBuf = await generatePreviewBulletinBuffer(db, etabId, { style, couleur, modele });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline; filename="Apercu_Bulletin_SamaBulletin.pdf"');
      res.send(pdfBuf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur aperçu PDF.' });
    }
  });

  app.get('/api/bulletins/eleve/:inscriptionId/periode/:periodeId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const inscriptionId = Number(req.params.inscriptionId);
    const periodeId = Number(req.params.periodeId);
    const modele = req.query.modele === 'COLLEGE' || req.query.modele === 'LYCEE' ? req.query.modele : undefined;
    const styleRaw = typeof req.query.style === 'string' ? req.query.style : '';
    const style = ['CLASSIQUE', 'MODERNE', 'COMPACT', 'PRESTIGE'].includes(styleRaw)
      ? (styleRaw as BulletinStyle)
      : undefined;

    const insc = db
      .prepare(`
        SELECT i.id, i.classe_id, el.matricule, el.nom, el.prenom
        FROM inscription i
        JOIN eleve el ON el.id = i.eleve_id
        WHERE i.id = ? AND i.etablissement_id = ?
      `)
      .get(inscriptionId, etabId) as { id: number; classe_id: number; matricule: string; nom: string; prenom: string } | undefined;

    if (!insc) {
      res.status(404).json({ error: 'Élève introuvable.' });
      return;
    }

    if (req.user!.role === 'ENSEIGNANT' && !isProfPrincipalOf(req.user!.id, insc.classe_id, etabId)) {
      res.status(403).json({ error: 'L\'édition des bulletins est réservée à l\'administration ou au professeur principal.' });
      return;
    }

    try {
      const pdfBuf = await generateStudentBulletinBuffer(db, etabId, inscriptionId, periodeId, modele, style);
      const filename = `Bulletin_${insc.matricule}_${insc.nom}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(pdfBuf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur génération PDF.' });
    }
  });

  app.post('/api/bulletins/lot', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const { classe_id, periode_id, modele, style } = req.body as {
      classe_id?: number;
      periode_id?: number;
      modele?: 'COLLEGE' | 'LYCEE';
      style?: BulletinStyle;
    };

    if (!classe_id || !periode_id) {
      res.status(400).json({ error: 'Classe et période requis.' });
      return;
    }

    if (req.user!.role === 'ENSEIGNANT' && !isProfPrincipalOf(req.user!.id, classe_id, etabId)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    const classe = db
      .prepare('SELECT id, annee_id, nom FROM classe WHERE id = ? AND etablissement_id = ?')
      .get(classe_id, etabId) as { id: number; annee_id: number; nom: string } | undefined;
    const periode = db
      .prepare('SELECT id FROM periode WHERE id = ? AND etablissement_id = ?')
      .get(periode_id, etabId);

    if (!classe || !periode) {
      res.status(404).json({ error: 'Classe ou période introuvable.' });
      return;
    }

    const countRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM inscription i JOIN eleve el ON el.id = i.eleve_id WHERE i.classe_id = ? AND i.annee_id = ? AND el.archive = 0')
      .get(classe_id, classe.annee_id) as { cnt: number };

    const jobId = crypto.randomUUID();
    const fileName = `lot_${etabId}_${classe_id}_${periode_id}_${jobId}.pdf`;
    const filePath = path.resolve(BULLETINS_DIR, fileName);

    db.prepare(`
      INSERT INTO batch_job (id, etablissement_id, classe_id, periode_id, utilisateur_id, statut, total, traite, fichier_path)
      VALUES (?, ?, ?, ?, ?, 'EN_COURS', ?, 0, ?)
    `).run(jobId, etabId, classe_id, periode_id, req.user!.id, countRow.cnt, filePath);

    const mod = modele === 'COLLEGE' || modele === 'LYCEE' ? modele : undefined;
    const sty = style && ['CLASSIQUE', 'MODERNE', 'COMPACT', 'PRESTIGE'].includes(style) ? style : undefined;
    setImmediate(() => {
      generateClassBatchPdfToFile(
        db,
        etabId,
        classe_id,
        periode_id,
        filePath,
        (processed, total) => {
          db.prepare('UPDATE batch_job SET traite = ?, total = ? WHERE id = ?').run(processed, total, jobId);
        },
        mod,
        sty
      )
        .then((total) => {
          db.prepare('UPDATE batch_job SET statut = \'TERMINE\', traite = ?, total = ? WHERE id = ?').run(total, total, jobId);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Erreur PDF';
          db.prepare('UPDATE batch_job SET statut = \'ERREUR\', erreur = ? WHERE id = ?').run(msg, jobId);
        });
    });

    res.status(202).json({ jobId, total: countRow.cnt });
  });

  app.get('/api/bulletins/lot/:jobId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const job = db
      .prepare('SELECT id, statut, total, traite, erreur, created_at FROM batch_job WHERE id = ? AND etablissement_id = ?')
      .get(req.params.jobId, etabId);
    if (!job) {
      res.status(404).json({ error: 'Tâche introuvable.' });
      return;
    }
    res.json(job);
  });

  app.get('/api/bulletins/lot/:jobId/telecharger', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const job = db
      .prepare(`
        SELECT b.*, c.nom AS classe_nom, p.nom AS periode_nom
        FROM batch_job b
        JOIN classe c ON c.id = b.classe_id
        JOIN periode p ON p.id = b.periode_id
        WHERE b.id = ? AND b.etablissement_id = ?
      `)
      .get(req.params.jobId, etabId) as
      | { statut: string; fichier_path: string; classe_nom: string; periode_nom: string }
      | undefined;

    if (!job || job.statut !== 'TERMINE') {
      res.status(404).json({ error: 'Fichier PDF non prêt ou introuvable.' });
      return;
    }

    const resolvedPath = path.resolve(job.fichier_path);
    if (!resolvedPath.startsWith(BULLETINS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Fichier introuvable sur le serveur.' });
      return;
    }

    const downloadName = `Bulletins_${job.classe_nom}_${job.periode_nom}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    fs.createReadStream(resolvedPath).pipe(res);
  });

  // Excel class results export (F-36)
  app.get('/api/bulletins/export-excel/classe/:classeId/periode/:periodeId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const classeId = Number(req.params.classeId);
    const periodeId = Number(req.params.periodeId);

    const classe = db
      .prepare('SELECT id, nom, annee_id, niveau_id, serie_id FROM classe WHERE id = ? AND etablissement_id = ?')
      .get(classeId, etabId) as { id: number; nom: string; annee_id: number; niveau_id: number; serie_id: number | null } | undefined;
    const periode = db
      .prepare('SELECT id, nom FROM periode WHERE id = ? AND etablissement_id = ?')
      .get(periodeId, etabId) as { id: number; nom: string } | undefined;

    if (!classe || !periode) {
      res.status(404).json({ error: 'Classe ou période introuvable.' });
      return;
    }

    const prog = (
      classe.serie_id
        ? db.prepare(`
            SELECT pm.matiere_id, pm.coefficient, m.code, m.nom
            FROM programme_matiere pm JOIN matiere m ON m.id = pm.matiere_id
            WHERE pm.etablissement_id = ? AND pm.niveau_id = ? AND pm.serie_id = ?
            ORDER BY m.nom ASC
          `).all(etabId, classe.niveau_id, classe.serie_id)
        : db.prepare(`
            SELECT pm.matiere_id, pm.coefficient, m.code, m.nom
            FROM programme_matiere pm JOIN matiere m ON m.id = pm.matiere_id
            WHERE pm.etablissement_id = ? AND pm.niveau_id = ? AND pm.serie_id IS NULL
            ORDER BY m.nom ASC
          `).all(etabId, classe.niveau_id)
    ) as Array<{ matiere_id: number; coefficient: number; code: string; nom: string }>;

    const eleves = db
      .prepare(`
        SELECT i.id AS inscription_id, el.matricule, el.nom, el.prenom,
          rp.moyenne_generale, rp.rang, rp.mention
        FROM inscription i
        JOIN eleve el ON el.id = i.eleve_id
        LEFT JOIN resultat_periode rp ON rp.inscription_id = i.id AND rp.periode_id = ?
        WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND el.archive = 0
        ORDER BY COALESCE(rp.rang, 9999) ASC, el.nom ASC
      `)
      .all(periodeId, etabId, classeId, classe.annee_id) as Array<{
      inscription_id: number;
      matricule: string;
      nom: string;
      prenom: string;
      moyenne_generale: number | null;
      rang: number | null;
      mention: string;
    }>;

    const matRes = db
      .prepare(`
        SELECT rm.inscription_id, rm.matiere_id, rm.moyenne
        FROM resultat_matiere rm
        JOIN inscription i ON i.id = rm.inscription_id
        WHERE rm.etablissement_id = ? AND i.classe_id = ? AND rm.periode_id = ?
      `)
      .all(etabId, classeId, periodeId) as Array<{ inscription_id: number; matiere_id: number; moyenne: number | null }>;
    const scoreMap = new Map(matRes.map((r) => [`${r.inscription_id}:${r.matiere_id}`, r.moyenne]));

    const header = [
      'Rang',
      'Matricule',
      'Nom',
      'Prénom',
      ...prog.map((p) => `${p.nom} (Coeff ${p.coefficient})`),
      'Moyenne Générale',
      'Mention',
    ];

    const aoa: Array<Array<string | number>> = [header];
    for (const el of eleves) {
      aoa.push([
        el.rang ?? '-',
        el.matricule,
        el.nom,
        el.prenom,
        ...prog.map((p) => {
          const val = scoreMap.get(`${el.inscription_id}:${p.matiere_id}`);
          return val !== null && val !== undefined ? val : '-';
        }),
        el.moyenne_generale ?? '-',
        el.mention || '-',
      ]);
    }

    const buf = await buildXlsxBuffer('Releve_Notes', aoa);
    const filename = `Releve_${classe.nom}_${periode.nom}.xlsx`.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buf);
  });

  // Audit Log (F-39, F-40)
  app.get('/api/audit', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const utilisateur = typeof req.query.utilisateur === 'string' ? req.query.utilisateur.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    let sql = 'SELECT * FROM journal_audit WHERE etablissement_id = ?';
    const params: Array<string | number> = [etabId];

    if (action) {
      sql += ' AND action = ?';
      params.push(action);
    }
    if (utilisateur) {
      sql += ' AND utilisateur_nom LIKE ?';
      params.push(`%${utilisateur}%`);
    }
    if (search) {
      sql += ' AND (details LIKE ? OR motif LIKE ? OR valeur_avant LIKE ? OR valeur_apres LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }

    sql += ' ORDER BY created_at DESC, id DESC LIMIT 300';
    res.json(db.prepare(sql).all(...params));
  });

  // CDP / Law 2008 Personal Data Export (section 5.5)
  app.get('/api/donnees/export-etablissement', requireAuth, requireRole('ADMIN_ETABLISSEMENT'), (req: AuthenticatedRequest, res: Response) => {
    const etabId = getEtabId(req);
    const payload = {
      exportDate: new Date().toISOString(),
      etablissement: db.prepare('SELECT id, nom, code, adresse, telephone, email FROM etablissement WHERE id = ?').get(etabId),
      annees: db.prepare('SELECT * FROM annee_scolaire WHERE etablissement_id = ?').all(etabId),
      classes: db.prepare('SELECT * FROM classe WHERE etablissement_id = ?').all(etabId),
      eleves: db.prepare('SELECT * FROM eleve WHERE etablissement_id = ?').all(etabId),
      inscriptions: db.prepare('SELECT * FROM inscription WHERE etablissement_id = ?').all(etabId),
      evaluations: db.prepare('SELECT * FROM evaluation WHERE etablissement_id = ?').all(etabId),
      notes: db.prepare('SELECT * FROM note WHERE etablissement_id = ?').all(etabId),
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="export_cdp_etablissement_${etabId}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });
}
