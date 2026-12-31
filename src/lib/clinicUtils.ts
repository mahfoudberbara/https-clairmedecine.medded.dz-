import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AppointmentStatus,
  AuditAction,
  DmpCategory,
  InvoiceStatus,
  PrescriptionStatus,
  ReminderStatus,
} from '../types';

export const PRACTITIONER_ASSETS = {
  claire: '/src/assets/images/practitioner_claire_moreau_1798125901903.jpg',
  karim: '/src/assets/images/practitioner_karim_benali_1798125903538.jpg',
  sophie: '/src/assets/images/practitioner_sophie_laurent_1798125905124.jpg',
  clinicRoom: '/src/assets/images/clinic_consultation_room_1798125904204.jpg',
  teleconsultPreview: '/src/assets/images/teleconsult_patient_preview_1798125906197.jpg',
};

// Nomenclature des actes médicaux algériens (tarifs indicatifs en Dinars Algériens - DA)
export const ACT_CATALOG = [
  { code: 'CG', label: 'Consultation médecine générale', price: 1500 },
  { code: 'CS', label: 'Consultation médecin spécialiste', price: 2500 },
  { code: 'TC', label: 'Téléconsultation médicale (vidéo)', price: 2000 },
  { code: 'CP', label: 'Consultation pédiatrique', price: 2000 },
  { code: 'ECG', label: 'Électrocardiogramme standard (ECG)', price: 1200 },
  { code: 'CM', label: 'Certificat médical / Visite d’aptitude', price: 1000 },
  { code: 'ECH', label: 'Échographie de contrôle', price: 3500 },
];

export const ALGERIAN_CAISSES = [
  'CNAS Alger-Centre',
  'CNAS Hydra',
  'CNAS Oran',
  'CNAS Constantine',
  'CASNOS Alger',
  'CASNOS Béjaïa',
  'Mutuelle CNAS / Militaire',
  'Hors convention (Privé)',
];

