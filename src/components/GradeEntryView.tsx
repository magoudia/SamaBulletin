import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Download,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import {
  getOfflineGradeDraft,
  listOfflineGradeDrafts,
  removeOfflineGradeDraft,
  saveOfflineGradeDraft,
} from '../lib/offlineQueue';
import type { Evaluation, MesAffectationItem, NoteEleveRow, Periode, StatutNote } from '../types';

interface EditableNoteState {
  inscription_id: number;
  matricule: string;
  nom: string;
  prenom: string;
  statut_inscription: string;
  rawInput: string;
  statut_note: StatutNote;
  error?: string;
}

export const GradeEntryView: React.FC = () => {
  const [affectations, setAffectations] = useState<MesAffectationItem[]>([]);
  const [periodes, setPeriodes] = useState<Periode[]>([]);
  const [selectedPairKey, setSelectedPairKey] = useState<string>('');
  const [selectedPeriodeId, setSelectedPeriodeId] = useState<number | ''>('');

  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [selectedEvalId, setSelectedEvalId] = useState<number | null>(null);
  const [activeEvalDetail, setActiveEvalDetail] = useState<(Evaluation & { verrouillee: number }) | null>(null);
  const [rows, setRows] = useState<EditableNoteState[]>([]);

  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);

  const [showCreateEval, setShowCreateEval] = useState(false);
  const [evalType, setEvalType] = useState<'DEVOIR' | 'COMPOSITION'>('DEVOIR');
  const [evalTitre, setEvalTitre] = useState('Devoir n°1');
  const [evalDate, setEvalDate] = useState(new Date().toISOString().slice(0, 10));
  const [evalMax, setEvalMax] = useState(20);

  const [emptyWarningCount, setEmptyWarningCount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const refreshPendingCount = async () => {
    const drafts = await listOfflineGradeDrafts();
    setPendingSyncCount(drafts.length);
  };

  useEffect(() => {
    const onOnline = async () => {
      setIsOnline(true);
      const drafts = await listOfflineGradeDrafts();
      let synced = 0;
      for (const d of drafts) {
        try {
          await apiRequest(`/api/evaluations/${d.evaluationId}/notes`, {
            method: 'PUT',
            body: JSON.stringify({ notes: d.notes }),
          });
          await removeOfflineGradeDraft(d.evaluationId);
          synced++;
        } catch {
          // keep in queue if fails
        }
      }
      await refreshPendingCount();
      if (synced > 0) {
        setSuccess(`${synced} brouillon(s) hors ligne synchronisé(s) automatiquement.`);
      }
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    refreshPendingCount();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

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
          setSelectedPairKey(`${affData[0].classe_id}:${affData[0].matiere_id}`);
        }
        if (perData.length > 0) {
          const openPer = perData.find((p) => !p.verrouillee) || perData[0];
          setSelectedPeriodeId(openPer.id);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur chargement affectations.');
      }
    })();
  }, []);

  const selectedAff = affectations.find((a) => `${a.classe_id}:${a.matiere_id}` === selectedPairKey);
  const selectedPeriode = periodes.find((p) => p.id === selectedPeriodeId);

  const loadEvaluations = async () => {
    if (!selectedAff || !selectedPeriodeId) {
      setEvaluations([]);
      setSelectedEvalId(null);
      return;
    }
    try {
      const list = await apiRequest<Evaluation[]>(
        `/api/evaluations?classeId=${selectedAff.classe_id}&matiereId=${selectedAff.matiere_id}&periodeId=${selectedPeriodeId}`
      );
      setEvaluations(list);
      if (list.length > 0) {
        setSelectedEvalId((prev) => (prev && list.some((e) => e.id === prev) ? prev : list[0].id));
      } else {
        setSelectedEvalId(null);
        setActiveEvalDetail(null);
        setRows([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement évaluations.');
    }
  };

  useEffect(() => {
    loadEvaluations();
  }, [selectedPairKey, selectedPeriodeId]);

  const loadEvalNotes = async (evalId: number) => {
    setError('');
    setEmptyWarningCount(null);
    try {
      const data = await apiRequest<{
        evaluation: Evaluation & { verrouillee: number };
        eleves: NoteEleveRow[];
      }>(`/api/evaluations/${evalId}/notes`);

      setActiveEvalDetail(data.evaluation);
      const offlineDraft = await getOfflineGradeDraft(evalId);
      const draftMap = new Map(offlineDraft?.notes.map((n) => [n.inscription_id, n]) ?? []);
      setHasUnsavedDraft(Boolean(offlineDraft));

      const mapped: EditableNoteState[] = data.eleves.map((el) => {
        const draftItem = draftMap.get(el.inscription_id);
        const st = draftItem ? draftItem.statut_note : el.statut_note;
        const val = draftItem ? draftItem.valeur : el.valeur;
        return {
          inscription_id: el.inscription_id,
          matricule: el.matricule,
          nom: el.nom,
          prenom: el.prenom,
          statut_inscription: el.statut_inscription,
          statut_note: st,
          rawInput: st === 'SAISIE' && val !== null ? String(val) : '',
        };
      });
      setRows(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement notes.');
    }
  };

  useEffect(() => {
    if (selectedEvalId) {
      loadEvalNotes(selectedEvalId);
    }
  }, [selectedEvalId]);

  const persistDraftLocally = async (nextRows: EditableNoteState[]) => {
    if (!selectedEvalId) return;
    setHasUnsavedDraft(true);
    await saveOfflineGradeDraft({
      evaluationId: selectedEvalId,
      updatedAt: Date.now(),
      notes: nextRows.map((r) => ({
        inscription_id: r.inscription_id,
        valeur: r.statut_note === 'SAISIE' ? Number(r.rawInput.replace(',', '.')) : null,
        statut_note: r.statut_note,
      })),
    });
    await refreshPendingCount();
  };

  const handleGradeChange = (idx: number, raw: string) => {
    if (!activeEvalDetail || activeEvalDetail.verrouillee) return;
    const normalized = raw.replace(',', '.').trim();
    let nextStatut: StatutNote = 'NON_NOTE';
    let errMsg = '';

    if (normalized !== '') {
      const num = Number(normalized);
      if (Number.isNaN(num) || num < 0 || num > activeEvalDetail.note_max) {
        errMsg = `Note entre 0 et ${activeEvalDetail.note_max}`;
      }
      nextStatut = 'SAISIE';
    }

    const next = rows.map((r, i) =>
      i === idx ? { ...r, rawInput: raw, statut_note: nextStatut, error: errMsg } : r
    );
    setRows(next);
    setEmptyWarningCount(null);
    persistDraftLocally(next);
  };

  const handleSetStatus = (idx: number, statut: StatutNote) => {
    if (!activeEvalDetail || activeEvalDetail.verrouillee) return;
    const next = rows.map((r, i) =>
      i === idx
        ? {
            ...r,
            statut_note: r.statut_note === statut ? 'NON_NOTE' : statut,
            rawInput: '',
            error: undefined,
          }
        : r
    );
    setRows(next);
    setEmptyWarningCount(null);
    persistDraftLocally(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      inputRefs.current[idx + 1]?.focus();
      inputRefs.current[idx + 1]?.select();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      inputRefs.current[idx - 1]?.focus();
      inputRefs.current[idx - 1]?.select();
    }
  };

  const executeSave = async () => {
    if (!selectedEvalId || !activeEvalDetail) return;
    const invalidRow = rows.find((r) => r.error);
    if (invalidRow) {
      setError(`Corrigez la note de ${invalidRow.nom} ${invalidRow.prenom} (${invalidRow.error}).`);
      return;
    }

    const payloadNotes = rows.map((r) => ({
      inscription_id: r.inscription_id,
      valeur: r.statut_note === 'SAISIE' ? Number(r.rawInput.replace(',', '.')) : null,
      statut_note: r.statut_note,
    }));

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest<{ ok: boolean; updatedCount: number }>(`/api/evaluations/${selectedEvalId}/notes`, {
        method: 'PUT',
        body: JSON.stringify({ notes: payloadNotes }),
      });
      await removeOfflineGradeDraft(selectedEvalId);
      setHasUnsavedDraft(false);
      setEmptyWarningCount(null);
      await refreshPendingCount();
      setSuccess(`Notes enregistrées (${res.updatedCount} modification(s)) et moyennes recalculées.`);
      loadEvaluations();
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Vos saisies restent sauvegardées localement sur cet appareil.`
          : 'Erreur réseau : saisies conservées localement.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleValidateClick = () => {
    const emptyCount = rows.filter((r) => r.statut_note === 'NON_NOTE').length;
    if (emptyCount > 0 && emptyWarningCount === null) {
      setEmptyWarningCount(emptyCount);
      return;
    }
    executeSave();
  };

  const handleCreateEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAff || !selectedPeriodeId) return;
    setError('');
    try {
      const created = await apiRequest<Evaluation>('/api/evaluations', {
        method: 'POST',
        body: JSON.stringify({
          classe_id: selectedAff.classe_id,
          matiere_id: selectedAff.matiere_id,
          periode_id: selectedPeriodeId,
          type: evalType,
          titre: evalTitre,
          date: evalDate,
          note_max: evalMax,
        }),
      });
      setShowCreateEval(false);
      await loadEvaluations();
      setSelectedEvalId(created.id);
      setSuccess(`Évaluation « ${created.titre} » créée.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création évaluation.');
    }
  };

  const handleExcelGradeUpload = (file: File) => {
    if (!selectedEvalId) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiRequest<{ imported: number; errors: string[] }>(
          `/api/evaluations/${selectedEvalId}/import-notes`,
          {
            method: 'POST',
            body: JSON.stringify({ fileBase64: reader.result }),
          }
        );
        await removeOfflineGradeDraft(selectedEvalId);
        await loadEvalNotes(selectedEvalId);
        setSuccess(
          `${res.imported} note(s) importée(s) depuis Excel.${res.errors.length > 0 ? ` Erreurs : ${res.errors.join(' | ')}` : ''}`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur import Excel.');
      }
    };
    reader.readAsDataURL(file);
  };

  const isLocked = Boolean(selectedPeriode?.verrouillee || activeEvalDetail?.verrouillee);

  return (
    <div className="space-y-6">
      {/* Header + Selectors */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Saisie des notes</h1>
          <p className="mt-1 text-sm text-slate-600">
            Navigation rapide clavier (Entrée / Flèches) · Sauvegarde automatique locale · Recalcul instantané.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedPairKey}
            onChange={(e) => setSelectedPairKey(e.target.value)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium text-slate-900 min-w-[240px]"
          >
            {affectations.length === 0 ? (
              <option value="">Aucune classe/matière affectée</option>
            ) : (
              affectations.map((a) => (
                <option key={`${a.classe_id}:${a.matiere_id}`} value={`${a.classe_id}:${a.matiere_id}`}>
                  {a.classe_nom} — {a.matiere_nom} (Coeff. {a.coefficient})
                </option>
              ))
            )}
          </select>

          <select
            value={selectedPeriodeId}
            onChange={(e) => setSelectedPeriodeId(Number(e.target.value))}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-medium text-slate-900"
          >
            {periodes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nom} {p.verrouillee ? '(Verrouillée)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Offline / Lock / Sync alerts */}
      {!isOnline && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-center gap-2.5">
          <CloudOff className="w-4 h-4 shrink-0" />
          <span>
            Mode hors ligne détecté : continuez votre saisie normalement, vos notes sont enregistrées dans votre navigateur et seront synchronisées dès le retour de la connexion.
          </span>
        </div>
      )}

      {isLocked && (
        <div className="p-3.5 rounded-lg bg-slate-100 border border-slate-300 text-sm text-slate-800 flex items-center gap-2.5">
          <Lock className="w-4 h-4 text-red-700 shrink-0" />
          <span>
            Cette période est <strong>verrouillée</strong> par l'administration. Les notes sont en lecture seule.
          </span>
        </div>
      )}

      {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {success && <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {/* Evaluations Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {evaluations.length === 0 ? (
              <span className="text-sm text-slate-500">Aucune évaluation créée pour cette période.</span>
            ) : (
              evaluations.map((ev) => {
                const active = ev.id === selectedEvalId;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvalId(ev.id)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors text-left ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div>{ev.titre}</div>
                    <div className={`text-[11px] font-normal mt-0.5 ${active ? 'text-teal-100' : 'text-slate-500'}`}>
                      {ev.type === 'COMPOSITION' ? 'Composition' : 'Devoir'} · /{ev.note_max} · {ev.nb_saisies ?? 0} saisie(s)
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {!isLocked && selectedAff && (
            <button
              type="button"
              onClick={() => {
                setEvalMax(selectedAff.note_max || 20);
                setEvalTitre(evaluations.some((e) => e.type === 'DEVOIR') ? `Devoir n°${evaluations.length + 1}` : 'Devoir n°1');
                setShowCreateEval(true);
              }}
              className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start"
            >
              <Plus className="w-4 h-4" />
              Nouvelle évaluation
            </button>
          )}
        </div>

        {/* Grade Entry Grid */}
        {activeEvalDetail && (
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900 text-sm">{activeEvalDetail.titre}</span>
                <span>·</span>
                <span>Barème /{activeEvalDetail.note_max}</span>
                <span>·</span>
                <span className="font-mono">{activeEvalDetail.date}</span>
                {hasUnsavedDraft && (
                  <>
                    <span>·</span>
                    <span className="text-amber-700 font-semibold">Brouillon local sauvegardé</span>
                  </>
                )}
                {pendingSyncCount > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-slate-500 font-mono">{pendingSyncCount} en attente sync</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthorizedFile(`/api/evaluations/${activeEvalDetail.id}/modele-notes`, 'modele_notes.xlsx')
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Excel secours
                </button>
                {!isLocked && (
                  <>
                    <label className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> Importer Excel
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleExcelGradeUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/evaluations/${activeEvalDetail.id}`, { method: 'DELETE' });
                        setSuccess('Évaluation supprimée.');
                        loadEvaluations();
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-xs font-medium text-red-700 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Supprimer
                    </button>
                  </>
                )}
              </div>
            </div>

            {emptyWarningCount !== null && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-sm text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    <strong>{emptyWarningCount} champ(s) vide(s)</strong> (Non noté). Voulez-vous enregistrer tout de même (les champs vides ne compteront pas dans la moyenne) ?
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEmptyWarningCount(null)}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-semibold text-slate-800"
                  >
                    Compléter d'abord
                  </button>
                  <button
                    type="button"
                    onClick={executeSave}
                    className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold"
                  >
                    Confirmer l'enregistrement
                  </button>
                </div>
              </div>
            )}

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3 w-12 text-right">#</th>
                    <th className="py-2.5 px-3">Matricule</th>
                    <th className="py-2.5 px-3">Nom & Prénom</th>
                    <th className="py-2.5 px-3 w-40">Note /{activeEvalDetail.note_max}</th>
                    <th className="py-2.5 px-3">Cas particuliers</th>
                    <th className="py-2.5 px-3">État</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.map((r, idx) => (
                    <tr key={r.inscription_id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 text-right font-mono text-xs text-slate-400 tabular-nums">{idx + 1}</td>
                      <td className="py-2 px-3 font-mono text-xs text-slate-600">{r.matricule}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">
                        {r.nom} {r.prenom}
                        {r.statut_inscription === 'ARRIVE_EN_COURS' && (
                          <span className="ml-2 text-xs text-amber-700 font-normal">· Arrivé en cours</span>
                        )}
                      </td>
                      <td className="py-1.5 px-3">
                        <input
                          ref={(el) => {
                            inputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          disabled={isLocked || r.statut_note === 'ABSENT' || r.statut_note === 'DISPENSE'}
                          value={r.rawInput}
                          placeholder={r.statut_note === 'ABSENT' ? 'Absent' : r.statut_note === 'DISPENSE' ? 'Dispensé' : '—'}
                          onChange={(e) => handleGradeChange(idx, e.target.value)}
                          onKeyDown={(e) => handleKeyDown(e, idx)}
                          className={`w-28 px-3 py-1.5 text-right font-mono tabular-nums rounded-lg border text-sm focus:outline-none focus:ring-2 ${
                            r.error
                              ? 'border-red-500 bg-red-50 focus:ring-red-500'
                              : 'border-slate-300 bg-white focus:ring-teal-600'
                          } disabled:bg-slate-100 disabled:text-slate-500`}
                        />
                      </td>
                      <td className="py-1.5 px-3">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => handleSetStatus(idx, 'ABSENT')}
                            className={`px-2.5 py-1 rounded text-xs font-semibold border transition-colors ${
                              r.statut_note === 'ABSENT'
                                ? 'bg-red-700 text-white border-red-700'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                            } disabled:opacity-50`}
                          >
                            Absent
                          </button>
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => handleSetStatus(idx, 'DISPENSE')}
                            className={`px-2.5 py-1 rounded text-xs font-semibold border transition-colors ${
                              r.statut_note === 'DISPENSE'
                                ? 'bg-slate-800 text-white border-slate-800'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                            } disabled:opacity-50`}
                          >
                            Dispensé
                          </button>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-xs">
                        {r.error ? (
                          <span className="text-red-700 font-semibold">{r.error}</span>
                        ) : r.statut_note === 'SAISIE' ? (
                          <span className="text-emerald-700 font-medium">Saisie</span>
                        ) : r.statut_note === 'ABSENT' ? (
                          <span className="text-red-700 font-medium">Absent (≠ 0)</span>
                        ) : r.statut_note === 'DISPENSE' ? (
                          <span className="text-slate-700 font-medium">Dispensé</span>
                        ) : (
                          <span className="text-slate-400">Non noté</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Android-Friendly Cards */}
            <div className="md:hidden space-y-3">
              {rows.map((r, idx) => (
                <div key={r.inscription_id} className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">
                        {idx + 1}. {r.nom} {r.prenom}
                      </div>
                      <div className="text-xs font-mono text-slate-500">{r.matricule}</div>
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={isLocked || r.statut_note === 'ABSENT' || r.statut_note === 'DISPENSE'}
                      value={r.rawInput}
                      placeholder="Note"
                      onChange={(e) => handleGradeChange(idx, e.target.value)}
                      className={`w-24 px-3 py-2 text-right font-mono tabular-nums rounded-lg border text-base ${
                        r.error ? 'border-red-500 bg-red-50' : 'border-slate-300'
                      }`}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => handleSetStatus(idx, 'ABSENT')}
                        className={`px-3 py-1.5 rounded text-xs font-semibold border ${
                          r.statut_note === 'ABSENT' ? 'bg-red-700 text-white border-red-700' : 'border-slate-300 text-slate-700'
                        }`}
                      >
                        Absent
                      </button>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => handleSetStatus(idx, 'DISPENSE')}
                        className={`px-3 py-1.5 rounded text-xs font-semibold border ${
                          r.statut_note === 'DISPENSE' ? 'bg-slate-800 text-white border-slate-800' : 'border-slate-300 text-slate-700'
                        }`}
                      >
                        Dispensé
                      </button>
                    </div>
                    {r.error && <span className="text-xs text-red-700 font-semibold">{r.error}</span>}
                  </div>
                </div>
              ))}
            </div>

            {!isLocked && rows.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-teal-700" />
                  <span>
                    {rows.filter((r) => r.statut_note !== 'NON_NOTE').length} / {rows.length} élève(s) renseigné(s)
                  </span>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleValidateClick}
                  className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {saving ? 'Enregistrement & recalcul...' : 'Valider et enregistrer les notes'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create Evaluation Modal */}
      {showCreateEval && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="font-display text-lg font-bold text-slate-900">Nouvelle évaluation</h2>
              <button type="button" onClick={() => setShowCreateEval(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateEvaluation} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Type d'évaluation</label>
                <select
                  value={evalType}
                  onChange={(e) => {
                    const t = e.target.value as 'DEVOIR' | 'COMPOSITION';
                    setEvalType(t);
                    if (t === 'COMPOSITION') setEvalTitre(`Composition ${selectedPeriode?.nom ?? ''}`);
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="DEVOIR">Devoir</option>
                  <option value="COMPOSITION">Composition</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Intitulé *</label>
                <input
                  type="text"
                  required
                  value={evalTitre}
                  onChange={(e) => setEvalTitre(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={evalDate}
                    onChange={(e) => setEvalDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Note maximale</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={evalMax}
                    onChange={(e) => setEvalMax(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => setShowCreateEval(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                  Annuler
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-semibold">
                  Créer l'évaluation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
