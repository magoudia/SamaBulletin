import type Database from 'better-sqlite3';
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { calculerMoyenneAnnuelle } from './calculations.ts';

export type BulletinStyle = 'CLASSIQUE' | 'MODERNE' | 'COMPACT' | 'PRESTIGE';

export interface BulletinOptions {
  afficher_min_max?: boolean;
  afficher_enseignant?: boolean;
  afficher_moyenne_annuelle?: boolean;
  afficher_cachet?: boolean;
  afficher_rang_matiere?: boolean;
  afficher_devoirs_compo?: boolean;
  afficher_moy_coeff?: boolean;
  afficher_absences?: boolean;
  afficher_filigrane_logo?: boolean;
}

interface EtabRow {
  id: number;
  nom: string;
  logo: string;
  logo_secondaire: string;
  cachet: string;
  signature_chef: string;
  nom_chef: string;
  titre_chef: string;
  devise: string;
  tutelle: string;
  adresse: string;
  telephone: string;
  email: string;
  calcul_moyenne_annuelle: number;
  modele_bulletin_defaut: 'COLLEGE' | 'LYCEE';
  style_bulletin: BulletinStyle;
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

interface MatiereResultRow {
  matiere_nom: string;
  categorie: string;
  moyenne_devoirs: number | null;
  note_composition: number | null;
  moyenne: number | null;
  coefficient: number;
  rang: number | null;
  appreciation: string;
  enseignant_nom: string;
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

function getInitials(name: string): string {
  const parts = name
    .replace(/[^a-zA-ZÀ-ÿ0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function drawVectorSchoolCrest(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  size: number,
  accent: string,
  initials: string,
  invertOnDark = false
): void {
  const strokeCol = invertOnDark ? '#FFFFFF' : accent;
  const fillBg = invertOnDark ? accent : '#F8FAFC';

  doc.save();
  // Shield / Crest outer shape
  const cx = x + size / 2;
  doc
    .moveTo(x + size * 0.1, y + size * 0.08)
    .lineTo(x + size * 0.9, y + size * 0.08)
    .lineTo(x + size * 0.9, y + size * 0.52)
    .quadraticCurveTo(x + size * 0.9, y + size * 0.85, cx, y + size * 0.96)
    .quadraticCurveTo(x + size * 0.1, y + size * 0.85, x + size * 0.1, y + size * 0.52)
    .closePath()
    .fillColor(fillBg)
    .fillAndStroke(fillBg, strokeCol);

  // Inner shield line
  doc
    .lineWidth(0.75)
    .moveTo(x + size * 0.18, y + size * 0.16)
    .lineTo(x + size * 0.82, y + size * 0.16)
    .lineTo(x + size * 0.82, y + size * 0.5)
    .quadraticCurveTo(x + size * 0.82, y + size * 0.77, cx, y + size * 0.87)
    .quadraticCurveTo(x + size * 0.18, y + size * 0.77, x + size * 0.18, y + size * 0.5)
    .closePath()
    .strokeColor(strokeCol)
    .stroke();

  // Initials inside crest
  doc
    .fillColor(invertOnDark ? '#FFFFFF' : accent)
    .font('Helvetica-Bold')
    .fontSize(size * 0.3)
    .text(initials, x, y + size * 0.34, { width: size, align: 'center' });
  doc.restore();
}

function drawLogoOrCrest(
  doc: PDFKit.PDFDocument,
  logoDataUrl: string,
  x: number,
  y: number,
  size: number,
  accent: string,
  schoolName: string,
  onWhiteCard = false
): void {
  const buf = decodeBase64Image(logoDataUrl);
  if (onWhiteCard) {
    doc.roundedRect(x - 3, y - 3, size + 6, size + 6, 6).fillColor('#FFFFFF').fill();
  }
  if (buf) {
    try {
      doc.image(buf, x, y, { fit: [size, size], align: 'center', valign: 'center' });
      return;
    } catch {
      // fall through to vector crest
    }
  }
  drawVectorSchoolCrest(doc, x, y, size, accent, getInitials(schoolName), false);
}

interface DrawParams {
  etab: EtabRow;
  insc: InscriptionDetailRow;
  periode: PeriodeRow;
  options: BulletinOptions;
  modele: 'COLLEGE' | 'LYCEE';
  style: BulletinStyle;
  accent: string;
  resPeriode?: {
    moyenne_generale: number | null;
    total_points: number;
    total_coefficients: number;
    rang: number | null;
    effectif: number;
    mention: string;
    appreciation_conseil: string;
    decision_conseil: string;
  };
  classStats: { moy_classe: number | null; min_classe: number | null; max_classe: number | null };
  matieres: MatiereResultRow[];
  abs?: { heures_justifiees: number; heures_non_justifiees: number; retards: number };
  moyAnnuelle: number | null;
}

function renderBulletinContent(doc: PDFKit.PDFDocument, p: DrawParams): void {
  const { etab, insc, periode, options, modele, style, accent, resPeriode, classStats, matieres, abs, moyAnnuelle } = p;
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = style === 'COMPACT' ? 28 : 34;
  const contentW = pageW - margin * 2;
  const hasSecondaryLogo = Boolean(decodeBase64Image(etab.logo_secondaire));

  // Optional PRESTIGE double border around page
  if (style === 'PRESTIGE') {
    doc.rect(18, 18, pageW - 36, pageH - 36).lineWidth(1.5).strokeColor(accent).stroke();
    doc.rect(22, 22, pageW - 44, pageH - 44).lineWidth(0.5).strokeColor(accent).stroke();
  }

  // Optional soft logo watermark in page center
  if (options.afficher_filigrane_logo) {
    const wmBuf = decodeBase64Image(etab.logo);
    if (wmBuf) {
      try {
        doc.save();
        doc.fillOpacity(0.06);
        doc.image(wmBuf, pageW / 2 - 110, pageH / 2 - 110, { fit: [220, 220] });
        doc.restore();
        doc.fillOpacity(1);
      } catch {
        // ignore
      }
    }
  }

  let y = margin;
  const bulletinTitle = modele === 'COLLEGE' ? 'BULLETIN COLLÈGE' : 'BULLETIN DE NOTES';
  const contactLine = [etab.adresse, etab.telephone ? `Tél : ${etab.telephone}` : '', etab.email]
    .filter(Boolean)
    .join(' · ');

  // ---------------------------------------------------------------------------
  // HEADER VARIANTS
  // ---------------------------------------------------------------------------
  if (style === 'MODERNE') {
    const bannerH = 74;
    doc.roundedRect(margin, y, contentW, bannerH, 6).fillColor(accent).fill();
    drawLogoOrCrest(doc, etab.logo, margin + 12, y + 12, 50, accent, etab.nom, true);

    const textX = margin + 76;
    const textW = hasSecondaryLogo ? contentW - 245 : contentW - 195;
    if (etab.tutelle) {
      doc.fillColor('#E2E8F0').font('Helvetica').fontSize(7.5).text(etab.tutelle.toUpperCase(), textX, y + 10, { width: textW });
    }
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12.5).text(etab.nom.toUpperCase(), textX, y + 21, { width: textW });
    if (etab.devise) {
      doc.fillColor('#F1F5F9').font('Helvetica-Oblique').fontSize(8).text(etab.devise, textX, y + 38, { width: textW });
    }
    doc.fillColor('#E2E8F0').font('Helvetica').fontSize(7.5).text(contactLine || `Année scolaire : ${insc.annee_libelle}`, textX, y + 52, {
      width: textW,
      ellipsis: true,
    });

    if (hasSecondaryLogo) {
      drawLogoOrCrest(doc, etab.logo_secondaire, pageW - margin - 168, y + 14, 46, accent, etab.nom, true);
    }

    const boxW = 108;
    const boxX = pageW - margin - boxW - 10;
    doc.roundedRect(boxX, y + 10, boxW, 54, 4).fillColor('#FFFFFF').fill();
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(8.5).text(bulletinTitle, boxX + 4, y + 16, { width: boxW - 8, align: 'center' });
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(periode.nom, boxX + 4, y + 30, { width: boxW - 8, align: 'center' });
    doc.fillColor('#64748B').font('Helvetica').fontSize(7).text(insc.annee_libelle, boxX + 4, y + 45, { width: boxW - 8, align: 'center' });
    y += bannerH + 10;
  } else if (style === 'PRESTIGE') {
    const logoSize = 48;
    if (hasSecondaryLogo) {
      drawLogoOrCrest(doc, etab.logo, margin + 8, y, logoSize, accent, etab.nom);
      drawLogoOrCrest(doc, etab.logo_secondaire, pageW - margin - logoSize - 8, y, logoSize, accent, etab.nom);
    } else {
      drawLogoOrCrest(doc, etab.logo, pageW / 2 - logoSize / 2, y, logoSize, accent, etab.nom);
      y += logoSize + 4;
    }

    const headerY = hasSecondaryLogo ? y + 2 : y;
    const headerX = hasSecondaryLogo ? margin + 68 : margin;
    const headerW = hasSecondaryLogo ? contentW - 136 : contentW;

    if (etab.tutelle) {
      doc.fillColor('#475569').font('Helvetica').fontSize(8).text(etab.tutelle.toUpperCase(), headerX, headerY, {
        width: headerW,
        align: 'center',
      });
    }
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(13.5).text(etab.nom.toUpperCase(), headerX, headerY + 11, {
      width: headerW,
      align: 'center',
    });
    if (etab.devise) {
      doc.fillColor(accent).font('Helvetica-Oblique').fontSize(8.5).text(`« ${etab.devise} »`, headerX, headerY + 28, {
        width: headerW,
        align: 'center',
      });
    }
    doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(contactLine || 'République du Sénégal', headerX, headerY + 41, {
      width: headerW,
      align: 'center',
    });

    y = (hasSecondaryLogo ? y + 58 : headerY + 54) + 4;
    doc.rect(margin, y, contentW, 20).fillColor(accent).fill();
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5).text(
      `${bulletinTitle}  ·  ${periode.nom.toUpperCase()}  ·  ANNÉE SCOLAIRE ${insc.annee_libelle}`,
      margin + 8,
      y + 5.5,
      { width: contentW - 16, align: 'center' }
    );
    y += 28;
  } else if (style === 'COMPACT') {
    doc.rect(margin, y, contentW, 3).fill(accent);
    drawLogoOrCrest(doc, etab.logo, margin, y + 7, 38, accent, etab.nom);
    const tx = margin + 46;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11).text(etab.nom.toUpperCase(), tx, y + 8, { width: contentW - 190 });
    doc.fillColor('#475569').font('Helvetica').fontSize(7.5).text(
      [etab.tutelle, contactLine].filter(Boolean).join(' · '),
      tx,
      y + 23,
      { width: contentW - 190, ellipsis: true }
    );
    if (hasSecondaryLogo) {
      drawLogoOrCrest(doc, etab.logo_secondaire, pageW - margin - 146, y + 7, 36, accent, etab.nom);
    }
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(9.5).text(`${bulletinTitle} · ${periode.nom}`, pageW - margin - 104, y + 10, {
      width: 104,
      align: 'right',
    });
    doc.fillColor('#475569').font('Helvetica').fontSize(8).text(`Année ${insc.annee_libelle}`, pageW - margin - 104, y + 24, {
      width: 104,
      align: 'right',
    });
    y += 50;
  } else {
    // CLASSIQUE (Officiel Sénégal)
    doc.rect(margin, y, contentW, 3.5).fill(accent);
    drawLogoOrCrest(doc, etab.logo, margin, y + 10, 52, accent, etab.nom);

    const headerTextX = margin + 62;
    const headerW = hasSecondaryLogo ? contentW - 268 : contentW - 210;
    doc.fillColor('#475569').font('Helvetica-Bold').fontSize(7.5).text(
      `RÉPUBLIQUE DU SÉNÉGAL · ${(etab.tutelle || 'Ministère de l\'Éducation Nationale').toUpperCase()}`,
      headerTextX,
      y + 10,
      { width: headerW }
    );
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(12.5).text(etab.nom.toUpperCase(), headerTextX, y + 21, {
      width: headerW,
    });
    doc.fillColor('#475569').font('Helvetica').fontSize(8).text(
      contactLine || 'Enseignement Privé',
      headerTextX,
      y + 38,
      { width: headerW, ellipsis: true }
    );
    doc.text(`Année scolaire : ${insc.annee_libelle}${etab.devise ? ` · ${etab.devise}` : ''}`, headerTextX, y + 50, {
      width: headerW,
    });

    if (hasSecondaryLogo) {
      drawLogoOrCrest(doc, etab.logo_secondaire, pageW - margin - 198, y + 11, 48, accent, etab.nom);
    }

    const titleBoxW = 142;
    const titleBoxX = pageW - margin - titleBoxW;
    doc.roundedRect(titleBoxX, y + 9, titleBoxW, 52, 3).fillColor('#F8FAFC').fill();
    doc.roundedRect(titleBoxX, y + 9, titleBoxW, 52, 3).lineWidth(0.9).strokeColor(accent).stroke();
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(10).text(bulletinTitle, titleBoxX + 6, y + 16, {
      width: titleBoxW - 12,
      align: 'center',
    });
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.5).text(periode.nom, titleBoxX + 6, y + 32, {
      width: titleBoxW - 12,
      align: 'center',
    });
    doc.fillColor('#64748B').font('Helvetica').fontSize(7.2).text(
      periode.validee ? 'Bulletin officiel validé' : 'Document provisoire',
      titleBoxX + 6,
      y + 46,
      { width: titleBoxW - 12, align: 'center' }
    );
    y += 70;
  }

