import type Database from 'better-sqlite3';
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { calculerMoyenneAnnuelle } from './calculations.ts';

interface BulletinOptions {
  afficher_min_max?: boolean;
  afficher_enseignant?: boolean;
  afficher_moyenne_annuelle?: boolean;
  afficher_cachet?: boolean;
  afficher_rang_matiere?: boolean;
}

interface EtabRow {
  id: number;
  nom: string;
  logo: string;
  cachet: string;
  signature_chef: string;
  nom_chef: string;
  titre_chef: string;
  adresse: string;
  telephone: string;
  email: string;
  calcul_moyenne_annuelle: number;
  modele_bulletin_defaut: 'COLLEGE' | 'LYCEE';
  couleur_bulletin: string;
  options_bulletin_json: string;
}

interface InscriptionDetailRow {
  inscription_id: number;
  eleve_id: number;
  matricule: string;
  nom: string;
  prenom: string;
  date_naissance: string;
  sexe: 'M' | 'F';
  statut: string;
  classe_id: number;
  classe_nom: string;
  niveau_nom: string;
  cycle: 'COLLEGE' | 'LYCEE';
  serie_nom: string | null;
  annee_id: number;
  annee_libelle: string;
}

interface PeriodeRow {
  id: number;
  nom: string;
  ordre: number;
  validee: number;
  verrouillee: number;
  type_decoupage: string;
}

function decodeBase64Image(dataUrl: string): Buffer | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const match = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  try {
    return Buffer.from(match[2], 'base64');
  } catch {
    return null;
  }
}

function formatNum(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return n.toFixed(digits).replace('.', ',');
}

function formatRank(rang: number | null | undefined, effectif: number): string {
  if (!rang) return '—';
  const suffix = rang === 1 ? 'er' : 'e';
  return `${rang}${suffix} / ${effectif}`;
}

