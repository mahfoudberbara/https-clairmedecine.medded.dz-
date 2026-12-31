import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  Eye,
  EyeOff,
  X,
  AlertTriangle,
  FilePlus2,
  ShieldCheck,
  Pencil,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { BloodType, DmpCategory, DmpEntry, Patient, Practitioner } from '../types';
import {
  computeAge,
  computeBmi,
  DMP_CATEGORY_LABELS,
  downloadJsonFile,
  formatFullDateLabel,
  logAuditEvent,
  safeId,
  truncate,
} from '../lib/clinicUtils';

interface PatientsViewProps {
  ownerId: string;
  actorName: string;
  patients: Patient[];
  practitioners: Practitioner[];
  selectedPatientId: string | null;
  onSelectPatient: (id: string | null) => void;
  onNotify: (msg: string) => void;
  onOpenPrescriptionFor: (patientId: string) => void;
}

const BLOOD_TYPES: BloodType[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Inconnu'];

export function PatientsView({
  ownerId,
  actorName,
  patients,
  practitioners,
  selectedPatientId,
  onSelectPatient,
  onNotify,
  onOpenPrescriptionFor,
}: PatientsViewProps) {
  const [search, setSearch] = useState('');
  const [showCreatePatient, setShowCreatePatient] = useState(false);
  const [showAddDmp, setShowAddDmp] = useState(false);
  const [showEditPatient, setShowEditPatient] = useState(false);
  const [revealedNir, setRevealedNir] = useState<string | null>(null);
  const [dmpEntries, setDmpEntries] = useState<DmpEntry[]>([]);
  const [loadingDmp, setLoadingDmp] = useState(false);
  const [saving, setSaving] = useState(false);

  const [editForm, setEditForm] = useState({
    phone: '',
    email: '',
    mutuelle: '',
    bloodType: 'O+' as BloodType,
    allergiesText: '',
    medicalHistory: '',
    currentTreatments: '',
    weightKg: '',
    heightCm: '',
    bloodPressure: '',
    heartRate: '',
  });

  const [newPatient, setNewPatient] = useState({
    firstName: '',
    lastName: '',
    birthDate: '1990-01-01',
    gender: 'F' as 'F' | 'M' | 'Autre',
    phone: '',
    email: '',
    mutuelle: '',
    bloodType: 'O+' as BloodType,
    allergiesText: '',
    medicalHistory: '',
    currentTreatments: '',
    consentDmp: true,
    consentSms: true,
    consentPush: true,
    consentTeleconsult: true,
  });

  const [newEntry, setNewEntry] = useState({
    category: 'consultation' as DmpCategory,
    title: '',
    subjective: '',
    objective: '',
    assessment: '',
    plan: '',
  });

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) =>
      `${p.firstName} ${p.lastName} ${p.phone} ${p.mutuelle || ''}`.toLowerCase().includes(q)
    );
  }, [patients, search]);

  const activePatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) || filteredPatients[0] || null,
    [patients, selectedPatientId, filteredPatients]
  );

  useEffect(() => {
    if (!activePatient) {
      setDmpEntries([]);
      return;
    }
    let cancelled = false;
    setLoadingDmp(true);
    setRevealedNir(null);

    const loadEntries = async () => {
      try {
        const q = query(
          collection(db, 'patients', activePatient.id, 'dmpEntries'),
          where('ownerId', '==', ownerId),
          limit(30)
        );
        const snap = await getDocs(q);
        if (!cancelled) {
          const rows: DmpEntry[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<DmpEntry, 'id'>),
          }));
          rows.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));
          setDmpEntries(rows);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `patients/${activePatient.id}/dmpEntries`);
      } finally {
        if (!cancelled) setLoadingDmp(false);
      }
    };
    loadEntries();
    return () => {
      cancelled = true;
    };
  }, [activePatient?.id, ownerId]);

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const id = safeId('pat');
      const allergies = newPatient.allergiesText
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
        .slice(0, 20);
      const last4 = String(Math.floor(10 + Math.random() * 89));
      await setDoc(doc(collection(db, 'patients'), id), {
        ownerId,
        firstName: truncate(newPatient.firstName.trim(), 80),
        lastName: truncate(newPatient.lastName.trim(), 80),
        birthDate: newPatient.birthDate,
        gender: newPatient.gender,
        phone: truncate(newPatient.phone.trim(), 30),
        ...(newPatient.email.trim() ? { email: truncate(newPatient.email.trim(), 180) } : {}),
        nirMasked: `${newPatient.gender === 'M' ? '1' : '2'} ${newPatient.birthDate.slice(2, 4)} ${newPatient.birthDate.slice(5, 7)} •• ••• ••• ${last4}`,
        nirLast4: last4,
        ...(newPatient.mutuelle.trim() ? { mutuelle: truncate(newPatient.mutuelle.trim(), 100) } : {}),
        bloodType: newPatient.bloodType,
        allergies,
        ...(newPatient.medicalHistory.trim() ? { medicalHistory: truncate(newPatient.medicalHistory.trim(), 2000) } : {}),
        ...(newPatient.currentTreatments.trim() ? { currentTreatments: truncate(newPatient.currentTreatments.trim(), 1500) } : {}),
        consentDmp: newPatient.consentDmp,
        consentSms: newPatient.consentSms,
        consentPush: newPatient.consentPush,
        consentTeleconsult: newPatient.consentTeleconsult,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAuditEvent({
        ownerId,
        actorName,
        action: 'creation_patient',
        resourceType: 'Patient',
        resourceId: id,
        resourceLabel: `${newPatient.firstName} ${newPatient.lastName}`,
        details: 'Nouveau dossier patient créé avec recueil des consentements Loi 18-07 / RGPD.',
      });

      setShowCreatePatient(false);
      onSelectPatient(id);
      setNewPatient({
        firstName: '',
        lastName: '',
        birthDate: '1990-01-01',
        gender: 'F',
        phone: '',
        email: '',
        mutuelle: '',
        bloodType: 'O+',
        allergiesText: '',
        medicalHistory: '',
        currentTreatments: '',
        consentDmp: true,
        consentSms: true,
        consentPush: true,
        consentTeleconsult: true,
      });
      onNotify('Dossier patient créé et sécurisé.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'patients');
    } finally {
      setSaving(false);
    }
  };

  const openEditPatient = (patient: Patient) => {
    setEditForm({
      phone: patient.phone,
      email: patient.email || '',
      mutuelle: patient.mutuelle || '',
      bloodType: patient.bloodType,
      allergiesText: (patient.allergies || []).join(', '),
      medicalHistory: patient.medicalHistory || '',
      currentTreatments: patient.currentTreatments || '',
      weightKg: patient.weightKg !== undefined ? String(patient.weightKg) : '',
      heightCm: patient.heightCm !== undefined ? String(patient.heightCm) : '',
      bloodPressure: patient.bloodPressure || '',
      heartRate: patient.heartRate !== undefined ? String(patient.heartRate) : '',
    });
    setShowEditPatient(true);
  };

  const handleUpdatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePatient) return;
    setSaving(true);
    try {
      const allergies = editForm.allergiesText
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
        .slice(0, 20);
      const patch: Record<string, unknown> = {
        phone: truncate(editForm.phone.trim(), 30),
        email: truncate(editForm.email.trim(), 180),
        mutuelle: truncate(editForm.mutuelle.trim(), 100),
        bloodType: editForm.bloodType,
        allergies,
        medicalHistory: truncate(editForm.medicalHistory.trim(), 2000),
        currentTreatments: truncate(editForm.currentTreatments.trim(), 1500),
        bloodPressure: truncate(editForm.bloodPressure.trim(), 20),
        updatedAt: serverTimestamp(),
      };
      const w = Number(editForm.weightKg);
      if (editForm.weightKg !== '' && Number.isFinite(w) && w >= 0 && w <= 400) {
        patch.weightKg = w;
      }
      const h = Number(editForm.heightCm);
      if (editForm.heightCm !== '' && Number.isFinite(h) && h >= 0 && h <= 260) {
        patch.heightCm = h;
      }
      const hr = Number(editForm.heartRate);
      if (editForm.heartRate !== '' && Number.isFinite(hr) && hr >= 0 && hr <= 260) {
        patch.heartRate = hr;
      }
      await updateDoc(doc(db, 'patients', activePatient.id), patch);
      await logAuditEvent({
        ownerId,
        actorName,
        action: 'modification_patient',
        resourceType: 'DMP / Constantes',
        resourceId: activePatient.id,
        resourceLabel: `${activePatient.firstName} ${activePatient.lastName}`,
        details: 'Mise à jour des constantes cliniques, allergies ou traitements.',
      });
      setShowEditPatient(false);
      onNotify('Synthèse médicale et constantes mises à jour.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${activePatient.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleConsent = async (
    patient: Patient,
    field: 'consentDmp' | 'consentSms' | 'consentPush' | 'consentTeleconsult'
  ) => {
    try {
      await updateDoc(doc(db, 'patients', patient.id), {
        [field]: !patient[field],
        updatedAt: serverTimestamp(),
      });
      await logAuditEvent({
        ownerId,
        actorName,
        action: 'modification_patient',
        resourceType: 'Consentement Loi 18-07',
        resourceId: patient.id,
        resourceLabel: `${patient.firstName} ${patient.lastName}`,
        details: `${field} modifié à ${!patient[field] ? 'autorisé' : 'retiré'}`,
      });
      onNotify('Consentement Loi 18-07 / RGPD mis à jour et tracé dans le journal d’audit.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${patient.id}`);
    }
  };

  const handleRevealNir = async (patient: Patient) => {
    if (revealedNir === patient.id) {
      setRevealedNir(null);
      return;
    }
    setRevealedNir(patient.id);
    await logAuditEvent({
      ownerId,
      actorName,
      action: 'consultation_nir',
      resourceType: 'Carte Chifa',
      resourceId: patient.id,
      resourceLabel: `${patient.firstName} ${patient.lastName}`,
      details: 'Affichage ponctuel du N° Carte Chifa masqué tracé au journal Loi 18-07 / RGPD.',
    });
    onNotify('Accès Carte Chifa enregistré dans le journal d’audit.');
  };

  const handleAddDmpEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePatient) return;
    setSaving(true);
    try {
      const id = safeId('dmp');
      const payload = {
        ownerId,
        patientId: activePatient.id,
        category: newEntry.category,
        title: truncate(newEntry.title.trim(), 160),
        practitionerName: truncate(practitioners[0]?.name || actorName, 120),
        dateLabel: formatFullDateLabel(),
        ...(newEntry.subjective.trim() ? { subjective: truncate(newEntry.subjective.trim(), 2000) } : {}),
        ...(newEntry.objective.trim() ? { objective: truncate(newEntry.objective.trim(), 2000) } : {}),
        ...(newEntry.assessment.trim() ? { assessment: truncate(newEntry.assessment.trim(), 1500) } : {}),
        ...(newEntry.plan.trim() ? { plan: truncate(newEntry.plan.trim(), 2000) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(collection(db, 'patients', activePatient.id, 'dmpEntries'), id), payload);
      setDmpEntries((prev) => [{ id, ...payload, createdAt: undefined, updatedAt: undefined } as DmpEntry, ...prev]);

      await logAuditEvent({
        ownerId,
        actorName,
        action: 'consultation_dmp',
        resourceType: 'Note DMP',
        resourceId: id,
        resourceLabel: `${activePatient.firstName} ${activePatient.lastName} · ${newEntry.title}`,
        details: `Ajout ${DMP_CATEGORY_LABELS[newEntry.category]}`,
      });

      setShowAddDmp(false);
      setNewEntry({
        category: 'consultation',
        title: '',
        subjective: '',
        objective: '',
        assessment: '',
        plan: '',
      });
      onNotify('Note structurée ajoutée au DMP.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `patients/${activePatient.id}/dmpEntries`);
    } finally {
      setSaving(false);
    }
  };

  const handleExportDmp = async (patient: Patient) => {
    downloadJsonFile(`DMP_${patient.lastName}_${patient.firstName}.json`, {
      exportFormat: 'ClairMedecine.Medded.dz DMP - Portabilité Loi 18-07 (ANPDP) & RGPD',
      exportedAt: new Date().toISOString(),
      patient: {
        identite: `${patient.firstName} ${patient.lastName}`,
        dateNaissance: patient.birthDate,
        groupeSanguin: patient.bloodType,
        allergies: patient.allergies || [],
        antecedents: patient.medicalHistory || '',
        traitementsEnCours: patient.currentTreatments || '',
        constantes: {
          poidsKg: patient.weightKg,
          tailleCm: patient.heightCm,
          tension: patient.bloodPressure,
          frequenceCardiaque: patient.heartRate,
        },
        consentements: {
          dmp: patient.consentDmp,
          sms: patient.consentSms,
          push: patient.consentPush,
          teleconsultation: patient.consentTeleconsult,
        },
      },
      historiqueDmp: dmpEntries.map((d) => ({
        date: d.dateLabel,
        categorie: d.category,
        titre: d.title,
        praticien: d.practitionerName,
        subjectif: d.subjective,
        objectif: d.objective,
        evaluation: d.assessment,
        plan: d.plan,
      })),
    });
    await logAuditEvent({
      ownerId,
      actorName,
      action: 'export_dmp',
      resourceType: 'DMP',
      resourceId: patient.id,
      resourceLabel: `${patient.firstName} ${patient.lastName}`,
      details: 'Export JSON de portabilité Loi 18-07 / RGPD généré.',
    });
    onNotify('Dossier DMP exporté et journalisé.');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Patient registry list */}
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-100 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Patients ({patients.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowCreatePatient(true)}
              className="btn-vivid inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouveau
            </button>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un patient..."
              className="w-full h-9 pl-9 pr-3 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white transition-colors"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
          {filteredPatients.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Aucun patient correspondant.
            </div>
          ) : (
            filteredPatients.map((p) => {
              const selected = activePatient?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPatient(p.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    selected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-sm font-semibold ${selected ? 'text-teal-900' : 'text-slate-900'}`}>
                      {p.firstName} {p.lastName}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {computeAge(p.birthDate)} ans
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {p.bloodType} · {p.mutuelle || 'Sans couverture'}
                    {(p.allergies?.length || 0) > 0 ? ` · ${p.allergies!.length} allergie(s)` : ''}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right: Full DMP Patient record */}
      <div className="lg:col-span-8 space-y-6">
        {!activePatient ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Sélectionnez un patient ou créez un premier dossier pour afficher son Dossier Médical Partagé.
          </div>
        ) : (
          <>
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">
                    Dossier Médical Partagé · {activePatient.gender === 'F' ? 'Femme' : activePatient.gender === 'M' ? 'Homme' : 'Autre'} · {computeAge(activePatient.birthDate)} ans ({activePatient.birthDate})
                  </p>
                  <h2 className="font-display text-2xl font-semibold text-slate-900 mt-1">
                    {activePatient.firstName} {activePatient.lastName}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 mt-2">
                    <span className="font-mono">{activePatient.phone}</span>
                    {activePatient.email && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activePatient.email}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Groupe {activePatient.bloodType}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditPatient(activePatient)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Modifier
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPrescriptionFor(activePatient.id)}
                    className="px-3.5 py-2 text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Prescrire
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportDmp(activePatient)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export DMP
                  </button>
                </div>
              </div>

              {/* Masked NIR with audit trigger */}
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>N° Carte Chifa :</span>
                  <span className="font-mono font-medium text-slate-900">
                    {revealedNir === activePatient.id
                      ? activePatient.nirMasked || 'Non renseigné'
                      : `••••••••••• ${activePatient.nirLast4 || '••'}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevealNir(activePatient)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  {revealedNir === activePatient.id ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      Masquer
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      Afficher (tracé Loi 18-07)
                    </>
                  )}
                </button>
              </div>

              {/* Allergies warning line */}
              {activePatient.allergies && activePatient.allergies.length > 0 && (
                <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
                  <div>
                    <span className="font-semibold">Allergies déclarées : </span>
                    <span>{activePatient.allergies.join(' · ')}</span>
                  </div>
                </div>
              )}

              {/* Clinical vitals strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <p className="text-[11px] text-slate-500">Tension artérielle</p>
                  <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                    {activePatient.bloodPressure || '—'} <span className="text-xs font-normal text-slate-500">mmHg</span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Fréquence cardiaque</p>
                  <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                    {activePatient.heartRate ?? '—'} <span className="text-xs font-normal text-slate-500">bpm</span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Poids / Taille</p>
                  <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                    {activePatient.weightKg ? `${activePatient.weightKg} kg` : '—'} · {activePatient.heightCm ? `${activePatient.heightCm} cm` : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">IMC calculé</p>
                  <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                    {computeBmi(activePatient.weightKg, activePatient.heightCm) || '—'}
                  </p>
                </div>
              </div>

              {/* History & Treatments */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100 text-sm">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 mb-1.5">Antécédents médicaux</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {activePatient.medicalHistory || 'Aucun antécédent renseigné.'}
                  </p>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 mb-1.5">Traitements en cours</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {activePatient.currentTreatments || 'Aucun traitement en cours.'}
                  </p>
                </div>
              </div>

              {/* RGPD Consents toggles */}
              <div className="pt-4 border-t border-slate-100">
                <h3 className="text-xs font-semibold text-slate-900 mb-3">
                  Consentements Loi 18-07 (ANPDP) & RGPD
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {(
                    [
                      ['consentDmp', 'Partage DMP'],
                      ['consentSms', 'Rappels SMS'],
                      ['consentPush', 'Notifications Push'],
                      ['consentTeleconsult', 'Téléconsultation'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 p-2.5 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={activePatient[key]}
                        onChange={() => handleToggleConsent(activePatient, key)}
                      />
                      <span className="text-slate-700 font-medium">{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* DMP Timeline (SOAP entries) */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Journal clinique DMP
                  </h3>
                  <p className="text-xs text-slate-500">Notes structurées (SOAP), bilans et courriers</p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddDmp(true)}
                  className="btn-vivid inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  Ajouter une note
                </button>
              </div>
              {loadingDmp ? (
                <div className="p-6 text-xs text-slate-500">Chargement du DMP...</div>
              ) : dmpEntries.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Aucune entrée clinique enregistrée pour ce patient.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {dmpEntries.map((entry) => (
                    <div key={entry.id} className="p-6 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-slate-500">
                          <span className="font-mono tabular-nums">{entry.dateLabel}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-medium text-teal-700">{DMP_CATEGORY_LABELS[entry.category]}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{entry.practitionerName}</span>
                        </div>
                      </div>
                      <h4 className="text-sm font-semibold text-slate-900">{entry.title}</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 pt-1">
                        {entry.subjective && (
                          <div>
                            <span className="font-semibold text-slate-800">Motif / Subjectif : </span>
                            {entry.subjective}
                          </div>
                        )}
                        {entry.objective && (
                          <div>
                            <span className="font-semibold text-slate-800">Examen / Objectif : </span>
                            {entry.objective}
                          </div>
                        )}
                        {entry.assessment && (
                          <div>
                            <span className="font-semibold text-slate-800">Évaluation : </span>
                            {entry.assessment}
                          </div>
                        )}
                        {entry.plan && (
                          <div>
                            <span className="font-semibold text-slate-800">Conduite / Plan : </span>
                            {entry.plan}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Create Patient Modal */}
      {showCreatePatient && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Créer un dossier patient
              </h3>
              <button
                type="button"
                onClick={() => setShowCreatePatient(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePatient} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Prénom</label>
                  <input
                    required
                    value={newPatient.firstName}
                    onChange={(e) => setNewPatient({ ...newPatient, firstName: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom</label>
                  <input
                    required
                    value={newPatient.lastName}
                    onChange={(e) => setNewPatient({ ...newPatient, lastName: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Naissance</label>
                  <input
                    type="date"
                    required
                    value={newPatient.birthDate}
                    onChange={(e) => setNewPatient({ ...newPatient, birthDate: e.target.value })}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sexe</label>
                  <select
                    value={newPatient.gender}
                    onChange={(e) => setNewPatient({ ...newPatient, gender: e.target.value as 'F' | 'M' | 'Autre' })}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="F">Femme</option>
                    <option value="M">Homme</option>
                    <option value="Autre">Autre</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Groupe sanguin</label>
                  <select
                    value={newPatient.bloodType}
                    onChange={(e) => setNewPatient({ ...newPatient, bloodType: e.target.value as BloodType })}
                    className="w-full h-10 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {bt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone mobile</label>
                  <input
                    required
                    value={newPatient.phone}
                    onChange={(e) => setNewPatient({ ...newPatient, phone: e.target.value })}
                    placeholder="05 52 18 90 34"
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={newPatient.email}
                    onChange={(e) => setNewPatient({ ...newPatient, email: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Caisse (CNAS / CASNOS / Mutuelle)</label>
                  <input
                    value={newPatient.mutuelle}
                    placeholder="Ex. CNAS Alger, CASNOS, Caisse Militaire"
                    onChange={(e) => setNewPatient({ ...newPatient, mutuelle: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Allergies (séparées par virgule)</label>
                  <input
                    value={newPatient.allergiesText}
                    onChange={(e) => setNewPatient({ ...newPatient, allergiesText: e.target.value })}
                    placeholder="Ex. Pénicilline, AINS"
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Antécédents médicaux</label>
                <textarea
                  rows={2}
                  value={newPatient.medicalHistory}
                  onChange={(e) => setNewPatient({ ...newPatient, medicalHistory: e.target.value })}
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Traitements en cours</label>
                <textarea
                  rows={2}
                  value={newPatient.currentTreatments}
                  onChange={(e) => setNewPatient({ ...newPatient, currentTreatments: e.target.value })}
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreatePatient(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Enregistrement...' : 'Créer le dossier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add DMP Note Modal */}
      {showAddDmp && activePatient && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Nouvelle note DMP · {activePatient.firstName} {activePatient.lastName}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddDmp(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddDmpEntry} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <select
                    value={newEntry.category}
                    onChange={(e) => setNewEntry({ ...newEntry, category: e.target.value as DmpCategory })}
                    className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="consultation">Consultation</option>
                    <option value="teleconsultation">Téléconsultation</option>
                    <option value="bilan">Bilan biologique</option>
                    <option value="vaccination">Vaccination</option>
                    <option value="courrier">Courrier médical</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Titre</label>
                  <input
                    required
                    value={newEntry.title}
                    onChange={(e) => setNewEntry({ ...newEntry, title: e.target.value })}
                    placeholder="Ex. Suivi tensionnel"
                    className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subjectif (motif, symptômes)</label>
                <textarea
                  rows={2}
                  value={newEntry.subjective}
                  onChange={(e) => setNewEntry({ ...newEntry, subjective: e.target.value })}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Objectif (examen clinique, constantes)</label>
                <textarea
                  rows={2}
                  value={newEntry.objective}
                  onChange={(e) => setNewEntry({ ...newEntry, objective: e.target.value })}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Évaluation / Synthèse</label>
                <textarea
                  rows={2}
                  value={newEntry.assessment}
                  onChange={(e) => setNewEntry({ ...newEntry, assessment: e.target.value })}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Plan / Conduite à tenir</label>
                <textarea
                  rows={2}
                  value={newEntry.plan}
                  onChange={(e) => setNewEntry({ ...newEntry, plan: e.target.value })}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddDmp(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer au DMP'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Edit Patient Vitals & Summary Modal */}
      {showEditPatient && activePatient && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Mettre à jour · {activePatient.firstName} {activePatient.lastName}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditPatient(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdatePatient} className="p-6 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tension (mmHg)</label>
                  <input
                    value={editForm.bloodPressure}
                    onChange={(e) => setEditForm({ ...editForm, bloodPressure: e.target.value })}
                    placeholder="120/80"
                    className="w-full h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">FC (bpm)</label>
                  <input
                    type="number"
                    min={0}
                    max={260}
                    value={editForm.heartRate}
                    onChange={(e) => setEditForm({ ...editForm, heartRate: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Poids (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={400}
                    value={editForm.weightKg}
                    onChange={(e) => setEditForm({ ...editForm, weightKg: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Taille (cm)</label>
                  <input
                    type="number"
                    min={0}
                    max={260}
                    value={editForm.heightCm}
                    onChange={(e) => setEditForm({ ...editForm, heightCm: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
                  <input
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Caisse (CNAS / CASNOS)</label>
                  <input
                    value={editForm.mutuelle}
                    onChange={(e) => setEditForm({ ...editForm, mutuelle: e.target.value })}
                    className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Groupe sanguin</label>
                  <select
                    value={editForm.bloodType}
                    onChange={(e) => setEditForm({ ...editForm, bloodType: e.target.value as BloodType })}
                    className="w-full h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {BLOOD_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {bt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">E-mail</label>
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Allergies (séparées par virgule)</label>
                <input
                  value={editForm.allergiesText}
                  onChange={(e) => setEditForm({ ...editForm, allergiesText: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Antécédents médicaux</label>
                <textarea
                  rows={2}
                  value={editForm.medicalHistory}
                  onChange={(e) => setEditForm({ ...editForm, medicalHistory: e.target.value })}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Traitements en cours</label>
                <textarea
                  rows={2}
                  value={editForm.currentTreatments}
                  onChange={(e) => setEditForm({ ...editForm, currentTreatments: e.target.value })}
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditPatient(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Mise à jour...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
