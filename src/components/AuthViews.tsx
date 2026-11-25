import React, { useState } from 'react';
import { BookOpenCheck, CheckCircle2, KeyRound, Lock, School } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { User } from '../types';

interface BootstrapResult {
  token: string;
  user: User;
  pilotInfo?: {
    etablissements: Array<{
      id: number;
      nom: string;
      adminEmail: string;
      teacherEmails: string[];
    }>;
  } | null;
}

interface AuthViewsProps {
  needsSetup: boolean;
  onAuthenticated: (pilotSummary?: BootstrapResult['pilotInfo']) => void;
}

export const AuthViews: React.FC<AuthViewsProps> = ({ needsSetup, onAuthenticated }) => {
  const [nom, setNom] = useState('Administrateur SamaBulletin');
  const [email, setEmail] = useState('editeur@samabulletin.sn');
  const [password, setPassword] = useState('');
  const [loadPilotData, setLoadPilotData] = useState(true);
  const [pilotPassword, setPilotPassword] = useState('');

  const [identifiant, setIdentifiant] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (loadPilotData && pilotPassword && pilotPassword.length < 6) {
      setError('Le mot de passe des comptes pilotes doit contenir au moins 6 caractères.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<BootstrapResult>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          nom,
          email,
          password,
          loadPilotData,
          pilotPassword: pilotPassword || password,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.pilotInfo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'initialisation.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifiant, password: loginPassword }),
      });
      setAuthToken(res.token);
      onAuthenticated(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Institutional Presentation */}
        <div className="lg:col-span-6 bg-slate-900 text-white rounded-xl p-8 sm:p-10 flex flex-col justify-between border border-slate-800">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-teal-600 flex items-center justify-center shrink-0">
                <BookOpenCheck className="w-5 h-5 text-white" />
              </div>
              <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
                SamaBulletin
              </span>
            </div>

            <p className="mt-8 text-xs font-medium text-teal-300 tracking-wide">
              Collèges et lycées privés du Sénégal · Édition V1
            </p>
            <h1 className="mt-3 font-display text-3xl sm:text-4xl font-bold leading-tight text-balance">
              Gestion rigoureuse des notes, moyennes et bulletins PDF
            </h1>
            <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed">
              Espace multi-établissements isolé pour la saisie des évaluations, le calcul automatique des rangs et la production de bulletins officiels conformes aux programmes sénégalais.
            </p>
          </div>

          <div className="mt-10 pt-6 border-t border-slate-800 space-y-3 text-sm text-slate-300">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
              <span>Calculs automatisés par coefficients, mentions et rangs ex æquo</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
              <span>Saisie résiliente avec sauvegarde locale hors ligne et import Excel</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
              <span>Verrouillage des périodes et journal d'audit complet des modifications</span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-6 bg-white rounded-xl p-8 sm:p-10 border border-slate-200 flex flex-col justify-center">
          {needsSetup ? (
            <form onSubmit={handleBootstrap} className="space-y-5">
              <div>
                <p className="text-xs font-medium text-teal-700">Premier démarrage · Configuration initiale</p>
                <h2 className="mt-1 font-display text-2xl font-bold text-slate-900">
                  Initialiser la plateforme
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  Créez le compte super-administrateur éditeur et choisissez si vous souhaitez charger les deux établissements pilotes du Sénégal.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                  {error}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nom complet</label>
                  <input
                    type="text"
                    required
                    value={nom}
                    onChange={(e) => setNom(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Adresse e-mail</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Mot de passe super-administrateur (min. 6 caractères)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choisissez un mot de passe sécurisé"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={loadPilotData}
                      onChange={(e) => setLoadPilotData(e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span className="text-sm text-slate-700">
                      <span className="font-semibold text-slate-900 block">
                        Charger les établissements pilotes (Dakar et Saint-Louis)
                      </span>
                      <span className="text-xs text-slate-500">
                        Pré-remplit l'Institution Cheikh Anta Diop (3e, Tle S2, Tle L2) et le Cours Les Flamboyants avec élèves, coefficients, évaluations et bulletins.
                      </span>
                    </span>
                  </label>

                  {loadPilotData && (
                    <div className="mt-3">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Mot de passe des comptes pilotes (proviseur & enseignants) — optionnel, identique au vôtre si vide
                      </label>
                      <input
                        type="password"
                        value={pilotPassword}
                        onChange={(e) => setPilotPassword(e.target.value)}
                        placeholder="Laisser vide pour utiliser le même mot de passe"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
                      />
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2"
              >
                <School className="w-4 h-4" />
                {loading ? 'Initialisation en cours...' : 'Initialiser et accéder à SamaBulletin'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-5">
              <div>
                <p className="text-xs font-medium text-teal-700">Accès sécurisé multi-établissements</p>
                <h2 className="mt-1 font-display text-2xl font-bold text-slate-900">
                  Connexion à votre espace
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  Saisissez votre e-mail ou votre numéro de téléphone professionnel.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                  {error}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    E-mail ou numéro de téléphone
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifiant}
                    onChange={(e) => setIdentifiant(e.target.value)}
                    placeholder="ex. proviseur@ipcad-dakar.sn ou 772002020"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Mot de passe
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                {loading ? 'Vérification...' : 'Se connecter'}
              </button>

              <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 flex items-start gap-2">
                <KeyRound className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  En cas d'oubli de mot de passe, adressez-vous à l'administrateur de votre établissement pour une réinitialisation immédiate.
                </span>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