function drawBulletinPage(
  doc: PDFKit.PDFDocument,
  db: Database.Database,
  etablissementId: number,
  inscriptionId: number,
  periodeId: number,
  modeleOverride?: 'COLLEGE' | 'LYCEE'
): void {
  const etab = db
    .prepare('SELECT * FROM etablissement WHERE id = ?')
    .get(etablissementId) as EtabRow | undefined;
  const insc = db
    .prepare(`
      SELECT
        i.id AS inscription_id, e.id AS eleve_id, e.matricule, e.nom, e.prenom,
        e.date_naissance, e.sexe, i.statut,
        c.id AS classe_id, c.nom AS classe_nom, n.nom AS niveau_nom, n.cycle,
        s.nom AS serie_nom, a.id AS annee_id, a.libelle AS annee_libelle
      FROM inscription i
      JOIN eleve e ON e.id = i.eleve_id
      JOIN classe c ON c.id = i.classe_id
      JOIN niveau n ON n.id = c.niveau_id
      LEFT JOIN serie s ON s.id = c.serie_id
      JOIN annee_scolaire a ON a.id = i.annee_id
      WHERE i.id = ? AND i.etablissement_id = ?
    `)
    .get(inscriptionId, etablissementId) as InscriptionDetailRow | undefined;
  const periode = db
    .prepare('SELECT * FROM periode WHERE id = ? AND etablissement_id = ?')
    .get(periodeId, etablissementId) as PeriodeRow | undefined;

  if (!etab || !insc || !periode) {
    doc.fontSize(12).text('Données du bulletin introuvables.', 50, 50);
    return;
  }

  let options: BulletinOptions = {
    afficher_min_max: true,
    afficher_enseignant: true,
    afficher_moyenne_annuelle: true,
    afficher_cachet: true,
    afficher_rang_matiere: true,
  };
  try {
    options = { ...options, ...(JSON.parse(etab.options_bulletin_json) as BulletinOptions) };
  } catch {
    // keep defaults
  }

  const modele = modeleOverride ?? (insc.cycle === 'COLLEGE' ? 'COLLEGE' : etab.modele_bulletin_defaut || 'LYCEE');
  const accent = /^#[0-9A-Fa-f]{6}$/.test(etab.couleur_bulletin) ? etab.couleur_bulletin : '#0F766E';
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = 36;
  const contentW = pageW - margin * 2;

  // Top Header Band
  doc.rect(margin, margin, contentW, 4).fill(accent);

  const logoBuf = decodeBase64Image(etab.logo);
  if (logoBuf) {
    try {
      doc.image(logoBuf, margin, margin + 12, { fit: [52, 52] });
    } catch {
      // ignore invalid image
    }
  } else {
    doc.roundedRect(margin, margin + 12, 48, 48, 4).lineWidth(1).strokeColor('#CBD5E1').stroke();
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(14).text(etab.nom.slice(0, 2).toUpperCase(), margin, margin + 29, {
      width: 48,
      align: 'center',
    });
  }

  const headerTextX = margin + 62;
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(13).text(etab.nom.toUpperCase(), headerTextX, margin + 12, {
    width: contentW - 210,
  });
  doc.fillColor('#475569').font('Helvetica').fontSize(8.5);
  const contactLines = [etab.adresse, etab.telephone ? `Tél : ${etab.telephone}` : '', etab.email].filter(Boolean).join(' · ');
  doc.text(contactLines || 'République du Sénégal — Enseignement Privé', headerTextX, margin + 30, {
    width: contentW - 210,
  });
  doc.text(`Année scolaire : ${insc.annee_libelle}`, headerTextX, margin + 44);

  // Right title box
  const titleBoxW = 148;
  const titleBoxX = pageW - margin - titleBoxW;
  doc.roundedRect(titleBoxX, margin + 10, titleBoxW, 50, 4).fillColor('#F8FAFC').fill();
  doc.roundedRect(titleBoxX, margin + 10, titleBoxW, 50, 4).lineWidth(0.8).strokeColor('#CBD5E1').stroke();
  doc.fillColor(accent).font('Helvetica-Bold').fontSize(10.5).text(
    modele === 'COLLEGE' ? 'BULLETIN COLLÈGE' : 'BULLETIN DE NOTES',
    titleBoxX + 6,
    margin + 17,
    { width: titleBoxW - 12, align: 'center' }
  );
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(periode.nom, titleBoxX + 6, margin + 33, {
    width: titleBoxW - 12,
    align: 'center',
  });
  doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(
    periode.validee ? 'Bulletin officiel validé' : 'Document provisoire',
    titleBoxX + 6,
    margin + 47,
    { width: titleBoxW - 12, align: 'center' }
  );

  // Student identity box
  const idBoxY = margin + 72;
  doc.roundedRect(margin, idBoxY, contentW, 54, 4).lineWidth(0.75).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10.5).text(`${insc.nom.toUpperCase()} ${insc.prenom}`, margin + 10, idBoxY + 9);
  doc.fillColor('#475569').font('Helvetica').fontSize(8.5);
  doc.text(`Matricule : ${insc.matricule}`, margin + 10, idBoxY + 25);
  doc.text(`Né(e) le : ${insc.date_naissance}  ·  Sexe : ${insc.sexe === 'F' ? 'Féminin' : 'Masculin'}`, margin + 10, idBoxY + 38);

  const rightColX = margin + contentW * 0.56;
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(
    `Classe : ${insc.classe_nom}${insc.serie_nom ? ` (${insc.serie_nom})` : ''}`,
    rightColX,
    idBoxY + 9
  );
  doc.fillColor('#475569').font('Helvetica').fontSize(8.5);
  const statutLabel =
    insc.statut === 'REDOUBLANT'
      ? 'Redoublant(e)'
      : insc.statut === 'TRANSFERE'
      ? 'Transféré(e)'
      : insc.statut === 'ARRIVE_EN_COURS'
      ? 'Arrivé(e) en cours de période'
      : 'Nouveau / Nouvelle';
  doc.text(`Statut : ${statutLabel}`, rightColX, idBoxY + 25);

  const resPeriode = db
    .prepare('SELECT * FROM resultat_periode WHERE inscription_id = ? AND periode_id = ?')
    .get(inscriptionId, periodeId) as
    | {
        moyenne_generale: number | null;
        total_points: number;
        total_coefficients: number;
        rang: number | null;
        effectif: number;
        mention: string;
        appreciation_conseil: string;
        decision_conseil: string;
      }
    | undefined;

  doc.text(`Effectif de la classe : ${resPeriode?.effectif ?? '—'} élèves`, rightColX, idBoxY + 38);

  // Class summary stats (avg, min, max)
  const classStats = db
    .prepare(`
      SELECT
        AVG(rp.moyenne_generale) AS moy_classe,
        MIN(rp.moyenne_generale) AS min_classe,
        MAX(rp.moyenne_generale) AS max_classe
      FROM resultat_periode rp
      JOIN inscription i ON i.id = rp.inscription_id
      WHERE i.classe_id = ? AND rp.periode_id = ? AND rp.moyenne_generale IS NOT NULL
    `)
    .get(insc.classe_id, periodeId) as { moy_classe: number | null; min_classe: number | null; max_classe: number | null };

  // Subjects table
  const matieres = db
    .prepare(`
      SELECT rm.*, m.nom AS matiere_nom, m.categorie
      FROM resultat_matiere rm
      JOIN matiere m ON m.id = rm.matiere_id
      WHERE rm.inscription_id = ? AND rm.periode_id = ?
      ORDER BY m.nom ASC
    `)
    .all(inscriptionId, periodeId) as Array<{
    matiere_nom: string;
    categorie: string;
    moyenne_devoirs: number | null;
    note_composition: number | null;
    moyenne: number | null;
    coefficient: number;
    rang: number | null;
    appreciation: string;
    enseignant_nom: string;
  }>;

  let y = idBoxY + 66;
  const cols = [
    { label: 'Disciplines', w: 138, align: 'left' as const },
    { label: 'Moy. Dev.', w: 48, align: 'right' as const },
    { label: 'Compo.', w: 46, align: 'right' as const },
    { label: 'Moy /20', w: 48, align: 'right' as const },
    { label: 'Coeff.', w: 36, align: 'right' as const },
    { label: 'Moy × Coeff', w: 56, align: 'right' as const },
    ...(options.afficher_rang_matiere !== false ? [{ label: 'Rang', w: 36, align: 'center' as const }] : []),
    { label: 'Appréciations & Enseignant', w: options.afficher_rang_matiere !== false ? contentW - 408 : contentW - 372, align: 'left' as const },
  ];

  // Table header
  const headerH = 22;
  doc.rect(margin, y, contentW, headerH).fillColor(accent).fill();
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
  let cx = margin;
  for (const col of cols) {
    doc.text(col.label, cx + 4, y + 7, { width: col.w - 8, align: col.align });
    cx += col.w;
  }
  y += headerH;

  // Table rows
  const rowH = matieres.length > 10 ? 22 : 26;
  matieres.forEach((m, idx) => {
    if (idx % 2 === 1) {
      doc.rect(margin, y, contentW, rowH).fillColor('#F8FAFC').fill();
    }
    doc.rect(margin, y, contentW, rowH).lineWidth(0.4).strokeColor('#E2E8F0').stroke();

    const moyCoeff = m.moyenne !== null ? m.moyenne * m.coefficient : null;
    const appLines = [m.appreciation, options.afficher_enseignant !== false && m.enseignant_nom ? `(${m.enseignant_nom})` : '']
      .filter(Boolean)
      .join(' ');

    const values: string[] = [
      m.matiere_nom,
      formatNum(m.moyenne_devoirs),
      formatNum(m.note_composition),
      formatNum(m.moyenne),
      String(m.coefficient),
      formatNum(moyCoeff),
      ...(options.afficher_rang_matiere !== false ? [m.rang ? `${m.rang}${m.rang === 1 ? 'er' : 'e'}` : '—'] : []),
      appLines || '—',
    ];

    cx = margin;
    cols.forEach((col, cIdx) => {
      const isBold = cIdx === 0 || cIdx === 3;
      doc.fillColor('#0F172A').font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(cIdx === cols.length - 1 ? 7.2 : 8);
      doc.text(values[cIdx], cx + 4, y + (rowH > 23 ? 8 : 6), {
        width: col.w - 8,
        align: col.align,
        height: rowH - 6,
        ellipsis: true,
      });
      cx += col.w;
    });
    y += rowH;
  });

  // Totals row
  doc.rect(margin, y, contentW, 22).fillColor('#F1F5F9').fill();
  doc.rect(margin, y, contentW, 22).lineWidth(0.6).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5);
  doc.text('TOTAUX', margin + 4, y + 7, { width: 130 });
  const coeffX = margin + 138 + 48 + 46 + 48;
  doc.text(formatNum(resPeriode?.total_coefficients, 1), coeffX + 4, y + 7, { width: 28, align: 'right' });
  doc.text(formatNum(resPeriode?.total_points), coeffX + 36 + 4, y + 7, { width: 48, align: 'right' });
  y += 32;

  // Absences
  const abs = db
    .prepare('SELECT * FROM absence WHERE inscription_id = ? AND periode_id = ?')
    .get(inscriptionId, periodeId) as
    | { heures_justifiees: number; heures_non_justifiees: number; retards: number }
    | undefined;

  // Summary cards row (2 columns)
  const boxH = 74;
  const leftBoxW = contentW * 0.52 - 6;
  const rightBoxW = contentW * 0.48 - 6;
  const rightBoxX = margin + leftBoxW + 12;

  // Left: Average, Rank, Mention
  doc.roundedRect(margin, y, leftBoxW, boxH, 4).lineWidth(0.8).strokeColor(accent).stroke();
  doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text('MOYENNE GÉNÉRALE', margin + 12, y + 10);
  doc.fillColor(accent).font('Helvetica-Bold').fontSize(20).text(
    `${formatNum(resPeriode?.moyenne_generale)} / 20`,
    margin + 12,
    y + 24
  );
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(
    `Rang : ${formatRank(resPeriode?.rang, resPeriode?.effectif ?? 0)}`,
    margin + 150,
    y + 14
  );
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(
    `Mention : ${resPeriode?.mention || '—'}`,
    margin + 150,
    y + 32
  );

  if (options.afficher_moyenne_annuelle !== false && etab.calcul_moyenne_annuelle) {
    const moyAnn = calculerMoyenneAnnuelle(db, etablissementId, inscriptionId, insc.annee_id);
    doc.fillColor('#475569').font('Helvetica').fontSize(8).text(
      `Moyenne annuelle (cumul périodes) : ${formatNum(moyAnn)} / 20`,
      margin + 12,
      y + 54
    );
  }

  // Right: Class Stats & Absences
  doc.roundedRect(rightBoxX, y, rightBoxW, boxH, 4).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
  if (options.afficher_min_max !== false) {
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('Profil de la classe', rightBoxX + 10, y + 9);
    doc.fillColor('#475569').font('Helvetica').fontSize(8).text(
      `Moy. classe : ${formatNum(classStats.moy_classe)}  ·  Max : ${formatNum(classStats.max_classe)}  ·  Min : ${formatNum(classStats.min_classe)}`,
      rightBoxX + 10,
      y + 23
    );
  }
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('Assiduité & Retards', rightBoxX + 10, y + 40);
  doc.fillColor('#475569').font('Helvetica').fontSize(8).text(
    `Absences justifiées : ${abs?.heures_justifiees ?? 0} h  ·  Non justifiées : ${abs?.heures_non_justifiees ?? 0} h  ·  Retards : ${abs?.retards ?? 0}`,
    rightBoxX + 10,
    y + 54
  );

  y += boxH + 12;

  // Council appreciation & Signature
  const bottomH = 82;
  const councilW = contentW * 0.62 - 6;
  const sigW = contentW * 0.38 - 6;
  const sigX = margin + councilW + 12;

  doc.roundedRect(margin, y, councilW, bottomH, 4).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text('Appréciation et décision du conseil de classe', margin + 10, y + 9);
  doc.fillColor('#334155').font('Helvetica').fontSize(8.5).text(
    resPeriode?.appreciation_conseil || 'Aucune observation saisie pour cette période.',
    margin + 10,
    y + 24,
    { width: councilW - 20, height: 34 }
  );
  if (resPeriode?.decision_conseil) {
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(8.5).text(
      `Décision : ${resPeriode.decision_conseil}`,
      margin + 10,
      y + 62
    );
  }

  doc.roundedRect(sigX, y, sigW, bottomH, 4).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text(etab.titre_chef || 'Le Chef d\'Établissement', sigX + 10, y + 8, {
    width: sigW - 20,
    align: 'center',
  });

  if (options.afficher_cachet !== false) {
    const cachetBuf = decodeBase64Image(etab.cachet);
    const sigBuf = decodeBase64Image(etab.signature_chef);
    if (cachetBuf) {
      try {
        doc.image(cachetBuf, sigX + 14, y + 22, { fit: [48, 42] });
      } catch {
        // ignore
      }
    }
    if (sigBuf) {
      try {
        doc.image(sigBuf, sigX + sigW - 84, y + 22, { fit: [70, 42] });
      } catch {
        // ignore
      }
    }
  }
  doc.fillColor('#475569').font('Helvetica').fontSize(8).text(etab.nom_chef || '', sigX + 10, y + 66, {
    width: sigW - 20,
    align: 'center',
  });

  // Footer
  doc.fillColor('#94A3B8').font('Helvetica').fontSize(7).text(
    `Édité via SamaBulletin · ${etab.nom} · Document généré le ${new Date().toLocaleDateString('fr-FR')}`,
    margin,
    pageH - 26,
    { width: contentW, align: 'center' }
  );

  // Watermark PROVISOIRE if period is not validated (F-35)
  if (!periode.validee) {
    doc.save();
    doc.translate(pageW / 2, pageH / 2);
    doc.rotate(-38);
    doc.fillColor('#DC2626').fillOpacity(0.14).font('Helvetica-Bold').fontSize(54).text('PROVISOIRE', -210, -24, {
      width: 420,
      align: 'center',
    });
    doc.fontSize(14).text('PÉRIODE NON VALIDÉE', -210, 34, { width: 420, align: 'center' });
    doc.restore();
    doc.fillOpacity(1);
  }
}

