import React, { useEffect, useState } from 'react';
import { Download, Plus, Save, Search, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import type { BulletinOptions, Etablissement, JournalAuditRow, MentionSeuil } from '../types';

interface SchoolSettingsAndAuditViewProps {
  onEtabUpdated: (etab: Etablissement) => void;
  initialTab?: 'identite' | 'calculs' | 'bulletin' | 'audit' | 'cdp';
}

type SettingsTab = 'identite' | 'calculs' | 'bulletin' | 'audit' | 'cdp';

export const SchoolSettingsAndAuditView: React.FC<SchoolSettingsAndAuditViewProps> = ({
  onEtabUpdated,
  initialTab = 'identite',
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [etab, setEtab] = useState<Etablissement | null>(null);

  // Form states
  const [nom, setNom] = useState('');
  const [adresse, setAdresse] = useState('');
  const [telephone, setTelephone] = useState('');
  const [email, setEmail] = useState('');
  const [nomChef, setNomChef] = useState('');
  const [titreChef, setTitreChef] = useState('');
  const [logo, setLogo] = useState('');
  const [cachet, setCachet] = useState('');
  const [signatureChef, setSignatureChef] = useState('');

  const [poidsDevoirs, setPoidsDevoirs] = useState(1);
  const [poidsCompo, setPoidsCompo] = useState(1);
  const [regleAbsence, setRegleAbsence] = useState<'ABSENT_ZERO' | 'ABSENT_EXCLU'>('ABSENT_ZERO');
  const [calculAnnuel, setCalculAnnuel] = useState(true);
  const [seuils, setSeuils] = useState<MentionSeuil[]>([]);

  const [modeleDefaut, setModeleDefaut] = useState<'COLLEGE' | 'LYCEE'>('LYCEE');
  const [couleurBulletin, setCouleurBulletin] = useState('#0F766E');
  const [optionsBulletin, setOptionsBulletin] = useState<BulletinOptions>({
    afficher_min_max: true,
    afficher_enseignant: true,
    afficher_moyenne_annuelle: true,
    afficher_cachet: true,
    afficher_rang_matiere: true,
  });

  // Audit states
  const [auditRows, setAuditRows] = useState<JournalAuditRow[]>([]);
  const [auditAction, setAuditAction] = useState('');
  const [auditUser, setAuditUser] = useState('');
  const [auditSearch, setAuditSearch] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    (async () => {
      try {
        const data = await apiRequest<Etablissement>('/api/etablissement');
        setEtab(data);
        setNom(data.nom);
        setAdresse(data.adresse || '');
        setTelephone(data.telephone || '');
        setEmail(data.email || '');
        setNomChef(data.nom_chef || '');
        setTitreChef(data.titre_chef || '');
        setLogo(data.logo || '');
        setCachet(data.cachet || '');
        setSignatureChef(data.signature_chef || '');
        setPoidsDevoirs(data.poids_devoirs);
        setPoidsCompo(data.poids_composition);
        setRegleAbsence(data.regle_absence);
        setCalculAnnuel(Boolean(data.calcul_moyenne_annuelle));
        setModeleDefaut(data.modele_bulletin_defaut);
        setCouleurBulletin(data.couleur_bulletin || '#0F766E');

        try {
          setSeuils(JSON.parse(data.seuils_mentions_json) as MentionSeuil[]);
        } catch {
          setSeuils([]);
        }
        try {
          setOptionsBulletin(JSON.parse(data.options_bulletin_json) as BulletinOptions);
        } catch {
          // keep default
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur chargement paramètres.');
      }
    })();
  }, []);

  const loadAudit = async () => {
    try {
      const qs = new URLSearchParams();
      if (auditAction) qs.set('action', auditAction);
      if (auditUser) qs.set('utilisateur', auditUser);
      if (auditSearch) qs.set('search', auditSearch);
      const rows = await apiRequest<JournalAuditRow[]>(`/api/audit?${qs.toString()}`);
      setAuditRows(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement journal.');
    }
  };

  useEffect(() => {
    if (tab === 'audit') {
      loadAudit();
    }
  }, [tab, auditAction]);

  const handleImageUpload = (file: File, setter: (v: string) => void) => {
    if (file.size > 900_000) {
      setError('Image trop volumineuse (max 900 Ko).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setter(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const updated = await apiRequest<Etablissement>('/api/etablissement', {
        method: 'PUT',
        body: JSON.stringify({
          nom,
          adresse,
          telephone,
          email,
          nom_chef: nomChef,
          titre_chef: titreChef,
          logo,
          cachet,
          signature_chef: signatureChef,
          poids_devoirs: Number(poidsDevoirs),
          poids_composition: Number(poidsCompo),
          regle_absence: regleAbsence,
          calcul_moyenne_annuelle: calculAnnuel,
          seuils_mentions: seuils,
          modele_bulletin_defaut: modeleDefaut,
          couleur_bulletin: couleurBulletin,
          options_bulletin: optionsBulletin,
        }),
      });
      setEtab(updated);
      onEtabUpdated(updated);
      setSuccess('Paramètres enregistrés et résultats recalculés.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Paramètres, audit et conformité
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Identité de l'école, formules de calcul, personnalisation des bulletins PDF et journal d'audit.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          {(
            [
              { id: 'identite', label: 'Établissement' },
              { id: 'calculs', label: 'Calculs & Mentions' },
              { id: 'bulletin', label: 'Modèle Bulletin' },
              { id: 'audit', label: "Journal d'audit" },
              { id: 'cdp', label: 'Données (CDP)' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {success && <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {tab === 'identite' && etab && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nom de l'établissement *</label>
              <input
                type="text"
                required
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Adresse</label>
              <input
                type="text"
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
              <input
                type="text"
                value={telephone}
                onChange={(e) => setTelephone(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">E-mail de l'école</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Titre du signataire</label>
              <input
                type="text"
                value={titreChef}
                onChange={(e) => setTitreChef(e.target.value)}
                placeholder="Le Proviseur / Le Directeur"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nom du chef d'établissement</label>
              <input
                type="text"
                value={nomChef}
                onChange={(e) => setNomChef(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { title: 'Logo de l\'école', value: logo, setter: setLogo },
              { title: 'Cachet officiel', value: cachet, setter: setCachet },
              { title: 'Signature du chef d\'établissement', value: signatureChef, setter: setSignatureChef },
            ].map((img) => (
              <div key={img.title} className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
                <div className="text-xs font-semibold text-slate-800">{img.title}</div>
                <div className="h-24 rounded-lg bg-white border border-slate-200 flex items-center justify-center overflow-hidden p-2">
                  {img.value ? (
                    <img src={img.value} alt={img.title} className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-xs text-slate-400">Aucune image</span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Importer PNG/JPG
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleImageUpload(f, img.setter);
                      }}
                    />
                  </label>
                  {img.value && (
                    <button
                      type="button"
                      onClick={() => img.setter('')}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Retirer
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> Enregistrer
            </button>
          </div>
        </form>
      )}

      {tab === 'calculs' && etab && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h2 className="font-display text-lg font-bold text-slate-900">Formule de moyenne par matière</h2>
              <p className="text-xs text-slate-600">
                Formule appliquée :{' '}
                <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">
                  (Moy.Devoirs × {poidsDevoirs} + Compo × {poidsCompo}) / ({poidsDevoirs} + {poidsCompo})
                </code>
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Poids des Devoirs</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={poidsDevoirs}
                    onChange={(e) => setPoidsDevoirs(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Poids de la Composition</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={poidsCompo}
                    onChange={(e) => setPoidsCompo(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div className="pt-2 space-y-3">
                <label className="block text-xs font-medium text-slate-700">
                  Traitement d'un élève absent à une évaluation
                </label>
                <select
                  value={regleAbsence}
                  onChange={(e) => setRegleAbsence(e.target.value as 'ABSENT_ZERO' | 'ABSENT_EXCLU')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="ABSENT_ZERO">Compter l'absence comme 0 (sauf élève arrivé en cours de période)</option>
                  <option value="ABSENT_EXCLU">Exclure l'évaluation absente du calcul de la moyenne</option>
                </select>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                  <div className="font-semibold text-slate-800">Règles documentées des cas particuliers :</div>
                  <div>• <strong>Matière non notée</strong> : exclue du total des coefficients de l'élève.</div>
                  <div>• <strong>Élève dispensé (ex. EPS)</strong> : matière exclue du calcul de sa moyenne générale.</div>
                  <div>• <strong>Arrivé en cours de période</strong> : les devoirs antérieurs non notés sont neutralisés.</div>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-800 pt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={calculAnnuel}
                  onChange={(e) => setCalculAnnuel(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                Activer le calcul de la moyenne annuelle cumulée (option V1)
              </label>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-slate-900">Seuils des mentions</h2>
                <button
                  type="button"
                  onClick={() => setSeuils((prev) => [...prev, { min: 10, label: 'Nouvelle mention' }])}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Ajouter seuil
                </button>
              </div>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {seuils.map((s, idx) => (
                  <div key={idx} className="p-2.5 flex items-center gap-2">
                    <span className="text-xs text-slate-500 whitespace-nowrap">Moy. ≥</span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={20}
                      value={s.min}
                      onChange={(e) =>
                        setSeuils((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, min: Number(e.target.value) } : item))
                        )
                      }
                      className="w-20 px-2 py-1 text-sm rounded border border-slate-300 font-mono"
                    />
                    <input
                      type="text"
                      value={s.label}
                      onChange={(e) =>
                        setSeuils((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                        )
                      }
                      className="flex-1 px-2.5 py-1 text-sm rounded border border-slate-300"
                    />
                    <button
                      type="button"
                      onClick={() => setSeuils((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t border-slate-200">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> Enregistrer et recalculer la base
            </button>
          </div>
        </form>
      )}

      {tab === 'bulletin' && etab && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <h2 className="font-display text-lg font-bold text-slate-900">Personnalisation des bulletins PDF</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Modèle par défaut</label>
                <select
                  value={modeleDefaut}
                  onChange={(e) => setModeleDefaut(e.target.value as 'COLLEGE' | 'LYCEE')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="LYCEE">Modèle Lycée</option>
                  <option value="COLLEGE">Modèle Collège</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Couleur principale de l'en-tête PDF</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={couleurBulletin}
                    onChange={(e) => setCouleurBulletin(e.target.value)}
                    className="h-10 w-16 rounded border border-slate-300 cursor-pointer"
                  />
                  <span className="font-mono text-sm text-slate-700">{couleurBulletin}</span>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-700">Rubriques affichées sur les bulletins</div>
              {(
                [
                  { key: 'afficher_rang_matiere', label: 'Afficher le rang dans chaque matière' },
                  { key: 'afficher_enseignant', label: 'Afficher le nom de l\'enseignant par matière' },
                  { key: 'afficher_min_max', label: 'Afficher moyenne, min et max de la classe' },
                  { key: 'afficher_moyenne_annuelle', label: 'Afficher la moyenne annuelle cumulée' },
                  { key: 'afficher_cachet', label: 'Afficher le cachet et la signature du chef' },
                ] as const
              ).map((opt) => (
                <label key={opt.key} className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(optionsBulletin[opt.key])}
                    onChange={(e) =>
                      setOptionsBulletin((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-teal-700"
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end pt-4 border-t border-slate-200">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> Enregistrer le modèle
            </button>
          </div>
        </form>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Journal d'audit des notes et périodes</h2>
              <p className="text-xs text-slate-500">Traçabilité complète : utilisateur, date, valeur avant et valeur après.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={auditAction}
                onChange={(e) => setAuditAction(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Toutes les actions</option>
                <option value="SAISIE_NOTE">Saisie de note</option>
                <option value="MODIFICATION_NOTE">Modification de note</option>
                <option value="VERROUILLAGE_PERIODE">Verrouillage période</option>
                <option value="DEVERROUILLAGE_EXCEPTIONNEL">Déverrouillage exceptionnel</option>
                <option value="IMPORT_EXCEL_NOTES">Import Excel notes</option>
              </select>
              <input
                type="text"
                placeholder="Filtrer utilisateur..."
                value={auditUser}
                onChange={(e) => setAuditUser(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 w-40"
              />
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  placeholder="Mot-clé / élève / motif..."
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 w-48"
                />
              </div>
              <button
                type="button"
                onClick={loadAudit}
                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                Filtrer
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Date & Heure</th>
                  <th className="py-2.5 px-3">Utilisateur</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Détails / Cible</th>
                  <th className="py-2.5 px-3">Avant → Après</th>
                  <th className="py-2.5 px-3">Motif</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Aucune entrée enregistrée pour ces critères.
                    </td>
                  </tr>
                ) : (
                  auditRows.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {a.created_at}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">{a.utilisateur_nom}</td>
                      <td className="py-2 px-3 font-mono text-slate-700">{a.action}</td>
                      <td className="py-2 px-3 text-slate-700">{a.details || '—'}</td>
                      <td className="py-2 px-3 font-mono whitespace-nowrap">
                        {a.valeur_avant || a.valeur_apres ? (
                          <span>
                            <span className="text-slate-500">{a.valeur_avant || '—'}</span>
                            <span className="mx-1.5 text-slate-400">→</span>
                            <span className="font-semibold text-slate-900">{a.valeur_apres || '—'}</span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2 px-3 text-amber-800">{a.motif || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'cdp' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-6 h-6 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Protection des données personnelles (Loi sénégalaise n° 2008-12 / CDP)
              </h2>
              <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                Les données scolaires des élèves mineurs sont strictement isolées par établissement (multi-tenant cloisonné) et limitées aux informations nécessaires à l'édition des bulletins. L'établissement demeure responsable du traitement auprès de la Commission de protection des données personnelles (CDP).
              </p>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-sm text-slate-900">Portabilité et export intégral des données</div>
              <div className="text-xs text-slate-600 mt-0.5">
                Téléchargez l'ensemble des fiches élèves, inscriptions, évaluations et notes de votre établissement au format JSON structuré.
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadAuthorizedFile('/api/donnees/export-etablissement', `export_cdp_${etab?.code || 'ecole'}.json`)
              }
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 shrink-0"
            >
              <Download className="w-4 h-4" />
              Exporter toutes les données
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
