import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  FileText,
  Receipt,
  AlertTriangle,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Appointment, Patient, TeleconsultMessage } from '../types';
import {
  APPOINTMENT_STATUS_LABELS,
  formatFrenchDate,
  formatTimeNow,
  logAuditEvent,
  PRACTITIONER_ASSETS,
  safeId,
  truncate,
} from '../lib/clinicUtils';

interface TeleconsultViewProps {
  ownerId: string;
  actorName: string;
  appointments: Appointment[];
  patients: Patient[];
  selectedAppointmentId: string | null;
  onSelectAppointment: (id: string | null) => void;
  onOpenPrescriptionFor: (patientId: string) => void;
  onOpenBillingFor: (appointment: Appointment) => void;
  onNotify: (msg: string) => void;
}

export function TeleconsultView({
  ownerId,
  actorName,
  appointments,
  patients,
  selectedAppointmentId,
  onSelectAppointment,
  onOpenPrescriptionFor,
  onOpenBillingFor,
  onNotify,
}: TeleconsultViewProps) {
  const teleAppts = useMemo(
    () =>
      appointments
        .filter((a) => a.mode === 'teleconsultation' && a.status !== 'annule')
        .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)),
    [appointments]
  );

  const activeAppt = useMemo(
    () => teleAppts.find((a) => a.id === selectedAppointmentId) || teleAppts[0] || null,
    [teleAppts, selectedAppointmentId]
  );

  const activePatient = useMemo(
    () => (activeAppt ? patients.find((p) => p.id === activeAppt.patientId) || null : null),
    [activeAppt, patients]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [inCall, setInCall] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [messages, setMessages] = useState<TeleconsultMessage[]>([]);
  const [chatText, setChatText] = useState('');

  // Subscribe to messages for the active appointment
  useEffect(() => {
    if (!activeAppt) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'teleconsultMessages'),
      where('ownerId', '==', ownerId),
      where('appointmentId', '==', activeAppt.id),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: TeleconsultMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TeleconsultMessage, 'id'>),
        }));
        rows.sort((a, b) => a.timestampLabel.localeCompare(b.timestampLabel));
        setMessages(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'teleconsultMessages')
    );
    return unsub;
  }, [activeAppt?.id, ownerId]);

  useEffect(() => {
    if (!inCall) {
      setElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [inCall]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleJoinCall = async () => {
    if (!activeAppt) return;
    setInCall(true);
    setMediaNotice(null);
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setCameraOn(true);
        setMicOn(true);
      } catch {
        setCameraOn(false);
        setMediaNotice('Caméra locale indisponible ou non autorisée — mode aperçu sécurisé actif.');
      }
    } else {
      setCameraOn(false);
      setMediaNotice('Mode aperçu sécurisé actif (périphérique caméra non détecté).');
    }

    await logAuditEvent({
      ownerId,
      actorName,
      action: 'session_teleconsult',
      resourceType: 'Téléconsultation',
      resourceId: activeAppt.id,
      resourceLabel: activeAppt.patientName,
      details: `Ouverture de la salle vidéo (${activeAppt.date} ${activeAppt.startTime}).`,
    });
  };

  const handleEndCall = async () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setInCall(false);
    setCameraOn(false);
    if (activeAppt && activeAppt.status !== 'termine') {
      try {
        await updateDoc(doc(db, 'appointments', activeAppt.id), {
          status: 'termine',
          updatedAt: serverTimestamp(),
        });
        onNotify('Téléconsultation clôturée et rendez-vous marqué comme terminé.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `appointments/${activeAppt.id}`);
      }
    }
  };

  const toggleCamera = () => {
    const tracks = streamRef.current?.getVideoTracks() || [];
    if (tracks.length > 0) {
      tracks.forEach((t) => {
        t.enabled = !cameraOn;
      });
      setCameraOn(!cameraOn);
    }
  };

  const toggleMic = () => {
    const tracks = streamRef.current?.getAudioTracks() || [];
    if (tracks.length > 0) {
      tracks.forEach((t) => {
        t.enabled = !micOn;
      });
    }
    setMicOn(!micOn);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAppt || !chatText.trim()) return;
    try {
      const id = safeId('msg');
      await setDoc(doc(collection(db, 'teleconsultMessages'), id), {
        ownerId,
        appointmentId: activeAppt.id,
        senderRole: 'practitioner',
        senderName: truncate(activeAppt.practitionerName, 120),
        text: truncate(chatText.trim(), 1000),
        timestampLabel: formatTimeNow(),
        createdAt: serverTimestamp(),
      });
      setChatText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'teleconsultMessages');
    }
  };

  if (teleAppts.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Aucune téléconsultation programmée. Créez un rendez-vous en mode Téléconsultation depuis l’agenda partagé.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Waiting room queue */}
      <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Salle d’attente vidéo ({teleAppts.length})
          </h2>
        </div>
        <div className="divide-y divide-slate-100">
          {teleAppts.map((a) => {
            const active = activeAppt?.id === a.id;
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => onSelectAppointment(a.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                    {formatFrenchDate(a.date)} · {a.startTime}
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900 mt-1 truncate">{a.patientName}</p>
                <p className="text-xs text-slate-500 truncate">
                  {APPOINTMENT_STATUS_LABELS[a.status]} · {a.practitionerName}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main video stage */}
      <div className="lg:col-span-6 space-y-4">
        <div className="bg-slate-950 rounded-xl overflow-hidden relative aspect-video border border-slate-800">
          {/* Patient preview backdrop */}
          <img
            src={PRACTITIONER_ASSETS.teleconsultPreview}
            alt="Aperçu patient en téléconsultation"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-slate-950/35" />

          {/* Top bar info */}
          <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-3 text-white text-xs">
            <span className="font-medium">
              {activeAppt?.patientName} · {activeAppt?.reason}
            </span>
            <span className="font-mono tabular-nums bg-slate-950/60 px-2.5 py-1 rounded-md">
              {inCall ? formatTimer(elapsedSec) : 'En attente'}
            </span>
          </div>

          {/* Local practitioner webcam PiP */}
          <div className="absolute bottom-20 right-4 w-32 sm:w-40 aspect-video bg-slate-900 border border-white/20 rounded-lg overflow-hidden">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover ${cameraOn ? 'block' : 'hidden'}`}
            />
            {!cameraOn && (
              <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-300 px-2 text-center">
                Caméra praticien désactivée
              </div>
            )}
          </div>

          {/* Control bar */}
          <div className="absolute bottom-4 inset-x-0 flex items-center justify-center gap-3">
            {!inCall ? (
              <button
                type="button"
                onClick={handleJoinCall}
                className="btn-vivid inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white rounded-lg cursor-pointer"
              >
                <Video className="w-4 h-4" />
                Démarrer la téléconsultation
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  aria-label={micOn ? 'Couper le micro' : 'Activer le micro'}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    micOn ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-rose-600 text-white'
                  }`}
                >
                  {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label={cameraOn ? 'Désactiver la caméra' : 'Activer la caméra'}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    cameraOn ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-slate-700 text-white'
                  }`}
                >
                  {cameraOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={handleEndCall}
                  aria-label="Terminer l'appel"
                  className="inline-flex items-center gap-2 px-4 h-10 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" />
                  Terminer
                </button>
              </>
            )}
          </div>
        </div>

        {mediaNotice && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2">
            {mediaNotice}
          </p>
        )}

        {/* Chat during teleconsultation */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-100">
            <h3 className="text-xs font-semibold text-slate-900">Échanges sécurisés de la séance</h3>
          </div>
          <div className="p-4 space-y-2.5 max-h-[200px] overflow-y-auto">
            {messages.length === 0 ? (
              <p className="text-xs text-slate-400">Aucun message échangé pour le moment.</p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`text-xs max-w-[85%] rounded-lg px-3 py-2 ${
                    m.senderRole === 'practitioner'
                      ? 'ml-auto bg-teal-50 text-teal-950 border border-teal-100'
                      : 'bg-slate-100 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 text-[10px] text-slate-500 mb-0.5">
                    <span className="font-medium">{m.senderName}</span>
                    <span className="font-mono">{m.timestampLabel}</span>
                  </div>
                  <p>{m.text}</p>
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleSendMessage} className="p-3 border-t border-slate-100 flex items-center gap-2">
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Transmettre une consigne au patient..."
              className="flex-1 h-9 px-3 text-xs border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              className="btn-cobalt h-9 px-3 rounded-lg text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>

      {/* Patient DMP sidebar */}
      <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="font-display text-sm font-semibold text-slate-900">
          Synthèse DMP patient
        </h3>
        {activePatient ? (
          <>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {activePatient.firstName} {activePatient.lastName}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Groupe {activePatient.bloodType} · TA {activePatient.bloodPressure || '—'}
              </p>
            </div>

            {activePatient.allergies && activePatient.allergies.length > 0 && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{activePatient.allergies.join(', ')}</span>
              </div>
            )}

            <div className="text-xs space-y-2 pt-2 border-t border-slate-100">
              <div>
                <p className="font-medium text-slate-700">Traitements</p>
                <p className="text-slate-600 mt-0.5">
                  {activePatient.currentTreatments || 'Aucun traitement enregistré.'}
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-700">Antécédents</p>
                <p className="text-slate-600 mt-0.5">
                  {activePatient.medicalHistory || 'Aucun antécédent enregistré.'}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <button
                type="button"
                onClick={() => onOpenPrescriptionFor(activePatient.id)}
                className="w-full h-9 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Émettre une ordonnance
              </button>
              {activeAppt && (
                <button
                  type="button"
                  onClick={() => onOpenBillingFor(activeAppt)}
                  className="w-full h-9 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Facturer l’acte TC (2 000 DA)
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500">Aucun dossier patient associé.</p>
        )}
      </div>
    </div>
  );
}
