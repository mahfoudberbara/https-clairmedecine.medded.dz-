import React, { useMemo, useState } from 'react';
import {
  Plus,
  Video,
  Bell,
  ChevronLeft,
  ChevronRight,
  X,
  FileText,
  Smartphone,
  Pencil,
  UserPlus,
  Receipt,
} from 'lucide-react';
import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  Appointment,
  AppointmentMode,
  AppointmentStatus,
  Patient,
  Practitioner,
} from '../types';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUS_TONE,
  formatFrenchDate,
  formatNowTimestampLabel,
  getDateOffsetISO,
  getTodayISO,
  logAuditEvent,
  maskPhone,
  safeId,
  truncate,
} from '../lib/clinicUtils';

interface AgendaViewProps {
  ownerId: string;
  actorName: string;
  practitioners: Practitioner[];
  patients: Patient[];
  appointments: Appointment[];
  onOpenPatient: (patientId: string) => void;
  onStartTeleconsult: (appointmentId: string) => void;
  onOpenBillingFor: (appointment: Appointment) => void;
  onNotify: (msg: string) => void;
}

const TIME_SLOTS = [
  '08:30',
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
  '17:30',
  '18:00',
];

export function AgendaView({
  ownerId,
  actorName,
  practitioners,
  patients,
  appointments,
  onOpenPatient,
  onStartTeleconsult,
  onOpenBillingFor,
  onNotify,
}: AgendaViewProps) {
  const [selectedDate, setSelectedDate] = useState(getTodayISO());
  const [viewMode, setViewMode] = useState<'jour' | 'semaine'>('jour');
  const [selectedPractitioner, setSelectedPractitioner] = useState<string>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [showAddPractitioner, setShowAddPractitioner] = useState(false);
  const [saving, setSaving] = useState(false);

  const [pracForm, setPracForm] = useState({
    name: '',
    specialty: 'Médecine générale',
    rpps: '',
    room: 'Cabinet 4',
  });

  const [editApptForm, setEditApptForm] = useState({
    practitionerId: '',
    date: getTodayISO(),
    startTime: '10:00',
    durationMinutes: 20,
    reason: '',
    mode: 'presentiel' as AppointmentMode,
  });

  const [form, setForm] = useState({
    patientId: patients[0]?.id || '',
    practitionerId: practitioners[0]?.id || '',
    date: getTodayISO(),
    startTime: '10:00',
    durationMinutes: 20,
    reason: 'Consultation de suivi',
    mode: 'presentiel' as AppointmentMode,
    reminderSms: true,
    reminderPush: true,
  });

  const shiftDate = (deltaDays: number) => {
    const base = new Date(selectedDate + 'T12:00:00');
    base.setDate(base.getDate() + deltaDays);
    const y = base.getFullYear();
    const m = String(base.getMonth() + 1).padStart(2, '0');
    const d = String(base.getDate()).padStart(2, '0');
    setSelectedDate(`${y}-${m}-${d}`);
  };

  const weekDates = useMemo(() => {
    const base = new Date(selectedDate + 'T12:00:00');
    const day = base.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(base);
    monday.setDate(base.getDate() + diffToMonday);
    return Array.from({ length: 6 }, (_, idx) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + idx);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return {
        iso,
        label: d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }),
      };
    });
  }, [selectedDate]);

  const filteredAppointments = useMemo(() => {
    return appointments
      .filter((a) =>
        selectedPractitioner === 'all' ? true : a.practitionerId === selectedPractitioner
      )
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }, [appointments, selectedPractitioner]);

  const dayAppointments = useMemo(
    () => filteredAppointments.filter((a) => a.date === selectedDate),
    [filteredAppointments, selectedDate]
  );

  const openModalWithSlot = (date?: string, time?: string, practitionerId?: string) => {
    setForm({
      patientId: patients[0]?.id || '',
      practitionerId: practitionerId || practitioners[0]?.id || '',
      date: date || selectedDate,
      startTime: time || '10:00',
      durationMinutes: 20,
      reason: 'Consultation de suivi',
      mode: 'presentiel',
      reminderSms: true,
      reminderPush: true,
    });
    setShowCreate(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const patient = patients.find((p) => p.id === form.patientId);
    const practitioner = practitioners.find((p) => p.id === form.practitionerId);
    if (!patient || !practitioner) {
      onNotify('Veuillez sélectionner un patient et un praticien valides.');
      return;
    }
    setSaving(true);
    try {
      const id = safeId('rdv');
      await setDoc(doc(collection(db, 'appointments'), id), {
        ownerId,
        patientId: patient.id,
        patientName: truncate(`${patient.firstName} ${patient.lastName}`, 160),
        practitionerId: practitioner.id,
        practitionerName: truncate(practitioner.name, 120),
        date: form.date,
        startTime: form.startTime,
        durationMinutes: Number(form.durationMinutes),
        reason: truncate(form.reason.trim() || 'Consultation', 200),
        mode: form.mode,
        status: 'confirme',
        reminderSms: form.reminderSms,
        reminderPush: form.reminderPush,
        mobileBooked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (form.reminderSms && patient.consentSms) {
        const remId = safeId('rem');
        await setDoc(doc(collection(db, 'reminders'), remId), {
          ownerId,
          patientId: patient.id,
          patientName: truncate(`${patient.firstName} ${patient.lastName}`, 160),
          appointmentId: id,
          channel: 'sms',
          scheduleOffset: 'J-1',
          recipientMasked: maskPhone(patient.phone),
          message: truncate(
            `Rappel ClairMedecine.Medded.dz : RDV ${form.mode === 'teleconsultation' ? 'en téléconsultation' : 'au cabinet'} avec ${practitioner.name} le ${formatFrenchDate(form.date)} à ${form.startTime}.`,
            600
          ),
          status: 'planifie',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await logAuditEvent({
        ownerId,
        actorName,
        action: 'creation_rdv',
        resourceType: 'Rendez-vous',
        resourceId: id,
        resourceLabel: `${patient.firstName} ${patient.lastName} · ${form.date} ${form.startTime}`,
        details: `${practitioner.name} (${form.mode})`,
      });

      setShowCreate(false);
      setSelectedDate(form.date);
      onNotify('Rendez-vous ajouté et synchronisé avec l’application mobile.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'appointments');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (appt: Appointment, nextStatus: AppointmentStatus) => {
    try {
      await updateDoc(doc(db, 'appointments', appt.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onNotify(`Statut mis à jour : ${APPOINTMENT_STATUS_LABELS[nextStatus]}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `appointments/${appt.id}`);
    }
  };

  const openReschedule = (appt: Appointment) => {
    setEditingAppt(appt);
    setEditApptForm({
      practitionerId: appt.practitionerId,
      date: appt.date,
      startTime: appt.startTime,
      durationMinutes: appt.durationMinutes,
      reason: appt.reason,
      mode: appt.mode,
    });
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAppt) return;
    const practitioner = practitioners.find((p) => p.id === editApptForm.practitionerId) || practitioners[0];
    if (!practitioner) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'appointments', editingAppt.id), {
        practitionerId: practitioner.id,
        practitionerName: truncate(practitioner.name, 120),
        date: editApptForm.date,
        startTime: editApptForm.startTime,
        durationMinutes: Number(editApptForm.durationMinutes),
        reason: truncate(editApptForm.reason.trim() || 'Consultation', 200),
        mode: editApptForm.mode,
        updatedAt: serverTimestamp(),
      });
      setEditingAppt(null);
      setSelectedDate(editApptForm.date);
      onNotify('Rendez-vous reprogrammé et synchronisé.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `appointments/${editingAppt.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleAddPractitioner = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const id = safeId('prac');
      await setDoc(doc(collection(db, 'practitioners'), id), {
        ownerId,
        name: truncate(pracForm.name.trim(), 120),
        specialty: truncate(pracForm.specialty.trim(), 100),
        rpps: truncate(pracForm.rpps.trim() || '10109988776', 20),
        room: truncate(pracForm.room.trim() || 'Cabinet', 40),
        color: '#0F766E',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowAddPractitioner(false);
      setPracForm({ name: '', specialty: 'Médecine générale', rpps: '', room: 'Cabinet 4' });
      onNotify('Praticien ajouté à l’agenda partagé.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'practitioners');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickReminder = async (appt: Appointment) => {
    const patient = patients.find((p) => p.id === appt.patientId);
    if (!patient) return;
    try {
      const remId = safeId('rem');
      await setDoc(doc(collection(db, 'reminders'), remId), {
        ownerId,
        patientId: patient.id,
        patientName: appt.patientName,
        appointmentId: appt.id,
        channel: patient.consentSms ? 'sms' : 'push',
        scheduleOffset: 'Immediat',
        recipientMasked: patient.consentSms ? maskPhone(patient.phone) : 'App Mobile',
        message: truncate(
          `Rappel immédiat ClairMedecine.Medded.dz : votre ${appt.mode === 'teleconsultation' ? 'téléconsultation' : 'consultation'} avec ${appt.practitionerName} est prévue le ${formatFrenchDate(appt.date)} à ${appt.startTime}.`,
          600
        ),
        status: 'envoye_simule',
        sentAtLabel: formatNowTimestampLabel(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAuditEvent({
        ownerId,
        actorName,
        action: 'envoi_rappel',
        resourceType: 'Rappel',
        resourceId: remId,
        resourceLabel: appt.patientName,
        details: `Rappel envoyé (simulé) pour le RDV du ${appt.date} à ${appt.startTime}`,
      });
      onNotify(`Rappel ${patient.consentSms ? 'SMS' : 'Push'} simulé et journalisé pour ${appt.patientName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'reminders');
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => shiftDate(viewMode === 'jour' ? -1 : -7)}
              aria-label="Date précédente"
              className="p-2 hover:bg-slate-50 text-slate-600 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(getTodayISO())}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 border-x border-slate-200 whitespace-nowrap cursor-pointer"
            >
              Aujourd’hui
            </button>
            <button
              type="button"
              onClick={() => shiftDate(viewMode === 'jour' ? 1 : 7)}
              aria-label="Date suivante"
              className="p-2 hover:bg-slate-50 text-slate-600 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <span className="font-display text-sm font-semibold text-slate-900 capitalize">
            {viewMode === 'jour'
              ? formatFrenchDate(selectedDate)
              : `Semaine du ${weekDates[0].label}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented view toggle */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('jour')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'jour' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Jour
            </button>
            <button
              type="button"
              onClick={() => setViewMode('semaine')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'semaine' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semaine
            </button>
          </div>

          <select
            value={selectedPractitioner}
            onChange={(e) => setSelectedPractitioner(e.target.value)}
            aria-label="Filtrer par praticien"
            className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
          >
            <option value="all">Tous les praticiens</option>
            {practitioners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => openModalWithSlot()}
            disabled={patients.length === 0 || practitioners.length === 0}
            className="btn-vivid inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nouveau RDV
          </button>
        </div>
      </div>

      {/* Quick day picker strip for mobile & desktop */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[-1, 0, 1, 2, 3, 4].map((offset) => {
          const iso = getDateOffsetISO(offset);
          const count = filteredAppointments.filter((a) => a.date === iso && a.status !== 'annule').length;
          const active = iso === selectedDate;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => setSelectedDate(iso)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white border-emerald-600 shadow-sm shadow-emerald-600/20'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40'
              }`}
            >
              <span className="capitalize">{formatFrenchDate(iso)}</span>
              <span className={`ml-2 font-mono tabular-nums ${active ? 'text-teal-100' : 'text-slate-400'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {viewMode === 'jour' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Planning partagé · <span className="capitalize">{formatFrenchDate(selectedDate)}</span>
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {dayAppointments.length} créneau{dayAppointments.length > 1 ? 'x' : ''}
            </span>
          </div>

          {dayAppointments.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-600 mb-4">
                Aucun rendez-vous planifié pour cette journée.
              </p>
              <button
                type="button"
                onClick={() => openModalWithSlot(selectedDate, '10:00')}
                className="px-4 py-2 text-xs font-medium text-teal-700 border border-teal-200 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors cursor-pointer"
              >
                Ajouter un créneau
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {dayAppointments.map((appt) => (
                <div
                  key={appt.id}
                  className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                >
                  <div className="flex items-start gap-5 min-w-0">
                    <div className="w-16 shrink-0 pt-0.5">
                      <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {appt.startTime}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {appt.durationMinutes} min
                      </p>
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-slate-900">
                          {appt.patientName}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className={`text-xs font-medium ${APPOINTMENT_STATUS_TONE[appt.status]}`}>
                          {APPOINTMENT_STATUS_LABELS[appt.status]}
                        </span>
                        {appt.mobileBooked && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                              <Smartphone className="w-3 h-3" />
                              Mobile
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        {appt.practitionerName} · {appt.reason}
                        {appt.mode === 'teleconsultation' ? ' · Téléconsultation vidéo' : ' · Cabinet'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={appt.status}
                      onChange={(e) => handleStatusChange(appt, e.target.value as AppointmentStatus)}
                      aria-label={`Statut du rendez-vous de ${appt.patientName}`}
                      className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md cursor-pointer"
                    >
                      <option value="planifie">Planifié</option>
                      <option value="confirme">Confirmé</option>
                      <option value="en_attente">Salle d’attente</option>
                      <option value="termine">Terminé</option>
                      <option value="annule">Annulé</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => openReschedule(appt)}
                      title="Reprogrammer ce rendez-vous"
                      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Déplacer
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenBillingFor(appt)}
                      title="Émettre une facture pour ce rendez-vous"
                      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      Facturer
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickReminder(appt)}
                      title="Envoyer un rappel SMS/Push simulé"
                      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      Rappel
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenPatient(appt.patientId)}
                      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      DMP
                    </button>

                    {appt.mode === 'teleconsultation' && appt.status !== 'annule' && (
                      <button
                        type="button"
                        onClick={() => onStartTeleconsult(appt.id)}
                        className="btn-cobalt inline-flex items-center gap-1 h-8 px-3 text-xs font-semibold text-white rounded-md whitespace-nowrap cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Rejoindre
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {weekDates.map((day) => {
            const items = filteredAppointments.filter((a) => a.date === day.iso);
            const isToday = day.iso === getTodayISO();
            return (
              <div
                key={day.iso}
                className={`bg-white border rounded-xl overflow-hidden flex flex-col ${
                  isToday ? 'border-teal-600' : 'border-slate-200'
                }`}
              >
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 capitalize">
                    {day.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => openModalWithSlot(day.iso, '09:30')}
                    className="text-xs text-teal-700 hover:text-teal-800 font-medium cursor-pointer"
                  >
                    + Ajouter
                  </button>
                </div>
                <div className="divide-y divide-slate-100 flex-1">
                  {items.length === 0 ? (
                    <p className="p-4 text-xs text-slate-400">Aucun rendez-vous</p>
                  ) : (
                    items.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          setSelectedDate(day.iso);
                          setViewMode('jour');
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-800 tabular-nums">
                            {a.startTime}
                          </span>
                          <span className={`text-[11px] font-medium ${APPOINTMENT_STATUS_TONE[a.status]}`}>
                            {APPOINTMENT_STATUS_LABELS[a.status]}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-900 mt-1 truncate">
                          {a.patientName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {a.practitionerName} · {a.mode === 'teleconsultation' ? 'Vidéo' : 'Cabinet'}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Practitioners team strip */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-700">Équipe médicale partagée ({practitioners.length})</h3>
          <button
            type="button"
            onClick={() => setShowAddPractitioner(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Ajouter un praticien
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {practitioners.map((p) => {
            const count = appointments.filter((a) => a.practitionerId === p.id && a.date === selectedDate && a.status !== 'annule').length;
            return (
              <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
                {p.avatarUrl ? (
                  <img
                    src={p.avatarUrl}
                    alt={p.name}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-200"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-teal-50 text-teal-700 font-display font-semibold text-sm flex items-center justify-center shrink-0">
                    {p.name.replace(/^Dr\.?\s*/i, '').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 truncate">{p.name}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {p.specialty} · {p.room || 'Cabinet'}
                  </p>
                  <p className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                    CNOM {p.rpps} · {count} RDV ce jour
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Create Appointment Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Nouveau rendez-vous
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Patient</label>
                  <select
                    required
                    value={form.patientId}
                    onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.firstName} {p.lastName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Praticien</label>
                  <select
                    required
                    value={form.practitionerId}
                    onChange={(e) => setForm({ ...form, practitionerId: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {practitioners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Horaire</label>
                  <select
                    value={form.startTime}
                    onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white font-mono"
                  >
                    {TIME_SLOTS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Durée (min)</label>
                  <select
                    value={form.durationMinutes}
                    onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white font-mono"
                  >
                    <option value={15}>15 min</option>
                    <option value={20}>20 min</option>
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Motif</label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  placeholder="Ex. Renouvellement, bilan annuel..."
                />
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    checked={form.mode === 'presentiel'}
                    onChange={() => setForm({ ...form, mode: 'presentiel' })}
                  />
                  Présentiel au cabinet
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    checked={form.mode === 'teleconsultation'}
                    onChange={() => setForm({ ...form, mode: 'teleconsultation' })}
                  />
                  Téléconsultation vidéo
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-1 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={form.reminderSms}
                    onChange={(e) => setForm({ ...form, reminderSms: e.target.checked })}
                  />
                  Programmer rappel SMS (J-1)
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={form.reminderPush}
                    onChange={(e) => setForm({ ...form, reminderPush: e.target.checked })}
                  />
                  Notification Push mobile
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer le RDV'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Reschedule Appointment Modal */}
      {editingAppt && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Déplacer · {editingAppt.patientName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingAppt(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleReschedule} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Praticien</label>
                <select
                  value={editApptForm.practitionerId}
                  onChange={(e) => setEditApptForm({ ...editApptForm, practitionerId: e.target.value })}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {practitioners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={editApptForm.date}
                    onChange={(e) => setEditApptForm({ ...editApptForm, date: e.target.value })}
                    className="w-full h-10 px-2 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Heure</label>
                  <select
                    value={editApptForm.startTime}
                    onChange={(e) => setEditApptForm({ ...editApptForm, startTime: e.target.value })}
                    className="w-full h-10 px-2 text-xs border border-slate-200 rounded-lg bg-white font-mono"
                  >
                    {TIME_SLOTS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Durée</label>
                  <select
                    value={editApptForm.durationMinutes}
                    onChange={(e) => setEditApptForm({ ...editApptForm, durationMinutes: Number(e.target.value) })}
                    className="w-full h-10 px-2 text-xs border border-slate-200 rounded-lg bg-white font-mono"
                  >
                    <option value={15}>15 min</option>
                    <option value={20}>20 min</option>
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Motif</label>
                <input
                  required
                  value={editApptForm.reason}
                  onChange={(e) => setEditApptForm({ ...editApptForm, reason: e.target.value })}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center gap-6 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={editApptForm.mode === 'presentiel'}
                    onChange={() => setEditApptForm({ ...editApptForm, mode: 'presentiel' })}
                  />
                  Présentiel
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    checked={editApptForm.mode === 'teleconsultation'}
                    onChange={() => setEditApptForm({ ...editApptForm, mode: 'teleconsultation' })}
                  />
                  Téléconsultation
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAppt(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Practitioner Modal */}
      {showAddPractitioner && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Ajouter un praticien
              </h3>
              <button
                type="button"
                onClick={() => setShowAddPractitioner(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddPractitioner} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom complet</label>
                <input
                  required
                  placeholder="Ex. Dr. Yacine Bouzid"
                  value={pracForm.name}
                  onChange={(e) => setPracForm({ ...pracForm, name: e.target.value })}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Spécialité</label>
                <input
                  required
                  value={pracForm.specialty}
                  onChange={(e) => setPracForm({ ...pracForm, specialty: e.target.value })}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">N° CNOM (Ordre des médecins)</label>
                  <input
                    required
                    minLength={6}
                    maxLength={20}
                    placeholder="DZ-16-..."
                    value={pracForm.rpps}
                    onChange={(e) => setPracForm({ ...pracForm, rpps: e.target.value })}
                    className="w-full h-10 px-3 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Salle / Bureau</label>
                  <input
                    value={pracForm.room}
                    onChange={(e) => setPracForm({ ...pracForm, room: e.target.value })}
                    className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddPractitioner(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  Ajouter
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
