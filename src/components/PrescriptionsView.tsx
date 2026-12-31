import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Printer,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { MedicationLine, Patient, Practitioner, Prescription } from '../types';
import {
  checkAllergyMatches,
  formatFullDateLabel,
  logAuditEvent,
  PRESCRIPTION_STATUS_LABELS,
  PRESCRIPTION_STATUS_TONE,
  safeId,
  sha256Hex,
  truncate,
} from '../lib/clinicUtils';
import { SignaturePad } from './SignaturePad';

interface PrescriptionsViewProps {
  ownerId: string;
  actorName: string;
  patients: Patient[];
  practitioners: Practitioner[];
  prescriptions: Prescription[];
  initialPatientId?: string | null;
  onNotify: (msg: string) => void;
}

const COMMON_MEDS = [
  { name: 'Paracétamol', dosage: '1000 mg', frequency: '1 comprimé toutes les 6h si douleur (max 3/j)', duration: '5 jours', renewable: false },
  { name: 'Amoxicilline', dosage: '1 g', frequency: '1 comprimé matin et soir', duration: '6 jours', renewable: false },
  { name: 'Oméprazole', dosage: '20 mg', frequency: '1 gélule le matin à jeun', duration: '1 mois', renewable: true },
  { name: 'Amlodipine', dosage: '5 mg', frequency: '1 comprimé le matin', duration: '3 mois', renewable: true },
  { name: 'Metformine', dosage: '850 mg', frequency: '1 comprimé matin et soir au repas', duration: '3 mois', renewable: true },
  { name: 'Ventoline', dosage: '100 µg', frequency: '1 à 2 bouffées en cas de gêne respiratoire', duration: '3 mois', renewable: true },
];

