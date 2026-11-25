import React, { useEffect, useState } from 'react';
import { BookCopy, Check, Lock, LockOpen, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AnneeScolaire,
  Classe,
  CurriculumTemplateSummary,
  Enseignant,
  Matiere,
  Niveau,
  Periode,
  ProgrammeMatiere,
  Serie,
} from '../types';

interface AcademicConfigViewProps {
  onStructureChanged: () => void;
}

type SubTab = 'periodes' | 'classes' | 'programmes';

export const AcademicConfigView: React.FC<AcademicConfigViewProps> = ({ onStructureChanged }) => {
  const [tab, setTab] = useState<SubTab>('periodes');
  const [annees, setAnnees] = useState<AnneeScolaire[]>([]);
  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [niveaux, setNiveaux] = useState<Niveau[]>([]);
  const [series, setSeries] = useState<Serie[]>([]);
  const [matieres, setMatieres] = useState<Matiere[]>([]);
  const [programme, setProgramme] = useState<ProgrammeMatiere[]>([]);
  const [classes, setClasses] = useState<Classe[]>([]);
  const [templates, setTemplates] = useState<CurriculumTemplateSummary[]>([]);
  const [teachers, setTeachers] = useState<Enseignant[]>([]);
  const [activeAnnee, setActiveAnnee] = useState<AnneeScolaire | null>(null);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Forms
  const [newAnneeLib, setNewAnneeLib] = useState('2026-2027');
  const [newAnneeStart, setNewAnneeStart] = useState('2026-10-05');
  const [newAnneeEnd, setNewAnneeEnd] = useState('2027-07-15');
  const [newAnneeDecoupage, setNewAnneeDecoupage] = useState<'SEMESTRE' | 'TRIMESTRE'>('SEMESTRE');

  const [unlockTarget, setUnlockTarget] = useState<Periode | null>(null);
  const [unlockMotif, setUnlockMotif] = useState('');

  const [nivNom, setNivNom] = useState('');
  const [nivCycle, setNivCycle] = useState<'COLLEGE' | 'LYCEE'>('COLLEGE');
  const [nivOrdre, setNivOrdre] = useState(1);

  const [serieNom, setSerieNom] = useState('');
  const [serieCode, setSerieCode] = useState('');

  const [classeNom, setClasseNom] = useState('');
  const [classeNivId, setClasseNivId] = useState<number | ''>('');
  const [classeSerieId, setClasseSerieId] = useState<number | ''>('');
  const [classeProfId, setClasseProfId] = useState<number | ''>('');

  const [matNom, setMatNom] = useState('');
  const [matCode, setMatCode] = useState('');
  const [matCat, setMatCat] = useState('Sciences');

  const [tplKey, setTplKey] = useState('');
  const [tplNivId, setTplNivId] = useState<number | ''>('');
  const [tplSerieId, setTplSerieId] = useState<number | ''>('');

  const [progNivId, setProgNivId] = useState<number | ''>('');
  const [progSerieId, setProgSerieId] = useState<number | ''>('');
  const [progMatId, setProgMatId] = useState<number | ''>('');
  const [progCoeff, setProgCoeff] = useState(2);
  const [progMax, setProgMax] = useState(20);

  const loadAll = async () => {
    try {
      const [anData, perData, structData, ensData] = await Promise.all([
        apiRequest<AnneeScolaire[]>('/api/annees'),
        apiRequest<Periode[]>('/api/periodes'),
        apiRequest<{
          activeAnnee: AnneeScolaire | null;
          niveaux: Niveau[];
          series: Serie[];
          matieres: Matiere[];
          programme: ProgrammeMatiere[];
          classes: Classe[];
          templates: CurriculumTemplateSummary[];
        }>('/api/academique/structure'),
        apiRequest<{ teachers: Enseignant[] }>('/api/enseignants'),
      ]);
      setAnnees(anData);
      setPeriodes(perData);
      setActiveAnnee(structData.activeAnnee);
      setNiveaux(structData.niveaux);
      setSeries(structData.series);
      setMatieres(structData.matieres);
      setProgramme(structData.programme);
      setClasses(structData.classes);
      setTemplates(structData.templates);
      setTeachers(ensData.teachers);

      if (!tplKey && structData.templates.length > 0) setTplKey(structData.templates[0].key);
      if (!classeNivId && structData.niveaux.length > 0) setClasseNivId(structData.niveaux[0].id);
      if (!tplNivId && structData.niveaux.length > 0) setTplNivId(structData.niveaux[0].id);
      if (!progNivId && structData.niveaux.length > 0) setProgNivId(structData.niveaux[0].id);
      if (!progMatId && structData.matieres.length > 0) setProgMatId(structData.matieres[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement configuration.');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const flash = (msg: string) => {
    setError('');
    setSuccess(msg);
  };

  const handleCreateAnnee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/annees', {
        method: 'POST',
        body: JSON.stringify({
          libelle: newAnneeLib,
          date_debut: newAnneeStart,
          date_fin: newAnneeEnd,
          active: true,
          type_decoupage: newAnneeDecoupage,
        }),
      });
      flash(`Année scolaire ${newAnneeLib} créée et activée.`);
      await loadAll();
      onStructureChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création année.');
    }
  };

  const handleActivateAnnee = async (id: number) => {
    try {
      await apiRequest(`/api/annees/${id}/activer`, { method: 'POST' });
      flash('Année scolaire active mise à jour.');
      await loadAll();
      onStructureChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur activation.');
    }
  };

  const handleToggleValidatePeriode = async (p: Periode) => {
    try {
      await apiRequest(`/api/periodes/${p.id}/valider`, {
        method: 'POST',
        body: JSON.stringify({ validee: !p.validee }),
      });
      flash(p.validee ? `${p.nom} repassée en mode provisoire.` : `${p.nom} validée (filigrane provisoire retiré).`);
      await loadAll();
      onStructureChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur validation.');
    }
  };

  const handleLockPeriode = async (p: Periode) => {
    try {
      await apiRequest(`/api/periodes/${p.id}/verrouiller`, { method: 'POST' });
      flash(`${p.nom} verrouillée et validée. Aucune note n'est modifiable par les enseignants.`);
      await loadAll();
      onStructureChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur verrouillage.');
    }
  };

  const handleUnlockPeriode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockTarget) return;
    try {
      await apiRequest(`/api/periodes/${unlockTarget.id}/deverrouiller`, {
        method: 'POST',
        body: JSON.stringify({ motif: unlockMotif }),
      });
      flash(`${unlockTarget.nom} déverrouillée. Motif enregistré dans le journal d'audit.`);
      setUnlockTarget(null);
      setUnlockMotif('');
      await loadAll();
      onStructureChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur déverrouillage.');
    }
  };

  const handleCreateNiveau = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/niveaux', {
        method: 'POST',
        body: JSON.stringify({ nom: nivNom, cycle: nivCycle, ordre: nivOrdre }),
      });
      setNivNom('');
      flash('Niveau ajouté.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur niveau.');
    }
  };

  const handleCreateSerie = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/series', {
        method: 'POST',
        body: JSON.stringify({ nom: serieNom, code: serieCode }),
      });
      setSerieNom('');
      setSerieCode('');
      flash('Série ajoutée.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur série.');
    }
  };

  const handleCreateClasse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAnnee || !classeNivId) return;
    try {
      await apiRequest('/api/classes', {
        method: 'POST',
        body: JSON.stringify({
          annee_id: activeAnnee.id,
          niveau_id: Number(classeNivId),
          serie_id: classeSerieId ? Number(classeSerieId) : null,
          nom: classeNom,
          prof_principal_id: classeProfId ? Number(classeProfId) : null,
        }),
      });
      setClasseNom('');
      flash('Classe créée.');
      await loadAll();
      onStructureChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création classe.');
    }
  };

  const handleUpdateProfPrincipal = async (c: Classe, profIdStr: string) => {
    try {
      await apiRequest(`/api/classes/${c.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nom: c.nom,
          prof_principal_id: profIdStr ? Number(profIdStr) : null,
        }),
      });
      flash(`Professeur principal mis à jour pour ${c.nom}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour classe.');
    }
  };

  const handleApplyTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplKey || !tplNivId) return;
    try {
      const res = await apiRequest<{ added: number }>('/api/programme/appliquer-modele', {
        method: 'POST',
        body: JSON.stringify({
          templateKey: tplKey,
          niveau_id: Number(tplNivId),
          serie_id: tplSerieId ? Number(tplSerieId) : null,
        }),
      });
      flash(`${res.added} matière(s) ajoutée(s) depuis le modèle officiel sénégalais.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur application modèle.');
    }
  };

  const handleAddMatiere = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/matieres', {
        method: 'POST',
        body: JSON.stringify({ nom: matNom, code: matCode, categorie: matCat }),
      });
      setMatNom('');
      setMatCode('');
      flash('Matière créée.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur matière.');
    }
  };

  const handleAddProgramme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progNivId || !progMatId) return;
    try {
      await apiRequest('/api/programme', {
        method: 'POST',
        body: JSON.stringify({
          niveau_id: Number(progNivId),
          serie_id: progSerieId ? Number(progSerieId) : null,
          matiere_id: Number(progMatId),
          coefficient: Number(progCoeff),
          note_max: Number(progMax),
        }),
      });
      flash('Matière ajoutée au programme.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur ajout au programme.');
    }
  };

  const handleUpdateCoeff = async (pm: ProgrammeMatiere, coeff: number, noteMax: number) => {
    if (coeff <= 0 || noteMax <= 0) return;
    try {
      await apiRequest(`/api/programme/${pm.id}`, {
        method: 'PUT',
        body: JSON.stringify({ coefficient: coeff, note_max: noteMax }),
      });
      flash(`Coefficient de ${pm.matiere_nom} mis à jour.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur modification coefficient.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Configuration académique</h1>
          <p className="mt-1 text-sm text-slate-600">
            Année scolaire active : <span className="font-semibold text-slate-900">{activeAnnee?.libelle ?? 'Aucune'}</span> · Périodes, classes, niveaux et coefficients.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('periodes')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'periodes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Années & Périodes
          </button>
          <button
            type="button"
            onClick={() => setTab('classes')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'classes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Niveaux, Séries & Classes
          </button>
          <button
            type="button"
            onClick={() => setTab('programmes')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'programmes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Matières & Programmes
          </button>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {success && <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {tab === 'periodes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Periods validation & lock */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Périodes de l'année {activeAnnee?.libelle}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Validez une période pour retirer la mention « PROVISOIRE » des bulletins, et verrouillez-la pour bloquer toute modification de note.
              </p>
            </div>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {periodes.map((p) => (
                <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{p.nom}</span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs text-slate-500 font-mono tabular-nums">
                        {p.date_debut} → {p.date_fin}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      <span className={p.validee ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        {p.validee ? 'Validée (officiel)' : 'Non validée (provisoire)'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className={p.verrouillee ? 'text-red-700 font-semibold' : 'text-slate-600'}>
                        {p.verrouillee ? 'Verrouillée' : 'Saisie ouverte'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!p.verrouillee && (
                      <button
                        type="button"
                        onClick={() => handleToggleValidatePeriode(p)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
                      >
                        {p.validee ? 'Repasser provisoire' : 'Valider période'}
                      </button>
                    )}
                    {p.verrouillee ? (
                      <button
                        type="button"
                        onClick={() => setUnlockTarget(p)}
                        className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <LockOpen className="w-3.5 h-3.5" />
                        Déverrouiller (motif)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleLockPeriode(p)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Verrouiller
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Academic Years */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Années scolaires</h2>
              <p className="text-xs text-slate-500 mt-0.5">Une seule année scolaire est active à la fois.</p>
            </div>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {annees.map((a) => (
                <div key={a.id} className="p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{a.libelle}</div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {a.date_debut} → {a.date_fin}
                    </div>
                  </div>
                  {a.active ? (
                    <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Active
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleActivateAnnee(a.id)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      Activer
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleCreateAnnee} className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs font-semibold text-slate-700">Nouvelle année scolaire</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Libellé</label>
                  <input
                    type="text"
                    required
                    value={newAnneeLib}
                    onChange={(e) => setNewAnneeLib(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Découpage</label>
                  <select
                    value={newAnneeDecoupage}
                    onChange={(e) => setNewAnneeDecoupage(e.target.value as 'SEMESTRE' | 'TRIMESTRE')}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="SEMESTRE">Semestres (2)</option>
                    <option value="TRIMESTRE">Trimestres (3)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Début</label>
                  <input
                    type="date"
                    required
                    value={newAnneeStart}
                    onChange={(e) => setNewAnneeStart(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Fin</label>
                  <input
                    type="date"
                    required
                    value={newAnneeEnd}
                    onChange={(e) => setNewAnneeEnd(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Créer et activer
              </button>
            </form>
          </div>
        </div>
      )}

      {tab === 'classes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Classes table + form */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Classes de l'année {activeAnnee?.libelle}
            </h2>

            <form onSubmit={handleCreateClasse} className="grid grid-cols-1 sm:grid-cols-5 gap-3 p-4 bg-slate-50 rounded-lg border border-slate-200">
              <input
                type="text"
                required
                placeholder="Nom (ex. 2nde S A)"
                value={classeNom}
                onChange={(e) => setClasseNom(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
              />
              <select
                value={classeNivId}
                onChange={(e) => setClasseNivId(e.target.value ? Number(e.target.value) : '')}
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
              >
                {niveaux.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.nom} ({n.cycle === 'COLLEGE' ? 'Collège' : 'Lycée'})
                  </option>
                ))}
              </select>
              <select
                value={classeSerieId}
                onChange={(e) => setClasseSerieId(e.target.value ? Number(e.target.value) : '')}
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Sans série</option>
                {series.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                Ajouter classe
              </button>
            </form>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Classe</th>
                    <th className="py-2.5 px-3">Niveau / Cycle</th>
                    <th className="py-2.5 px-3 text-right">Effectif</th>
                    <th className="py-2.5 px-3">Professeur principal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {classes.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {c.nom} {c.serie_code ? `(${c.serie_code})` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {c.niveau_nom} · {c.cycle === 'COLLEGE' ? 'Collège' : 'Lycée'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.effectif ?? 0}</td>
                      <td className="py-2.5 px-3">
                        <select
                          value={c.prof_principal_id ?? ''}
                          onChange={(e) => handleUpdateProfPrincipal(c, e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">— Non désigné —</option>
                          {teachers.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.nom}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Levels & Series */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">Niveaux (6e à Terminale)</h2>
              <form onSubmit={handleCreateNiveau} className="flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="ex. 4e"
                  value={nivNom}
                  onChange={(e) => setNivNom(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-slate-300"
                />
                <select
                  value={nivCycle}
                  onChange={(e) => setNivCycle(e.target.value as 'COLLEGE' | 'LYCEE')}
                  className="px-2.5 py-1.5 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="COLLEGE">Collège</option>
                  <option value="LYCEE">Lycée</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={nivOrdre}
                  onChange={(e) => setNivOrdre(Number(e.target.value))}
                  className="w-16 px-2 py-1.5 text-sm rounded-lg border border-slate-300 font-mono"
                  title="Ordre"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">
                  Ajouter
                </button>
              </form>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
                {niveaux.map((n) => (
                  <div key={n.id} className="px-3 py-2 flex items-center justify-between">
                    <span>
                      <span className="font-semibold text-slate-900">{n.nom}</span>
                      <span className="text-slate-400 mx-2">·</span>
                      <span className="text-xs text-slate-500">{n.cycle === 'COLLEGE' ? 'Collège' : 'Lycée'}</span>
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/niveaux/${n.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">Séries du lycée (L, S1, S2...)</h2>
              <form onSubmit={handleCreateSerie} className="flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="Nom (ex. Série S1)"
                  value={serieNom}
                  onChange={(e) => setSerieNom(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-slate-300"
                />
                <input
                  type="text"
                  required
                  placeholder="Code (S1)"
                  value={serieCode}
                  onChange={(e) => setSerieCode(e.target.value)}
                  className="w-24 px-3 py-1.5 text-sm rounded-lg border border-slate-300 font-mono"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">
                  Ajouter
                </button>
              </form>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
                {series.map((s) => (
                  <div key={s.id} className="px-3 py-2 flex items-center justify-between">
                    <span>
                      <span className="font-mono font-semibold text-slate-900">{s.code}</span>
                      <span className="text-slate-400 mx-2">·</span>
                      <span className="text-slate-600">{s.nom}</span>
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/series/${s.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'programmes' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Apply Official Template (F-10) */}
            <form onSubmit={handleApplyTemplate} className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-start gap-3">
                <BookCopy className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Modèles de programmes sénégalais préremplis
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Importez les disciplines et coefficients officiels pour un niveau/série, puis ajustez librement ci-dessous.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Modèle officiel</label>
                  <select
                    value={tplKey}
                    onChange={(e) => setTplKey(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    {templates.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label} ({t.count} matières)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Niveau cible</label>
                  <select
                    value={tplNivId}
                    onChange={(e) => setTplNivId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    {niveaux.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.nom}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Série (lycée)</label>
                  <select
                    value={tplSerieId}
                    onChange={(e) => setTplSerieId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="">Collège / Tronc commun</option>
                    {series.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full py-2 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
                  >
                    Appliquer le modèle
                  </button>
                </div>
              </div>
            </form>

            {/* Add custom subject */}
            <form onSubmit={handleAddMatiere} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">Créer une matière</h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom de la matière</label>
                  <input
                    type="text"
                    required
                    placeholder="ex. Informatique"
                    value={matNom}
                    onChange={(e) => setMatNom(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                  <input
                    type="text"
                    required
                    placeholder="INFO"
                    value={matCode}
                    onChange={(e) => setMatCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <input
                    type="text"
                    value={matCat}
                    onChange={(e) => setMatCat(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
              >
                Enregistrer la matière
              </button>
            </form>
          </div>

          {/* Programme Table */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Programme et coefficients par niveau / série
              </h2>
              <form onSubmit={handleAddProgramme} className="flex flex-wrap items-center gap-2">
                <select
                  value={progNivId}
                  onChange={(e) => setProgNivId(e.target.value ? Number(e.target.value) : '')}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  {niveaux.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.nom}
                    </option>
                  ))}
                </select>
                <select
                  value={progSerieId}
                  onChange={(e) => setProgSerieId(e.target.value ? Number(e.target.value) : '')}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  <option value="">Sans série</option>
                  {series.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code}
                    </option>
                  ))}
                </select>
                <select
                  value={progMatId}
                  onChange={(e) => setProgMatId(e.target.value ? Number(e.target.value) : '')}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  {matieres.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nom}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={progCoeff}
                  onChange={(e) => setProgCoeff(Number(e.target.value))}
                  className="w-16 px-2 py-1.5 text-xs rounded-lg border border-slate-300 font-mono"
                  title="Coefficient"
                />
                <input
                  type="number"
                  min="5"
                  max="100"
                  value={progMax}
                  onChange={(e) => setProgMax(Number(e.target.value))}
                  className="w-16 px-2 py-1.5 text-xs rounded-lg border border-slate-300 font-mono"
                  title="Note max"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold">
                  Associer
                </button>
              </form>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Niveau</th>
                    <th className="py-2.5 px-3">Série</th>
                    <th className="py-2.5 px-3">Matière</th>
                    <th className="py-2.5 px-3 text-right">Coefficient</th>
                    <th className="py-2.5 px-3 text-right">Note max</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {programme.map((pm) => (
                    <tr key={pm.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-medium text-slate-900">{pm.niveau_nom}</td>
                      <td className="py-2 px-3 font-mono text-xs text-slate-600">{pm.serie_code || 'Collège'}</td>
                      <td className="py-2 px-3">
                        <span className="font-medium text-slate-900">{pm.matiere_nom}</span>
                        <span className="ml-2 font-mono text-xs text-slate-400">{pm.matiere_code}</span>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          defaultValue={pm.coefficient}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (val !== pm.coefficient && val > 0) handleUpdateCoeff(pm, val, pm.note_max);
                          }}
                          className="w-20 px-2 py-1 text-right font-mono text-sm rounded border border-slate-200 focus:border-teal-600"
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">{pm.note_max}</td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/programme/${pm.id}`, { method: 'DELETE' });
                            loadAll();
                          }}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Exceptional Unlock Modal (F-38) */}
      {unlockTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Déverrouillage exceptionnel : {unlockTarget.nom}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Cette action sera inscrite de façon permanente dans le journal d'audit avec votre identité et le motif saisi.
                </p>
              </div>
            </div>
            <form onSubmit={handleUnlockPeriode} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Motif obligatoire du déverrouillage *
                </label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={unlockMotif}
                  onChange={(e) => setUnlockMotif(e.target.value)}
                  placeholder="Ex. Correction d'une erreur de report sur la copie de Mathématiques en Tle S2."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setUnlockTarget(null);
                    setUnlockMotif('');
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
                >
                  Confirmer le déverrouillage
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
