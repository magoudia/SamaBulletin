import React, { useEffect, useState } from 'react';
import {
  Calculator,
  Download,
  FileDown,
  FileSpreadsheet,
  Lock,
  MessageSquareText,
  RefreshCw,
  Save,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import type { BulletinStyle, Classe, Periode, ResultatClasseResponse, User } from '../types';

interface ResultsBulletinsViewProps {
  user: User;
  classesProfPrincipal: Array<{ id: number; nom: string }>;
  defaultStyle?: BulletinStyle;
}

const STANDARD_SUBJECT_FORMULAS = [
  'Excellent travail, félicitations.',
  'Très bon ensemble, continuez.',
  'Bon travail, élève sérieux(se).',
  'Assez bien, peut encore progresser.',
  'Ensemble moyen, efforts attendus.',
  'Travail insuffisant, ressaisissez-vous.',
];

const STANDARD_DECISIONS = [
  'Félicitations du conseil',
  'Encouragements du conseil',
  "Tableau d'honneur",
  'Peut mieux faire',
  'Mise en garde travail',
  'Admis(e) en classe supérieure',
  'Redoublement proposé',
];

type ViewMode = 'tableau' | 'appreciations' | 'conseil';

export const ResultsBulletinsView: React.FC<ResultsBulletinsViewProps> = ({
  user,
  classesProfPrincipal,
  defaultStyle = 'MODERNE',
}) => {
  const [classes, setClasses] = useState<Classe[]>([]);
  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [selectedClasseId, setSelectedClasseId] = useState<number | ''>('');
  const [selectedPeriodeId, setSelectedPeriodeId] = useState<number | ''>('');
  const [modeleBulletin, setModeleBulletin] = useState<'COLLEGE' | 'LYCEE'>('LYCEE');
  const [styleBulletin, setStyleBulletin] = useState<BulletinStyle>(defaultStyle);

  useEffect(() => {
    if (defaultStyle) setStyleBulletin(defaultStyle);
  }, [defaultStyle]);

  const [data, setData] = useState<ResultatClasseResponse | null>(null);
  const [mode, setMode] = useState<ViewMode>('tableau');

  // Subject appreciation state
  const [appMatiereId, setAppMatiereId] = useState<number | ''>('');
  const [matAppDraft, setMatAppDraft] = useState<Record<number, string>>({});

  // Council & absences state
  const [conseilDraft, setConseilDraft] = useState<
    Record<
      number,
      {
        appreciation_conseil: string;
        decision_conseil: string;
        heures_justifiees: number;
        heures_non_justifiees: number;
        retards: number;
      }
    >
  >({});

  // Batch PDF job state (F-34)
  const [batchJob, setBatchJob] = useState<{
    id: string;
    statut: 'EN_ATTENTE' | 'EN_COURS' | 'TERMINE' | 'ERREUR';
    total: number;
    traite: number;
    erreur?: string;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [structData, perData, affData] = await Promise.all([
          apiRequest<{ classes: Classe[] }>('/api/academique/structure'),
          apiRequest<Periode[]>('/api/periodes'),
          apiRequest<Array<{ classe_id: number }>>('/api/mes-affectations'),
        ]);

        let availableClasses = structData.classes;
        if (user.role === 'ENSEIGNANT') {
          const allowedIds = new Set([
            ...affData.map((a) => a.classe_id),
            ...classesProfPrincipal.map((c) => c.id),
          ]);
          availableClasses = availableClasses.filter((c) => allowedIds.has(c.id));
        }

        setClasses(availableClasses);
        setPeriodes(perData);
        if (availableClasses.length > 0) {
          setSelectedClasseId(availableClasses[0].id);
          setModeleBulletin(availableClasses[0].cycle === 'COLLEGE' ? 'COLLEGE' : 'LYCEE');
        }
        if (perData.length > 0) setSelectedPeriodeId(perData[0].id);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur chargement.');
      }
    })();
  }, [user.role]);

  const loadResults = async () => {
    if (!selectedClasseId || !selectedPeriodeId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<ResultatClasseResponse>(
        `/api/resultats/classe/${selectedClasseId}/periode/${selectedPeriodeId}`
      );
      setData(res);

      const editableMats = res.programme.filter((p) => res.editableMatieres.includes(p.matiere_id));
      const defaultMatId = editableMats[0]?.matiere_id ?? res.programme[0]?.matiere_id ?? '';
      setAppMatiereId((prev) =>
        prev && editableMats.some((m) => m.matiere_id === prev) ? prev : defaultMatId
      );

      // Initialize council draft
      const cDraft: typeof conseilDraft = {};
      for (const el of res.eleves) {
        cDraft[el.inscription_id] = {
          appreciation_conseil: el.appreciation_conseil || '',
          decision_conseil: el.decision_conseil || '',
          heures_justifiees: el.heures_justifiees || 0,
          heures_non_justifiees: el.heures_non_justifiees || 0,
          retards: el.retards || 0,
        };
      }
      setConseilDraft(cDraft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement résultats.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResults();
  }, [selectedClasseId, selectedPeriodeId]);

  useEffect(() => {
    if (!data || !appMatiereId) return;
    const draft: Record<number, string> = {};
    for (const el of data.eleves) {
      const rm = data.resultatsMatiere.find(
        (r) => r.inscription_id === el.inscription_id && r.matiere_id === Number(appMatiereId)
      );
      draft[el.inscription_id] = rm?.appreciation || '';
    }
    setMatAppDraft(draft);
  }, [data, appMatiereId]);

  // Poll batch job progress (F-34)
  useEffect(() => {
    if (!batchJob || batchJob.statut === 'TERMINE' || batchJob.statut === 'ERREUR') return;
    const timer = setInterval(async () => {
      try {
        const updated = await apiRequest<typeof batchJob>(`/api/bulletins/lot/${batchJob.id}`);
        setBatchJob(updated);
      } catch {
        clearInterval(timer);
      }
    }, 600);
    return () => clearInterval(timer);
  }, [batchJob]);

  const handleRecalculate = async () => {
    if (!selectedClasseId || !selectedPeriodeId) return;
    setError('');
    setSuccess('');
    try {
      await apiRequest('/api/resultats/recalculer', {
        method: 'POST',
        body: JSON.stringify({ classe_id: selectedClasseId, periode_id: selectedPeriodeId }),
      });
      setSuccess('Moyennes, rangs et mentions recalculés.');
      loadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur recalcul.');
    }
  };

  const handleSaveSubjectAppreciations = async () => {
    if (!selectedClasseId || !selectedPeriodeId || !appMatiereId) return;
    setError('');
    setSuccess('');
    try {
      const items = Object.entries(matAppDraft).map(([inscId, appreciation]) => ({
        inscription_id: Number(inscId),
        appreciation,
      }));
      await apiRequest('/api/resultats/appreciation-matiere', {
        method: 'PUT',
        body: JSON.stringify({
          classe_id: selectedClasseId,
          matiere_id: Number(appMatiereId),
          periode_id: selectedPeriodeId,
          items,
        }),
      });
      setSuccess('Appréciations de la matière enregistrées.');
      loadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement appréciations.');
    }
  };

  const handleSaveConseil = async () => {
    if (!selectedClasseId || !selectedPeriodeId) return;
    setError('');
    setSuccess('');
    try {
      const items = Object.entries(conseilDraft).map(([inscId, val]) => ({
        inscription_id: Number(inscId),
        ...val,
      }));
      await apiRequest('/api/resultats/conseil-classe', {
        method: 'PUT',
        body: JSON.stringify({
          classe_id: selectedClasseId,
          periode_id: selectedPeriodeId,
          items,
        }),
      });
      setSuccess('Appréciations du conseil de classe et absences enregistrées.');
      loadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement conseil.');
    }
  };

  const handleStartBatchPdf = async () => {
    if (!selectedClasseId || !selectedPeriodeId) return;
    setError('');
    try {
      const res = await apiRequest<{ jobId: string; total: number }>('/api/bulletins/lot', {
        method: 'POST',
        body: JSON.stringify({
          classe_id: selectedClasseId,
          periode_id: selectedPeriodeId,
          modele: modeleBulletin,
          style: styleBulletin,
        }),
      });
      setBatchJob({ id: res.jobId, statut: 'EN_COURS', total: res.total, traite: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lancement lot PDF.');
    }
  };

  const scoreLookup = new Map(
    data?.resultatsMatiere.map((rm) => [`${rm.inscription_id}:${rm.matiere_id}`, rm]) ?? []
  );

  const isLocked = Boolean(data?.periode.verrouillee);
  const canGenerateBulletins = user.role === 'ADMIN_ETABLISSEMENT' || Boolean(data?.canEditConseil);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Moyennes, appréciations et bulletins
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Consultez les classements, saisissez les appréciations et générez les bulletins PDF (individuels ou en lot).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedClasseId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setSelectedClasseId(id);
              const cl = classes.find((c) => c.id === id);
              if (cl?.cycle) setModeleBulletin(cl.cycle);
              setBatchJob(null);
            }}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom} ({c.effectif ?? 0} él.)
              </option>
            ))}
          </select>

          <select
            value={selectedPeriodeId}
            onChange={(e) => {
              setSelectedPeriodeId(Number(e.target.value));
              setBatchJob(null);
            }}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium"
          >
            {periodes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom} {p.validee ? '· Validée' : '· Provisoire'}
              </option>
            ))}
          </select>

          <select
            value={modeleBulletin}
            onChange={(e) => setModeleBulletin(e.target.value as 'COLLEGE' | 'LYCEE')}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
            title="Cycle du bulletin PDF"
          >
            <option value="LYCEE">Modèle Lycée</option>
            <option value="COLLEGE">Modèle Collège</option>
          </select>

          <select
            value={styleBulletin}
            onChange={(e) => setStyleBulletin(e.target.value as BulletinStyle)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium"
            title="Style visuel du bulletin PDF"
          >
            <option value="MODERNE">Style Moderne</option>
            <option value="CLASSIQUE">Style Classique Officiel</option>
            <option value="COMPACT">Style Compact 1 page</option>
            <option value="PRESTIGE">Style Prestige Cadre</option>
          </select>
        </div>
      </div>

      {/* Mode Switch & Export Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setMode('tableau')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              mode === 'tableau' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tableau des résultats & Bulletins
          </button>
          <button
            type="button"
            onClick={() => setMode('appreciations')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              mode === 'appreciations' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Appréciations par matière
          </button>
          {data?.canEditConseil && (
            <button
              type="button"
              onClick={() => setMode('conseil')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                mode === 'conseil' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Conseil de classe & Absences
            </button>
          )}
        </div>

        {data && (
          <div className="flex flex-wrap items-center gap-2">
            {user.role === 'ADMIN_ETABLISSEMENT' && (
              <button
                type="button"
                onClick={handleRecalculate}
                className="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Calculator className="w-3.5 h-3.5" />
                Recalculer
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                downloadAuthorizedFile(
                  `/api/bulletins/export-excel/classe/${selectedClasseId}/periode/${selectedPeriodeId}`,
                  `Releve_${data.classe.nom}.xlsx`
                )
              }
              className="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Relevé Excel
            </button>
            {canGenerateBulletins && (
              <button
                type="button"
                onClick={handleStartBatchPdf}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileDown className="w-4 h-4" />
                Générer tous les bulletins (PDF en lot)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Period provisional / lock status notice */}
      {data && !data.periode.validee && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Période non validée : tous les bulletins générés comporteront le filigrane <strong>PROVISOIRE</strong> jusqu'à validation par l'administration.
        </div>
      )}

      {isLocked && (
        <div className="p-3 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-800 flex items-center gap-2">
          <Lock className="w-4 h-4 text-red-700 shrink-0" />
          Période verrouillée : les appréciations et absences ne sont plus modifiables.
        </div>
      )}

      {/* Batch PDF progress bar */}
      {batchJob && (
        <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 flex-1">
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              {batchJob.statut === 'EN_COURS' && <RefreshCw className="w-4 h-4 animate-spin text-teal-700" />}
              <span>
                {batchJob.statut === 'TERMINE'
                  ? `Lot prêt : ${batchJob.total} bulletin(s) PDF généré(s)`
                  : batchJob.statut === 'ERREUR'
                  ? `Erreur génération : ${batchJob.erreur}`
                  : `Génération en lot en cours (${batchJob.traite} / ${batchJob.total})...`}
              </span>
            </div>
            <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
              <div
                className="bg-teal-700 h-2 transition-all"
                style={{
                  width: `${batchJob.total > 0 ? Math.round((batchJob.traite / batchJob.total) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
          {batchJob.statut === 'TERMINE' && (
            <button
              type="button"
              onClick={() =>
                downloadAuthorizedFile(
                  `/api/bulletins/lot/${batchJob.id}/telecharger`,
                  `Bulletins_${data?.classe.nom ?? 'classe'}.pdf`
                )
              }
              className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <Download className="w-4 h-4" />
              Télécharger le PDF groupé
            </button>
          )}
        </div>
      )}

      {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {success && <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {/* Main Content */}
      {loading || !data ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          {loading ? 'Chargement des résultats...' : 'Sélectionnez une classe et une période.'}
        </div>
      ) : mode === 'tableau' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-3 text-right">Rang</th>
                  <th className="py-3 px-3">Élève</th>
                  {data.programme.map((p) => (
                    <th key={p.matiere_id} className="py-3 px-2.5 text-right whitespace-nowrap" title={p.matiere_nom}>
                      <div>{p.matiere_code}</div>
                      <div className="text-[10px] font-normal text-slate-400">×{p.coefficient}</div>
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right bg-slate-100/80">Moy. Gén.</th>
                  <th className="py-3 px-3">Mention</th>
                  {canGenerateBulletins && <th className="py-3 px-3 text-right">Bulletin</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data.eleves.length === 0 ? (
                  <tr>
                    <td colSpan={data.programme.length + 5} className="py-8 text-center text-slate-500">
                      Aucun élève inscrit dans cette classe.
                    </td>
                  </tr>
                ) : (
                  data.eleves.map((el) => (
                    <tr key={el.inscription_id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {el.rang ? `${el.rang}${el.rang === 1 ? 'er' : 'e'}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {el.nom} {el.prenom}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">{el.matricule}</div>
                      </td>
                      {data.programme.map((p) => {
                        const rm = scoreLookup.get(`${el.inscription_id}:${p.matiere_id}`);
                        const val = rm?.moyenne;
                        return (
                          <td
                            key={p.matiere_id}
                            className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${
                              val === null || val === undefined
                                ? 'text-slate-400'
                                : val < 10
                                ? 'text-red-700'
                                : 'text-slate-800'
                            }`}
                          >
                            {val !== null && val !== undefined ? val.toFixed(2) : '—'}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums bg-slate-50 text-slate-900">
                        {el.moyenne_generale !== null ? el.moyenne_generale.toFixed(2) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                        {el.mention || '—'}
                      </td>
                      {canGenerateBulletins && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthorizedFile(
                                `/api/bulletins/eleve/${el.inscription_id}/periode/${selectedPeriodeId}?modele=${modeleBulletin}&style=${styleBulletin}`,
                                `Bulletin_${el.matricule}.pdf`
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : mode === 'appreciations' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <MessageSquareText className="w-5 h-5 text-teal-700" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">Appréciations par matière</h2>
                <p className="text-xs text-slate-500">Cliquez sur une formule rapide ou saisissez une observation personnalisée.</p>
              </div>
            </div>

            <select
              value={appMatiereId}
              onChange={(e) => setAppMatiereId(Number(e.target.value))}
              className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium"
            >
              {data.programme
                .filter((p) => data.editableMatieres.includes(p.matiere_id))
                .map((p) => (
                  <option key={p.matiere_id} value={p.matiere_id}>
                    {p.matiere_nom}
                  </option>
                ))}
            </select>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Élève</th>
                  <th className="py-2.5 px-3 text-right">Moy. Devoirs</th>
                  <th className="py-2.5 px-3 text-right">Compo.</th>
                  <th className="py-2.5 px-3 text-right">Moyenne /20</th>
                  <th className="py-2.5 px-3">Appréciation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data.eleves.map((el) => {
                  const rm = scoreLookup.get(`${el.inscription_id}:${Number(appMatiereId)}`);
                  return (
                    <tr key={el.inscription_id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                        {el.nom} {el.prenom}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {rm?.moyenne_devoirs !== null && rm?.moyenne_devoirs !== undefined ? rm.moyenne_devoirs.toFixed(2) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {rm?.note_composition !== null && rm?.note_composition !== undefined ? rm.note_composition.toFixed(2) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {rm?.moyenne !== null && rm?.moyenne !== undefined ? rm.moyenne.toFixed(2) : '—'}
                      </td>
                      <td className="py-2 px-3 space-y-1.5 min-w-[280px]">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={matAppDraft[el.inscription_id] ?? ''}
                          onChange={(e) =>
                            setMatAppDraft((prev) => ({ ...prev, [el.inscription_id]: e.target.value }))
                          }
                          placeholder="Saisir l'appréciation..."
                          className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 disabled:bg-slate-100"
                        />
                        {!isLocked && (
                          <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-500">
                            {STANDARD_SUBJECT_FORMULAS.slice(0, 4).map((f) => (
                              <button
                                key={f}
                                type="button"
                                onClick={() =>
                                  setMatAppDraft((prev) => ({ ...prev, [el.inscription_id]: f }))
                                }
                                className="hover:text-teal-700 underline decoration-slate-300"
                              >
                                {f.split(',')[0]}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!isLocked && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveSubjectAppreciations}
                className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                Enregistrer les appréciations
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Conseil de classe, absences et retards
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Les totaux d'absences proviennent automatiquement des appels faits en cours et restent ajustables avant validation.
            </p>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Élève</th>
                  <th className="py-2.5 px-3 text-right">Moy.</th>
                  <th className="py-2.5 px-3 w-24 text-right">Abs. Just. (h)</th>
                  <th className="py-2.5 px-3 w-24 text-right">Abs. Non J. (h)</th>
                  <th className="py-2.5 px-3 w-20 text-right">Retards</th>
                  <th className="py-2.5 px-3">Décision conseil</th>
                  <th className="py-2.5 px-3">Appréciation générale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data.eleves.map((el) => {
                  const d = conseilDraft[el.inscription_id] || {
                    appreciation_conseil: '',
                    decision_conseil: '',
                    heures_justifiees: 0,
                    heures_non_justifiees: 0,
                    retards: 0,
                  };
                  const updateField = (field: keyof typeof d, value: string | number) => {
                    setConseilDraft((prev) => ({
                      ...prev,
                      [el.inscription_id]: { ...d, [field]: value },
                    }));
                  };
                  return (
                    <tr key={el.inscription_id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                        {el.nom} {el.prenom}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                        {el.moyenne_generale !== null ? el.moyenne_generale.toFixed(2) : '—'}
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          disabled={isLocked}
                          value={d.heures_justifiees}
                          onChange={(e) => updateField('heures_justifiees', Number(e.target.value))}
                          className="w-20 px-2 py-1 text-right font-mono rounded border border-slate-300"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          disabled={isLocked}
                          value={d.heures_non_justifiees}
                          onChange={(e) => updateField('heures_non_justifiees', Number(e.target.value))}
                          className="w-20 px-2 py-1 text-right font-mono rounded border border-slate-300"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          min={0}
                          disabled={isLocked}
                          value={d.retards}
                          onChange={(e) => updateField('retards', Number(e.target.value))}
                          className="w-16 px-2 py-1 text-right font-mono rounded border border-slate-300"
                        />
                      </td>
                      <td className="py-2 px-3 min-w-[180px]">
                        <select
                          disabled={isLocked}
                          value={d.decision_conseil}
                          onChange={(e) => updateField('decision_conseil', e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">— Choisir —</option>
                          {STANDARD_DECISIONS.map((dec) => (
                            <option key={dec} value={dec}>
                              {dec}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-3 min-w-[260px]">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={d.appreciation_conseil}
                          onChange={(e) => updateField('appreciation_conseil', e.target.value)}
                          placeholder="Observation générale du conseil..."
                          className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!isLocked && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveConseil}
                className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                Enregistrer le conseil et les absences
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
