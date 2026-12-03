import React, { useEffect, useState } from 'react';
import {
  BookOpenCheck,
  Building2,
  CalendarCheck2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { AcademicConfigView } from './components/AcademicConfigView';
import { AuthViews } from './components/AuthViews';
import { CourseAttendanceView } from './components/CourseAttendanceView';
import { GradeEntryView } from './components/GradeEntryView';
import { ResultsBulletinsView } from './components/ResultsBulletinsView';
import { SchoolSettingsAndAuditView } from './components/SchoolSettingsAndAuditView';
import { StudentsTeachersView } from './components/StudentsTeachersView';
import { SuperAdminConsole } from './components/SuperAdminConsole';
import { apiRequest, getAuthToken, setAuthToken } from './lib/api';
import type { AnneeScolaire, Classe, Etablissement, MesAffectationItem, Periode, User } from './types';

type NavKey =
  | 'super'
  | 'dashboard'
  | 'notes'
  | 'absences'
  | 'bulletins'
  | 'eleves'
  | 'academique'
  | 'parametres';

interface PilotSummary {
  etablissements: Array<{
    id: number;
    nom: string;
    adminEmail: string;
    teacherEmails: string[];
  }>;
}

export default function App() {
  const [checkingBootstrap, setCheckingBootstrap] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [etablissement, setEtablissement] = useState<Etablissement | null>(null);
  const [activeAnnee, setActiveAnnee] = useState<AnneeScolaire | null>(null);
  const [classesProfPrincipal, setClassesProfPrincipal] = useState<Array<{ id: number; nom: string }>>([]);

  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pilotBanner, setPilotBanner] = useState<PilotSummary | null>(null);

  // Dashboard real stats
  const [dashStats, setDashStats] = useState<{
    periodes: Periode[];
    classes: Classe[];
    mesAffectations: MesAffectationItem[];
    nbEleves: number;
  }>({ periodes: [], classes: [], mesAffectations: [], nbEleves: 0 });

  const loadSession = async () => {
    try {
      const me = await apiRequest<{
        user: User;
        etablissement: Etablissement | null;
        activeAnnee: AnneeScolaire | null;
        classesProfPrincipal: Array<{ id: number; nom: string }>;
      }>('/api/auth/me');
      setUser(me.user);
      setEtablissement(me.etablissement);
      setActiveAnnee(me.activeAnnee);
      setClassesProfPrincipal(me.classesProfPrincipal || []);
      setActiveNav(me.user.role === 'SUPER_ADMIN' ? 'super' : 'dashboard');
    } catch {
      setUser(null);
      setAuthToken(null);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const status = await apiRequest<{ needsSetup: boolean }>('/api/auth/bootstrap-status');
        setNeedsSetup(status.needsSetup);
        if (!status.needsSetup && getAuthToken()) {
          await loadSession();
        }
      } catch {
        // ignore
      } finally {
        setCheckingBootstrap(false);
      }
    })();
  }, []);

  const loadDashboardData = async () => {
    if (!user || user.role === 'SUPER_ADMIN') return;
    try {
      const [periodes, struct, affs, eleves] = await Promise.all([
        apiRequest<Periode[]>('/api/periodes'),
        apiRequest<{ classes: Classe[] }>('/api/academique/structure'),
        apiRequest<MesAffectationItem[]>('/api/mes-affectations'),
        user.role === 'ADMIN_ETABLISSEMENT'
          ? apiRequest<Array<{ id: number }>>('/api/eleves')
          : Promise.resolve([]),
      ]);
      setDashStats({
        periodes,
        classes: struct.classes,
        mesAffectations: affs,
        nbEleves: eleves.length,
      });
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (user && activeNav === 'dashboard') {
      loadDashboardData();
    }
  }, [user, activeNav]);

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setEtablissement(null);
    setActiveAnnee(null);
    setClassesProfPrincipal([]);
  };

  if (checkingBootstrap) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Chargement de SamaBulletin...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthViews
        needsSetup={needsSetup}
        onAuthenticated={async (pilotInfo) => {
          setNeedsSetup(false);
          if (pilotInfo) setPilotBanner(pilotInfo);
          await loadSession();
        }}
      />
    );
  }

  const navItems: Array<{ key: NavKey; label: string; icon: React.ReactNode }> =
    user.role === 'SUPER_ADMIN'
      ? [{ key: 'super', label: 'Établissements', icon: <Building2 className="w-4 h-4" /> }]
      : [
          { key: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" /> },
          { key: 'notes', label: 'Saisie des notes', icon: <ClipboardCheck className="w-4 h-4" /> },
          { key: 'absences', label: 'Absences par cours', icon: <CalendarCheck2 className="w-4 h-4" /> },
          { key: 'bulletins', label: 'Moyennes & Bulletins', icon: <FileText className="w-4 h-4" /> },
          ...(user.role === 'ADMIN_ETABLISSEMENT'
            ? [
                { key: 'eleves' as const, label: 'Élèves & Enseignants', icon: <Users className="w-4 h-4" /> },
                { key: 'academique' as const, label: 'Configuration académique', icon: <SlidersHorizontal className="w-4 h-4" /> },
                { key: 'parametres' as const, label: 'Paramètres & Audit', icon: <Settings className="w-4 h-4" /> },
              ]
            : []),
        ];

  const currentNavLabel = navItems.find((i) => i.key === activeNav)?.label || '';
  const roleLabel =
    user.role === 'SUPER_ADMIN'
      ? 'Super-administrateur'
      : user.role === 'ADMIN_ETABLISSEMENT'
      ? 'Administration'
      : classesProfPrincipal.length > 0
      ? `Enseignant · Prof. principal (${classesProfPrincipal.map((c) => c.nom).join(', ')})`
      : 'Enseignant';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <div className="w-8 h-8 rounded-lg bg-teal-700 flex items-center justify-center shrink-0">
            <BookOpenCheck className="w-4 h-4 text-white" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            SamaBulletin
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveNav(item.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="text-xs">
            <div className="font-semibold text-slate-900 truncate">{user.nom}</div>
            <div className="text-slate-500 truncate mt-0.5">{roleLabel}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="font-display font-bold text-slate-900">SamaBulletin</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveNav(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                    activeNav === item.key ? 'bg-teal-50 text-teal-800 font-semibold' : 'text-slate-700'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <div className="text-xs font-semibold text-slate-900">{user.nom}</div>
              <div className="text-xs text-slate-500 mb-3">{roleLabel}</div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" /> Déconnexion
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual Top Bar */}
        <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="font-semibold text-slate-900 truncate">
                {etablissement ? etablissement.nom : 'Console Éditeur'}
              </span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="text-slate-600 truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {activeAnnee && (
              <span className="hidden sm:inline text-xs font-medium text-slate-600 whitespace-nowrap">
                Année {activeAnnee.libelle}
              </span>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
            >
              Quitter
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto space-y-6">
          {/* Pilot Accounts Summary Banner (shown right after bootstrap) */}
          {pilotBanner && (
            <div className="bg-white border border-teal-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-2 text-sm">
                <div className="font-display font-bold text-slate-900">
                  Établissements pilotes initialisés avec succès
                </div>
                <p className="text-xs text-slate-600">
                  Vous pouvez vous déconnecter et tester l'isolation multi-tenant ainsi que chaque rôle avec le mot de passe pilote choisi :
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs">
                  {pilotBanner.etablissements.map((e) => (
                    <div key={e.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                      <div className="font-semibold text-slate-900">{e.nom}</div>
                      <div>Admin : <span className="font-mono">{e.adminEmail}</span></div>
                      {e.teacherEmails.length > 0 && (
                        <div>Enseignant : <span className="font-mono">{e.teacherEmails[0]}</span></div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPilotBanner(null)}
                className="p-1 text-slate-400 hover:text-slate-700 self-start"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeNav === 'super' && user.role === 'SUPER_ADMIN' && <SuperAdminConsole />}

          {activeNav === 'dashboard' && user.role !== 'SUPER_ADMIN' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Bonjour, {user.nom}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {etablissement?.nom} · {activeAnnee ? `Année scolaire ${activeAnnee.libelle}` : 'Aucune année active'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">
                    {user.role === 'ADMIN_ETABLISSEMENT' ? 'Classes actives' : 'Affectations actives'}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                    {user.role === 'ADMIN_ETABLISSEMENT'
                      ? dashStats.classes.length
                      : dashStats.mesAffectations.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">
                    {user.role === 'ADMIN_ETABLISSEMENT' ? 'Élèves inscrits' : 'Classes prof. principal'}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                    {user.role === 'ADMIN_ETABLISSEMENT'
                      ? dashStats.nbEleves
                      : classesProfPrincipal.length}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Périodes ouvertes à la saisie</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-teal-700 tabular-nums">
                    {dashStats.periodes.filter((p) => !p.verrouillee).length} / {dashStats.periodes.length}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <h2 className="font-display text-lg font-bold text-slate-900">État des périodes</h2>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
                    {dashStats.periodes.map((p) => (
                      <div key={p.id} className="p-3 flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-slate-900">{p.nom}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            {p.date_debut} → {p.date_fin}
                          </div>
                        </div>
                        <div className="text-xs text-right">
                          <div className={p.validee ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                            {p.validee ? 'Validée' : 'Provisoire'}
                          </div>
                          <div className="text-slate-500">
                            {p.verrouillee ? 'Verrouillée' : 'Ouverte'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <h2 className="font-display text-lg font-bold text-slate-900">Accès rapides</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveNav('notes')}
                      className="p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/30 text-left transition-colors"
                    >
                      <div className="font-semibold text-sm text-slate-900">Saisir des notes</div>
                      <div className="text-xs text-slate-500 mt-1">Devoirs, compositions et import Excel</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('absences')}
                      className="p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/30 text-left transition-colors"
                    >
                      <div className="font-semibold text-sm text-slate-900">Absences par cours</div>
                      <div className="text-xs text-slate-500 mt-1">Faire l'appel en 1 clic par séance</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('bulletins')}
                      className="p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/30 text-left transition-colors"
                    >
                      <div className="font-semibold text-sm text-slate-900">Moyennes & Bulletins</div>
                      <div className="text-xs text-slate-500 mt-1">Rangs, appréciations et PDF en lot</div>
                    </button>
                    {user.role === 'ADMIN_ETABLISSEMENT' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setActiveNav('eleves')}
                          className="p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/30 text-left transition-colors"
                        >
                          <div className="font-semibold text-sm text-slate-900">Élèves & Enseignants</div>
                          <div className="text-xs text-slate-500 mt-1">Import Excel et affectations</div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveNav('academique')}
                          className="p-4 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-teal-50/30 text-left transition-colors"
                        >
                          <div className="font-semibold text-sm text-slate-900">Verrouillage & Programmes</div>
                          <div className="text-xs text-slate-500 mt-1">Coefficients et périodes</div>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeNav === 'notes' && <GradeEntryView />}

          {activeNav === 'absences' && <CourseAttendanceView />}

          {activeNav === 'bulletins' && (
            <ResultsBulletinsView
              user={user}
              classesProfPrincipal={classesProfPrincipal}
              defaultStyle={etablissement?.style_bulletin}
            />
          )}

          {activeNav === 'eleves' && user.role === 'ADMIN_ETABLISSEMENT' && <StudentsTeachersView />}

          {activeNav === 'academique' && user.role === 'ADMIN_ETABLISSEMENT' && (
            <AcademicConfigView onStructureChanged={loadSession} />
          )}

          {activeNav === 'parametres' && user.role === 'ADMIN_ETABLISSEMENT' && (
            <SchoolSettingsAndAuditView
              onEtabUpdated={(updated) => setEtablissement(updated)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