  // ---------------------------------------------------------------------------
  // STUDENT IDENTITY CARD
  // ---------------------------------------------------------------------------
  const idBoxH = style === 'COMPACT' ? 44 : 52;
  doc.roundedRect(margin, y, contentW, idBoxH, 4).lineWidth(0.75).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(style === 'COMPACT' ? 9.5 : 10.5).text(
    `${insc.nom.toUpperCase()} ${insc.prenom}`,
    margin + 10,
    y + 8
  );
  doc.fillColor('#475569').font('Helvetica').fontSize(8);
  doc.text(`Matricule : ${insc.matricule}  ·  Né(e) le : ${insc.date_naissance}`, margin + 10, y + (style === 'COMPACT' ? 22 : 24));
  if (style !== 'COMPACT') {
    doc.text(`Sexe : ${insc.sexe === 'F' ? 'Féminin' : 'Masculin'}`, margin + 10, y + 36);
  }

  const rightColX = margin + contentW * 0.56;
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(style === 'COMPACT' ? 9 : 9.5).text(
    `Classe : ${insc.classe_nom}${insc.serie_nom ? ` (${insc.serie_nom})` : ''}`,
    rightColX,
    y + 8
  );
  const statutLabel =
    insc.statut === 'REDOUBLANT'
      ? 'Redoublant(e)'
      : insc.statut === 'TRANSFERE'
      ? 'Transféré(e)'
      : insc.statut === 'ARRIVE_EN_COURS'
      ? 'Arrivé(e) en cours de période'
      : 'Nouveau / Nouvelle';
  doc.fillColor('#475569').font('Helvetica').fontSize(8).text(
    `Statut : ${statutLabel}  ·  Effectif : ${resPeriode?.effectif ?? '—'} élèves`,
    rightColX,
    y + (style === 'COMPACT' ? 22 : 24)
  );
  if (style !== 'COMPACT') {
    doc.text(`Cycle : ${insc.cycle === 'COLLEGE' ? 'Collège' : 'Lycée'}`, rightColX, y + 36);
  }