export function generateStudentBulletinBuffer(
  db: Database.Database,
  etablissementId: number,
  inscriptionId: number,
  periodeId: number,
  modeleOverride?: 'COLLEGE' | 'LYCEE'
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    drawBulletinPage(doc, db, etablissementId, inscriptionId, periodeId, modeleOverride);
    doc.end();
  });
}

export function generateClassBatchPdfToFile(
  db: Database.Database,
  etablissementId: number,
  classeId: number,
  periodeId: number,
  outputPath: string,
  onProgress: (processed: number, total: number) => void,
  modeleOverride?: 'COLLEGE' | 'LYCEE'
): Promise<number> {
  return new Promise((resolve, reject) => {
    const classe = db
      .prepare('SELECT annee_id FROM classe WHERE id = ? AND etablissement_id = ?')
      .get(classeId, etablissementId) as { annee_id: number } | undefined;
    if (!classe) {
      reject(new Error('Classe introuvable.'));
      return;
    }

    const students = db
      .prepare(`
        SELECT i.id
        FROM inscription i
        JOIN eleve e ON e.id = i.eleve_id
        WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND e.archive = 0
        ORDER BY e.nom ASC, e.prenom ASC
      `)
      .all(etablissementId, classeId, classe.annee_id) as Array<{ id: number }>;

    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    const stream = fs.createWriteStream(outputPath);
    doc.pipe(stream);

    if (students.length === 0) {
      doc.fontSize(12).text('Aucun élève inscrit dans cette classe.', 50, 50);
    } else {
      students.forEach((st, idx) => {
        if (idx > 0) doc.addPage();
        drawBulletinPage(doc, db, etablissementId, st.id, periodeId, modeleOverride);
        onProgress(idx + 1, students.length);
      });
    }

    doc.end();
    stream.on('finish', () => resolve(students.length));
    stream.on('error', reject);
  });
}
