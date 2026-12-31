import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatFullDateLabel,
  formatNowTimestampLabel,
  getDateOffsetISO,
  getTodayISO,
  PRACTITIONER_ASSETS,
  sha256Hex,
} from './clinicUtils';

async function loadExistingIds(path: string, ownerId: string): Promise<Set<string>> {
  const snap = await getDocs(
    query(collection(db, path), where('ownerId', '==', ownerId), limit(100))
  );
  return new Set(snap.docs.map((d) => d.id));
}

export async function seedClinicDemoData(ownerId: string, actorName: string): Promise<void> {
  const today = getTodayISO();
  const tomorrow = getDateOffsetISO(1);
  const inTwoDays = getDateOffsetISO(2);
  const yesterday = getDateOffsetISO(-1);
  const dateLabel = formatFullDateLabel();
  const nowLabel = formatNowTimestampLabel();

  // Namespace Algérie isolé par compte utilisateur
  const ns = `dz${ownerId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)}`;

  const pracIds = {
    khelifi: `prac-${ns}-khelifi`,
    benali: `prac-${ns}-benali`,
    mansouri: `prac-${ns}-mansouri`,
  };

  const patIds = {
    boudiaf: `pat-${ns}-boudiaf`,
    meziane: `pat-${ns}-meziane`,
    hamidi: `pat-${ns}-hamidi`,
    toumi: `pat-${ns}-toumi`,
  };

  const rdvIds = {
    r1: `rdv-${ns}-1`,
    r2: `rdv-${ns}-2`,
    r3: `rdv-${ns}-3`,
    r4: `rdv-${ns}-4`,
    r5: `rdv-${ns}-5`,
    r6: `rdv-${ns}-6`,
  };

  // Batch 1: Praticiens algériens + Patients CNAS/CASNOS
  try {
    const [existingPract, existingPat] = await Promise.all([
      loadExistingIds('practitioners', ownerId),
      loadExistingIds('patients', ownerId),
    ]);
    const batch1 = writeBatch(db);
    let batch1Ops = 0;

    const practitioners = [
      {
        id: pracIds.khelifi,
        name: 'Dr. Meriem Khelifi',
        specialty: 'Médecine générale',
        rpps: '16-04829',
        room: 'Cabinet 1 · Hydra',
        avatarUrl: PRACTITIONER_ASSETS.claire,
        color: '#059669',
      },
      {
        id: pracIds.benali,
        name: 'Dr. Amine Benali',
        specialty: 'Cardiologie',
        rpps: '16-03174',
        room: 'Cabinet 2 · Hydra',
        avatarUrl: PRACTITIONER_ASSETS.karim,
        color: '#2563EB',
      },
      {
        id: pracIds.mansouri,
        name: 'Dr. Sarah Mansouri',
        specialty: 'Pédiatrie',
        rpps: '16-05912',
        room: 'Cabinet 3 · Hydra',
        avatarUrl: PRACTITIONER_ASSETS.sophie,
        color: '#0D9488',
      },
    ];

    for (const p of practitioners) {
      if (existingPract.has(p.id)) continue;
      batch1.set(doc(collection(db, 'practitioners'), p.id), {
        ownerId,
        name: p.name,
        specialty: p.specialty,
        rpps: p.rpps,
        room: p.room,
        avatarUrl: p.avatarUrl,
        color: p.color,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1Ops += 1;
    }

    const patients = [
      {
        id: patIds.boudiaf,
        firstName: 'Inès',
        lastName: 'Boudiaf',
        birthDate: '1989-04-14',
        gender: 'F',
        phone: '05 52 18 90 34',
        email: 'ines.boudiaf@exemple.dz',
        nirMasked: '89 16 04 •••• 42',
        nirLast4: '42',
        mutuelle: 'CNAS Alger-Centre (80 %)',
        bloodType: 'A+',
        allergies: ['Pénicilline', 'Pollen de cyprès'],
        medicalHistory: 'Asthme allergique intermittent. Suivi annuel régulier au cabinet (Alger).',
        currentTreatments: 'Ventoline 100 µg à la demande',
        weightKg: 61,
        heightCm: 167,
        bloodPressure: '118/76',
        heartRate: 68,
        consentDmp: true,
        consentSms: true,
        consentPush: true,
        consentTeleconsult: true,
      },
      {
        id: patIds.meziane,
        firstName: 'Karim',
        lastName: 'Meziane',
        birthDate: '1973-11-03',
        gender: 'M',
        phone: '06 61 31 05 18',
        email: 'karim.meziane@exemple.dz',
        nirMasked: '73 31 11 •••• 17',
        nirLast4: '17',
        mutuelle: 'CASNOS Alger (ALD 100 %)',
        bloodType: 'O+',
        allergies: ['AINS (ibuprofène)'],
        medicalHistory: 'Hypertension artérielle essentielle et diabète de type 2 suivis depuis 2020.',
        currentTreatments: 'Amlodipine 5 mg 1 cp/j · Metformine 850 mg 2 cp/j',
        weightKg: 82,
        heightCm: 178,
        bloodPressure: '132/84',
        heartRate: 74,
        consentDmp: true,
        consentSms: true,
        consentPush: false,
        consentTeleconsult: true,
      },
      {
        id: patIds.hamidi,
        firstName: 'Amina',
        lastName: 'Hamidi',
        birthDate: '1994-07-22',
        gender: 'F',
        phone: '07 70 22 47 89',
        email: 'amina.hamidi@exemple.dz',
        nirMasked: '94 25 07 •••• 88',
        nirLast4: '88',
        mutuelle: 'CNAS Constantine (80 %)',
        bloodType: 'B+',
        allergies: [],
        medicalHistory: 'Céphalées de tension occasionnelles. Aucun antécédent chirurgical majeur.',
        currentTreatments: 'Magnésium B6 1 cp matin et soir',
        weightKg: 58,
        heightCm: 164,
        bloodPressure: '115/72',
        heartRate: 64,
        consentDmp: true,
        consentSms: true,
        consentPush: true,
        consentTeleconsult: true,
      },
      {
        id: patIds.toumi,
        firstName: 'Rayan',
        lastName: 'Toumi',
        birthDate: '2021-02-19',
        gender: 'M',
        phone: '05 58 93 62 05',
        email: 'famille.toumi@exemple.dz',
        nirMasked: '21 06 02 •••• 63',
        nirLast4: '63',
        mutuelle: 'CNAS Béjaïa (80 %)',
        bloodType: 'O-',
        allergies: [],
        medicalHistory: 'Suivi pédiatrique normal. Calendrier vaccinal algérien (PCH/DTCoq) à jour.',
        currentTreatments: 'Vitamine D3 400 UI/j',
        weightKg: 17.4,
        heightCm: 106,
        bloodPressure: '96/60',
        heartRate: 92,
        consentDmp: true,
        consentSms: true,
        consentPush: true,
        consentTeleconsult: false,
      },
    ];

    for (const pt of patients) {
      if (existingPat.has(pt.id)) continue;
      batch1.set(doc(collection(db, 'patients'), pt.id), {
        ownerId,
        firstName: pt.firstName,
        lastName: pt.lastName,
        birthDate: pt.birthDate,
        gender: pt.gender,
        phone: pt.phone,
        email: pt.email,
        nirMasked: pt.nirMasked,
        nirLast4: pt.nirLast4,
        mutuelle: pt.mutuelle,
        bloodType: pt.bloodType,
        allergies: pt.allergies,
        medicalHistory: pt.medicalHistory,
        currentTreatments: pt.currentTreatments,
        weightKg: pt.weightKg,
        heightCm: pt.heightCm,
        bloodPressure: pt.bloodPressure,
        heartRate: pt.heartRate,
        consentDmp: pt.consentDmp,
        consentSms: pt.consentSms,
        consentPush: pt.consentPush,
        consentTeleconsult: pt.consentTeleconsult,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1Ops += 1;
    }

    if (batch1Ops > 0) {
      await batch1.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedClinicDemoData/batch1');
  }

  // Batch 2: DMP, Rendez-vous, Ordonnances, Factures en DA (DZD), Rappels, Journal Loi 18-07
  try {
    const [
      existingDmp1,
      existingDmp2,
      existingAppt,
      existingRx,
      existingInv,
      existingRem,
      existingLogs,
    ] = await Promise.all([
      loadExistingIds(`patients/${patIds.boudiaf}/dmpEntries`, ownerId),
      loadExistingIds(`patients/${patIds.meziane}/dmpEntries`, ownerId),
      loadExistingIds('appointments', ownerId),
      loadExistingIds('prescriptions', ownerId),
      loadExistingIds('invoices', ownerId),
      loadExistingIds('reminders', ownerId),
      loadExistingIds('auditLogs', ownerId),
    ]);
    const batch2 = writeBatch(db);
    let batch2Ops = 0;

    const dmp1Id = `dmp-${ns}-1`;
    if (!existingDmp1.has(dmp1Id)) {
      batch2.set(doc(collection(db, 'patients', patIds.boudiaf, 'dmpEntries'), dmp1Id), {
        ownerId,
        patientId: patIds.boudiaf,
        category: 'consultation',
        title: 'Bilan respiratoire annuel et renouvellement Chifa',
        practitionerName: 'Dr. Meriem Khelifi',
        dateLabel: '12/11/2026',
        subjective: 'Bonne tolérance globale, gêne discrète par temps humide à Alger.',
        objective: 'Auscultation pulmonaire claire, SpO2 99 %, TA 118/76 mmHg.',
        assessment: 'Asthme intermittent bien contrôlé.',
        plan: 'Poursuivre Ventoline à la demande, contrôle à 6 mois.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const dmp2Id = `dmp-${ns}-2`;
    if (!existingDmp2.has(dmp2Id)) {
      batch2.set(doc(collection(db, 'patients', patIds.meziane, 'dmpEntries'), dmp2Id), {
        ownerId,
        patientId: patIds.meziane,
        category: 'bilan',
        title: 'ECG de contrôle, HbA1c et bilan lipidique',
        practitionerName: 'Dr. Amine Benali',
        dateLabel: '04/12/2026',
        subjective: 'Aucune douleur thoracique ni dyspnée signalée.',
        objective: 'Rythme sinusal régulier 74 bpm, HbA1c 6,8 %, TA 132/84 mmHg.',
        assessment: 'HTA et diabète de type 2 stabilisés sous traitement.',
        plan: 'Maintien Amlodipine 5 mg + Metformine 850 mg, bilan de contrôle à 3 mois.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const appointments = [
      {
        id: rdvIds.r1,
        patientId: patIds.boudiaf,
        patientName: 'Inès Boudiaf',
        practitionerId: pracIds.khelifi,
        practitionerName: 'Dr. Meriem Khelifi',
        date: today,
        startTime: '09:30',
        durationMinutes: 20,
        reason: 'Renouvellement Chifa & suivi asthme',
        mode: 'teleconsultation',
        status: 'confirme',
        reminderSms: true,
        reminderPush: true,
        mobileBooked: true,
      },
      {
        id: rdvIds.r2,
        patientId: patIds.meziane,
        patientName: 'Karim Meziane',
        practitionerId: pracIds.benali,
        practitionerName: 'Dr. Amine Benali',
        date: today,
        startTime: '10:30',
        durationMinutes: 30,
        reason: 'Contrôle tensionnel & ECG annuel',
        mode: 'presentiel',
        status: 'en_attente',
        reminderSms: true,
        reminderPush: false,
        mobileBooked: false,
      },
      {
        id: rdvIds.r3,
        patientId: patIds.toumi,
        patientName: 'Rayan Toumi',
        practitionerId: pracIds.mansouri,
        practitionerName: 'Dr. Sarah Mansouri',
        date: today,
        startTime: '14:00',
        durationMinutes: 25,
        reason: 'Visite pédiatrique & rappel vaccinal',
        mode: 'presentiel',
        status: 'planifie',
        reminderSms: true,
        reminderPush: true,
        mobileBooked: true,
      },
      {
        id: rdvIds.r4,
        patientId: patIds.hamidi,
        patientName: 'Amina Hamidi',
        practitionerId: pracIds.khelifi,
        practitionerName: 'Dr. Meriem Khelifi',
        date: tomorrow,
        startTime: '11:00',
        durationMinutes: 20,
        reason: 'Lecture bilan sanguin (FNS, glycémie)',
        mode: 'teleconsultation',
        status: 'confirme',
        reminderSms: true,
        reminderPush: true,
        mobileBooked: true,
      },
      {
        id: rdvIds.r5,
        patientId: patIds.boudiaf,
        patientName: 'Inès Boudiaf',
        practitionerId: pracIds.khelifi,
        practitionerName: 'Dr. Meriem Khelifi',
        date: yesterday,
        startTime: '16:00',
        durationMinutes: 20,
        reason: 'Consultation préventive',
        mode: 'presentiel',
        status: 'termine',
        reminderSms: true,
        reminderPush: true,
        mobileBooked: false,
      },
      {
        id: rdvIds.r6,
        patientId: patIds.meziane,
        patientName: 'Karim Meziane',
        practitionerId: pracIds.benali,
        practitionerName: 'Dr. Amine Benali',
        date: inTwoDays,
        startTime: '15:30',
        durationMinutes: 30,
        reason: 'Interprétation holter tensionnel',
        mode: 'teleconsultation',
        status: 'planifie',
        reminderSms: true,
        reminderPush: false,
        mobileBooked: false,
      },
    ];

    for (const r of appointments) {
      const { id, ...fields } = r;
      if (existingAppt.has(id)) continue;
      batch2.set(doc(collection(db, 'appointments'), id), {
        ownerId,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const rxId = `rx-${ns}-1`;
    if (!existingRx.has(rxId)) {
      const rxHash = await sha256Hex(`ORD-DZ-2026-0142|${patIds.meziane}|${dateLabel}`);
      batch2.set(doc(collection(db, 'prescriptions'), rxId), {
        ownerId,
        patientId: patIds.meziane,
        patientName: 'Karim Meziane',
        practitionerName: 'Dr. Amine Benali',
        rpps: '16-03174',
        dateLabel,
        prescriptionNumber: 'ORD-DZ-2026-0142',
        medications: [
          {
            name: 'Amlodipine',
            dosage: '5 mg',
            frequency: '1 comprimé le matin',
            duration: '3 mois',
            renewable: true,
          },
          {
            name: 'Metformine',
            dosage: '850 mg',
            frequency: '1 comprimé au milieu des repas matin et soir',
            duration: '3 mois',
            renewable: true,
          },
          {
            name: 'Paracétamol',
            dosage: '1000 mg',
            frequency: '1 comprimé si douleur (max 3/j)',
            duration: '15 jours',
            renewable: false,
          },
        ],
        instructions: 'Ordonnance chronique remboursable CASNOS / Chifa. Éviter les AINS. Automesure tensionnelle 3 jours avant le contrôle.',
        allergyChecked: true,
        allergyAlertNote: 'Aucune incompatibilité détectée avec l’allergie AINS signalée.',
        verificationHash: rxHash,
        status: 'signee',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const inv1Id = `inv-${ns}-1`;
    if (!existingInv.has(inv1Id)) {
      const invHash = await sha256Hex(`FAC-DZ-2026-0891|${patIds.boudiaf}|1500`);
      batch2.set(doc(collection(db, 'invoices'), inv1Id), {
        ownerId,
        invoiceNumber: 'FAC-DZ-2026-0891',
        patientId: patIds.boudiaf,
        patientName: 'Inès Boudiaf',
        practitionerName: 'Dr. Meriem Khelifi',
        appointmentId: rdvIds.r5,
        dateLabel,
        actCode: 'CG',
        actLabel: 'Consultation médecine générale',
        amountTotal: 1500,
        amoPart: 1200,
        amcPart: 300,
        tiersPayant: true,
        paymentMethod: 'Carte Chifa / CIB',
        status: 'signee_payee',
        signatureHash: invHash,
        signedAtLabel: nowLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const inv2Id = `inv-${ns}-2`;
    if (!existingInv.has(inv2Id)) {
      batch2.set(doc(collection(db, 'invoices'), inv2Id), {
        ownerId,
        invoiceNumber: 'FAC-DZ-2026-0892',
        patientId: patIds.meziane,
        patientName: 'Karim Meziane',
        practitionerName: 'Dr. Amine Benali',
        appointmentId: rdvIds.r2,
        dateLabel,
        actCode: 'CS',
        actLabel: 'Consultation médecin spécialiste',
        amountTotal: 2500,
        amoPart: 2000,
        amcPart: 500,
        tiersPayant: false,
        paymentMethod: 'Edahabia / BaridiMob',
        status: 'emise',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const inv3Id = `inv-${ns}-3`;
    if (!existingInv.has(inv3Id)) {
      batch2.set(doc(collection(db, 'invoices'), inv3Id), {
        ownerId,
        invoiceNumber: 'FAC-DZ-2026-0893',
        patientId: patIds.hamidi,
        patientName: 'Amina Hamidi',
        practitionerName: 'Dr. Meriem Khelifi',
        appointmentId: rdvIds.r4,
        dateLabel,
        actCode: 'TC',
        actLabel: 'Téléconsultation médicale (vidéo)',
        amountTotal: 2000,
        amoPart: 1600,
        amcPart: 400,
        tiersPayant: true,
        paymentMethod: 'Edahabia / BaridiMob',
        status: 'brouillon',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const inv4Id = `inv-${ns}-4`;
    if (!existingInv.has(inv4Id)) {
      const invHash4 = await sha256Hex(`FAC-DZ-2026-0894|${patIds.toumi}|2000`);
      batch2.set(doc(collection(db, 'invoices'), inv4Id), {
        ownerId,
        invoiceNumber: 'FAC-DZ-2026-0894',
        patientId: patIds.toumi,
        patientName: 'Rayan Toumi',
        practitionerName: 'Dr. Sarah Mansouri',
        appointmentId: rdvIds.r3,
        dateLabel,
        actCode: 'CP',
        actLabel: 'Consultation pédiatrique',
        amountTotal: 2000,
        amoPart: 1600,
        amcPart: 400,
        tiersPayant: true,
        paymentMethod: 'Espèces',
        status: 'signee_payee',
        signatureHash: invHash4,
        signedAtLabel: nowLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const rem1Id = `rem-${ns}-1`;
    if (!existingRem.has(rem1Id)) {
      batch2.set(doc(collection(db, 'reminders'), rem1Id), {
        ownerId,
        patientId: patIds.boudiaf,
        patientName: 'Inès Boudiaf',
        appointmentId: rdvIds.r1,
        channel: 'sms',
        scheduleOffset: 'J-1',
        recipientMasked: '+213 •• •• 90 34',
        message: 'Rappel ClairMedecine.Medded.dz : votre téléconsultation avec Dr. Meriem Khelifi est confirmée demain à 09h30.',
        status: 'envoye_simule',
        sentAtLabel: nowLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const rem2Id = `rem-${ns}-2`;
    if (!existingRem.has(rem2Id)) {
      batch2.set(doc(collection(db, 'reminders'), rem2Id), {
        ownerId,
        patientId: patIds.hamidi,
        patientName: 'Amina Hamidi',
        appointmentId: rdvIds.r4,
        channel: 'push',
        scheduleOffset: 'H-2',
        recipientMasked: 'App Mobile Android',
        message: 'Votre salle de téléconsultation s’ouvrira 10 minutes avant votre rendez-vous de 11h00.',
        status: 'planifie',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    const logId = `log-${ns}-init`;
    if (!existingLogs.has(logId)) {
      batch2.set(doc(collection(db, 'auditLogs'), logId), {
        ownerId,
        actorName: actorName.slice(0, 120),
        action: 'creation_patient',
        resourceType: 'Cabinet DZ',
        resourceId: `clinic-${ns}`,
        resourceLabel: 'Initialisation des données régime algérien (DZD / Chifa)',
        details: '4 dossiers patients CNAS/CASNOS, 3 praticiens (Alger) et factures en DA créés avec consentements Loi 18-07.',
        timestampLabel: nowLabel,
        createdAt: serverTimestamp(),
      });
      batch2Ops += 1;
    }

    if (batch2Ops > 0) {
      await batch2.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedClinicDemoData/batch2');
  }

  const msgId = `msg-${ns}-init-1`;
  try {
    const existingMsgs = await loadExistingIds('teleconsultMessages', ownerId);
    if (!existingMsgs.has(msgId)) {
      await setDoc(doc(collection(db, 'teleconsultMessages'), msgId), {
        ownerId,
        appointmentId: rdvIds.r1,
        senderRole: 'patient',
        senderName: 'Inès Boudiaf',
        text: 'Salam Docteur, je suis prête dans la salle d’attente virtuelle avec ma carte Chifa.',
        timestampLabel: '09:24',
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `teleconsultMessages/${msgId}`);
  }
}
