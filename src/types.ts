export type AppSection =
  | 'dashboard'
  | 'agenda'
  | 'patients'
  | 'mobile'
  | 'teleconsult'
  | 'prescriptions'
  | 'billing'
  | 'rgpd'
  | 'installer'
  | 'subscription';

export interface UserProfile {
  id: string;
  ownerId: string;
  displayName: string;
  email?: string;
  clinicName: string;
  role: 'practitioner' | 'admin';
  rpps?: string;
}

export interface Practitioner {
  id: string;
  ownerId: string;
  name: string;
  specialty: string;
  rpps: string;
  room?: string;
  avatarUrl?: string;
  color?: string;
}

export type BloodType = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | 'Inconnu';

export interface Patient {
  id: string;
  ownerId: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: 'F' | 'M' | 'Autre';
  phone: string;
  email?: string;
  nirMasked?: string;
  nirLast4?: string;
  mutuelle?: string;
  bloodType: BloodType;
  allergies?: string[];
  medicalHistory?: string;
  currentTreatments?: string;
  weightKg?: number;
  heightCm?: number;
  bloodPressure?: string;
  heartRate?: number;
  consentDmp: boolean;
  consentSms: boolean;
  consentPush: boolean;
  consentTeleconsult: boolean;
}

export type DmpCategory = 'consultation' | 'bilan' | 'vaccination' | 'courrier' | 'teleconsultation';

export interface DmpEntry {
  id: string;
  ownerId: string;
  patientId: string;
  category: DmpCategory;
  title: string;
  practitionerName: string;
  dateLabel: string;
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
}

export type AppointmentMode = 'presentiel' | 'teleconsultation';
export type AppointmentStatus = 'planifie' | 'confirme' | 'en_attente' | 'termine' | 'annule';

export interface Appointment {
  id: string;
  ownerId: string;
  patientId: string;
  patientName: string;
  practitionerId: string;
  practitionerName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationMinutes: number;
  reason: string;
  mode: AppointmentMode;
  status: AppointmentStatus;
  reminderSms: boolean;
  reminderPush: boolean;
  mobileBooked: boolean;
}

export interface MedicationLine {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  renewable: boolean;
}

export type PrescriptionStatus = 'brouillon' | 'signee' | 'delivree';

export interface Prescription {
  id: string;
  ownerId: string;
  patientId: string;
  patientName: string;
  practitionerName: string;
  rpps: string;
  dateLabel: string;
  prescriptionNumber: string;
  medications: MedicationLine[];
  instructions?: string;
  allergyChecked: boolean;
  allergyAlertNote?: string;
  signatureData?: string;
  verificationHash?: string;
  status: PrescriptionStatus;
}

export type PaymentMethod =
  | 'Carte Chifa / CIB'
  | 'Edahabia / BaridiMob'
  | 'Espèces'
  | 'Chèque'
  | 'Virement CCP'
  | 'Carte Vitale / CB'
  | 'Virement'
  | 'Tiers payant';

export type InvoiceStatus = 'brouillon' | 'emise' | 'signee_payee' | 'en_retard';

export interface Invoice {
  id: string;
  ownerId: string;
  invoiceNumber: string;
  patientId: string;
  patientName: string;
  practitionerName: string;
  appointmentId?: string;
  dateLabel: string;
  actCode: string;
  actLabel: string;
  amountTotal: number;
  amoPart: number;
  amcPart: number;
  tiersPayant: boolean;
  paymentMethod: PaymentMethod;
  status: InvoiceStatus;
  signatureData?: string;
  signatureHash?: string;
  signedAtLabel?: string;
}

export type ReminderChannel = 'sms' | 'push';
export type ReminderOffset = 'J-2' | 'J-1' | 'H-2' | 'Immediat';
export type ReminderStatus = 'planifie' | 'envoye_simule' | 'lu' | 'echoue';

export interface Reminder {
  id: string;
  ownerId: string;
  patientId: string;
  patientName: string;
  appointmentId?: string;
  channel: ReminderChannel;
  scheduleOffset: ReminderOffset;
  recipientMasked: string;
  message: string;
  status: ReminderStatus;
  sentAtLabel?: string;
}

export interface TeleconsultMessage {
  id: string;
  ownerId: string;
  appointmentId: string;
  senderRole: 'practitioner' | 'patient';
  senderName: string;
  text: string;
  timestampLabel: string;
}

export type AuditAction =
  | 'consultation_dmp'
  | 'creation_patient'
  | 'modification_patient'
  | 'export_dmp'
  | 'consultation_nir'
  | 'emission_ordonnance'
  | 'signature_facture'
  | 'creation_rdv'
  | 'envoi_rappel'
  | 'session_teleconsult'
  | 'activation_licence'
  | 'tentative_copie_bloquee';

export interface AuditLog {
  id: string;
  ownerId: string;
  actorName: string;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  resourceLabel: string;
  details?: string;
  timestampLabel: string;
}

export type LicenseStatus = 'disponible' | 'active' | 'revoquee';

export interface CabinetLicense {
  id: string;
  licenseKey: string;
  ownerId: string;
  clinicName: string;
  wilaya: string;
  maxSeats: 1;
  status: LicenseStatus;
  boundOwnerId?: string;
  boundEmail?: string;
  boundDeviceHash?: string;
  deviceLabel?: string;
  cnomNumber?: string;
  activatedAtLabel?: string;
  issuedByEmail?: string;
  notes?: string;
  activationCount?: number;
}
