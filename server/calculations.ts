import type Database from 'better-sqlite3';

export interface MentionSeuil {
  min: number;
  label: string;
}

interface ClasseRow {
  id: number;
  etablissement_id: number;
  annee_id: number;
  niveau_id: number;
  serie_id: number | null;
}

interface EtabConfigRow {
  poids_devoirs: number;
  poids_composition: number;
  regle_absence: 'ABSENT_ZERO' | 'ABSENT_EXCLU';
  seuils_mentions_json: string;
}

interface ProgMatiereRow {
  matiere_id: number;
  coefficient: number;
  note_max: number;
  matiere_nom: string;
}

interface InscriptionRow {
  id: number;
  statut: string;
}

interface EvaluationRow {
  id: number;
  matiere_id: number;
  type: 'DEVOIR' | 'COMPOSITION';
  note_max: number;
}

interface NoteRow {
  evaluation_id: number;
  inscription_id: number;
  valeur: number | null;
  statut_note: 'SAISIE' | 'ABSENT' | 'NON_NOTE' | 'DISPENSE';
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function determineMention(moyenne: number | null, seuilsJson: string): string {
  if (moyenne === null || Number.isNaN(moyenne)) return '';
  let seuils: MentionSeuil[] = [];
  try {
    seuils = JSON.parse(seuilsJson) as MentionSeuil[];
  } catch {
    seuils = [
      { min: 16, label: 'Félicitations' },
      { min: 14, label: 'Encouragements' },
      { min: 12, label: "Tableau d'honneur" },
      { min: 10, label: 'Passable' },
      { min: 8, label: 'Avertissement' },
      { min: 0, label: 'Blâme' },
    ];
  }
  const sorted = [...seuils].sort((a, b) => b.min - a.min);
  for (const s of sorted) {
    if (moyenne >= s.min) return s.label;
  }
  return '';
}

export function recalculerClassePeriode(
  db: Database.Database,
  etablissementId: number,
  classeId: number,
  periodeId: number
): void {
  const classe = db
    .prepare('SELECT id, etablissement_id, annee_id, niveau_id, serie_id FROM classe WHERE id = ? AND etablissement_id = ?')
    .get(classeId, etablissementId) as ClasseRow | undefined;
  if (!classe) return;

  const etab = db
    .prepare('SELECT poids_devoirs, poids_composition, regle_absence, seuils_mentions_json FROM etablissement WHERE id = ?')
    .get(etablissementId) as EtabConfigRow | undefined;
  if (!etab) return;

  const progRows = (
    classe.serie_id
      ? db.prepare(`
          SELECT pm.matiere_id, pm.coefficient, pm.note_max, m.nom AS matiere_nom
          FROM programme_matiere pm
          JOIN matiere m ON m.id = pm.matiere_id
          WHERE pm.etablissement_id = ? AND pm.niveau_id = ? AND pm.serie_id = ?
          ORDER BY m.nom ASC
        `).all(etablissementId, classe.niveau_id, classe.serie_id)
      : db.prepare(`
          SELECT pm.matiere_id, pm.coefficient, pm.note_max, m.nom AS matiere_nom
          FROM programme_matiere pm
          JOIN matiere m ON m.id = pm.matiere_id
          WHERE pm.etablissement_id = ? AND pm.niveau_id = ? AND pm.serie_id IS NULL
          ORDER BY m.nom ASC
        `).all(etablissementId, classe.niveau_id)
  ) as ProgMatiereRow[];

  const inscriptions = db
    .prepare(`
      SELECT i.id, i.statut
      FROM inscription i
      JOIN eleve e ON e.id = i.eleve_id
      WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND e.archive = 0
    `)
    .all(etablissementId, classeId, classe.annee_id) as InscriptionRow[];

  const evaluations = db
    .prepare(`
      SELECT id, matiere_id, type, note_max
      FROM evaluation
      WHERE etablissement_id = ? AND classe_id = ? AND periode_id = ?
    `)
    .all(etablissementId, classeId, periodeId) as EvaluationRow[];

  const evalIds = evaluations.map((e) => e.id);
  const notesByKey = new Map<string, NoteRow>();
  if (evalIds.length > 0) {
    const placeholders = evalIds.map(() => '?').join(',');
    const noteRows = db
      .prepare(`SELECT evaluation_id, inscription_id, valeur, statut_note FROM note WHERE evaluation_id IN (${placeholders})`)
      .all(...evalIds) as NoteRow[];
    for (const n of noteRows) {
      notesByKey.set(`${n.evaluation_id}:${n.inscription_id}`, n);
    }
  }

  // Teacher names per subject for this class
  const affectations = db
    .prepare(`
      SELECT a.matiere_id, u.nom AS enseignant_nom
      FROM affectation a
      JOIN utilisateur u ON u.id = a.enseignant_id
      WHERE a.etablissement_id = ? AND a.classe_id = ?
    `)
    .all(etablissementId, classeId) as Array<{ matiere_id: number; enseignant_nom: string }>;
  const teacherByMatiere = new Map<number, string>();
  for (const a of affectations) {
    teacherByMatiere.set(a.matiere_id, a.enseignant_nom);
  }

  // Preserve existing appreciations
  const existingMatApp = db
    .prepare(`
      SELECT inscription_id, matiere_id, appreciation
      FROM resultat_matiere
      WHERE etablissement_id = ? AND periode_id = ?
    `)
    .all(etablissementId, periodeId) as Array<{ inscription_id: number; matiere_id: number; appreciation: string }>;
  const matAppMap = new Map<string, string>();
  for (const r of existingMatApp) {
    matAppMap.set(`${r.inscription_id}:${r.matiere_id}`, r.appreciation ?? '');
  }

  const existingPerApp = db
    .prepare(`
      SELECT inscription_id, appreciation_conseil, decision_conseil
      FROM resultat_periode
      WHERE etablissement_id = ? AND periode_id = ?
    `)
    .all(etablissementId, periodeId) as Array<{
      inscription_id: number;
      appreciation_conseil: string;
      decision_conseil: string;
    }>;
  const perAppMap = new Map<number, { appreciation_conseil: string; decision_conseil: string }>();
  for (const r of existingPerApp) {
    perAppMap.set(r.inscription_id, {
      appreciation_conseil: r.appreciation_conseil ?? '',
      decision_conseil: r.decision_conseil ?? '',
    });
  }

  const upsertMat = db.prepare(`
    INSERT INTO resultat_matiere (
      etablissement_id, inscription_id, matiere_id, periode_id,
      moyenne_devoirs, note_composition, moyenne, coefficient, rang, appreciation, enseignant_nom
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(inscription_id, matiere_id, periode_id) DO UPDATE SET
      moyenne_devoirs = excluded.moyenne_devoirs,
      note_composition = excluded.note_composition,
      moyenne = excluded.moyenne,
      coefficient = excluded.coefficient,
      rang = excluded.rang,
      enseignant_nom = excluded.enseignant_nom
  `);

  const upsertPer = db.prepare(`
    INSERT INTO resultat_periode (
      etablissement_id, inscription_id, periode_id,
      moyenne_generale, total_points, total_coefficients, rang, effectif, mention,
      appreciation_conseil, decision_conseil
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(inscription_id, periode_id) DO UPDATE SET
      moyenne_generale = excluded.moyenne_generale,
      total_points = excluded.total_points,
      total_coefficients = excluded.total_coefficients,
      rang = excluded.rang,
      effectif = excluded.effectif,
      mention = excluded.mention
  `);

  const studentTotals = new Map<number, { totalPoints: number; totalCoeffs: number }>();
  for (const insc of inscriptions) {
    studentTotals.set(insc.id, { totalPoints: 0, totalCoeffs: 0 });
  }

  const tx = db.transaction(() => {
    // 1. Compute per-subject results and subject ranks
    for (const prog of progRows) {
      const matEvals = evaluations.filter((e) => e.matiere_id === prog.matiere_id);
      const devoirEvals = matEvals.filter((e) => e.type === 'DEVOIR');
      const compoEvals = matEvals.filter((e) => e.type === 'COMPOSITION');

      const subjectScores: Array<{
        inscriptionId: number;
        moyDevoirs: number | null;
        noteCompo: number | null;
        moyenne: number | null;
        dispensed: boolean;
      }> = [];

      for (const insc of inscriptions) {
        let hasDispense = false;
        const devoirVals: number[] = [];
        for (const ev of devoirEvals) {
          const n = notesByKey.get(`${ev.id}:${insc.id}`);
          if (!n) continue;
          if (n.statut_note === 'DISPENSE') {
            hasDispense = true;
          } else if (n.statut_note === 'SAISIE' && n.valeur !== null) {
            const normalized = ev.note_max > 0 ? (n.valeur / ev.note_max) * 20 : n.valeur;
            devoirVals.push(normalized);
          } else if (n.statut_note === 'ABSENT') {
            if (etab.regle_absence === 'ABSENT_ZERO' && insc.statut !== 'ARRIVE_EN_COURS') {
              devoirVals.push(0);
            }
          }
        }

        const compoVals: number[] = [];
        for (const ev of compoEvals) {
          const n = notesByKey.get(`${ev.id}:${insc.id}`);
          if (!n) continue;
          if (n.statut_note === 'DISPENSE') {
            hasDispense = true;
          } else if (n.statut_note === 'SAISIE' && n.valeur !== null) {
            const normalized = ev.note_max > 0 ? (n.valeur / ev.note_max) * 20 : n.valeur;
            compoVals.push(normalized);
          } else if (n.statut_note === 'ABSENT') {
            if (etab.regle_absence === 'ABSENT_ZERO' && insc.statut !== 'ARRIVE_EN_COURS') {
              compoVals.push(0);
            }
          }
        }

        if (hasDispense) {
          subjectScores.push({
            inscriptionId: insc.id,
            moyDevoirs: null,
            noteCompo: null,
            moyenne: null,
            dispensed: true,
          });
          continue;
        }

        const moyDevoirs =
          devoirVals.length > 0
            ? round2(devoirVals.reduce((acc, v) => acc + v, 0) / devoirVals.length)
            : null;
        const noteCompo =
          compoVals.length > 0
            ? round2(compoVals.reduce((acc, v) => acc + v, 0) / compoVals.length)
            : null;

        let moyenne: number | null = null;
        const wD = etab.poids_devoirs > 0 ? etab.poids_devoirs : 1;
        const wC = etab.poids_composition > 0 ? etab.poids_composition : 1;

        if (moyDevoirs !== null && noteCompo !== null) {
          moyenne = round2((moyDevoirs * wD + noteCompo * wC) / (wD + wC));
        } else if (moyDevoirs !== null) {
          moyenne = moyDevoirs;
        } else if (noteCompo !== null) {
          moyenne = noteCompo;
        }

        if (moyenne !== null) {
          const totals = studentTotals.get(insc.id)!;
          totals.totalPoints += moyenne * prog.coefficient;
          totals.totalCoeffs += prog.coefficient;
        }

        subjectScores.push({
          inscriptionId: insc.id,
          moyDevoirs,
          noteCompo,
          moyenne,
          dispensed: false,
        });
      }

      // Rank students in this subject with ex-aequo handling
      const ranked = [...subjectScores]
        .filter((s) => s.moyenne !== null)
        .sort((a, b) => (b.moyenne ?? 0) - (a.moyenne ?? 0));

      const subjectRankMap = new Map<number, number>();
      let prevScore: number | null = null;
      let prevRank = 0;
      ranked.forEach((item, idx) => {
        if (prevScore !== null && item.moyenne === prevScore) {
          subjectRankMap.set(item.inscriptionId, prevRank);
        } else {
          const r = idx + 1;
          subjectRankMap.set(item.inscriptionId, r);
          prevRank = r;
          prevScore = item.moyenne;
        }
      });

      const teacherName = teacherByMatiere.get(prog.matiere_id) ?? '';
      for (const s of subjectScores) {
        const existingApp = matAppMap.get(`${s.inscriptionId}:${prog.matiere_id}`) ?? '';
        const finalApp = s.dispensed && !existingApp ? 'Dispensé(e)' : existingApp;
        upsertMat.run(
          etablissementId,
          s.inscriptionId,
          prog.matiere_id,
          periodeId,
          s.moyDevoirs,
          s.noteCompo,
          s.moyenne,
          prog.coefficient,
          subjectRankMap.get(s.inscriptionId) ?? null,
          finalApp,
          teacherName
        );
      }
    }

    // 2. Compute general averages and overall class ranks
    const periodResults: Array<{
      inscriptionId: number;
      moyenneGenerale: number | null;
      totalPoints: number;
      totalCoeffs: number;
    }> = [];

    for (const insc of inscriptions) {
      const totals = studentTotals.get(insc.id)!;
      const moyenneGenerale =
        totals.totalCoeffs > 0 ? round2(totals.totalPoints / totals.totalCoeffs) : null;
      periodResults.push({
        inscriptionId: insc.id,
        moyenneGenerale,
        totalPoints: round2(totals.totalPoints),
        totalCoeffs: round2(totals.totalCoeffs),
      });
    }

    const sortedOverall = [...periodResults]
      .filter((r) => r.moyenneGenerale !== null)
      .sort((a, b) => (b.moyenneGenerale ?? 0) - (a.moyenneGenerale ?? 0));

    const overallRankMap = new Map<number, number>();
    let lastAvg: number | null = null;
    let lastRank = 0;
    sortedOverall.forEach((item, idx) => {
      if (lastAvg !== null && item.moyenneGenerale === lastAvg) {
        overallRankMap.set(item.inscriptionId, lastRank);
      } else {
        const r = idx + 1;
        overallRankMap.set(item.inscriptionId, r);
        lastRank = r;
        lastAvg = item.moyenneGenerale;
      }
    });

    const effectif = inscriptions.length;
    for (const res of periodResults) {
      const mention = determineMention(res.moyenneGenerale, etab.seuils_mentions_json);
      const existing = perAppMap.get(res.inscriptionId);
      upsertPer.run(
        etablissementId,
        res.inscriptionId,
        periodeId,
        res.moyenneGenerale,
        res.totalPoints,
        res.totalCoeffs,
        overallRankMap.get(res.inscriptionId) ?? null,
        effectif,
        mention,
        existing?.appreciation_conseil ?? '',
        existing?.decision_conseil ?? ''
      );
    }
  });

  tx();
}

export function calculerMoyenneAnnuelle(
  db: Database.Database,
  etablissementId: number,
  inscriptionId: number,
  anneeId: number
): number | null {
  const rows = db
    .prepare(`
      SELECT rp.moyenne_generale
      FROM resultat_periode rp
      JOIN periode p ON p.id = rp.periode_id
      WHERE rp.etablissement_id = ? AND rp.inscription_id = ? AND p.annee_id = ? AND rp.moyenne_generale IS NOT NULL
      ORDER BY p.ordre ASC
    `)
    .all(etablissementId, inscriptionId, anneeId) as Array<{ moyenne_generale: number }>;

  if (rows.length === 0) return null;
  const sum = rows.reduce((acc, r) => acc + r.moyenne_generale, 0);
  return round2(sum / rows.length);
}

export function recalculerAbsencesClassePeriode(
  db: Database.Database,
  etablissementId: number,
  classeId: number,
  periodeId: number
): void {
  const classe = db
    .prepare('SELECT annee_id FROM classe WHERE id = ? AND etablissement_id = ?')
    .get(classeId, etablissementId) as { annee_id: number } | undefined;
  if (!classe) return;

  const inscriptions = db
    .prepare(`
      SELECT i.id
      FROM inscription i
      JOIN eleve e ON e.id = i.eleve_id
      WHERE i.etablissement_id = ? AND i.classe_id = ? AND i.annee_id = ? AND e.archive = 0
    `)
    .all(etablissementId, classeId, classe.annee_id) as Array<{ id: number }>;

  const aggStmt = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN ac.statut = 'ABSENT_J' THEN ac.duree_heures ELSE 0 END), 0) AS hj,
      COALESCE(SUM(CASE WHEN ac.statut = 'ABSENT_NJ' THEN ac.duree_heures ELSE 0 END), 0) AS hnj,
      COALESCE(SUM(CASE WHEN ac.statut = 'RETARD' THEN 1 ELSE 0 END), 0) AS retards
    FROM absence_cours ac
    JOIN seance_cours sc ON sc.id = ac.seance_id
    WHERE ac.etablissement_id = ? AND ac.inscription_id = ? AND sc.periode_id = ?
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
    for (const insc of inscriptions) {
      const agg = aggStmt.get(etablissementId, insc.id, periodeId) as {
        hj: number;
        hnj: number;
        retards: number;
      };
      upsertAbs.run(
        etablissementId,
        insc.id,
        periodeId,
        round2(agg.hj),
        round2(agg.hnj),
        Math.round(agg.retards)
      );
    }
  })();
}

