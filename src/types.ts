export type UserRole = 'SUPER_ADMIN' | 'ADMIN_ETABLISSEMENT' | 'ENSEIGNANT';

export interface User {
  id: number;
  etablissement_id: number | null;
  nom: string;
  email: string | null;
  telephone: string | null;
  role: UserRole;
  actif: number;
}

export interface MentionSeuil {
  min: number;
  label: string;
}

export type BulletinStyle = 'CLASSIQUE' | 'MODERNE' | 'COMPACT' | 'PRESTIGE';

export interface BulletinOptions {
  afficher_min_max: boolean;
  afficher_enseignant: boolean;
  afficher_moyenne_annuelle: boolean;
  afficher_cachet: boolean;
  afficher_rang_matiere: boolean;
  afficher_devoirs_compo?: boolean;
  afficher_moy_coeff?: boolean;
  afficher_absences?: boolean;
  afficher_filigrane_logo?: boolean;
}

export interface Etablissement {
  id: number;
  nom: string;
  code: string;
  statut: 'ACTIF' | 'SUSPENDU';
  logo: string;
  logo_secondaire?: string;
  cachet: string;
  signature_chef: string;
  nom_chef: string;
  titre_chef: string;
  devise?: string;
  tutelle?: string;
  adresse: string;
  telephone: string;
  email: string;
  poids_devoirs: number;
  poids_composition: number;
  regle_absence: 'ABSENT_ZERO' | 'ABSENT_EXCLU';
  calcul_moyenne_annuelle: number;
  seuils_mentions_json: string;
  modele_bulletin_defaut: 'COLLEGE' | 'LYCEE';
  style_bulletin?: BulletinStyle;
  couleur_bulletin: string;
  options_bulletin_json: string;
  created_at: string;
}

export interface SuperEtablissement extends Etablissement {
  nb_eleves: number;
  nb_enseignants: number;
  nb_classes: number;
  annee_active: string | null;
}

export interface AnneeScolaire {
  id: number;
  etablissement_id: number;
  libelle: string;
  date_debut: string;
  date_fin: string;
  active: number;
}

export interface Periode {
  id: number;
  etablissement_id: number;
  annee_id: number;
  nom: string;
  type_decoupage: 'SEMESTRE' | 'TRIMESTRE';
  ordre: number;
  date_debut: string;
  date_fin: string;
  validee: number;
  verrouillee: number;
}

export interface Niveau {
  id: number;
  nom: string;
  cycle: 'COLLEGE' | 'LYCEE';
  ordre: number;
}

export interface Serie {
  id: number;
  nom: string;
  code: string;
}

export interface Classe {
  id: number;
  annee_id: number;
  niveau_id: number;
  serie_id: number | null;
  nom: string;
  prof_principal_id: number | null;
  niveau_nom?: string;
  cycle?: 'COLLEGE' | 'LYCEE';
  serie_nom?: string | null;
  serie_code?: string | null;
  prof_principal_nom?: string | null;
  effectif?: number;
}

export interface Matiere {
  id: number;
  nom: string;
  code: string;
  categorie: string;
}

export interface ProgrammeMatiere {
  id: number;
  niveau_id: number;
  serie_id: number | null;
  matiere_id: number;
  coefficient: number;
  note_max: number;
  matiere_nom: string;
  matiere_code: string;
  niveau_nom: string;
  serie_code: string | null;
}

export interface CurriculumTemplateSummary {
  key: string;
  label: string;
  cycle: 'COLLEGE' | 'LYCEE';
  description: string;
  count: number;
}

export interface Eleve {
  id: number;
  matricule: string;
  nom: string;
  prenom: string;
  date_naissance: string;
  sexe: 'M' | 'F';
  archive: number;
  inscription_id?: number | null;
  classe_id?: number | null;
  statut_inscription?: string | null;
  classe_nom?: string | null;
}

export interface Enseignant {
  id: number;
  nom: string;
  email: string | null;
  telephone: string | null;
  actif: number;
  created_at: string;
}

export interface Affectation {
  id: number;
  enseignant_id: number;
  classe_id: number;
  matiere_id: number;
  classe_nom: string;
  matiere_nom: string;
  matiere_code: string;
}

export interface MesAffectationItem {
  classe_id: number;
  classe_nom: string;
  cycle: 'COLLEGE' | 'LYCEE';
  matiere_id: number;
  matiere_nom: string;
  matiere_code: string;
  coefficient: number;
  note_max: number;
  enseignant_nom?: string;
}

export interface Evaluation {
  id: number;
  classe_id: number;
  matiere_id: number;
  periode_id: number;
  type: 'DEVOIR' | 'COMPOSITION';
  titre: string;
  date: string;
  note_max: number;
  nb_saisies?: number;
}

export type StatutNote = 'SAISIE' | 'ABSENT' | 'NON_NOTE' | 'DISPENSE';

export interface NoteEleveRow {
  inscription_id: number;
  statut_inscription: string;
  matricule: string;
  nom: string;
  prenom: string;
  sexe: 'M' | 'F';
  note_id: number | null;
  valeur: number | null;
  statut_note: StatutNote;
  updated_at: string | null;
}

export interface ResultatClasseResponse {
  classe: Classe & { annee_libelle: string };
  periode: Periode;
  programme: Array<{
    matiere_id: number;
    coefficient: number;
    matiere_nom: string;
    matiere_code: string;
  }>;
  eleves: Array<{
    inscription_id: number;
    statut_inscription: string;
    eleve_id: number;
    matricule: string;
    nom: string;
    prenom: string;
    sexe: 'M' | 'F';
    moyenne_generale: number | null;
    total_points: number | null;
    total_coefficients: number | null;
    rang: number | null;
    effectif: number | null;
    mention: string | null;
    appreciation_conseil: string | null;
    decision_conseil: string | null;
    heures_justifiees: number;
    heures_non_justifiees: number;
    retards: number;
  }>;
  resultatsMatiere: Array<{
    id: number;
    inscription_id: number;
    matiere_id: number;
    periode_id: number;
    moyenne_devoirs: number | null;
    note_composition: number | null;
    moyenne: number | null;
    coefficient: number;
    rang: number | null;
    appreciation: string;
    enseignant_nom: string;
  }>;
  editableMatieres: number[];
  canEditConseil: boolean;
}

export interface JournalAuditRow {
  id: number;
  utilisateur_nom: string;
  action: string;
  table_cible: string;
  cible_id: string;
  details: string;
  valeur_avant: string;
  valeur_apres: string;
  motif: string;
  created_at: string;
}

export type StatutPresence = 'PRESENT' | 'ABSENT_NJ' | 'ABSENT_J' | 'RETARD';

export interface SeanceCours {
  id: number;
  etablissement_id: number;
  classe_id: number;
  matiere_id: number;
  periode_id: number;
  enseignant_id: number | null;
  date_cours: string;
  heure_debut: string;
  duree_heures: number;
  theme: string;
  enseignant_nom?: string;
  nb_absents: number;
  nb_retards: number;
  classe_nom?: string;
  matiere_nom?: string;
  periode_nom?: string;
  verrouillee?: number;
}

export interface AppelEleveRow {
  inscription_id: number;
  matricule: string;
  nom: string;
  prenom: string;
  sexe: 'M' | 'F';
  statut: StatutPresence;
  duree_heures: number;
  commentaire: string;
}

export interface RecapCoursRow {
  inscription_id: number;
  matricule: string;
  nom: string;
  prenom: string;
  heures_nj_cours: number;
  heures_j_cours: number;
  retards_cours: number;
}
