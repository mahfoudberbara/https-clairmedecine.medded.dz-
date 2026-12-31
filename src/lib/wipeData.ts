import {
  collection,
  getDocs,
  query,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export interface WipeResult {
  deletedCount: number;
  byCollection: Record<string, number>;
}

async function deleteRefsInBatches(refs: DocumentReference[]): Promise<number> {
  const CHUNK_SIZE = 400;
  let total = 0;
  for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const chunk = refs.slice(i, i + CHUNK_SIZE);
    chunk.forEach((ref) => batch.delete(ref));
    await batch.commit();
    total += chunk.length;
  }
  return total;
}

export async function wipeEntireDatabase(params: {
  ownerId: string;
  isAdmin: boolean;
  includeLicenses?: boolean;
}): Promise<WipeResult> {
  const { ownerId, isAdmin, includeLicenses = false } = params;
  const byCollection: Record<string, number> = {};
  let totalDeleted = 0;

  try {
    // 1. Delete patients' nested dmpEntries subcollections first
    const patientsQuery = isAdmin
      ? query(collection(db, 'patients'))
      : query(collection(db, 'patients'), where('ownerId', '==', ownerId));
    const patientsSnap = await getDocs(patientsQuery);

    const dmpRefs: DocumentReference[] = [];
    for (const pDoc of patientsSnap.docs) {
      const dmpQuery = isAdmin
        ? query(collection(db, 'patients', pDoc.id, 'dmpEntries'))
        : query(collection(db, 'patients', pDoc.id, 'dmpEntries'), where('ownerId', '==', ownerId));
      const dmpSnap = await getDocs(dmpQuery);
      dmpSnap.docs.forEach((d) => dmpRefs.push(d.ref));
    }
    if (dmpRefs.length > 0) {
      const count = await deleteRefsInBatches(dmpRefs);
      byCollection['dmpEntries'] = count;
      totalDeleted += count;
    }

    // 2. Delete top-level clinic collections
    const collectionsToWipe = [
      'teleconsultMessages',
      'reminders',
      'invoices',
      'prescriptions',
      'appointments',
      'patients',
      'practitioners',
      'auditLogs',
    ];

    for (const colName of collectionsToWipe) {
      const q = isAdmin
        ? query(collection(db, colName))
        : query(collection(db, colName), where('ownerId', '==', ownerId));
      const snap = await getDocs(q);
      if (snap.empty) {
        byCollection[colName] = 0;
        continue;
      }
      const refs = snap.docs.map((d) => d.ref);
      const count = await deleteRefsInBatches(refs);
      byCollection[colName] = count;
      totalDeleted += count;
    }

    // 3. Optionally delete issued mono-cabinet licenses (admin only)
    if (isAdmin && includeLicenses) {
      const licSnap = await getDocs(query(collection(db, 'cabinetLicenses')));
      if (!licSnap.empty) {
        const count = await deleteRefsInBatches(licSnap.docs.map((d) => d.ref));
        byCollection['cabinetLicenses'] = count;
        totalDeleted += count;
      } else {
        byCollection['cabinetLicenses'] = 0;
      }
    }

    return { deletedCount: totalDeleted, byCollection };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'wipeEntireDatabase');
  }
}