  y += idBoxH + (style === 'COMPACT' ? 8 : 12);

  // ---------------------------------------------------------------------------
  // SUBJECTS TABLE (DYNAMIC COLUMNS BASED ON OPTIONS)
  // ---------------------------------------------------------------------------
  const showDevCompo = options.afficher_devoirs_compo !== false;
  const showMoyCoeff = options.afficher_moy_coeff !== false;
  const showRangMat = options.afficher_rang_matiere !== false;

  const fixedCols: Array<{ key: string; label: string; w: number; align: 'left' | 'right' | 'center' }> = [
    { key: 'matiere', label: 'Disciplines', w: 138, align: 'left' },
    ...(showDevCompo
      ? [
          { key: 'dev', label: 'Moy. Dev.', w: 46, align: 'right' as const },
          { key: 'comp', label: 'Compo.', w: 44, align: 'right' as const },
        ]
      : []),
    { key: 'moy', label: 'Moy /20', w: 46, align: 'right' },
    { key: 'coeff', label: 'Coeff.', w: 36, align: 'right' },
    ...(showMoyCoeff ? [{ key: 'mc', label: 'Moy × Coeff', w: 54, align: 'right' as const }] : []),
    ...(showRangMat ? [{ key: 'rang', label: 'Rang', w: 34, align: 'center' as const }] : []),
  ];
  const fixedSum = fixedCols.reduce((acc, c) => acc + c.w, 0);
  const cols = [
    ...fixedCols,
    { key: 'app', label: 'Appréciations & Enseignant', w: Math.max(90, contentW - fixedSum), align: 'left' as const },
  ];

