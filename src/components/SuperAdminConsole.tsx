import React, { useEffect, useState } from 'react';
import { Building2, Download, Image as ImageIcon, KeyRound, PauseCircle, PlayCircle, Plus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { SuperEtablissement } from '../types';

export const SuperAdminConsole: React.FC = () => {
  const [etabs, setEtabs] = useState<SuperEtablissement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [showPoster, setShowPoster] = useState(false);
  const [nom, setNom] = useState('');
  const [code, setCode] = useState('');
  const [adresse, setAdresse] = useState('');
  const [telephone, setTelephone] = useState('');
  const [email, setEmail] = useState('');
  const [adminNom, setAdminNom] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [typeDecoupage, setTypeDecoupage] = useState<'SEMESTRE' | 'TRIMESTRE'>('SEMESTRE');
  const [anneeLibelle, setAnneeLibelle] = useState('2025-2026');

  const [resetTarget, setResetTarget] = useState<SuperEtablissement | null>(null);
  const [resetPwd, setResetPwd] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<SuperEtablissement[]>('/api/super/etablissements');
      setEtabs(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiRequest('/api/super/etablissements', {
        method: 'POST',
        body: JSON.stringify({
          nom,
          code,
          adresse,
          telephone,
          email,
          adminNom,
          adminEmail,
          adminPassword,
          typeDecoupage,
          anneeLibelle,
        }),
      });
      setShowCreate(false);
      setNom('');
      setCode('');
      setAdresse('');
      setTelephone('');
      setEmail('');
      setAdminNom('');
      setAdminEmail('');
      setAdminPassword('');
      setSuccess('Établissement créé avec son administrateur et ses périodes.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création.');
    }
  };

  const toggleStatut = async (etab: SuperEtablissement) => {
    const nextStatut = etab.statut === 'ACTIF' ? 'SUSPENDU' : 'ACTIF';
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/super/etablissements/${etab.id}/statut`, {
        method: 'PATCH',
        body: JSON.stringify({ statut: nextStatut }),
      });
      setSuccess(`${etab.nom} est désormais ${nextStatut === 'ACTIF' ? 'actif' : 'suspendu'}.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour statut.');
    }
  };

  const handleResetAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/super/etablissements/${resetTarget.id}/reset-admin`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPwd }),
      });
      setSuccess(`Mot de passe administrateur réinitialisé pour ${resetTarget.nom}.`);
      setResetTarget(null);
      setResetPwd('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réinitialisation.');
    }
  };

  const totalEleves = etabs.reduce((acc, e) => acc + e.nb_eleves, 0);
  const actifs = etabs.filter((e) => e.statut === 'ACTIF').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Établissements clients (Multi-tenant)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Console éditeur : création, isolation des espaces, suspension et support technique.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPoster(true)}
            className="px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <ImageIcon className="w-4 h-4" />
            Affiche promo
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Nouvel établissement
          </button>
        </div>
      </div>

      {/* Summary metrics strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Établissements enregistrés</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">{etabs.length}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Établissements actifs</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">{actifs}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Élèves actifs cumulés</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">{totalEleves}</p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>
      )}
      {success && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Établissement</th>
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Année active</th>
                <th className="py-3 px-4 text-right">Élèves</th>
                <th className="py-3 px-4 text-right">Enseignants</th>
                <th className="py-3 px-4 text-right">Classes</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Chargement des établissements...
                  </td>
                </tr>
              ) : etabs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Aucun établissement configuré.
                  </td>
                </tr>
              ) : (
                etabs.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>{e.nom}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {[e.adresse, e.telephone].filter(Boolean).join(' · ') || 'Adresse non renseignée'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{e.code}</td>
                    <td className="py-3 px-4 text-slate-700">{e.annee_active || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{e.nb_eleves}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{e.nb_enseignants}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{e.nb_classes}</td>
                    <td className="py-3 px-4">
                      <span className={`text-xs font-semibold ${e.statut === 'ACTIF' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {e.statut === 'ACTIF' ? 'Actif' : 'Suspendu'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setResetTarget(e)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Support mot de passe
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStatut(e)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                            e.statut === 'ACTIF'
                              ? 'border-red-200 text-red-700 hover:bg-red-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {e.statut === 'ACTIF' ? (
                            <>
                              <PauseCircle className="w-3.5 h-3.5" /> Suspendre
                            </>
                          ) : (
                            <>
                              <PlayCircle className="w-3.5 h-3.5" /> Réactiver
                            </>
                          )}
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

      {/* Create Establishment Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="font-display text-lg font-bold text-slate-900">Créer un établissement client</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1.5 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom de l'établissement *</label>
                  <input
                    type="text"
                    required
                    value={nom}
                    onChange={(e) => setNom(e.target.value)}
                    placeholder="Cours Privé Mariama Bâ"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code unique *</label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="CPMB-DKR"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Adresse</label>
                  <input
                    type="text"
                    value={adresse}
                    onChange={(e) => setAdresse(e.target.value)}
                    placeholder="Liberté 6 Extension, Dakar"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
                  <input
                    type="text"
                    value={telephone}
                    onChange={(e) => setTelephone(e.target.value)}
                    placeholder="+221 33 825 00 00"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Année scolaire initiale</label>
                  <input
                    type="text"
                    required
                    value={anneeLibelle}
                    onChange={(e) => setAnneeLibelle(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Découpage des périodes</label>
                  <select
                    value={typeDecoupage}
                    onChange={(e) => setTypeDecoupage(e.target.value as 'SEMESTRE' | 'TRIMESTRE')}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="SEMESTRE">Semestres (2 périodes)</option>
                    <option value="TRIMESTRE">Trimestres (3 périodes)</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-slate-700">Compte administrateur d'établissement</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Nom du responsable *</label>
                    <input
                      type="text"
                      required
                      value={adminNom}
                      onChange={(e) => setAdminNom(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">E-mail de connexion *</label>
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mot de passe initial (min. 6 car.) *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
                >
                  Créer l'établissement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Support Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Réinitialiser l'accès administrateur
            </h2>
            <p className="mt-1 text-sm text-slate-600">{resetTarget.nom}</p>
            <form onSubmit={handleResetAdmin} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nouveau mot de passe (min. 6 caractères)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Promotional Poster Modal */}
      {showPoster && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Affiche publicitaire SamaBulletin
              </h2>
              <button type="button" onClick={() => setShowPoster(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-50">
              <img
                src="/src/assets/images/affiche_pub_samabulletin_1796309077812.jpg"
                alt="Affiche publicitaire SamaBulletin"
                referrerPolicy="no-referrer"
                className="w-full h-auto block"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowPoster(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Fermer
              </button>
              <a
                href="/src/assets/images/affiche_pub_samabulletin_1796309077812.jpg"
                download="Affiche_SamaBulletin.jpg"
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Télécharger (.jpg)
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
