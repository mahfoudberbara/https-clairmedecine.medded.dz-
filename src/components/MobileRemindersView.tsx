import React, { useMemo, useState } from 'react';
import {
  Send,
  Bell,
  MessageSquare,
  Calendar,
  Video,
  Check,
  FileText,
  Smartphone,
} from 'lucide-react';
import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  Appointment,
  AppointmentMode,
  Patient,
  Practitioner,
  Prescription,
  Reminder,
  ReminderChannel,
  ReminderOffset,
} from '../types';
import {
  APPOINTMENT_STATUS_LABELS,
  formatFrenchDate,
  formatNowTimestampLabel,
  getDateOffsetISO,
  logAuditEvent,
  maskPhone,
  REMINDER_STATUS_LABELS,
  safeId,
  truncate,
} from '../lib/clinicUtils';

interface MobileRemindersViewProps {
  ownerId: string;
  actorName: string;
  patients: Patient[];
  practitioners: Practitioner[];
  appointments: Appointment[];
  prescriptions: Prescription[];
  reminders: Reminder[];
  onStartTeleconsult: (appointmentId: string) => void;
  onNotify: (msg: string) => void;
}

const REMINDER_TEMPLATES = [
  {
    id: 'tpl-j1',
    label: 'Rappel J-1 standard',
    channel: 'sms' as ReminderChannel,
    offset: 'J-1' as ReminderOffset,
    text: 'Rappel ClairMedecine.Medded.dz : votre rendez-vous médical est confirmé demain. Merci d’arriver 5 minutes en avance ou d’ouvrir votre lien sécurisé.',
  },
  {
    id: 'tpl-tc',
    label: 'Lien téléconsultation H-2',
    channel: 'push' as ReminderChannel,
    offset: 'H-2' as ReminderOffset,
    text: 'Votre salle vidéo de téléconsultation s’ouvrira dans 2 heures depuis votre application mobile ClairMedecine.Medded.dz.',
  },
  {
    id: 'tpl-bilan',
    label: 'Consigne Carte Chifa & bilan',
    channel: 'sms' as ReminderChannel,
    offset: 'J-2' as ReminderOffset,
    text: 'Cabinet ClairMedecine.Medded.dz : pensez à apporter votre Carte Chifa (CNAS/CASNOS) et vos derniers résultats biologiques.',
  },
];

