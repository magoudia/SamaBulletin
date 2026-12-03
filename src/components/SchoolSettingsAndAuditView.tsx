import React, { useEffect, useRef, useState } from 'react';
import { Download, Eye, Plus, RefreshCw, Save, Search, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { apiRequest, downloadAuthorizedFile, getAuthToken } from '../lib/api';
import type { BulletinOptions, BulletinStyle, Etablissement, JournalAuditRow, MentionSeuil } from '../types';

interface SchoolSettingsAndAuditViewProps {
  onEtabUpdated: (etab: Etablissement) => void;
  initialTab?: 'identite' | 'calculs' | 'bulletin' | 'audit' | 'cdp';
}

type SettingsTab = 'identite' | 'calculs' | 'bulletin' | 'audit' | 'cdp';

const BULLETIN_STYLE_CARDS: Array<{
  id: BulletinStyle;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'MODERNE',
    title: 'Moderne Bandeau Couleur',
    subtitle: 'Bandeau coloré en tête, logos en médaillon et carte élève aérée.',
  },
  {
    id: 'CLASSIQUE',
    title: 'Classique Officiel Sénégal',
    subtitle: 'En-tête administratif République / IA avec cadres sobres et formels.',
  },
  {
    id: 'COMPACT',
    title: 'Compact Synthèse 1 page',
    subtitle: 'Espacements resserrés pour faire tenir 10+ matières sur une page A4.',
  },
  {
    id: 'PRESTIGE',
    title: 'Prestige Double Cadre',
    subtitle: 'Double bordure d’apparat, blason centré et devise mise en valeur.',
  },
];