export function PrescriptionsView({
  ownerId,
  actorName,
  patients,
  practitioners,
  prescriptions,
  initialPatientId,
  onNotify,
}: PrescriptionsViewProps) {
  const [patientId, setPatientId] = useState(initialPatientId || patients[0]?.id || '');
  const [practitionerId, setPractitionerId] = useState(practitioners[0]?.id || '');
  const [medications, setMedications] = useState<MedicationLine[]>([
    {
      name: 'Paracétamol',
      dosage: '1000 mg',
      frequency: '1 comprimé si douleur (max 3/j)',
      duration: '5 jours',
      renewable: false,
    },
  ]);
  const [instructions, setInstructions] = useState('Respecter les doses prescrites et consulter en cas de persistance des symptômes.');
  const [signatureData, setSignatureData] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewRx, setPreviewRx] = useState<Prescription | null>(null);

  const activePatient = useMemo(
    () => patients.find((p) => p.id === patientId) || patients[0] || null,
    [patients, patientId]
  );

  const activePractitioner = useMemo(
    () => practitioners.find((p) => p.id === practitionerId) || practitioners[0] || null,
    [practitioners, practitionerId]
  );

  const allergyWarnings = useMemo(
    () =>
      checkAllergyMatches(
        activePatient?.allergies,
        medications.map((m) => m.name)
      ),
    [activePatient, medications]
  );

  const handleAddMedication = () => {
    if (medications.length >= 15) return;
    setMedications([
      ...medications,
      { name: '', dosage: '', frequency: '', duration: '7 jours', renewable: false },
    ]);
  };

  const handleUpdateMed = (idx: number, patch: Partial<MedicationLine>) => {
    setMedications((prev) => prev.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };

  const handleRemoveMed = (idx: number) => {
    if (medications.length <= 1) return;
    setMedications((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePatient || !activePractitioner) return;
    const cleaned = medications.filter((m) => m.name.trim().length > 0);
    if (cleaned.length === 0) {
      onNotify('Ajoutez au moins un médicament à l’ordonnance.');
      return;
    }
    setSaving(true);
    try {
      const id = safeId('rx');
      const num = `ORD-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 8999))}`;
      const dateLabel = formatFullDateLabel();
      const hash = await sha256Hex(
        `${num}|${activePatient.id}|${activePractitioner.rpps}|${cleaned.map((c) => c.name).join(',')}|${signatureData.slice(0, 64)}`
      );

      await setDoc(doc(collection(db, 'prescriptions'), id), {
        ownerId,
        patientId: activePatient.id,
        patientName: truncate(`${activePatient.firstName} ${activePatient.lastName}`, 160),
        practitionerName: truncate(activePractitioner.name, 120),
        rpps: truncate(activePractitioner.rpps, 20),
        dateLabel,
        prescriptionNumber: num,
        medications: cleaned.map((m) => ({
          name: truncate(m.name.trim(), 120),
          dosage: truncate(m.dosage.trim(), 60),
          frequency: truncate(m.frequency.trim(), 160),
          duration: truncate(m.duration.trim(), 60),
          renewable: Boolean(m.renewable),
        })),
        instructions: truncate(instructions.trim(), 1500),
        allergyChecked: true,
        allergyAlertNote:
          allergyWarnings.length > 0
            ? truncate(`Vigilance allergique : ${allergyWarnings.join(' ; ')}`, 400)
            : 'Aucune contre-indication allergique détectée.',
        ...(signatureData ? { signatureData } : {}),
        verificationHash: hash,
        status: signatureData ? 'signee' : 'brouillon',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await logAuditEvent({
        ownerId,
        actorName,
        action: 'emission_ordonnance',
        resourceType: 'Ordonnance',
        resourceId: id,
        resourceLabel: `${num} · ${activePatient.firstName} ${activePatient.lastName}`,
        details: signatureData ? 'Ordonnance signée électroniquement' : 'Brouillon créé',
      });

      setPreviewRx({
        id,
        ownerId,
        patientId: activePatient.id,
        patientName: `${activePatient.firstName} ${activePatient.lastName}`,
        practitionerName: activePractitioner.name,
        rpps: activePractitioner.rpps,
        dateLabel,
        prescriptionNumber: num,
        medications: cleaned,
        instructions,
        allergyChecked: true,
        allergyAlertNote: allergyWarnings.length > 0 ? allergyWarnings.join(' ; ') : undefined,
        signatureData,
        verificationHash: hash,
        status: signatureData ? 'signee' : 'brouillon',
      });
      setSignatureData('');
      onNotify(`Ordonnance ${num} enregistrée${signatureData ? ' et signée' : ' en brouillon'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'prescriptions');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkDelivered = async (rx: Prescription) => {
    try {
      await updateDoc(doc(db, 'prescriptions', rx.id), {
        status: 'delivree',
        updatedAt: serverTimestamp(),
      });
      onNotify(`Ordonnance ${rx.prescriptionNumber} marquée comme délivrée.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `prescriptions/${rx.id}`);
    }
  };

  const handleDeleteDraft = async (rx: Prescription) => {
    if (rx.status !== 'brouillon') return;
    try {
      await deleteDoc(doc(db, 'prescriptions', rx.id));
      if (previewRx?.id === rx.id) setPreviewRx(null);
      onNotify(`Brouillon ${rx.prescriptionNumber} supprimé.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `prescriptions/${rx.id}`);
    }
  };

  if (patients.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Créez d’abord un dossier patient pour rédiger une ordonnance électronique.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Builder */}
      <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
        <div className="mb-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Nouvelle ordonnance électronique
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Contrôle automatique des allergies enregistrées dans le DMP et empreinte SHA-256 à la signature.
          </p>
        </div>

        <form onSubmit={handleIssue} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Patient</label>
              <select
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Praticien prescripteur</label>
              <select
                value={practitionerId}
                onChange={(e) => setPractitionerId(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {practitioners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (N° CNOM {p.rpps})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Allergy Safety Banner */}
          {allergyWarnings.length > 0 ? (
            <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
              <div>
                <p className="font-semibold">Alerte d’interaction allergique détectée</p>
                <p className="mt-0.5">{allergyWarnings.join(' · ')}</p>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>
                Contrôle allergique DMP vérifié — aucune incompatibilité détectée
                {activePatient?.allergies?.length ? ` (allergies connues : ${activePatient.allergies.join(', ')})` : ''}.
              </span>
            </div>
          )}

          {/* Quick drug presets */}
          <div className="flex flex-wrap gap-1.5">
            {COMMON_MEDS.map((m) => (
              <button
                key={m.name}
                type="button"
                onClick={() => setMedications((prev) => [...prev.slice(0, 14), m])}
                className="px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
              >
                + {m.name}
              </button>
            ))}
          </div>

          {/* Medication rows */}
          <div className="space-y-3">
            {medications.map((med, idx) => (
              <div key={idx} className="p-3.5 border border-slate-200 rounded-lg space-y-2.5 bg-slate-50/50">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    required
                    placeholder="Dénomination (DCI / spécialité)"
                    value={med.name}
                    onChange={(e) => handleUpdateMed(idx, { name: e.target.value })}
                    className="sm:col-span-6 h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  />
                  <input
                    required
                    placeholder="Dosage"
                    value={med.dosage}
                    onChange={(e) => handleUpdateMed(idx, { dosage: e.target.value })}
                    className="sm:col-span-3 h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  />
                  <input
                    required
                    placeholder="Durée"
                    value={med.duration}
                    onChange={(e) => handleUpdateMed(idx, { duration: e.target.value })}
                    className="sm:col-span-3 h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    required
                    placeholder="Posologie détaillée"
                    value={med.frequency}
                    onChange={(e) => handleUpdateMed(idx, { frequency: e.target.value })}
                    className="flex-1 min-w-[200px] h-9 px-3 text-xs border border-slate-200 rounded-md bg-white"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer px-2">
                    <input
                      type="checkbox"
                      checked={med.renewable}
                      onChange={(e) => handleUpdateMed(idx, { renewable: e.target.checked })}
                    />
                    Renouvelable
                  </label>
                  {medications.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveMed(idx)}
                      aria-label="Retirer ce médicament"
                      className="p-2 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={handleAddMedication}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter une ligne de prescription
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Recommandations générales</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full p-2.5 text-xs border border-slate-200 rounded-lg"
            />
          </div>

          <SignaturePad
            value={signatureData}
            onChange={setSignatureData}
            height={116}
            label="Signature électronique du praticien"
          />

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="btn-vivid px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving
                ? 'Émission...'
                : signatureData
                  ? 'Signer et émettre l’ordonnance'
                  : 'Enregistrer en brouillon'}
            </button>
          </div>
        </form>
      </div>

      {/* Right: Printable preview & archive */}
      <div className="xl:col-span-5 space-y-6">
        {previewRx && (
          <div className="print-area bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="font-display text-base font-bold text-slate-900">
                  {previewRx.practitionerName}
                </p>
                <p className="text-[11px] font-mono text-slate-500">N° CNOM {previewRx.rpps}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Cabinet médical ClairMedecine.Medded.dz · Alger</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-mono font-semibold text-slate-800">{previewRx.prescriptionNumber}</p>
                <p className="text-[11px] text-slate-500">{previewRx.dateLabel}</p>
              </div>
            </div>

            <div>
              <p className="text-[11px] text-slate-500">Ordonnance délivrée pour :</p>
              <p className="text-sm font-semibold text-slate-900">{previewRx.patientName}</p>
            </div>

            <div className="space-y-3 py-2 border-y border-slate-100">
              {previewRx.medications.map((m, i) => (
                <div key={i} className="text-xs">
                  <p className="font-semibold text-slate-900">
                    {m.name} {m.dosage}
                    {m.renewable ? ' (Renouvelable)' : ''}
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    {m.frequency} · Pendant {m.duration}
                  </p>
                </div>
              ))}
            </div>

            {previewRx.instructions && (
              <p className="text-xs text-slate-600 italic">{previewRx.instructions}</p>
            )}

            <div className="flex items-end justify-between pt-3">
              <div className="text-[10px] font-mono text-slate-500 space-y-0.5">
                <p className="flex items-center gap-1 text-teal-700 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Empreinte de vérification
                </p>
                <p>{previewRx.verificationHash || 'Non signée'}</p>
              </div>
              {previewRx.signatureData && (
                <img
                  src={previewRx.signatureData}
                  alt="Signature électronique du praticien"
                  className="h-12 object-contain"
                />
              )}
            </div>

            <div className="no-print pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimer / PDF
              </button>
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Ordonnances émises ({prescriptions.length})
            </h3>
          </div>
          {prescriptions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">Aucune ordonnance enregistrée.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {prescriptions.map((rx) => (
                <div key={rx.id} className="px-5 py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-800">{rx.prescriptionNumber}</span>
                    <span className={`font-medium ${PRESCRIPTION_STATUS_TONE[rx.status]}`}>
                      {PRESCRIPTION_STATUS_LABELS[rx.status]}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900">{rx.patientName}</p>
                  <p className="text-[11px] text-slate-500">
                    {rx.dateLabel} · {rx.practitionerName} · {rx.medications.length} ligne(s)
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setPreviewRx(rx)}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                    >
                      Aperçu / Imprimer
                    </button>
                    {rx.status === 'signee' && (
                      <button
                        type="button"
                        onClick={() => handleMarkDelivered(rx)}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Marquer délivrée
                      </button>
                    )}
                    {rx.status === 'brouillon' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(rx)}
                        className="text-xs font-medium text-rose-600 hover:text-rose-800 cursor-pointer"
                      >
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
