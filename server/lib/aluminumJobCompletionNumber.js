import { getFirestore } from './firestoreDb.js';

const SEQ_DOC = 'aluminum_job_completion_number';
const PREFIX = 'WALM';

export function formatAluminumJobDocumentNumber(seq) {
  const n = Math.max(1, Number(seq) || 1);
  return `${PREFIX}${String(n).padStart(10, '0')}`;
}

export async function allocateAluminumJobDocumentNumber() {
  const db = getFirestore();
  if (!db) throw new Error('Firebase admin not configured');
  return db.runTransaction(async (tx) => {
    const seqRef = db.collection('_sequences').doc(SEQ_DOC);
    const seqSnap = await tx.get(seqRef);
    let value = 0;
    if (seqSnap.exists) {
      value = Number(seqSnap.data()?.value);
      if (!Number.isFinite(value)) value = 0;
    }
    const next = value + 1;
    tx.set(seqRef, { value: next, updated_at: new Date().toISOString() }, { merge: true });
    return formatAluminumJobDocumentNumber(next);
  });
}