  const headerH = style === 'COMPACT' ? 19 : 22;
  doc.rect(margin, y, contentW, headerH).fillColor(accent).fill();
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.8);
  let cx = margin;
  for (const col of cols) {
    doc.text(col.label, cx + 4, y + (headerH > 20 ? 7 : 5), { width: col.w - 8, align: col.align });
    cx += col.w;
  }
  y += headerH;

  const rowH = style === 'COMPACT' ? (matieres.length > 12 ? 17.5 : 20) : matieres.length > 10 ? 21 : 25;
  matieres.forEach((m, idx) => {
    if (style !== 'CLASSIQUE' && idx % 2 === 1) {
      doc.rect(margin, y, contentW, rowH).fillColor('#F8FAFC').fill();
    }
    doc.rect(margin, y, contentW, rowH).lineWidth(style === 'CLASSIQUE' ? 0.6 : 0.4).strokeColor(
      style === 'CLASSIQUE' ? '#CBD5E1' : '#E2E8F0'
    ).stroke();

    const moyCoeff = m.moyenne !== null ? m.moyenne * m.coefficient : null;
    const appLines = [m.appreciation, options.afficher_enseignant !== false && m.enseignant_nom ? `(${m.enseignant_nom})` : '']
      .filter(Boolean)
      .join(' ');

    const rowData: Record<string, string> = {
      matiere: m.matiere_nom,
      dev: formatNum(m.moyenne_devoirs),
      comp: formatNum(m.note_composition),
      moy: formatNum(m.moyenne),
      coeff: String(m.coefficient),
      mc: formatNum(moyCoeff),
      rang: m.rang ? `${m.rang}${m.rang === 1 ? 'er' : 'e'}` : '—',
      app: appLines || '—',
    };

    cx = margin;
    cols.forEach((col) => {
      const isBold = col.key === 'matiere' || col.key === 'moy';
      doc.fillColor('#0F172A').font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(col.key === 'app' ? 7 : 7.8);
      doc.text(rowData[col.key], cx + 4, y + (rowH > 21 ? 7 : 5), {
        width: col.w - 8,
        align: col.align,
        height: rowH - 5,
        ellipsis: true,
      });
      cx += col.w;
    });
    y += rowH;
  });