export function MobileRemindersView({
  ownerId,
  actorName,
  patients,
  practitioners,
  appointments,
  prescriptions,
  reminders,
  onStartTeleconsult,
  onNotify,
}: MobileRemindersViewProps) {
  const [selectedPatientId, setSelectedPatientId] = useState(patients[0]?.id || '');
  const [mobileTab, setMobileTab] = useState<'rdv' | 'reserver' | 'rappels' | 'ordonnances'>('rdv');
  const [sending, setSending] = useState(false);

  const [remForm, setRemForm] = useState({
    patientId: patients[0]?.id || '',
    channel: 'sms' as ReminderChannel,
    scheduleOffset: 'J-1' as ReminderOffset,
    message: REMINDER_TEMPLATES[0].text,
  });

  const [mobileBooking, setMobileBooking] = useState({
    practitionerId: practitioners[0]?.id || '',
    date: getDateOffsetISO(1),
    startTime: '14:30',
    mode: 'teleconsultation' as AppointmentMode,
    reason: 'Renouvellement ordonnance',
  });

  const activePatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) || patients[0] || null,
    [patients, selectedPatientId]
  );

  const patientAppts = useMemo(() => {
    if (!activePatient) return [];
    return appointments
      .filter((a) => a.patientId === activePatient.id && a.status !== 'annule')
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }, [appointments, activePatient]);

  const patientReminders = useMemo(() => {
    if (!activePatient) return [];
    return reminders.filter((r) => r.patientId === activePatient.id);
  }, [reminders, activePatient]);

  const patientRx = useMemo(() => {
    if (!activePatient) return [];
    return prescriptions.filter((rx) => rx.patientId === activePatient.id && rx.status !== 'brouillon');
  }, [prescriptions, activePatient]);

  const handleSendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    const patient = patients.find((p) => p.id === remForm.patientId) || activePatient;
    if (!patient) return;
    if (remForm.channel === 'sms' && !patient.consentSms) {
      onNotify('Ce patient n’a pas activé son consentement Loi 18-07 / RGPD pour les SMS (+213).');
      return;
    }
    if (remForm.channel === 'push' && !patient.consentPush) {
      onNotify('Ce patient n’a pas activé son consentement Loi 18-07 / RGPD pour les notifications Push.');
      return;
    }
    setSending(true);
    try {
      const id = safeId('rem');
      await setDoc(doc(collection(db, 'reminders'), id), {
        ownerId,
        patientId: patient.id,
        patientName: truncate(`${patient.firstName} ${patient.lastName}`, 160),
        channel: remForm.channel,
        scheduleOffset: remForm.scheduleOffset,
        recipientMasked: remForm.channel === 'sms' ? maskPhone(patient.phone) : 'App Mobile Patient',
        message: truncate(remForm.message.trim(), 600),
        status: remForm.scheduleOffset === 'Immediat' ? 'envoye_simule' : 'planifie',
        ...(remForm.scheduleOffset === 'Immediat' ? { sentAtLabel: formatNowTimestampLabel() } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAuditEvent({
        ownerId,
        actorName,
        action: 'envoi_rappel',
        resourceType: remForm.channel === 'sms' ? 'Rappel SMS' : 'Notification Push',
        resourceId: id,
        resourceLabel: `${patient.firstName} ${patient.lastName}`,
        details: `Envoi ${remForm.scheduleOffset} (simulation interne conforme consentement Loi 18-07 / RGPD).`,
      });
      onNotify(`Rappel ${remForm.channel.toUpperCase()} enregistré et visible dans l’application mobile.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'reminders');
    } finally {
      setSending(false);
    }
  };

  const handleDispatchNow = async (rem: Reminder) => {
    try {
      await updateDoc(doc(db, 'reminders', rem.id), {
        status: 'envoye_simule',
        sentAtLabel: formatNowTimestampLabel(),
        updatedAt: serverTimestamp(),
      });
      onNotify('Rappel expédié (simulation interne).');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reminders/${rem.id}`);
    }
  };

  const handleMarkReadFromMobile = async (rem: Reminder) => {
    try {
      await updateDoc(doc(db, 'reminders', rem.id), {
        status: 'lu',
        updatedAt: serverTimestamp(),
      });
      onNotify('Notification marquée comme lue depuis l’application patient.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reminders/${rem.id}`);
    }
  };

  const handleMobileBook = async (e: React.FormEvent) => {
    e.preventDefault();
    const practitioner = practitioners.find((p) => p.id === mobileBooking.practitionerId) || practitioners[0];
    if (!activePatient || !practitioner) return;
    setSending(true);
    try {
      const id = safeId('rdv-mob');
      await setDoc(doc(collection(db, 'appointments'), id), {
        ownerId,
        patientId: activePatient.id,
        patientName: truncate(`${activePatient.firstName} ${activePatient.lastName}`, 160),
        practitionerId: practitioner.id,
        practitionerName: truncate(practitioner.name, 120),
        date: mobileBooking.date,
        startTime: mobileBooking.startTime,
        durationMinutes: 20,
        reason: truncate(mobileBooking.reason.trim() || 'Demande mobile', 200),
        mode: mobileBooking.mode,
        status: 'confirme',
        reminderSms: activePatient.consentSms,
        reminderPush: activePatient.consentPush,
        mobileBooked: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (activePatient.consentPush) {
        const remId = safeId('rem');
        await setDoc(doc(collection(db, 'reminders'), remId), {
          ownerId,
          patientId: activePatient.id,
          patientName: `${activePatient.firstName} ${activePatient.lastName}`,
          appointmentId: id,
          channel: 'push',
          scheduleOffset: 'Immediat',
          recipientMasked: 'App Mobile Patient',
          message: `Votre rendez-vous avec ${practitioner.name} le ${formatFrenchDate(mobileBooking.date)} à ${mobileBooking.startTime} est confirmé.`,
          status: 'envoye_simule',
          sentAtLabel: formatNowTimestampLabel(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await logAuditEvent({
        ownerId,
        actorName: `Mobile · ${activePatient.firstName} ${activePatient.lastName}`,
        action: 'creation_rdv',
        resourceType: 'RDV Mobile',
        resourceId: id,
        resourceLabel: `${activePatient.firstName} ${activePatient.lastName}`,
        details: `Réservé via compagnon mobile le ${mobileBooking.date} à ${mobileBooking.startTime}`,
      });
      setMobileTab('rdv');
      onNotify('Rendez-vous réservé depuis l’app mobile et synchronisé avec l’agenda du cabinet !');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'appointments');
    } finally {
      setSending(false);
    }
  };

  const handleMobileStatus = async (appt: Appointment, nextStatus: 'confirme' | 'annule') => {
    try {
      await updateDoc(doc(db, 'appointments', appt.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onNotify(
        nextStatus === 'confirme'
          ? 'Rendez-vous confirmé depuis l’application mobile.'
          : 'Rendez-vous annulé et libéré sur l’agenda partagé.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `appointments/${appt.id}`);
    }
  };

  const handleMobileToggleConsent = async (field: 'consentSms' | 'consentPush') => {
    if (!activePatient) return;
    try {
      await updateDoc(doc(db, 'patients', activePatient.id), {
        [field]: !activePatient[field],
        updatedAt: serverTimestamp(),
      });
      onNotify('Préférence de notification patient mise à jour et synchronisée avec le registre Loi 18-07 / RGPD.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${activePatient.id}`);
    }
  };

  if (patients.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Ajoutez d’abord des patients pour tester la synchronisation mobile et les rappels automatisés SMS / Push.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Automated SMS & Push Center */}
      <div className="xl:col-span-7 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Centre de rappels automatisés (SMS et Push)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Respecte automatiquement les consentements Loi 18-07 (ANPDP) & RGPD de chaque patient. L’envoi opérateur SMS (+213 / Mobilis, Djezzy, Ooredoo) / Push est simulé et journalisé en base.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {REMINDER_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() =>
                  setRemForm((prev) => ({
                    ...prev,
                    channel: tpl.channel,
                    scheduleOffset: tpl.offset,
                    message: tpl.text,
                  }))
                }
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                {tpl.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSendReminder} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Patient</label>
                <select
                  value={remForm.patientId}
                  onChange={(e) => {
                    setRemForm({ ...remForm, patientId: e.target.value });
                    setSelectedPatientId(e.target.value);
                  }}
                  className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.firstName} {p.lastName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Canal</label>
                <select
                  value={remForm.channel}
                  onChange={(e) => setRemForm({ ...remForm, channel: e.target.value as ReminderChannel })}
                  className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="sms">SMS mobile</option>
                  <option value="push">Notification Push app</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Déclenchement</label>
                <select
                  value={remForm.scheduleOffset}
                  onChange={(e) => setRemForm({ ...remForm, scheduleOffset: e.target.value as ReminderOffset })}
                  className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Immediat">Envoi immédiat</option>
                  <option value="J-2">Automatique J-2</option>
                  <option value="J-1">Automatique J-1</option>
                  <option value="H-2">Automatique H-2</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Message patient</label>
              <textarea
                required
                rows={3}
                maxLength={600}
                value={remForm.message}
                onChange={(e) => setRemForm({ ...remForm, message: e.target.value })}
                className="w-full p-3 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={sending}
                className="btn-vivid inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {remForm.scheduleOffset === 'Immediat' ? 'Envoyer (simulé)' : 'Programmer le rappel'}
              </button>
            </div>
          </form>
        </div>

        {/* History table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Historique des rappels ({reminders.length})
            </h3>
          </div>
          {reminders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">Aucun rappel enregistré.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {reminders.map((rem) => (
                <div key={rem.id} className="px-6 py-3.5 flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-semibold text-slate-900">{rem.patientName}</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        {rem.channel === 'sms' ? <MessageSquare className="w-3 h-3" /> : <Bell className="w-3 h-3" />}
                        {rem.channel === 'sms' ? 'SMS' : 'Push'} ({rem.scheduleOffset})
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className={rem.status === 'lu' ? 'text-emerald-700 font-medium' : rem.status === 'envoye_simule' ? 'text-teal-700 font-medium' : 'text-amber-700 font-medium'}>
                        {REMINDER_STATUS_LABELS[rem.status]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{rem.message}</p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1">
                      Destinataire : {rem.recipientMasked}
                      {rem.sentAtLabel ? ` · ${rem.sentAtLabel}` : ''}
                    </p>
                  </div>
                  {rem.status === 'planifie' && (
                    <button
                      type="button"
                      onClick={() => handleDispatchNow(rem)}
                      className="px-3 py-1.5 text-xs font-medium text-teal-700 border border-teal-200 bg-teal-50 hover:bg-teal-100 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Expédier
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Connected Patient Mobile Companion */}
      <div className="xl:col-span-5 flex flex-col items-center">
        <div className="w-full max-w-[390px] mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <Smartphone className="w-4 h-4 text-teal-700" />
            <span>Vue compagnon mobile patient</span>
          </div>
          <select
            value={activePatient?.id || ''}
            onChange={(e) => setSelectedPatientId(e.target.value)}
            aria-label="Simuler le patient sur l'application mobile"
            className="h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName}
              </option>
            ))}
          </select>
        </div>

        {/* Crisp Smartphone Companion Shell */}
        <div className="w-full max-w-[390px] bg-white border border-slate-300 rounded-[28px] overflow-hidden shadow-lg shadow-slate-900/5 flex flex-col min-h-[600px]">
          {/* Mobile top header */}
          <div className="px-5 pt-5 pb-4 bg-gradient-to-br from-emerald-600 via-teal-600 to-blue-600 text-white">
            <p className="text-[11px] text-emerald-100">Espace Patient · ClairMedecine.Medded.dz</p>
            <h3 className="font-display text-lg font-bold mt-0.5">
              Bonjour {activePatient?.firstName}
            </h3>
            <p className="text-xs text-white/85 mt-0.5">
              {patientAppts.length} rendez-vous à venir · {patientReminders.filter((r) => r.status !== 'lu').length} rappel(s) non lu(s)
            </p>
          </div>

          {/* Mobile content area */}
          <div className="p-4 flex-1 bg-[#F5F7F8] space-y-3 overflow-y-auto">
            {mobileTab === 'rdv' && (
              <>
                {patientAppts.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
                    Aucun rendez-vous prévu. Réservez un créneau depuis l’onglet Réserver.
                  </div>
                ) : (
                  patientAppts.map((a) => (
                    <div key={a.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold text-teal-700 tabular-nums">
                          {formatFrenchDate(a.date)} · {a.startTime}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {APPOINTMENT_STATUS_LABELS[a.status]}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{a.practitionerName}</p>
                      <p className="text-xs text-slate-600">
                        {a.reason} · {a.mode === 'teleconsultation' ? 'Téléconsultation' : 'Cabinet'}
                      </p>
                      {a.mode === 'teleconsultation' && (
                        <button
                          type="button"
                          onClick={() => onStartTeleconsult(a.id)}
                          className="btn-cobalt w-full h-11 mt-1 rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Video className="w-4 h-4" />
                          Rejoindre la téléconsultation
                        </button>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        {a.status === 'planifie' && (
                          <button
                            type="button"
                            onClick={() => handleMobileStatus(a, 'confirme')}
                            className="flex-1 h-9 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-[11px] font-medium cursor-pointer"
                          >
                            Confirmer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleMobileStatus(a, 'annule')}
                          className="flex-1 h-9 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-700 hover:border-rose-200 text-[11px] font-medium cursor-pointer"
                        >
                          Annuler le RDV
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </>
            )}

            {mobileTab === 'reserver' && (
              <form onSubmit={handleMobileBook} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <h4 className="font-display text-sm font-semibold text-slate-900">
                  Prendre rendez-vous
                </h4>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Praticien</label>
                  <select
                    value={mobileBooking.practitionerId}
                    onChange={(e) => setMobileBooking({ ...mobileBooking, practitionerId: e.target.value })}
                    className="w-full h-11 px-3 text-xs border border-slate-200 rounded-xl bg-white"
                  >
                    {practitioners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.specialty})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Date</label>
                    <input
                      type="date"
                      value={mobileBooking.date}
                      onChange={(e) => setMobileBooking({ ...mobileBooking, date: e.target.value })}
                      className="w-full h-11 px-2.5 text-xs border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Heure</label>
                    <select
                      value={mobileBooking.startTime}
                      onChange={(e) => setMobileBooking({ ...mobileBooking, startTime: e.target.value })}
                      className="w-full h-11 px-2.5 text-xs border border-slate-200 rounded-xl bg-white font-mono"
                    >
                      <option value="09:00">09:00</option>
                      <option value="11:30">11:30</option>
                      <option value="14:30">14:30</option>
                      <option value="16:00">16:00</option>
                      <option value="17:30">17:30</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileBooking({ ...mobileBooking, mode: 'presentiel' })}
                    className={`h-11 rounded-xl text-xs font-medium border cursor-pointer ${
                      mobileBooking.mode === 'presentiel'
                        ? 'border-teal-700 bg-teal-50 text-teal-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    Au cabinet
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileBooking({ ...mobileBooking, mode: 'teleconsultation' })}
                    className={`h-11 rounded-xl text-xs font-medium border cursor-pointer ${
                      mobileBooking.mode === 'teleconsultation'
                        ? 'border-teal-700 bg-teal-50 text-teal-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    Téléconsultation
                  </button>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Motif</label>
                  <input
                    required
                    value={mobileBooking.reason}
                    onChange={(e) => setMobileBooking({ ...mobileBooking, reason: e.target.value })}
                    className="w-full h-11 px-3 text-xs border border-slate-200 rounded-xl"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending}
                  className="btn-vivid w-full h-12 rounded-xl disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirmer sur l’agenda partagé
                </button>
              </form>
            )}

            {mobileTab === 'rappels' && (
              <>
                {activePatient && (
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5 text-xs">
                    <p className="font-semibold text-slate-900">Préférences de rappels</p>
                    <label className="flex items-center justify-between gap-2 cursor-pointer min-h-[36px]">
                      <span className="text-slate-600">Rappels par SMS</span>
                      <input
                        type="checkbox"
                        checked={activePatient.consentSms}
                        onChange={() => handleMobileToggleConsent('consentSms')}
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 cursor-pointer min-h-[36px]">
                      <span className="text-slate-600">Notifications Push mobile</span>
                      <input
                        type="checkbox"
                        checked={activePatient.consentPush}
                        onChange={() => handleMobileToggleConsent('consentPush')}
                      />
                    </label>
                  </div>
                )}
                {patientReminders.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
                    Aucune notification reçue pour ce patient.
                  </div>
                ) : (
                  patientReminders.map((r) => (
                    <div key={r.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-900">
                          {r.channel === 'sms' ? 'SMS Cabinet' : 'Notification Push'}
                        </span>
                        <span className="text-slate-500">{REMINDER_STATUS_LABELS[r.status]}</span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{r.message}</p>
                      {r.status !== 'lu' && (
                        <button
                          type="button"
                          onClick={() => handleMarkReadFromMobile(r)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Marquer comme lu
                        </button>
                      )}
                    </div>
                  ))
                )}
              </>
            )}

            {mobileTab === 'ordonnances' && (
              <>
                {patientRx.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
                    Aucune ordonnance signée disponible pour ce patient.
                  </div>
                ) : (
                  patientRx.map((rx) => (
                    <div key={rx.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-mono">{rx.prescriptionNumber}</span>
                        <span>{rx.dateLabel}</span>
                      </div>
                      <p className="text-xs font-semibold text-slate-900">{rx.practitionerName}</p>
                      <ul className="text-xs text-slate-600 space-y-1 pt-1">
                        {rx.medications.map((m, idx) => (
                          <li key={idx}>
                            {m.name} {m.dosage} — {m.frequency}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                )}
              </>
            )}
          </div>

          {/* Mobile thumb-zone bottom tab bar (44px+ hitboxes) */}
          <div className="grid grid-cols-4 border-t border-slate-200 bg-white">
            {(
              [
                ['rdv', 'RDV', Calendar],
                ['reserver', 'Réserver', Smartphone],
                ['rappels', 'Rappels', Bell],
                ['ordonnances', 'Ordonn.', FileText],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = mobileTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMobileTab(id)}
                  className={`min-h-[56px] flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors cursor-pointer ${
                    active ? 'text-teal-700' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
