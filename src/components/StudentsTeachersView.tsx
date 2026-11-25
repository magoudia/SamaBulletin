import React, { useEffect, useState } from 'react';
import {
  Archive,
  Download,
  FileSpreadsheet,
  History,
  KeyRound,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import type { Affectation, AnneeScolaire, Classe, Eleve, Enseignant, Matiere } from '../types';

type SubTab = 'eleves' | 'import' | 'enseignants';

interface ImportPreviewRow {
  lineNumber: number;
  matricule: string;
  nom: string;
  prenom: string;
  date_naissance: string;
  sexe: string;
  classe: string;
  classe_id: number | null;
  statut: string;
  valid: boolean;
  errors: string[];
}

export const StudentsTeachersView: React.FC = () => {
  const [tab, setTab] = useState<SubTab>('eleves');
  const [eleves, setEleves] = useState<Eleve[]>([]);
  const [classes, setClasses] = useState<Classe[]>([]);
  const [matieres, setMatieres] = useState<Matiere[]>([]);
  const [activeAnnee, setActiveAnnee] = useState<AnneeScolaire | null>(null);
  const [teachers, setTeachers] = useState<Enseignant[]>([]);
  const [affectations, setAffectations] = useState<Affectation[]>([]);

  const [filterClasseId, setFilterClasseId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Student modal
  const [editingEleve, setEditingEleve] = useState<Eleve | null>(null);
  const [showEleveModal, setShowEleveModal] = useState(false);
  const [fMatricule, setFMatricule] = useState('');
  const [fNom, setFNom] = useState('');
  const [fPrenom, setFPrenom] = useState('');
  const [fDob, setFDob] = useState('2008-01-01');
  const [fSexe, setFSexe] = useState<'M' | 'F'>('M');
  const [fClasseId, setFClasseId] = useState<string>('');
  const [fStatutInsc, setFStatutInsc] = useState('NOUVEAU');

  // History modal
  const [historyTarget, setHistoryTarget] = useState<Eleve | null>(null);
  const [historyRows, setHistoryRows] = useState<
    Array<{ id: number; annee_libelle: string; classe_nom: string; niveau_nom: string; statut: string }>
  >([]);

  // Excel import state
  const [previewRows, setPreviewRows] = useState<ImportPreviewRow[]>([]);
  const [importing, setImporting] = useState(false);

  // Teacher forms
  const [tNom, setTNom] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tTel, setTTel] = useState('');
  const [tPwd, setTPwd] = useState('');
  const [resetTeacher, setResetTeacher] = useState<Enseignant | null>(null);
  const [resetTeacherPwd, setResetTeacherPwd] = useState('');

  const [affProfId, setAffProfId] = useState('');
  const [affClasseId, setAffClasseId] = useState('');
  const [affMatId, setAffMatId] = useState('');

  const loadAll = async () => {
    try {
      const [elData, structData, ensData] = await Promise.all([
        apiRequest<Eleve[]>(`/api/eleves?includeArchived=${showArchived ? '1' : '0'}${filterClasseId ? `&classeId=${filterClasseId}` : ''}`),
        apiRequest<{ activeAnnee: AnneeScolaire | null; classes: Classe[]; matieres: Matiere[] }>('/api/academique/structure'),
        apiRequest<{ teachers: Enseignant[]; affectations: Affectation[] }>('/api/enseignants'),
      ]);
      setEleves(elData);
      setActiveAnnee(structData.activeAnnee);
      setClasses(structData.classes);
      setMatieres(structData.matieres);
      setTeachers(ensData.teachers);
      setAffectations(ensData.affectations);

      if (!fClasseId && structData.classes.length > 0) setFClasseId(String(structData.classes[0].id));
      if (!affProfId && ensData.teachers.length > 0) setAffProfId(String(ensData.teachers[0].id));
      if (!affClasseId && structData.classes.length > 0) setAffClasseId(String(structData.classes[0].id));
      if (!affMatId && structData.matieres.length > 0) setAffMatId(String(structData.matieres[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement.');
    }
  };

  useEffect(() => {
    loadAll();
  }, [filterClasseId, showArchived]);

  const openNewEleve = () => {
    setEditingEleve(null);
    setFMatricule('');
    setFNom('');
    setFPrenom('');
    setFDob('2008-05-10');
    setFSexe('M');
    setFClasseId(classes[0] ? String(classes[0].id) : '');
    setFStatutInsc('NOUVEAU');
    setShowEleveModal(true);
  };

  const openEditEleve = (el: Eleve) => {
    setEditingEleve(el);
    setFMatricule(el.matricule);
    setFNom(el.nom);
    setFPrenom(el.prenom);
    setFDob(el.date_naissance);
    setFSexe(el.sexe);
    setFClasseId(el.classe_id ? String(el.classe_id) : classes[0] ? String(classes[0].id) : '');
    setFStatutInsc(el.statut_inscription || 'NOUVEAU');
    setShowEleveModal(true);
  };

  const handleSaveEleve = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const payload = {
        matricule: fMatricule,
        nom: fNom,
        prenom: fPrenom,
        date_naissance: fDob,
        sexe: fSexe,
        classe_id: fClasseId ? Number(fClasseId) : undefined,
        annee_id: activeAnnee?.id,
        statut: fStatutInsc,
      };
      if (editingEleve) {
        await apiRequest(`/api/eleves/${editingEleve.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        setSuccess('Fiche élève mise à jour.');
      } else {
        await apiRequest('/api/eleves', { method: 'POST', body: JSON.stringify(payload) });
        setSuccess('Élève enregistré et inscrit.');
      }
      setShowEleveModal(false);
      loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement.');
    }
  };

  const handleArchiveEleve = async (el: Eleve) => {
    try {
      await apiRequest(`/api/eleves/${el.id}/archiver`, {
        method: 'POST',
        body: JSON.stringify({ archive: !el.archive }),
      });
      setSuccess(el.archive ? `${el.prenom} ${el.nom} restauré(e).` : `${el.prenom} ${el.nom} archivé(e).`);
      loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur archivage.');
    }
  };

  const openHistory = async (el: Eleve) => {
    setHistoryTarget(el);
    try {
      const rows = await apiRequest<
        Array<{ id: number; annee_libelle: string; classe_nom: string; niveau_nom: string; statut: string }>
      >(`/api/eleves/${el.id}/historique`);
      setHistoryRows(rows);
    } catch {
      setHistoryRows([]);
    }
  };

  const handleImportFile = (file: File) => {
    setError('');
    setSuccess('');
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiRequest<{ rows: ImportPreviewRow[] }>('/api/eleves/import-preview', {
          method: 'POST',
          body: JSON.stringify({ fileBase64: reader.result }),
        });
        setPreviewRows(res.rows);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur lecture fichier.');
      }
    };
    reader.readAsDataURL(file);
  };

  const updatePreviewCell = (idx: number, field: keyof ImportPreviewRow, value: string) => {
    setPreviewRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, [field]: value };
        if (field === 'classe_id') {
          const matched = classes.find((c) => String(c.id) === value);
          next.classe_id = matched ? matched.id : null;
          next.classe = matched ? matched.nom : '';
        }
        // Re-validate locally
        const errs: string[] = [];
        if (!next.matricule.trim()) errs.push('Matricule manquant');
        if (!next.nom.trim()) errs.push('Nom manquant');
        if (!next.prenom.trim()) errs.push('Prénom manquant');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(next.date_naissance.trim())) errs.push('Format date YYYY-MM-DD');
        if (next.sexe !== 'M' && next.sexe !== 'F') errs.push('Sexe M ou F');
        if (!next.classe_id) errs.push('Classe invalide');
        next.errors = errs;
        next.valid = errs.length === 0;
        return next;
      })
    );
  };

  const handleCommitValidRows = async () => {
    const validRows = previewRows.filter((r) => r.valid);
    if (validRows.length === 0) return;
    setImporting(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest<{ imported: number; skipped: Array<{ matricule: string; reason: string }> }>(
        '/api/eleves/import-commit',
        {
          method: 'POST',
          body: JSON.stringify({ rows: validRows }),
        }
      );
      setSuccess(
        `${res.imported} élève(s) importé(s) avec succès.${res.skipped.length > 0 ? ` ${res.skipped.length} ligne(s) ignorée(s).` : ''}`
      );
      setPreviewRows((prev) => prev.filter((r) => !r.valid));
      loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur import.');
    } finally {
      setImporting(false);
    }
  };

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiRequest('/api/enseignants', {
        method: 'POST',
        body: JSON.stringify({ nom: tNom, email: tEmail, telephone: tTel, password: tPwd }),
      });
      setTNom('');
      setTEmail('');
      setTTel('');
      setTPwd('');
      setSuccess('Compte enseignant créé.');
      loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création enseignant.');
    }
  };

  const handleResetTeacherPwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTeacher) return;
    try {
      await apiRequest(`/api/enseignants/${resetTeacher.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password: resetTeacherPwd }),
      });
      setSuccess(`Mot de passe réinitialisé pour ${resetTeacher.nom}.`);
      setResetTeacher(null);
      setResetTeacherPwd('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réinitialisation.');
    }
  };

  const handleAddAffectation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!affProfId || !affClasseId || !affMatId) return;
    try {
      await apiRequest('/api/affectations', {
        method: 'POST',
        body: JSON.stringify({
          enseignant_id: Number(affProfId),
          classe_id: Number(affClasseId),
          matiere_id: Number(affMatId),
        }),
      });
      setSuccess('Affectation enregistrée.');
      loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur affectation.');
    }
  };

  const filteredEleves = eleves.filter((el) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      el.matricule.toLowerCase().includes(q) ||
      el.nom.toLowerCase().includes(q) ||
      el.prenom.toLowerCase().includes(q)
    );
  });

  const validPreviewCount = previewRows.filter((r) => r.valid).length;
  const invalidPreviewCount = previewRows.length - validPreviewCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Élèves et enseignants</h1>
          <p className="mt-1 text-sm text-slate-600">
            Inscriptions, import Excel avec validation ligne par ligne, comptes enseignants et affectations.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('eleves')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'eleves' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Élèves & Inscriptions
          </button>
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'import' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Import Excel Élèves
          </button>
          <button
            type="button"
            onClick={() => setTab('enseignants')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === 'enseignants' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Enseignants & Affectations
          </button>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {success && <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {tab === 'eleves' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Rechercher nom, matricule..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 w-60"
                />
              </div>
              <select
                value={filterClasseId}
                onChange={(e) => setFilterClasseId(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Toutes les classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nom}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                Afficher archivés
              </label>
            </div>
            <button
              type="button"
              onClick={openNewEleve}
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap self-start"
            >
              <Plus className="w-4 h-4" />
              Nouvel élève
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Matricule</th>
                  <th className="py-2.5 px-3">Nom & Prénom</th>
                  <th className="py-2.5 px-3">Naissance</th>
                  <th className="py-2.5 px-3">Sexe</th>
                  <th className="py-2.5 px-3">Classe ({activeAnnee?.libelle})</th>
                  <th className="py-2.5 px-3">Statut</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredEleves.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Aucun élève trouvé.
                    </td>
                  </tr>
                ) : (
                  filteredEleves.map((el) => (
                    <tr key={el.id} className={`hover:bg-slate-50 ${el.archive ? 'opacity-60' : ''}`}>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-700">{el.matricule}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {el.nom} {el.prenom}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-slate-600">{el.date_naissance}</td>
                      <td className="py-2.5 px-3 text-slate-700">{el.sexe}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-800">{el.classe_nom || 'Non inscrit'}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {el.archive ? 'Archivé' : el.statut_inscription || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openHistory(el)}
                            className="px-2 py-1 text-xs rounded border border-slate-200 hover:bg-slate-100 text-slate-700 inline-flex items-center gap-1"
                            title="Historique des inscriptions"
                          >
                            <History className="w-3.5 h-3.5" /> Parcours
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditEleve(el)}
                            className="px-2 py-1 text-xs rounded border border-slate-200 hover:bg-slate-100 text-slate-700"
                          >
                            Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveEleve(el)}
                            className="p-1.5 text-slate-400 hover:text-amber-700"
                            title={el.archive ? 'Restaurer' : 'Archiver'}
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'import' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Importation Excel / CSV des élèves</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Téléchargez le modèle, importez votre fichier et corrigez les éventuelles erreurs ligne par ligne avant validation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => downloadAuthorizedFile('/api/eleves/modele-import', 'modele_import_eleves.xlsx')}
                className="px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Modèle Excel (.xlsx)
              </button>
              <label className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                Importer un fichier (.xlsx / .csv)
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportFile(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {previewRows.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-300 rounded-xl bg-slate-50/50">
              <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="mt-2 text-sm font-medium text-slate-700">Aucun fichier chargé pour le moment</p>
              <p className="mt-1 text-xs text-slate-500">
                Colonnes attendues : matricule, nom, prenom, date_naissance (YYYY-MM-DD), sexe (M/F), classe, statut.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-sm">
                  <span className="font-semibold text-emerald-700">{validPreviewCount} ligne(s) valide(s)</span>
                  <span className="text-slate-400 mx-2">·</span>
                  <span className={invalidPreviewCount > 0 ? 'font-semibold text-red-700' : 'text-slate-600'}>
                    {invalidPreviewCount} erreur(s) à corriger
                  </span>
                </div>
                <button
                  type="button"
                  disabled={validPreviewCount === 0 || importing}
                  onClick={handleCommitValidRows}
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {importing ? 'Importation...' : `Importer les ${validPreviewCount} ligne(s) valide(s)`}
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                      <th className="py-2 px-2.5">Ligne</th>
                      <th className="py-2 px-2.5">Matricule</th>
                      <th className="py-2 px-2.5">Nom</th>
                      <th className="py-2 px-2.5">Prénom</th>
                      <th className="py-2 px-2.5">Date naiss.</th>
                      <th className="py-2 px-2.5">Sexe</th>
                      <th className="py-2 px-2.5">Classe</th>
                      <th className="py-2 px-2.5">Contrôle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {previewRows.map((row, idx) => (
                      <tr key={idx} className={row.valid ? 'bg-white' : 'bg-red-50/40'}>
                        <td className="py-2 px-2.5 font-mono text-slate-500">#{row.lineNumber}</td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={row.matricule}
                            onChange={(e) => updatePreviewCell(idx, 'matricule', e.target.value.toUpperCase())}
                            className="w-28 px-2 py-1 rounded border border-slate-300 font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={row.nom}
                            onChange={(e) => updatePreviewCell(idx, 'nom', e.target.value.toUpperCase())}
                            className="w-28 px-2 py-1 rounded border border-slate-300"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={row.prenom}
                            onChange={(e) => updatePreviewCell(idx, 'prenom', e.target.value)}
                            className="w-32 px-2 py-1 rounded border border-slate-300"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={row.date_naissance}
                            onChange={(e) => updatePreviewCell(idx, 'date_naissance', e.target.value)}
                            className="w-28 px-2 py-1 rounded border border-slate-300 font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={row.sexe}
                            onChange={(e) => updatePreviewCell(idx, 'sexe', e.target.value)}
                            className="px-2 py-1 rounded border border-slate-300 bg-white"
                          >
                            <option value="M">M</option>
                            <option value="F">F</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={row.classe_id ?? ''}
                            onChange={(e) => updatePreviewCell(idx, 'classe_id', e.target.value)}
                            className="px-2 py-1 rounded border border-slate-300 bg-white"
                          >
                            <option value="">— Choisir —</option>
                            {classes.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.nom}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5">
                          {row.valid ? (
                            <span className="text-emerald-700 font-semibold">Valide</span>
                          ) : (
                            <span className="text-red-700">{row.errors.join(' · ')}</span>
                          )}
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

      {tab === 'enseignants' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Teacher accounts */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900">Comptes enseignants</h2>

            <form onSubmit={handleCreateTeacher} className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-3">
              <p className="text-xs font-semibold text-slate-700">Nouvel enseignant</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Nom complet"
                  value={tNom}
                  onChange={(e) => setTNom(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                />
                <input
                  type="email"
                  placeholder="E-mail (ou laisser tel)"
                  value={tEmail}
                  onChange={(e) => setTEmail(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                />
                <input
                  type="text"
                  placeholder="Téléphone (ex. 77...)"
                  value={tTel}
                  onChange={(e) => setTTel(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Mot de passe initial"
                  value={tPwd}
                  onChange={(e) => setTPwd(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
              >
                Créer le compte enseignant
              </button>
            </form>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
              {teachers.map((t) => (
                <div key={t.id} className="p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">{t.nom}</div>
                    <div className="text-xs text-slate-500">
                      {[t.email, t.telephone].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResetTeacher(t)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Réinitialiser
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Class / Subject assignments */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900">Affectations classe / matière</h2>
            <form onSubmit={handleAddAffectation} className="p-4 bg-slate-50 rounded-lg border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                value={affProfId}
                onChange={(e) => setAffProfId(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nom}
                  </option>
                ))}
              </select>
              <select
                value={affClasseId}
                onChange={(e) => setAffClasseId(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nom}
                  </option>
                ))}
              </select>
              <select
                value={affMatId}
                onChange={(e) => setAffMatId(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {matieres.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nom}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
              >
                <UserCheck className="w-3.5 h-3.5" /> Affecter
              </button>
            </form>

            <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
              {affectations.map((a) => {
                const prof = teachers.find((t) => t.id === a.enseignant_id);
                return (
                  <div key={a.id} className="p-3 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900">{a.classe_nom}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-700">{a.matiere_nom}</span>
                      <div className="text-xs text-slate-500">{prof?.nom ?? 'Enseignant'}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/affectations/${a.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="text-slate-400 hover:text-red-600 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit Student Modal */}
      {showEleveModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingEleve ? 'Modifier la fiche élève' : 'Nouvel élève et inscription'}
              </h2>
              <button type="button" onClick={() => setShowEleveModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEleve} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Matricule *</label>
                  <input
                    type="text"
                    required
                    value={fMatricule}
                    onChange={(e) => setFMatricule(e.target.value)}
                    placeholder="IP-2025-050"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sexe *</label>
                  <select
                    value={fSexe}
                    onChange={(e) => setFSexe(e.target.value as 'M' | 'F')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="M">Masculin (M)</option>
                    <option value="F">Féminin (F)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom *</label>
                  <input
                    type="text"
                    required
                    value={fNom}
                    onChange={(e) => setFNom(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Prénom *</label>
                  <input
                    type="text"
                    required
                    value={fPrenom}
                    onChange={(e) => setFPrenom(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date de naissance *</label>
                  <input
                    type="date"
                    required
                    value={fDob}
                    onChange={(e) => setFDob(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Classe ({activeAnnee?.libelle})</label>
                  <select
                    value={fClasseId}
                    onChange={(e) => setFClasseId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nom}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                  <select
                    value={fStatutInsc}
                    onChange={(e) => setFStatutInsc(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="NOUVEAU">Nouveau</option>
                    <option value="REDOUBLANT">Redoublant</option>
                    <option value="TRANSFERE">Transféré</option>
                    <option value="ARRIVE_EN_COURS">Arrivé en cours</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setShowEleveModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                  Annuler
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold">
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Modal (F-12) */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">Historique scolaire</h2>
                <p className="text-xs text-slate-500">
                  {historyTarget.nom} {historyTarget.prenom} · {historyTarget.matricule}
                </p>
              </div>
              <button type="button" onClick={() => setHistoryTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
              {historyRows.length === 0 ? (
                <p className="p-4 text-center text-slate-500">Aucune inscription enregistrée.</p>
              ) : (
                historyRows.map((h) => (
                  <div key={h.id} className="p-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900">{h.classe_nom}</div>
                      <div className="text-xs text-slate-500">Année {h.annee_libelle} · {h.niveau_nom}</div>
                    </div>
                    <span className="text-xs font-medium text-slate-700">{h.statut}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Teacher Reset Password Modal */}
      {resetTeacher && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">Réinitialiser le mot de passe</h2>
            <p className="text-sm text-slate-600 mt-1">{resetTeacher.nom}</p>
            <form onSubmit={handleResetTeacherPwd} className="mt-4 space-y-4">
              <input
                type="password"
                required
                minLength={6}
                placeholder="Nouveau mot de passe (min. 6 caractères)"
                value={resetTeacherPwd}
                onChange={(e) => setResetTeacherPwd(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setResetTeacher(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                  Annuler
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold">
                  Valider
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