export function formatCurrency(amount: number): string {
  const formatted = new Intl.NumberFormat('fr-DZ', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${formatted} DA`;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateOffsetISO(days: number): string {
  const now = new Date();
  now.setDate(now.getDate() + days);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatFrenchDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return date.toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function formatFullDateLabel(): string {
  return new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatNowTimestampLabel(): string {
  return new Date().toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeNow(): string {
  return new Date().toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function computeAge(birthDate: string): number {
  const parts = birthDate.split('-');
  if (parts.length !== 3) return 0;
  const dob = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const diff = Date.now() - dob.getTime();
  const ageDate = new Date(diff);
  return Math.max(0, Math.abs(ageDate.getUTCFullYear() - 1970));
}

export function computeBmi(weightKg?: number, heightCm?: number): string | null {
  if (!weightKg || !heightCm || heightCm <= 0) return null;
  const hMeters = heightCm / 100;
  return (weightKg / (hMeters * hMeters)).toFixed(1);
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return phone;
  return `+213 •• •• ${digits.slice(-4, -2)} ${digits.slice(-2)}`;
}

export function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function truncate(str: string, max: number): string {
  return str.length > max ? str.slice(0, max) : str;
}

export async function sha256Hex(payload: string): Promise<string> {
  try {
    const encoder = new TextEncoder();
    const data = encoder.encode(payload);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24).toUpperCase();
  } catch {
    let hash = 0;
    for (let i = 0; i < payload.length; i += 1) {
      hash = (hash * 31 + payload.charCodeAt(i)) >>> 0;
    }
    return `DZ-${hash.toString(16).toUpperCase().padStart(8, '0')}`;
  }
}

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  planifie: 'Planifié',
  confirme: 'Confirmé',
  en_attente: "Salle d'attente",
  termine: 'Terminé',
  annule: 'Annulé',
};

export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, string> = {
  planifie: 'text-indigo-700',
  confirme: 'text-emerald-700',
  en_attente: 'text-amber-700',
  termine: 'text-sky-700',
  annule: 'text-rose-700',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  brouillon: 'Brouillon',
  emise: 'Émise',
  signee_payee: 'Signée et payée',
  en_retard: 'En retard',
};

export const INVOICE_STATUS_TONE: Record<InvoiceStatus, string> = {
  brouillon: 'text-slate-600',
  emise: 'text-amber-700',
  signee_payee: 'text-emerald-700',
  en_retard: 'text-rose-700',
};

export const PRESCRIPTION_STATUS_LABELS: Record<PrescriptionStatus, string> = {
  brouillon: 'Brouillon',
  signee: 'Signée',
  delivree: 'Délivrée',
};

export const PRESCRIPTION_STATUS_TONE: Record<PrescriptionStatus, string> = {
  brouillon: 'text-slate-600',
  signee: 'text-emerald-700',
  delivree: 'text-blue-700',
};

export const REMINDER_STATUS_LABELS: Record<ReminderStatus, string> = {
  planifie: 'Planifié',
  envoye_simule: 'Envoyé (simulé)',
  lu: 'Lu par le patient',
  echoue: 'Échec',
};

export const DMP_CATEGORY_LABELS: Record<DmpCategory, string> = {
  consultation: 'Consultation',
  bilan: 'Bilan biologique',
  vaccination: 'Vaccination',
  courrier: 'Courrier médical',
  teleconsultation: 'Téléconsultation',
};

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  consultation_dmp: 'Consultation DMP',
  creation_patient: 'Création dossier patient',
  modification_patient: 'Mise à jour dossier patient',
  export_dmp: 'Export portabilité (Loi 18-07)',
  consultation_nir: 'Affichage N° Carte Chifa',
  emission_ordonnance: 'Émission ordonnance signée',
  signature_facture: 'Signature électronique facture (DA)',
  creation_rdv: 'Planification rendez-vous',
  envoi_rappel: 'Envoi rappel SMS / Push',
  session_teleconsult: 'Ouverture téléconsultation',
  activation_licence: 'Activation licence mono-cabinet',
  tentative_copie_bloquee: 'Tentative de copie / poste non autorisé bloquée',
};

export function checkAllergyMatches(allergies: string[] | undefined, medNames: string[]): string[] {
  if (!allergies || allergies.length === 0) return [];
  const matches: string[] = [];
  const normalizedAllergies = allergies.map((a) => a.toLowerCase().trim()).filter(Boolean);
  for (const med of medNames) {
    const m = med.toLowerCase();
    for (const allergy of normalizedAllergies) {
      if (
        (allergy.includes('pénicill') && (m.includes('amoxicill') || m.includes('augmentin') || m.includes('pénicill'))) ||
        (allergy.includes('penicill') && (m.includes('amoxicill') || m.includes('augmentin') || m.includes('penicill'))) ||
        (allergy.includes('ains') && (m.includes('ibuprof') || m.includes('kétoprof') || m.includes('ketoprof') || m.includes('aspirin') || m.includes('diclofén'))) ||
        (allergy.includes('aspirin') && m.includes('aspirin')) ||
        (allergy.length >= 4 && m.includes(allergy))
      ) {
        matches.push(`${med} (allergie signalée : ${allergy})`);
      }
    }
  }
  return Array.from(new Set(matches));
}

export async function logAuditEvent(params: {
  ownerId: string;
  actorName: string;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  resourceLabel: string;
  details?: string;
}): Promise<void> {
  const id = safeId('log');
  try {
    await setDoc(doc(collection(db, 'auditLogs'), id), {
      ownerId: params.ownerId,
      actorName: truncate(params.actorName, 120),
      action: params.action,
      resourceType: truncate(params.resourceType, 60),
      resourceId: truncate(params.resourceId, 128),
      resourceLabel: truncate(params.resourceLabel, 180),
      ...(params.details ? { details: truncate(params.details, 400) } : {}),
      timestampLabel: formatNowTimestampLabel(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'auditLogs');
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(blob, filename);
}

export function downloadCsvFile(filename: string, rows: (string | number | boolean)[][]): void {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => {
          const str = String(cell ?? '').replace(/"/g, '""');
          return `"${str}"`;
        })
        .join(';')
    )
    .join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
}