const DEFAULT_BULLETIN_OPTIONS: BulletinOptions = {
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
  const [devise, setDevise] = useState('');
  const [tutelle, setTutelle] = useState('');
  const [logo, setLogo] = useState('');
  const [logoSecondaire, setLogoSecondaire] = useState('');
  const [cachet, setCachet] = useState('');
  const [signatureChef, setSignatureChef] = useState('');

  const [poidsDevoirs, setPoidsDevoirs] = useState(1);
  const [poidsCompo, setPoidsCompo] = useState(1);
  const [regleAbsence, setRegleAbsence] = useState<'ABSENT_ZERO' | 'ABSENT_EXCLU'>('ABSENT_ZERO');
  const [calculAnnuel, setCalculAnnuel] = useState(true);
  const [seuils, setSeuils] = useState<MentionSeuil[]>([]);

  const [modeleDefaut, setModeleDefaut] = useState<'COLLEGE' | 'LYCEE'>('LYCEE');
  const [styleBulletin, setStyleBulletin] = useState<BulletinStyle>('MODERNE');
  const [couleurBulletin, setCouleurBulletin] = useState('#0F766E');
  const [optionsBulletin, setOptionsBulletin] = useState<BulletinOptions>(DEFAULT_BULLETIN_OPTIONS);

  // Live PDF preview state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const previewUrlRef = useRef<string | null>(null);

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
        setDevise(data.devise || '');
        setTutelle(data.tutelle || '');
        setLogo(data.logo || '');
        setLogoSecondaire(data.logo_secondaire || '');
        setCachet(data.cachet || '');
        setSignatureChef(data.signature_chef || '');
        setPoidsDevoirs(data.poids_devoirs);
        setPoidsCompo(data.poids_composition);
        setRegleAbsence(data.regle_absence);
        setCalculAnnuel(Boolean(data.calcul_moyenne_annuelle));
        setModeleDefaut(data.modele_bulletin_defaut);
        setStyleBulletin(data.style_bulletin || 'MODERNE');
        setCouleurBulletin(data.couleur_bulletin || '#0F766E');

        try {
          setSeuils(JSON.parse(data.seuils_mentions_json) as MentionSeuil[]);
        } catch {
          setSeuils([]);
        }
        try {
          setOptionsBulletin({
            ...DEFAULT_BULLETIN_OPTIONS,
            ...(JSON.parse(data.options_bulletin_json) as Partial<BulletinOptions>),
          });
        } catch {
          // keep default
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erreur chargement paramètres.');
      }
    })();
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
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

  const loadBulletinPreview = async (
    styleArg: BulletinStyle = styleBulletin,
    couleurArg: string = couleurBulletin,
    modeleArg: 'COLLEGE' | 'LYCEE' = modeleDefaut
  ) => {
    setLoadingPreview(true);
    setError('');
    try {
      const headers = new Headers();
      const token = getAuthToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const url = `/api/bulletins/apercu-modele?style=${styleArg}&couleur=${encodeURIComponent(couleurArg)}&modele=${modeleArg}&t=${Date.now()}`;
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error("Impossible de générer l'aperçu PDF.");
      const blob = await res.blob();
      const nextUrl = URL.createObjectURL(blob);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = nextUrl;
      setPreviewUrl(nextUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur aperçu PDF.");
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    if (tab === 'audit') {
      loadAudit();
    }
    if (tab === 'bulletin' && !previewUrlRef.current) {
      loadBulletinPreview();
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
          devise,
          tutelle,
          logo,
          logo_secondaire: logoSecondaire,
          cachet,
          signature_chef: signatureChef,
          poids_devoirs: Number(poidsDevoirs),
          poids_composition: Number(poidsCompo),
          regle_absence: regleAbsence,
          calcul_moyenne_annuelle: calculAnnuel,
          seuils_mentions: seuils,
          modele_bulletin_defaut: modeleDefaut,
          style_bulletin: styleBulletin,
          couleur_bulletin: couleurBulletin,
          options_bulletin: optionsBulletin,
        }),
      });
      setEtab(updated);
      onEtabUpdated(updated);
      setSuccess('Paramètres enregistrés et résultats recalculés.');
      if (tab === 'bulletin') {
        await loadBulletinPreview(styleBulletin, couleurBulletin, modeleDefaut);
      }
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
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tutelle / Inspection (en-tête bulletin)</label>
              <input
                type="text"
                value={tutelle}
                onChange={(e) => setTutelle(e.target.value)}
                placeholder="Ex. Ministère de l'Éducation Nationale · IA Dakar"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Devise de l'école (optionnel)</label>
              <input
                type="text"
                value={devise}
                onChange={(e) => setDevise(e.target.value)}
                placeholder="Ex. Discipline · Travail · Réussite"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              { title: "Logo principal de l'école", hint: 'Affiché en haut à gauche (ou blason auto)', value: logo, setter: setLogo },
              { title: '2e logo / Emblème IA', hint: 'Affiché en haut à droite du bulletin', value: logoSecondaire, setter: setLogoSecondaire },
              { title: 'Cachet officiel', hint: 'Zone signature en bas de page', value: cachet, setter: setCachet },
              { title: "Signature du chef d'établissement", hint: 'Zone visa / direction', value: signatureChef, setter: setSignatureChef },
            ].map((img) => (
              <div key={img.title} className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-slate-800">{img.title}</div>
                  <div className="text-[11px] text-slate-500">{img.hint}</div>
                </div>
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
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleSaveSettings} className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">Personnalisation des bulletins PDF</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Choisissez le style visuel préféré par votre école, la couleur dominante, vos logos et les colonnes affichées.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">Style graphique du bulletin</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {BULLETIN_STYLE_CARDS.map((card) => {
                  const selected = styleBulletin === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => {
                        setStyleBulletin(card.id);
                        loadBulletinPreview(card.id, couleurBulletin, modeleDefaut);
                      }}
                      className={`p-3.5 rounded-lg border text-left transition-colors ${
                        selected
                          ? 'border-teal-700 bg-teal-50/50 ring-1 ring-teal-700'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="font-semibold text-sm text-slate-900">{card.title}</div>
                      <div className="text-xs text-slate-600 mt-1 leading-relaxed">{card.subtitle}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cycle par défaut</label>
                <select
                  value={modeleDefaut}
                  onChange={(e) => {
                    const next = e.target.value as 'COLLEGE' | 'LYCEE';
                    setModeleDefaut(next);
                    loadBulletinPreview(styleBulletin, couleurBulletin, next);
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="LYCEE">Modèle Lycée (Semestres)</option>
                  <option value="COLLEGE">Modèle Collège (Trimestres / Sem.)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Couleur principale du bulletin</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={couleurBulletin}
                    onChange={(e) => setCouleurBulletin(e.target.value)}
                    className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
                  />
                  {['#0F766E', '#1E3A8A', '#7C2D12', '#14532D', '#334155'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setCouleurBulletin(c);
                        loadBulletinPreview(styleBulletin, c, modeleDefaut);
                      }}
                      className="w-6 h-6 rounded-full border border-slate-300"
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
                  <span className="font-mono text-xs text-slate-600 ml-1">{couleurBulletin}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-200">
              <div className="text-xs font-semibold text-slate-700">Colonnes et éléments affichés</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    { key: 'afficher_devoirs_compo', label: 'Colonnes Devoirs & Compo.' },
                    { key: 'afficher_moy_coeff', label: 'Colonne Moy. × Coeff' },
                    { key: 'afficher_rang_matiere', label: 'Rang par matière' },
                    { key: 'afficher_enseignant', label: 'Nom du professeur' },
                    { key: 'afficher_min_max', label: 'Stats Min / Max / Moy. classe' },
                    { key: 'afficher_moyenne_annuelle', label: 'Moyenne annuelle cumulée' },
                    { key: 'afficher_absences', label: 'Tableau absences & retards' },
                    { key: 'afficher_cachet', label: 'Cachet et signature du chef' },
                    { key: 'afficher_filigrane_logo', label: 'Logo en filigrane léger' },
                  ] as const
                ).map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2 text-xs sm:text-sm text-slate-800 cursor-pointer">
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

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setTab('identite')}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Gérer les logos & devise dans « Établissement » →
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Save className="w-4 h-4" /> Enregistrer & actualiser l'aperçu
              </button>
            </div>
          </form>

          {/* Live PDF Preview Panel */}
          <div className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-teal-700" />
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">Aperçu PDF en direct</h3>
                  <p className="text-xs text-slate-500">
                    Enregistrez d'abord vos cases à cocher ou logos pour les voir dans l'aperçu.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadBulletinPreview()}
                  disabled={loadingPreview}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingPreview ? 'animate-spin' : ''}`} />
                  Actualiser
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthorizedFile(
                      `/api/bulletins/apercu-modele?style=${styleBulletin}&couleur=${encodeURIComponent(couleurBulletin)}&modele=${modeleDefaut}`,
                      `Apercu_Bulletin_${styleBulletin}.pdf`
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Télécharger PDF
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-100 h-[620px] flex items-center justify-center">
              {loadingPreview ? (
                <div className="text-xs text-slate-500">Génération de l'aperçu PDF...</div>
              ) : previewUrl ? (
                <iframe
                  src={previewUrl}
                  title="Aperçu du bulletin PDF"
                  className="w-full h-full bg-white"
                />
              ) : (
                <div className="text-xs text-slate-500">Cliquez sur Actualiser pour afficher l'aperçu.</div>
              )}
            </div>
          </div>
        </div>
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