  // Totals row
  const totalH = style === 'COMPACT' ? 19 : 22;
  doc.rect(margin, y, contentW, totalH).fillColor('#F1F5F9').fill();
  doc.rect(margin, y, contentW, totalH).lineWidth(0.6).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.2);
  doc.text('TOTAUX', margin + 4, y + (totalH > 20 ? 7 : 5), { width: 120 });

  let tx = margin;
  for (const col of cols) {
    if (col.key === 'coeff') {
      doc.text(formatNum(resPeriode?.total_coefficients, 1), tx + 4, y + (totalH > 20 ? 7 : 5), {
        width: col.w - 8,
        align: 'right',
      });
    } else if (col.key === 'mc') {
      doc.text(formatNum(resPeriode?.total_points), tx + 4, y + (totalH > 20 ? 7 : 5), {
        width: col.w - 8,
        align: 'right',
      });
    }
    tx += col.w;
  }
  y += totalH + (style === 'COMPACT' ? 8 : 10);

  // ---------------------------------------------------------------------------
  // SUMMARY BOXES (MOYENNE, RANG, MENTION, CLASSE, ASSIDUITÉ)
  // ---------------------------------------------------------------------------
  const boxH = style === 'COMPACT' ? 62 : 72;
  const leftBoxW = contentW * 0.52 - 6;
  const rightBoxW = contentW * 0.48 - 6;
  const rightBoxX = margin + leftBoxW + 12;

  doc.roundedRect(margin, y, leftBoxW, boxH, 4).lineWidth(1).strokeColor(accent).stroke();
  doc.fillColor('#475569').font('Helvetica').fontSize(8).text('MOYENNE GÉNÉRALE', margin + 12, y + 9);
  doc.fillColor(accent).font('Helvetica-Bold').fontSize(style === 'COMPACT' ? 17 : 19).text(
    `${formatNum(resPeriode?.moyenne_generale)} / 20`,
    margin + 12,
    y + 22
  );
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9).text(
    `Rang : ${formatRank(resPeriode?.rang, resPeriode?.effectif ?? 0)}`,
    margin + 146,
    y + 12
  );
  doc.fillColor(style === 'PRESTIGE' ? accent : '#0F172A').font('Helvetica-Bold').fontSize(9).text(
    `Mention : ${resPeriode?.mention || '—'}`,
    margin + 146,
    y + 28
  );

  if (options.afficher_moyenne_annuelle !== false && etab.calcul_moyenne_annuelle) {
    doc.fillColor('#475569').font('Helvetica').fontSize(7.8).text(
      `Moyenne annuelle (cumul périodes) : ${formatNum(moyAnnuelle)} / 20`,
      margin + 12,
      y + (style === 'COMPACT' ? 46 : 52)
    );
  }

  doc.roundedRect(rightBoxX, y, rightBoxW, boxH, 4).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
  if (options.afficher_min_max !== false) {
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text('Profil de la classe', rightBoxX + 10, y + 8);
    doc.fillColor('#475569').font('Helvetica').fontSize(7.8).text(
      `Moy. classe : ${formatNum(classStats.moy_classe)}  ·  Max : ${formatNum(classStats.max_classe)}  ·  Min : ${formatNum(classStats.min_classe)}`,
      rightBoxX + 10,
      y + 21
    );
  }
  if (options.afficher_absences !== false) {
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text('Assiduité & Retards (cours)', rightBoxX + 10, y + 36);
    doc.fillColor('#475569').font('Helvetica').fontSize(7.8).text(
      `Justifiées : ${abs?.heures_justifiees ?? 0} h  ·  Non justifiées : ${abs?.heures_non_justifiees ?? 0} h  ·  Retards : ${abs?.retards ?? 0}`,
      rightBoxX + 10,
      y + 49
    );
  }

  y += boxH + (style === 'COMPACT' ? 8 : 10);

  // ---------------------------------------------------------------------------
  // COUNCIL APPRECIATION & SIGNATURE / STAMP
  // ---------------------------------------------------------------------------
  const bottomH = style === 'COMPACT' ? 72 : 82;
  const councilW = contentW * 0.62 - 6;
  const sigW = contentW * 0.38 - 6;
  const sigX = margin + councilW + 12;

  doc.roundedRect(margin, y, councilW, bottomH, 4).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.2).text('Appréciation et décision du conseil de classe', margin + 10, y + 8);
  doc.fillColor('#334155').font('Helvetica').fontSize(8.2).text(
    resPeriode?.appreciation_conseil || 'Aucune observation saisie pour cette période.',
    margin + 10,
    y + 22,
    { width: councilW - 20, height: 32 }
  );
  if (resPeriode?.decision_conseil) {
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(8.5).text(
      `Décision : ${resPeriode.decision_conseil}`,
      margin + 10,
      y + bottomH - 18
    );
  }

  doc.roundedRect(sigX, y, sigW, bottomH, 4).lineWidth(0.7).strokeColor('#CBD5E1').stroke();
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.2).text(etab.titre_chef || "Le Chef d'Établissement", sigX + 10, y + 8, {
    width: sigW - 20,
    align: 'center',
  });

  if (options.afficher_cachet !== false) {
    const cachetBuf = decodeBase64Image(etab.cachet);
    const sigBuf = decodeBase64Image(etab.signature_chef);
    if (cachetBuf) {
      try {
        doc.image(cachetBuf, sigX + 14, y + 20, { fit: [46, 40] });
      } catch {
        // ignore
      }
    }
    if (sigBuf) {
      try {
        doc.image(sigBuf, sigX + sigW - 82, y + 20, { fit: [68, 40] });
      } catch {
        // ignore
      }
    }
  }
  doc.fillColor('#475569').font('Helvetica').fontSize(8).text(etab.nom_chef || '', sigX + 10, y + bottomH - 16, {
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

function parseEtabOptions(raw: string): BulletinOptions {
  const defaults: BulletinOptions = {
    afficher_min_max: true,
    afficher_enseignant: true,
    afficher_moyenne_annuelle: true,
    afficher_cachet: true,
    afficher_rang_matiere: true,
    afficher_devoirs_compo: true,
    afficher_moy_coeff: true,
    afficher_absences: true,
    afficher_filigrane_logo: false,
  };
  try {
    return { ...defaults, ...(JSON.parse(raw) as BulletinOptions) };
  } catch {
    return defaults;
  }
}

function drawBulletinPage(
  doc: PDFKit.PDFDocument,
  db: Database.Database,
  etablissementId: number,
  inscriptionId: number,
  periodeId: number,
  modeleOverride?: 'COLLEGE' | 'LYCEE',
  styleOverride?: BulletinStyle
): void {
  const etab = db.prepare('SELECT * FROM etablissement WHERE id = ?').get(etablissementId) as EtabRow | undefined;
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

  const options = parseEtabOptions(etab.options_bulletin_json);
  const modele = modeleOverride ?? (insc.cycle === 'COLLEGE' ? 'COLLEGE' : etab.modele_bulletin_defaut || 'LYCEE');
  const style: BulletinStyle = styleOverride ?? etab.style_bulletin ?? 'MODERNE';
  const accent = /^#[0-9A-Fa-f]{6}$/.test(etab.couleur_bulletin) ? etab.couleur_bulletin : '#0F766E';

  const resPeriode = db
    .prepare('SELECT * FROM resultat_periode WHERE inscription_id = ? AND periode_id = ?')
    .get(inscriptionId, periodeId) as DrawParams['resPeriode'];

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
    .get(insc.classe_id, periodeId) as DrawParams['classStats'];

  const matieres = db
    .prepare(`
      SELECT rm.*, m.nom AS matiere_nom, m.categorie
      FROM resultat_matiere rm
      JOIN matiere m ON m.id = rm.matiere_id
      WHERE rm.inscription_id = ? AND rm.periode_id = ?
      ORDER BY m.nom ASC
    `)
    .all(inscriptionId, periodeId) as MatiereResultRow[];

  const abs = db
    .prepare('SELECT heures_justifiees, heures_non_justifiees, retards FROM absence WHERE inscription_id = ? AND periode_id = ?')
    .get(inscriptionId, periodeId) as DrawParams['abs'];

  const moyAnnuelle = calculerMoyenneAnnuelle(db, etablissementId, inscriptionId, insc.annee_id);

  renderBulletinContent(doc, {
    etab,
    insc,
    periode,
    options,
    modele,
    style,
    accent,
    resPeriode,
    classStats,
    matieres,
    abs,
    moyAnnuelle,
  });
}

export function generatePreviewBulletinBuffer(
  db: Database.Database,
  etablissementId: number,
  overrides: {
    style?: BulletinStyle;
    couleur?: string;
    modele?: 'COLLEGE' | 'LYCEE';
  }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const etab = db.prepare('SELECT * FROM etablissement WHERE id = ?').get(etablissementId) as EtabRow | undefined;
    if (!etab) {
      reject(new Error('Établissement introuvable.'));
      return;
    }

    const sampleInsc = db
      .prepare(`
        SELECT i.id AS inscription_id
        FROM inscription i
        JOIN eleve e ON e.id = i.eleve_id
        WHERE i.etablissement_id = ? AND e.archive = 0
        LIMIT 1
      `)
      .get(etablissementId) as { inscription_id: number } | undefined;

    const samplePeriode = db
      .prepare('SELECT id FROM periode WHERE etablissement_id = ? ORDER BY validee DESC, ordre ASC LIMIT 1')
      .get(etablissementId) as { id: number } | undefined;

    const doc = new PDFDocument({ size: 'A4', margin: 34 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (sampleInsc && samplePeriode) {
      const patchedEtab: EtabRow = {
        ...etab,
        style_bulletin: overrides.style ?? etab.style_bulletin,
        couleur_bulletin:
          overrides.couleur && /^#[0-9A-Fa-f]{6}$/.test(overrides.couleur)
            ? overrides.couleur
            : etab.couleur_bulletin,
      };
      const insc = db
        .prepare(`
          SELECT i.id AS inscription_id, e.id AS eleve_id, e.matricule, e.nom, e.prenom,
            e.date_naissance, e.sexe, i.statut,
            c.id AS classe_id, c.nom AS classe_nom, n.nom AS niveau_nom, n.cycle,
            s.nom AS serie_nom, a.id AS annee_id, a.libelle AS annee_libelle
          FROM inscription i
          JOIN eleve e ON e.id = i.eleve_id
          JOIN classe c ON c.id = i.classe_id
          JOIN niveau n ON n.id = c.niveau_id
          LEFT JOIN serie s ON s.id = c.serie_id
          JOIN annee_scolaire a ON a.id = i.annee_id
          WHERE i.id = ?
        `)
        .get(sampleInsc.inscription_id) as InscriptionDetailRow;
      const periode = db.prepare('SELECT * FROM periode WHERE id = ?').get(samplePeriode.id) as PeriodeRow;
      const options = parseEtabOptions(patchedEtab.options_bulletin_json);
      const resPeriode = db
        .prepare('SELECT * FROM resultat_periode WHERE inscription_id = ? AND periode_id = ?')
        .get(insc.inscription_id, periode.id) as DrawParams['resPeriode'];
      const classStats = db
        .prepare(`
          SELECT AVG(rp.moyenne_generale) AS moy_classe, MIN(rp.moyenne_generale) AS min_classe, MAX(rp.moyenne_generale) AS max_classe
          FROM resultat_periode rp JOIN inscription i ON i.id = rp.inscription_id
          WHERE i.classe_id = ? AND rp.periode_id = ? AND rp.moyenne_generale IS NOT NULL
        `)
        .get(insc.classe_id, periode.id) as DrawParams['classStats'];
      const matieres = db
        .prepare(`
          SELECT rm.*, m.nom AS matiere_nom, m.categorie FROM resultat_matiere rm
          JOIN matiere m ON m.id = rm.matiere_id WHERE rm.inscription_id = ? AND rm.periode_id = ?
          ORDER BY m.nom ASC
        `)
        .all(insc.inscription_id, periode.id) as MatiereResultRow[];
      const abs = db
        .prepare('SELECT heures_justifiees, heures_non_justifiees, retards FROM absence WHERE inscription_id = ? AND periode_id = ?')
        .get(insc.inscription_id, periode.id) as DrawParams['abs'];

      renderBulletinContent(doc, {
        etab: patchedEtab,
        insc,
        periode,
        options,
        modele: overrides.modele ?? patchedEtab.modele_bulletin_defaut,
        style: patchedEtab.style_bulletin,
        accent: patchedEtab.couleur_bulletin,
        resPeriode,
        classStats,
        matieres,
        abs,
        moyAnnuelle: 14.2,
      });
    } else {
      // Synthetic preview when school has no students yet
      const accent =
        overrides.couleur && /^#[0-9A-Fa-f]{6}$/.test(overrides.couleur) ? overrides.couleur : etab.couleur_bulletin;
      renderBulletinContent(doc, {
        etab,
        insc: {
          inscription_id: 0,
          eleve_id: 0,
          matricule: 'EX-2025-001',
          nom: 'DIOP',
          prenom: 'Fatou Kiné',
          date_naissance: '2008-04-12',
          sexe: 'F',
          statut: 'NOUVEAU',
          classe_id: 0,
          classe_nom: 'Terminale S2 A',
          niveau_nom: 'Terminale',
          cycle: 'LYCEE',
          serie_nom: 'Série S2',
          annee_id: 0,
          annee_libelle: '2025-2026',
        },
        periode: { id: 0, nom: 'Semestre 1 (Exemple)', ordre: 1, validee: 1, verrouillee: 0, type_decoupage: 'SEMESTRE' },
        options: parseEtabOptions(etab.options_bulletin_json),
        modele: overrides.modele ?? etab.modele_bulletin_defaut,
        style: overrides.style ?? etab.style_bulletin ?? 'MODERNE',
        accent,
        resPeriode: {
          moyenne_generale: 15.12,
          total_points: 347.75,
          total_coefficients: 23,
          rang: 2,
          effectif: 34,
          mention: 'Encouragements',
          appreciation_conseil: 'Très bon semestre. Élève sérieuse et régulière.',
          decision_conseil: 'Encouragements du conseil',
        },
        classStats: { moy_classe: 11.45, min_classe: 6.8, max_classe: 16.2 },
        matieres: [
          { matiere_nom: 'Mathématiques', categorie: 'Sciences', moyenne_devoirs: 15.5, note_composition: 16, moyenne: 15.75, coefficient: 5, rang: 2, appreciation: 'Très bien', enseignant_nom: 'M. Fall' },
          { matiere_nom: 'Sciences Physiques', categorie: 'Sciences', moyenne_devoirs: 14.5, note_composition: 15, moyenne: 14.75, coefficient: 6, rang: 3, appreciation: 'Bon ensemble', enseignant_nom: 'M. Sow' },
          { matiere_nom: 'SVT', categorie: 'Sciences', moyenne_devoirs: 15, note_composition: 16.5, moyenne: 15.75, coefficient: 6, rang: 1, appreciation: 'Excellent', enseignant_nom: 'M. Sow' },
          { matiere_nom: 'Français', categorie: 'Lettres', moyenne_devoirs: 13.5, note_composition: 14, moyenne: 13.75, coefficient: 3, rang: 4, appreciation: 'Assez bien', enseignant_nom: 'Mme Diop' },
          { matiere_nom: 'Anglais', categorie: 'Langues', moyenne_devoirs: 15, note_composition: 15.5, moyenne: 15.25, coefficient: 2, rang: 2, appreciation: 'Très bien', enseignant_nom: 'Mme Diop' },
          { matiere_nom: 'EPS', categorie: 'Sport', moyenne_devoirs: 16, note_composition: 16, moyenne: 16, coefficient: 1, rang: 1, appreciation: 'Dynamique', enseignant_nom: 'M. Ndiaye' },
        ],
        abs: { heures_justifiees: 2, heures_non_justifiees: 0, retards: 1 },
        moyAnnuelle: 15.12,
      });
    }

    doc.end();
  });
}

export function generateStudentBulletinBuffer(
  db: Database.Database,
  etablissementId: number,
  inscriptionId: number,
  periodeId: number,
  modeleOverride?: 'COLLEGE' | 'LYCEE',
  styleOverride?: BulletinStyle
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 34 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    drawBulletinPage(doc, db, etablissementId, inscriptionId, periodeId, modeleOverride, styleOverride);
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
  modeleOverride?: 'COLLEGE' | 'LYCEE',
  styleOverride?: BulletinStyle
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

    const doc = new PDFDocument({ size: 'A4', margin: 34 });
    const stream = fs.createWriteStream(outputPath);
    doc.pipe(stream);

    if (students.length === 0) {
      doc.fontSize(12).text('Aucun élève inscrit dans cette classe.', 50, 50);
    } else {
      students.forEach((st, idx) => {
        if (idx > 0) doc.addPage();
        drawBulletinPage(doc, db, etablissementId, st.id, periodeId, modeleOverride, styleOverride);
        onProgress(idx + 1, students.length);
      });
    }

    doc.end();
    stream.on('finish', () => resolve(students.length));
    stream.on('error', reject);
  });
}
