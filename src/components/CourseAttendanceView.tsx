import React, { useEffect, useState } from 'react';
import { Calendar, Check, Clock, Plus, Save, Trash2, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AppelEleveRow,
  MesAffectationItem,
  Periode,
  RecapCoursRow,
  SeanceCours,
  StatutPresence,
} from '../types';

type SubView = 'seances' | 'recap';

interface DraftPresence {
  inscription_id: number;
  matricule: string;
  nom: string;
  prenom: string;
  statut: StatutPresence;
  duree_heures: number;
  commentaire: string;
}

const STATUT_BUTTONS: Array<{ value: StatutPresence; label: string; short: string }> = [
  { value: 'PRESENT', label: 'Présent', short: 'Présent' },
  { value: 'ABSENT_NJ', label: 'Absent NJ', short: 'Abs. NJ' },
  { value: 'ABSENT_J', label: 'Absent Just.', short: 'Abs. J' },
  { value: 'RETARD', label: 'Retard', short: 'Retard' },
];

export const CourseAttendanceView: React.FC = () => {
  const [affectations, setAffectations] = useState<MesAffectationItem[]>([]);
  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [selectedAffKey, setSelectedAffKey] = useState('');
  const [selectedPeriodeId, setSelectedPeriodeId] = useState<number | ''>('');
  const [subView, setSubView] = useState<SubView>('seances');

  const [seances, setSeances] = useState<SeanceCours[]>([]);
  const [recap, setRecap] = useState<RecapCoursRow[]>([]);

  // Active roll-call sheet (new or editing existing)
  const [editingSeanceId, setEditingSeanceId] = useState<number | null>(null);
  const [showRollCall, setShowRollCall] = useState(false);
  const [dateCours, setDateCours] = useState(new Date().toISOString().slice(0, 10));
  const [heureDebut, setHeureDebut] = useState('08:00');
  const [dureeHeures, setDureeHeures] = useState(2);
  const [theme, setTheme] = useState('');
  const [presences, setPresences] = useState<DraftPresence[]>([]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [affData, perData] = await Promise.all([
          apiRequest<MesAffectationItem[]>('/api/mes-affectations'),
          apiRequest<Periode[]>('/api/periodes'),
        ]);
        setAffectations(affData);
        setPeriodes(perData);
        if (affData.length > 0) {
          setSelectedAffKey(`${affData[0].classe_id}:${affData[0].matiere_id}`);
        }
        if (perData.length > 0) {
          const open = perData.find((p) => !p.verrouillee) || perData[0];
          setSelectedPeriodeId(open.id);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur de chargement.');
      }
    })();
  }, []);

  const currentAff = affectations.find((a) => `${a.classe_id}:${a.matiere_id}` === selectedAffKey);
  const currentPeriode = periodes.find((p) => p.id === Number(selectedPeriodeId));
  const isLocked = Boolean(currentPeriode?.verrouillee);

  const loadData = async () => {
    if (!currentAff || !selectedPeriodeId) return;
    setLoading(true);
    setError('');
    try {
      const qs = `classeId=${currentAff.classe_id}&matiereId=${currentAff.matiere_id}&periodeId=${selectedPeriodeId}`;
      const [seancesData, recapData] = await Promise.all([
        apiRequest<SeanceCours[]>(`/api/cours/seances?${qs}`),
        apiRequest<RecapCoursRow[]>(`/api/cours/recapitulatif?${qs}`),
      ]);
      setSeances(seancesData);
      setRecap(recapData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement des séances.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setShowRollCall(false);
    setEditingSeanceId(null);
    loadData();
  }, [selectedAffKey, selectedPeriodeId]);

  const startNewRollCall = async () => {
    if (!currentAff) return;
    setError('');
    setSuccess('');
    try {
      const eleves = await apiRequest<
        Array<{ inscription_id: number; matricule: string; nom: string; prenom: string }>
      >(`/api/eleves?classeId=${currentAff.classe_id}`);

      setEditingSeanceId(null);
      setDateCours(new Date().toISOString().slice(0, 10));
      setHeureDebut('08:00');
      setDureeHeures(2);
      setTheme('');
      setPresences(
        eleves
          .filter((e) => e.inscription_id)
          .map((e) => ({
            inscription_id: e.inscription_id,
            matricule: e.matricule,
            nom: e.nom,
            prenom: e.prenom,
            statut: 'PRESENT',
            duree_heures: 0,
            commentaire: '',
          }))
      );
      setShowRollCall(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger la liste des élèves.');
    }
  };

  const openExistingRollCall = async (seanceId: number) => {
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest<{ seance: SeanceCours; eleves: AppelEleveRow[] }>(
        `/api/cours/seances/${seanceId}/appel`
      );
      setEditingSeanceId(res.seance.id);
      setDateCours(res.seance.date_cours);
      setHeureDebut(res.seance.heure_debut || '');
      setDureeHeures(res.seance.duree_heures || 2);
      setTheme(res.seance.theme || '');
      setPresences(
        res.eleves.map((el) => ({
          inscription_id: el.inscription_id,
          matricule: el.matricule,
          nom: el.nom,
          prenom: el.prenom,
          statut: el.statut,
          duree_heures: el.duree_heures,
          commentaire: el.commentaire || '',
        }))
      );
      setShowRollCall(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur ouverture feuille d\'appel.');
    }
  };

  const setStudentStatut = (inscriptionId: number, statut: StatutPresence) => {
    setPresences((prev) =>
      prev.map((row) => {
        if (row.inscription_id !== inscriptionId) return row;
        const duree =
          statut === 'ABSENT_NJ' || statut === 'ABSENT_J'
            ? row.duree_heures > 0
              ? row.duree_heures
              : dureeHeures
            : 0;
        return { ...row, statut, duree_heures: duree };
      })
    );
  };

  const markAllPresent = () => {
    setPresences((prev) => prev.map((r) => ({ ...r, statut: 'PRESENT', duree_heures: 0 })));
  };

  const handleSaveRollCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentAff || !selectedPeriodeId) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payloadPresences = presences.map((p) => ({
        inscription_id: p.inscription_id,
        statut: p.statut,
        duree_heures:
          p.statut === 'ABSENT_NJ' || p.statut === 'ABSENT_J' ? p.duree_heures || dureeHeures : 0,
        commentaire: p.commentaire,
      }));

      if (editingSeanceId) {
        await apiRequest(`/api/cours/seances/${editingSeanceId}/appel`, {
          method: 'PUT',
          body: JSON.stringify({
            heure_debut: heureDebut,
            duree_heures: dureeHeures,
            theme,
            presences: payloadPresences,
          }),
        });
        setSuccess('Appel mis à jour et total des absences actualisé sur les bulletins.');
      } else {
        await apiRequest('/api/cours/seances', {
          method: 'POST',
          body: JSON.stringify({
            classe_id: currentAff.classe_id,
            matiere_id: currentAff.matiere_id,
            periode_id: Number(selectedPeriodeId),
            date_cours: dateCours,
            heure_debut: heureDebut,
            duree_heures: dureeHeures,
            theme,
            presences: payloadPresences,
          }),
        });
        setSuccess('Séance enregistrée et absences cumulées automatiquement sur la période.');
      }

      setShowRollCall(false);
      setEditingSeanceId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement appel.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSeance = async (id: number) => {
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/cours/seances/${id}`, { method: 'DELETE' });
      setSuccess('Séance supprimée et cumul des absences recalculé.');
      if (editingSeanceId === id) {
        setShowRollCall(false);
        setEditingSeanceId(null);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression.');
    }
  };

  const absentsCount = presences.filter((p) => p.statut === 'ABSENT_NJ' || p.statut === 'ABSENT_J').length;
  const retardsCount = presences.filter((p) => p.statut === 'RETARD').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Absences & appels par cours</h1>
          <p className="mt-1 text-sm text-slate-600">
            Faites l'appel en 1 clic pour chaque séance de cours. Les heures s'additionnent automatiquement sur le bulletin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedAffKey}
            onChange={(e) => setSelectedAffKey(e.target.value)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium"
          >
            {affectations.map((a) => (
              <option key={`${a.classe_id}:${a.matiere_id}`} value={`${a.classe_id}:${a.matiere_id}`}>
                {a.classe_nom} · {a.matiere_nom}
              </option>
            ))}
          </select>

          <select
            value={selectedPeriodeId}
            onChange={(e) => setSelectedPeriodeId(Number(e.target.value))}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium"
          >
            {periodes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom} {p.verrouillee ? '(Verrouillée)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {success && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>
      )}

      {affectations.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Aucune classe ou matière affectée pour l'année active.
        </div>
      ) : showRollCall ? (
        <form onSubmit={handleSaveRollCall} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingSeanceId ? 'Modifier la feuille d\'appel' : 'Nouvel appel de cours'} — {currentAff?.classe_nom} ({currentAff?.matiere_nom})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tous les élèves sont cochés « Présent » par défaut : cliquez uniquement sur les absents ou retards.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!isLocked && (
                <button
                  type="button"
                  onClick={markAllPresent}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  Tout le monde présent
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowRollCall(false);
                  setEditingSeanceId(null);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Retour
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date du cours</label>
              <input
                type="date"
                required
                disabled={Boolean(editingSeanceId) || isLocked}
                value={dateCours}
                onChange={(e) => setDateCours(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Heure de début</label>
              <input
                type="text"
                disabled={isLocked}
                value={heureDebut}
                onChange={(e) => setHeureDebut(e.target.value)}
                placeholder="08:00"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Durée de la séance (h)</label>
              <input
                type="number"
                min={0.5}
                max={8}
                step={0.5}
                disabled={isLocked}
                value={dureeHeures}
                onChange={(e) => setDureeHeures(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Thème / chapitre (optionnel)</label>
              <input
                type="text"
                disabled={isLocked}
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
                placeholder="Ex. Dérivation & limites"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 disabled:bg-slate-100"
              />
            </div>
          </div>

          {/* Summary bar */}
          <div className="flex flex-wrap items-center gap-6 px-4 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <span className="font-semibold text-slate-700 tabular-nums">
              Effectif : {presences.length} élève(s)
            </span>
            <span className="font-semibold text-emerald-700 tabular-nums">
              Présents : {presences.length - absentsCount - retardsCount}
            </span>
            <span className="font-semibold text-red-700 tabular-nums">Absents : {absentsCount}</span>
            <span className="font-semibold text-amber-700 tabular-nums">Retards : {retardsCount}</span>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Élève</th>
                  <th className="py-2.5 px-3">Statut sur ce cours</th>
                  <th className="py-2.5 px-3 w-28 text-right">Heures abs.</th>
                  <th className="py-2.5 px-3">Motif / Observation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {presences.map((el) => {
                  const isAbsent = el.statut === 'ABSENT_NJ' || el.statut === 'ABSENT_J';
                  return (
                    <tr key={el.inscription_id} className={isAbsent ? 'bg-red-50/40' : 'hover:bg-slate-50'}>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {el.nom} {el.prenom}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">{el.matricule}</div>
                      </td>
                      <td className="py-2 px-3">
                        <div className="inline-flex flex-wrap gap-1">
                          {STATUT_BUTTONS.map((btn) => {
                            const active = el.statut === btn.value;
                            let activeClass = 'bg-emerald-700 text-white border-emerald-700';
                            if (btn.value === 'ABSENT_NJ') activeClass = 'bg-red-700 text-white border-red-700';
                            if (btn.value === 'ABSENT_J') activeClass = 'bg-sky-700 text-white border-sky-700';
                            if (btn.value === 'RETARD') activeClass = 'bg-amber-600 text-white border-amber-600';
                            return (
                              <button
                                key={btn.value}
                                type="button"
                                disabled={isLocked}
                                onClick={() => setStudentStatut(el.inscription_id, btn.value)}
                                className={`px-2.5 py-1.5 rounded-md border text-xs font-semibold transition-colors ${
                                  active
                                    ? activeClass
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                } disabled:opacity-60`}
                              >
                                {btn.short}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right">
                        {isAbsent ? (
                          <input
                            type="number"
                            min={0.5}
                            max={8}
                            step={0.5}
                            disabled={isLocked}
                            value={el.duree_heures || dureeHeures}
                            onChange={(e) =>
                              setPresences((prev) =>
                                prev.map((r) =>
                                  r.inscription_id === el.inscription_id
                                    ? { ...r, duree_heures: Number(e.target.value) }
                                    : r
                                )
                              )
                            }
                            className="w-20 px-2 py-1 text-right font-mono rounded border border-slate-300"
                          />
                        ) : (
                          <span className="text-slate-400 font-mono text-xs">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 min-w-[200px]">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={el.commentaire}
                          onChange={(e) =>
                            setPresences((prev) =>
                              prev.map((r) =>
                                r.inscription_id === el.inscription_id ? { ...r, commentaire: e.target.value } : r
                              )
                            )
                          }
                          placeholder={el.statut === 'PRESENT' ? '' : 'Motif ou justificatif...'}
                          className="w-full px-2.5 py-1 text-xs rounded border border-slate-300 disabled:bg-slate-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {!isLocked && (
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowRollCall(false);
                  setEditingSeanceId(null);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Enregistrement...' : 'Enregistrer la feuille d\'appel'}
              </button>
            </div>
          )}
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              <button
                type="button"
                onClick={() => setSubView('seances')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  subView === 'seances' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Séances enregistrées ({seances.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView('recap')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  subView === 'recap' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cumul des absences sur ce cours
              </button>
            </div>

            {!isLocked && (
              <button
                type="button"
                onClick={startNewRollCall}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 self-start sm:self-auto"
              >
                <Plus className="w-4 h-4" />
                Faire l'appel d'un cours
              </button>
            )}
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Chargement...
            </div>
          ) : subView === 'seances' ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {seances.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <Users className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="text-sm font-medium text-slate-700">
                    Aucune séance enregistrée pour ce cours sur cette période.
                  </div>
                  {!isLocked && (
                    <button
                      type="button"
                      onClick={startNewRollCall}
                      className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" /> Démarrer le premier appel
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {seances.map((sc) => (
                    <div
                      key={sc.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-slate-900">
                          <span className="inline-flex items-center gap-1.5 font-mono">
                            <Calendar className="w-3.5 h-3.5 text-teal-700" />
                            {sc.date_cours}
                          </span>
                          {sc.heure_debut && (
                            <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-600">
                              <Clock className="w-3.5 h-3.5" /> {sc.heure_debut}
                            </span>
                          )}
                          <span className="text-xs font-mono text-slate-600">{sc.duree_heures} h</span>
                          {sc.theme && <span className="text-slate-700 font-normal">· {sc.theme}</span>}
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap gap-4 tabular-nums">
                          <span>Prof. : {sc.enseignant_nom || '—'}</span>
                          <span className={sc.nb_absents > 0 ? 'text-red-700 font-semibold' : ''}>
                            {sc.nb_absents} absent(s)
                          </span>
                          <span className={sc.nb_retards > 0 ? 'text-amber-700 font-semibold' : ''}>
                            {sc.nb_retards} retard(s)
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openExistingRollCall(sc.id)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800"
                        >
                          {isLocked ? 'Consulter' : 'Modifier l\'appel'}
                        </button>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSeance(sc.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50"
                            title="Supprimer cette séance"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Matricule</th>
                      <th className="py-3 px-4">Élève</th>
                      <th className="py-3 px-4 text-right">Abs. non justifiées</th>
                      <th className="py-3 px-4 text-right">Abs. justifiées</th>
                      <th className="py-3 px-4 text-right">Retards</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {recap.map((r) => (
                      <tr key={r.inscription_id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{r.matricule}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {r.nom} {r.prenom}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                            r.heures_nj_cours > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {r.heures_nj_cours} h
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {r.heures_j_cours} h
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                            r.retards_cours > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {r.retards_cours}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
