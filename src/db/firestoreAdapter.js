import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit as fsLimit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { firestoreDb, firebaseStorage } from '../firebase';
import { docIdForTable, docIdFromOnConflict, pickColumns, parseSelectSpec } from './docIds.js';
import { attachRelationEmbeds } from './relationEmbeds.js';
import { newUuid } from '../utils/uuid.js';
import {
  PACKAGING_HISTORY_COLLECTION,
  packagingHistoryContentKey,
} from '../utils/storeroomPackaging.js';
import { decideOpeningInventoryWrite } from '../utils/warehouseProductGroups.js';
import {
  attachQtyWriteOccupancy,
  executeStockOpTransaction,
  stockKey,
} from '../utils/storeroomInventoryAtomic.js';

const IN_CHUNK = 30;

function ok(data) {
  return { data, error: null };
}

function fail(message, code) {
  return { data: null, error: { message, code: code || 'firestore' } };
}

function compareValues(a, b) {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

function applyClientFilters(rows, filters, orExpr) {
  let out = rows;
  for (const filter of filters) {
    if (filter.op === 'eq') {
      out = out.filter((row) => row[filter.col] === filter.val || String(row[filter.col]) === String(filter.val));
    } else if (filter.op === 'in') {
      out = out.filter((row) => (filter.vals || []).some(
        (val) => val === row[filter.col] || String(val) === String(row[filter.col]),
      ));
    } else if (filter.op === 'gte') {
      out = out.filter((row) => compareValues(row[filter.col], filter.val) >= 0);
    } else if (filter.op === 'lte') {
      out = out.filter((row) => compareValues(row[filter.col], filter.val) <= 0);
    } else if (filter.op === 'gt') {
      out = out.filter((row) => compareValues(row[filter.col], filter.val) > 0);
    } else if (filter.op === 'lt') {
      out = out.filter((row) => compareValues(row[filter.col], filter.val) < 0);
    } else if (filter.op === 'neq') {
      out = out.filter((row) => row[filter.col] !== filter.val && String(row[filter.col]) !== String(filter.val));
    } else if (filter.op === 'is') {
      if (filter.val === null) {
        out = out.filter((row) => row[filter.col] == null || row[filter.col] === '');
      } else {
        out = out.filter((row) => row[filter.col] === filter.val || String(row[filter.col]) === String(filter.val));
      }
    } else if (filter.op === 'not') {
      if (filter.mode === 'is' && filter.val === null) {
        out = out.filter((row) => row[filter.col] != null && row[filter.col] !== '');
      } else if (filter.mode === 'eq') {
        out = out.filter((row) => row[filter.col] !== filter.val);
      }
    }
  }
  if (orExpr) {
    out = out.filter((row) => matchOrExpression(orExpr, row));
  }
  return out;
}

function matchOrExpression(expr, row) {
  return String(expr || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .some((part) => {
      if (part.endsWith('.not.is.null')) {
        const col = part.replace(/\.not\.is\.null$/, '');
        return row[col] != null && row[col] !== '';
      }
      if (part.endsWith('.is.null')) {
        const col = part.replace(/\.is\.null$/, '');
        return row[col] == null || row[col] === '';
      }
      const ilikeMatch = part.match(/^(.+)\.ilike\.(.+)$/);
      if (ilikeMatch) {
        const [, col, pattern] = ilikeMatch;
        const needle = String(pattern).replace(/^%+|%+$/g, '').toLowerCase();
        if (!needle) return true;
        return String(row[col] ?? '').toLowerCase().includes(needle);
      }
      const eqMatch = part.match(/^(.+)\.eq\.(.+)$/);
      if (eqMatch) {
        const [, col, val] = eqMatch;
        return row[col] === val || String(row[col]) === String(val);
      }
      return false;
    });
}

function sortRows(rows, orderSpec) {
  if (!orderSpec) return rows;
  const { col, ascending } = orderSpec;
  return [...rows].sort((a, b) => {
    const cmp = compareValues(a[col], b[col]);
    return ascending === false ? -cmp : cmp;
  });
}

async function fetchAllDocs(table) {
  const snap = await getDocs(collection(firestoreDb, table));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function buildServerQuery(table, filters, orderSpec, limitN) {
  const colRef = collection(firestoreDb, table);
  const constraints = [];
  for (const filter of filters) {
    if (filter.op === 'eq') {
      constraints.push(where(filter.col, '==', filter.val));
    } else if (filter.op === 'in' && filter.vals?.length) {
      constraints.push(where(filter.col, 'in', filter.vals.slice(0, IN_CHUNK)));
    } else if (filter.op === 'gte') {
      constraints.push(where(filter.col, '>=', filter.val));
    } else if (filter.op === 'lte') {
      constraints.push(where(filter.col, '<=', filter.val));
    } else if (filter.op === 'gt') {
      constraints.push(where(filter.col, '>', filter.val));
    } else if (filter.op === 'lt') {
      constraints.push(where(filter.col, '<', filter.val));
    } else if (filter.op === 'neq' || (filter.op === 'not' && filter.mode === 'eq')) {
      constraints.push(where(filter.col, '!=', filter.val));
    }
  }
  if (orderSpec) {
    constraints.push(orderBy(orderSpec.col, orderSpec.ascending === false ? 'desc' : 'asc'));
  }
  if (limitN != null) {
    constraints.push(fsLimit(limitN));
  }
  return query(colRef, ...constraints);
}

function findIdEqualityFilter(filters) {
  return (filters || []).find((f) => f.op === 'eq' && f.col === 'id') || null;
}

async function fetchRowsByDocumentId(table, id, extraFilters = [], orExpr = null) {
  const docId = String(id ?? '').trim();
  if (!docId) return [];
  const snap = await getDoc(doc(firestoreDb, table, docId));
  if (!snap.exists()) return [];
  const rows = [{ id: snap.id, ...snap.data() }];
  if (!extraFilters.length && !orExpr) return rows;
  return applyClientFilters(rows, extraFilters, orExpr);
}

function needsClientFiltering(filters, orExpr) {
  if (orExpr) return true;
  if (filters.some((f) => f.op === 'eq' && f.col === 'id')) return true;
  const inequality = filters.filter((f) => (
    ['gte', 'lte', 'gt', 'lt', 'neq'].includes(f.op)
    || (f.op === 'not' && f.mode === 'eq')
  ));
  return filters.some((f) => f.op === 'in' && (f.vals?.length || 0) > IN_CHUNK)
    || filters.some((f) => f.op === 'is')
    || filters.some((f) => f.op === 'not' && f.mode === 'is' && f.val === null)
    || inequality.length > 1;
}

class FirestoreSelectQuery {
  constructor(table) {
    this.table = table;
    this.filters = [];
    this.orExpr = null;
    this.orderSpec = null;
    this.limitN = null;
    this.offset = 0;
    this.selectSpec = '*';
    this.headOnly = false;
    this.countExact = false;
    this.wantSingle = false;
    this.wantMaybeSingle = false;
  }

  select(columns, opts = {}) {
    this.selectSpec = columns || '*';
    if (opts.head) this.headOnly = true;
    if (opts.count === 'exact') this.countExact = true;
    return this;
  }

  eq(col, val) {
    this.filters.push({ op: 'eq', col, val });
    return this;
  }

  in(col, vals) {
    this.filters.push({ op: 'in', col, vals: Array.isArray(vals) ? vals : [] });
    return this;
  }

  not(col, mode, val) {
    this.filters.push({ op: 'not', col, mode, val });
    return this;
  }

  is(col, val) {
    this.filters.push({ op: 'is', col, val });
    return this;
  }

  neq(col, val) {
    this.filters.push({ op: 'neq', col, val });
    return this;
  }

  gte(col, val) {
    this.filters.push({ op: 'gte', col, val });
    return this;
  }

  lte(col, val) {
    this.filters.push({ op: 'lte', col, val });
    return this;
  }

  gt(col, val) {
    this.filters.push({ op: 'gt', col, val });
    return this;
  }

  lt(col, val) {
    this.filters.push({ op: 'lt', col, val });
    return this;
  }

  or(expr) {
    this.orExpr = expr;
    return this;
  }

  order(col, opts = {}) {
    this.orderSpec = { col, ascending: opts.ascending !== false };
    return this;
  }

  limit(n) {
    this.limitN = n;
    return this;
  }

  range(from, to) {
    this.offset = from;
    this.limitN = to - from + 1;
    return this;
  }

  single() {
    this.wantSingle = true;
    return this;
  }

  maybeSingle() {
    this.wantMaybeSingle = true;
    return this;
  }

  async execute() {
    try {
      if (this.headOnly && this.countExact) {
        const idEqFilter = findIdEqualityFilter(this.filters);
        if (idEqFilter && !this.orExpr) {
          const extraFilters = this.filters.filter((f) => f !== idEqFilter);
          const rows = await fetchRowsByDocumentId(this.table, idEqFilter.val, extraFilters);
          return { data: null, error: null, count: rows.length };
        }
        if (needsClientFiltering(this.filters, this.orExpr) || this.filters.some((f) => f.op === 'in')) {
          const rows = applyClientFilters(await fetchAllDocs(this.table), this.filters, this.orExpr);
          return { data: null, error: null, count: rows.length };
        }
        const q = buildServerQuery(this.table, this.filters, null, null);
        const aggregate = await getCountFromServer(q);
        return { data: null, error: null, count: aggregate.data().count };
      }

      let rows;
      const idEqFilter = findIdEqualityFilter(this.filters);
      if (idEqFilter && !this.orExpr) {
        const extraFilters = this.filters.filter((f) => f !== idEqFilter);
        rows = await fetchRowsByDocumentId(this.table, idEqFilter.val, extraFilters);
        rows = sortRows(rows, this.orderSpec);
        if (this.offset) rows = rows.slice(this.offset);
        if (this.limitN != null) rows = rows.slice(0, this.limitN);
      } else if (needsClientFiltering(this.filters, this.orExpr)) {
        rows = applyClientFilters(await fetchAllDocs(this.table), this.filters, this.orExpr);
        rows = sortRows(rows, this.orderSpec);
        if (this.offset) rows = rows.slice(this.offset);
        if (this.limitN != null) rows = rows.slice(0, this.limitN);
      } else if (this.filters.some((f) => f.op === 'in' && (f.vals?.length || 0) > IN_CHUNK)) {
        const filter = this.filters.find((f) => f.op === 'in');
        const merged = [];
        const vals = filter.vals || [];
        for (let i = 0; i < vals.length; i += IN_CHUNK) {
          const chunkFilters = this.filters.map((f) => (
            f.op === 'in' ? { ...f, vals: vals.slice(i, i + IN_CHUNK) } : f
          ));
          const q = buildServerQuery(this.table, chunkFilters, this.orderSpec, null);
          const snap = await getDocs(q);
          merged.push(...snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        }
        const seen = new Set();
        rows = merged.filter((row) => {
          const id = row.id;
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        if (this.orExpr) {
          rows = rows.filter((row) => matchOrExpression(this.orExpr, row));
        }
        rows = sortRows(rows, this.orderSpec);
        if (this.offset) rows = rows.slice(this.offset);
        if (this.limitN != null) rows = rows.slice(0, this.limitN);
      } else {
        try {
          // Sort client-side so rows missing the order field (e.g. new products without created_at) still appear.
          const q = buildServerQuery(this.table, this.filters, this.orderSpec ? null : this.orderSpec, null);
          const snap = await getDocs(q);
          rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          if (this.orExpr) {
            rows = rows.filter((row) => matchOrExpression(this.orExpr, row));
          }
          if (this.orderSpec) {
            rows = sortRows(rows, this.orderSpec);
          }
          if (this.offset) rows = rows.slice(this.offset);
          if (this.limitN != null) rows = rows.slice(0, this.limitN);
        } catch {
          rows = applyClientFilters(await fetchAllDocs(this.table), this.filters, this.orExpr);
          rows = sortRows(rows, this.orderSpec);
          if (this.offset) rows = rows.slice(this.offset);
          if (this.limitN != null) rows = rows.slice(0, this.limitN);
        }
      }

      const parsedSelect = parseSelectSpec(this.selectSpec);
      if (parsedSelect.embeds.length) {
        rows = await attachRelationEmbeds(this.table, rows, parsedSelect.embeds);
      }
      rows = rows.map((row) => pickColumns(row, this.selectSpec, parsedSelect));

      if (this.wantSingle) {
        if (rows.length !== 1) return fail('JSON object requested, multiple (or no) rows returned', 'PGRST116');
        return ok(rows[0]);
      }
      if (this.wantMaybeSingle) {
        if (rows.length > 1) return fail('JSON object requested, multiple rows returned', 'PGRST116');
        return ok(rows[0] || null);
      }

      return ok(rows);
    } catch (err) {
      return fail(err?.message || String(err));
    }
  }

  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }
}

class FirestoreInsertQuery {
  constructor(table, rows, opts = {}) {
    this.table = table;
    this.rows = rows;
    this.opts = opts;
    this.selectSpec = null;
    this.wantSingle = false;
    this.wantMaybeSingle = false;
  }

  select(columns) {
    this.selectSpec = columns || '*';
    return this;
  }

  single() {
    this.wantSingle = true;
    return this;
  }

  maybeSingle() {
    this.wantMaybeSingle = true;
    return this;
  }

  async execute() {
    try {
      const list = Array.isArray(this.rows) ? this.rows : [this.rows];
      const written = [];
      let batch = writeBatch(firestoreDb);
      let batchCount = 0;

      const flush = async () => {
        if (!batchCount) return;
        await batch.commit();
        batch = writeBatch(firestoreDb);
        batchCount = 0;
      };

      const nowIso = new Date().toISOString();
      for (const row of list) {
        const payload = { ...row };
        if (payload.id == null || payload.id === '') {
          payload.id = newUuid();
        }
        if (payload.created_at == null || payload.created_at === '') {
          payload.created_at = nowIso;
        }
        if (payload.updated_at == null || payload.updated_at === '') {
          payload.updated_at = nowIso;
        }
        const id = docIdForTable(this.table, payload);
        const ref = doc(firestoreDb, this.table, id);
        batch.set(ref, payload, { merge: Boolean(this.opts.onConflict) });
        written.push({ ...payload, id: payload.id ?? id });
        batchCount += 1;
        if (batchCount >= 400) await flush();
      }
      await flush();

      if (this.opts.returning === 'minimal') {
        return ok(null);
      }

      let rows = written;
      if (this.selectSpec) {
        const parsedSelect = parseSelectSpec(this.selectSpec);
        rows = written.map((row) => pickColumns(row, this.selectSpec, parsedSelect));
      }

      if (this.wantSingle) {
        if (rows.length !== 1) {
          return fail('JSON object requested, multiple (or no) rows returned', 'PGRST116');
        }
        return ok(rows[0]);
      }
      if (this.wantMaybeSingle) {
        if (rows.length > 1) {
          return fail('JSON object requested, multiple rows returned', 'PGRST116');
        }
        return ok(rows[0] || null);
      }

      return ok(rows);
    } catch (err) {
      return fail(err?.message || String(err));
    }
  }

  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }
}

class FirestoreUpdateQuery {
  constructor(table, patch) {
    this.table = table;
    this.patch = patch;
    this.filters = [];
    this.selectSpec = null;
    this.wantSingle = false;
    this.wantMaybeSingle = false;
  }

  eq(col, val) {
    this.filters.push({ op: 'eq', col, val });
    return this;
  }

  in(col, vals) {
    this.filters.push({ op: 'in', col, vals: Array.isArray(vals) ? vals : [] });
    return this;
  }

  select(columns) {
    this.selectSpec = columns || '*';
    return this;
  }

  single() {
    this.wantSingle = true;
    return this;
  }

  maybeSingle() {
    this.wantMaybeSingle = true;
    return this;
  }

  finalizeRows(rows) {
    let result = Array.isArray(rows) ? rows : [];
    if (this.selectSpec) {
      const parsedSelect = parseSelectSpec(this.selectSpec);
      result = result.map((row) => pickColumns(row, this.selectSpec, parsedSelect));
    }
    if (this.wantSingle) {
      if (result.length !== 1) {
        return fail('JSON object requested, multiple (or no) rows returned', 'PGRST116');
      }
      return ok(result[0]);
    }
    if (this.wantMaybeSingle) {
      if (result.length > 1) {
        return fail('JSON object requested, multiple rows returned', 'PGRST116');
      }
      return ok(result[0] || null);
    }
    return ok(result);
  }

  async execute() {
    try {
      if (this.filters.length === 1 && this.filters[0].op === 'eq' && this.filters[0].col === 'id') {
        const docId = String(this.filters[0].val);
        const ref = doc(firestoreDb, this.table, docId);
        const snap = await getDoc(ref);
        const existing = snap.exists() ? { id: docId, ...snap.data() } : { id: docId };
        await updateDoc(ref, this.patch);
        return this.finalizeRows([{ ...existing, ...this.patch }]);
      }
      const select = new FirestoreSelectQuery(this.table);
      select.filters = [...this.filters];
      const { data: rows, error } = await select.execute();
      if (error) return { data: null, error };
      const targets = Array.isArray(rows) ? rows : [];
      const updated = [];
      for (const row of targets) {
        const id = docIdForTable(this.table, row);
        await updateDoc(doc(firestoreDb, this.table, id), this.patch);
        updated.push({ ...row, ...this.patch });
      }
      return this.finalizeRows(updated);
    } catch (err) {
      return fail(err?.message || String(err));
    }
  }

  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }
}

class FirestoreDeleteQuery {
  constructor(table) {
    this.table = table;
    this.filters = [];
  }

  eq(col, val) {
    this.filters.push({ op: 'eq', col, val });
    return this;
  }

  in(col, vals) {
    this.filters.push({ op: 'in', col, vals: Array.isArray(vals) ? vals : [] });
    return this;
  }

  async execute() {
    try {
      if (this.filters.length === 1 && this.filters[0].op === 'eq' && this.filters[0].col === 'id') {
        const docId = String(this.filters[0].val);
        await deleteDoc(doc(firestoreDb, this.table, docId));
        return ok(null);
      }
      const select = new FirestoreSelectQuery(this.table);
      select.filters = [...this.filters];
      const { data: rows, error } = await select.execute();
      if (error) return { data: null, error };
      for (const row of rows || []) {
        const id = docIdForTable(this.table, row);
        await deleteDoc(doc(firestoreDb, this.table, id));
      }
      return ok(null);
    } catch (err) {
      return fail(err?.message || String(err));
    }
  }

  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }
}

class FirestoreUpsertQuery {
  constructor(table, rows, opts = {}) {
    this.table = table;
    this.rows = Array.isArray(rows) ? rows : [rows];
    this.onConflict = opts.onConflict || 'id';
    this.selectSpec = null;
    this.wantSingle = false;
    this.wantMaybeSingle = false;
  }

  select(columns) {
    this.selectSpec = columns || '*';
    return this;
  }

  single() {
    this.wantSingle = true;
    return this;
  }

  maybeSingle() {
    this.wantMaybeSingle = true;
    return this;
  }

  async execute() {
    try {
      const written = [];
      for (const row of this.rows) {
        const payload = attachQtyWriteOccupancy(this.table, row);
        const id = docIdFromOnConflict(payload, this.onConflict);
        await setDoc(doc(firestoreDb, this.table, id), payload, { merge: true });
        written.push({ ...payload, id: payload.id ?? id });
      }

      let rows = written;
      if (this.selectSpec) {
        const parsedSelect = parseSelectSpec(this.selectSpec);
        rows = written.map((row) => pickColumns(row, this.selectSpec, parsedSelect));
      }

      if (this.wantSingle) {
        if (rows.length !== 1) {
          return fail('JSON object requested, multiple (or no) rows returned', 'PGRST116');
        }
        return ok(rows[0]);
      }
      if (this.wantMaybeSingle) {
        if (rows.length > 1) {
          return fail('JSON object requested, multiple rows returned', 'PGRST116');
        }
        return ok(rows[0] || null);
      }

      return ok(rows);
    } catch (err) {
      return fail(err?.message || String(err));
    }
  }

  then(resolve, reject) {
    return this.execute().then(resolve, reject);
  }
}

function storagePublicUrl(bucket, objectPath) {
  const bucketName = String(process.env.REACT_APP_FIREBASE_STORAGE_BUCKET || bucket).trim();
  const encodedPath = encodeURIComponent(`${bucket}/${objectPath}`);
  return `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodedPath}?alt=media`;
}

function createStorageBucket(bucketName) {
  const root = firebaseStorage;
  return {
    async upload(objectPath, file, opts = {}) {
      try {
        const storageRef = ref(root, `${bucketName}/${objectPath}`);
        const bytes = file instanceof Blob ? file : new Blob([file]);
        await uploadBytes(storageRef, bytes, {
          contentType: opts.contentType || file?.type || 'application/octet-stream',
        });
        return { data: { path: objectPath }, error: null };
      } catch (err) {
        return { data: null, error: { message: err?.message || String(err) } };
      }
    },
    getPublicUrl(objectPath) {
      return { data: { publicUrl: storagePublicUrl(bucketName, objectPath) } };
    },
    async createSignedUrl(objectPath, _expiresSeconds, _opts = {}) {
      try {
        const storageRef = ref(root, `${bucketName}/${objectPath}`);
        const signedUrl = await getDownloadURL(storageRef);
        return { data: { signedUrl }, error: null };
      } catch (err) {
        return { data: null, error: { message: err?.message || String(err) } };
      }
    },
  };
}

function createAuthShim(getAuthApi) {
  return {
    async getSession() {
      const api = getAuthApi();
      const user = api.currentUser;
      if (!user) return { data: { session: null }, error: null };
      const token = await user.getIdToken();
      return {
        data: {
          session: {
            access_token: token,
            user: {
              id: user.uid,
              email: user.email,
              user_metadata: user.displayName ? { full_name: user.displayName } : {},
            },
          },
        },
        error: null,
      };
    },
    async refreshSession() {
      return this.getSession();
    },
    async signOut() {
      const api = getAuthApi();
      await api.signOut();
      return { error: null };
    },
    async getUser(token) {
      const api = getAuthApi();
      if (api.currentUser) {
        const u = api.currentUser;
        return {
          data: {
            user: {
              id: u.uid,
              email: u.email,
              user_metadata: u.displayName ? { full_name: u.displayName } : {},
            },
          },
          error: null,
        };
      }
      return { data: { user: null }, error: { message: 'No current user' } };
    },
    onAuthStateChange(callback) {
      const api = getAuthApi();
      const unsubscribe = api.onAuthStateChanged(async (user) => {
        if (!user) {
          callback('SIGNED_OUT', null);
          return;
        }
        const token = await user.getIdToken();
        callback('SIGNED_IN', {
          access_token: token,
          user: {
            id: user.uid,
            email: user.email,
            user_metadata: user.displayName ? { full_name: user.displayName } : {},
          },
        });
      });
      return { data: { subscription: { unsubscribe } } };
    },
  };
}

export function createFirestoreClient(getAuthApi) {
  const client = {
    schema() {
      return client;
    },
    from(table) {
      return {
        select: (columns, opts) => new FirestoreSelectQuery(table).select(columns, opts),
        insert: (rows, opts) => new FirestoreInsertQuery(table, rows, opts),
        update: (patch) => new FirestoreUpdateQuery(table, patch),
        delete: () => new FirestoreDeleteQuery(table),
        upsert: (rows, opts) => new FirestoreUpsertQuery(table, rows, opts),
      };
    },
    async commitPackagingAssemblyAndHistory({
      assemblyId,
      metadata,
      historyRecord,
      updatedAt,
      createRow,
      assemblyPatch,
      expectedPackagingFingerprint,
    } = {}) {
      const aid = String(assemblyId || '').trim();
      if (!aid) throw new Error('assembly_id is required');
      if (!historyRecord?.operation_id) {
        const { error } = await client.from('warehouse_assemblies').update({
          metadata,
          updated_at: updatedAt || new Date().toISOString(),
          ...(assemblyPatch || {}),
        }).eq('id', aid);
        if (error) throw new Error(error.message || 'Failed to update packaging');
        return { ok: true };
      }
      const {
        applyPackagingToStoreroomMetadata,
        packagingFingerprint,
        takePendingPackagingHistory,
      } = await import('../utils/storeroomPackaging.js');
      return runTransaction(firestoreDb, async (tx) => {
        const histRef = doc(firestoreDb, PACKAGING_HISTORY_COLLECTION, String(historyRecord.operation_id));
        const asmRef = doc(firestoreDb, 'warehouse_assemblies', aid);
        const histSnap = await tx.get(histRef);
        const asmSnap = await tx.get(asmRef);
        const existingHist = histSnap.exists() ? { id: histSnap.id, ...histSnap.data() } : null;
        const existingAsm = asmSnap.exists() ? { id: asmSnap.id, ...asmSnap.data() } : null;

        if (existingHist
          && packagingHistoryContentKey(existingHist) !== packagingHistoryContentKey(historyRecord)) {
          throw new Error('Packaging history operation id already used for a different configuration change.');
        }
        if (existingHist && existingAsm) {
          return { ok: true, duplicate: true, metadata: existingAsm.metadata };
        }

        const currentPkg = existingAsm?.metadata?.storeroom?.packaging;
        if (existingAsm && expectedPackagingFingerprint && currentPkg) {
          const liveFp = packagingFingerprint(currentPkg);
          if (liveFp && liveFp !== expectedPackagingFingerprint) {
            throw new Error('Packaging was changed by another user. Refresh and try again.');
          }
        }

        const snapMeta = existingAsm?.metadata && typeof existingAsm.metadata === 'object'
          ? existingAsm.metadata
          : (createRow?.metadata || metadata || {});
        const submitted = metadata && typeof metadata === 'object' ? metadata : {};
        const mergedIntent = {
          ...snapMeta,
          ...submitted,
          storeroom: {
            ...(snapMeta.storeroom && typeof snapMeta.storeroom === 'object' ? snapMeta.storeroom : {}),
            ...(submitted.storeroom && typeof submitted.storeroom === 'object' ? submitted.storeroom : {}),
          },
        };
        const mergedRaw = applyPackagingToStoreroomMetadata(mergedIntent, historyRecord.next, {
          assembly_id: aid,
          sku: historyRecord.sku,
          actor: historyRecord.actor,
          operation_id: historyRecord.operation_id,
          variation_id: historyRecord.variation_id,
        });
        const taken = takePendingPackagingHistory(mergedRaw);
        const now = updatedAt || new Date().toISOString();
        const nextPkg = historyRecord.next || taken.metadata?.storeroom?.packaging;
        const packagingLock = packagingFingerprint(nextPkg);
        const packagingCanonical = JSON.stringify(nextPkg || {});

        if (!existingHist) {
          tx.set(histRef, { id: historyRecord.operation_id, ...historyRecord });
        }
        if (createRow && !existingAsm) {
          tx.set(asmRef, {
            id: aid,
            ...createRow,
            metadata: taken.metadata,
            packaging_lock: packagingLock,
            packaging_canonical: packagingCanonical,
            updated_at: now,
          });
        } else if (existingAsm) {
          tx.update(asmRef, {
            ...(assemblyPatch || {}),
            metadata: taken.metadata,
            packaging_lock: packagingLock,
            packaging_canonical: packagingCanonical,
            updated_at: now,
          });
        } else {
          throw new Error('Material not found');
        }
        return { ok: true, duplicate: Boolean(existingHist) };
      });
    },
    storage: {
      from: (bucket) => createStorageBucket(bucket),
      async getBucket() {
        return { data: { name: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET }, error: null };
      },
      async createBucket() {
        return { data: null, error: null };
      },
    },
    rpc(name) {
      return Promise.resolve(fail(`Firestore backend does not support RPC "${name}" yet`));
    },
    channel() {
      const listeners = [];
      const channelObj = {
        _unsubs: [],
        on(event, params, callback) {
          if (event === 'firestore_changes' && params?.table && typeof callback === 'function') {
            listeners.push({ table: params.table, filter: params.filter, callback });
          }
          return channelObj;
        },
        subscribe() {
          listeners.forEach(({ table, filter, callback }) => {
            let colRef = collection(firestoreDb, table);
            const constraints = [];
            if (typeof filter === 'string' && filter.trim()) {
              const match = filter.trim().match(/^(\w+)=eq\.(.+)$/);
              if (match) {
                constraints.push(where(match[1], '==', match[2]));
              }
            }
            const q = constraints.length ? query(colRef, ...constraints) : colRef;
            const unsub = onSnapshot(q, () => {
              try { callback({}); } catch { /* ignore listener errors */ }
            });
            channelObj._unsubs.push(unsub);
          });
          return channelObj;
        },
      };
      return channelObj;
    },
    removeChannel(ch) {
      const unsubs = ch?._unsubs;
      if (Array.isArray(unsubs)) {
        unsubs.forEach((unsub) => {
          try { unsub(); } catch { /* ignore */ }
        });
      }
    },
    auth: createAuthShim(getAuthApi),
  };
  return client;
}

export async function getDocById(table, id) {
  const snap = await getDoc(doc(firestoreDb, table, String(id)));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

/** Atomic create: fails if the document id already exists (SKU reservation). */
export async function createDocIfAbsent(table, id, data) {
  const docId = String(id || '').trim();
  if (!docId) throw new Error('Document id is required');
  const ref = doc(firestoreDb, table, docId);
  try {
    await runTransaction(firestoreDb, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const err = new Error('ALREADY_EXISTS');
        err.code = 'already-exists';
        throw err;
      }
      tx.set(ref, { id: docId, ...data });
    });
    return { data: { id: docId, ...data }, error: null };
  } catch (err) {
    return fail(err?.message || String(err), err?.code || 'firestore');
  }
}

/** Atomic opening-stock write: skip if already applied, refuse overwrite of live inventory. */
export async function applyOpeningInventoryIfSafe({
  assemblyId,
  locationId,
  quantity,
  operationId,
  occupancy,
} = {}) {
  const aid = String(assemblyId || '').trim();
  const loc = String(locationId || '').trim();
  if (!aid || !loc) return fail('Product and location are required', 'invalid');
  const rowForId = { assembly_id: aid, location_id: loc };
  const docId = docIdForTable('warehouse_assembly_inventory', rowForId);
  const ref = doc(firestoreDb, 'warehouse_assembly_inventory', docId);
  try {
    const result = await runTransaction(firestoreDb, async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      const decision = decideOpeningInventoryWrite(existing, {
        assemblyId: aid,
        locationId: loc,
        quantity,
        operationId,
        occupancy,
      });
      if (decision.action === 'skip') return { skipped: true };
      if (decision.action === 'conflict') {
        const err = new Error(decision.message);
        err.code = 'opening-stock-conflict';
        err.currentQty = decision.currentQty;
        throw err;
      }
      tx.set(ref, { id: docId, ...decision.row }, { merge: true });
      return { skipped: false, wrote: true };
    });
    return { data: result, error: null };
  } catch (err) {
    return fail(err?.message || String(err), err?.code || 'firestore');
  }
}

export async function applyStoreroomStockOpsAtomic(args = {}) {
  if (typeof args.compute !== 'function') {
    return fail('Stock compute function is required', 'invalid');
  }
  try {
    const result = await runTransaction(firestoreDb, async (tx) => {
      const io = {
        async getOp(id) {
          const snap = await tx.get(doc(firestoreDb, 'warehouse_stock_operations', id));
          return snap.exists() ? snap.data() : null;
        },
        async setOp(id, payload) {
          tx.set(doc(firestoreDb, 'warehouse_stock_operations', id), payload);
        },
        async getQtyMap(keys) {
          const qtyMap = new Map();
          for (const k of keys || []) {
            const aid = String(k.assemblyId || k.assembly_id || '').trim();
            const loc = String(k.locationId || k.location_id || '').trim();
            if (!aid || !loc) continue;
            const rowForId = { assembly_id: aid, location_id: loc };
            const docId = docIdForTable('warehouse_assembly_inventory', rowForId);
            const snap = await tx.get(doc(firestoreDb, 'warehouse_assembly_inventory', docId));
            const data = snap.exists() ? snap.data() : null;
            qtyMap.set(stockKey(aid, loc), Math.max(0, Number(data?.quantity) || 0));
            if (!io.inventoryMeta) io.inventoryMeta = new Map();
            io.inventoryMeta.set(stockKey(aid, loc), {
              inventory_revision: Number(data?.inventory_revision) || 0,
              physical_occupancy: data?.physical_occupancy || null,
            });
          }
          return qtyMap;
        },
        async setInventory(writes) {
          const now = new Date().toISOString();
          for (const w of writes || []) {
            const rowForId = { assembly_id: w.assemblyId, location_id: w.locationId };
            const docId = docIdForTable('warehouse_assembly_inventory', rowForId);
            const occupancy = w.physical_occupancy && typeof w.physical_occupancy === 'object'
              ? w.physical_occupancy
              : { invalidated: true, inventory_revision: w.inventory_revision || 0, base_qty: w.quantity };
            tx.set(doc(firestoreDb, 'warehouse_assembly_inventory', docId), {
              id: docId,
              assembly_id: w.assemblyId,
              location_id: w.locationId,
              quantity: w.quantity,
              inventory_revision: w.inventory_revision || 0,
              physical_occupancy: occupancy,
              updated_at: now,
              ...(w.reason ? { last_stock_reason: String(w.reason).trim() } : {}),
            }, { merge: true });
          }
        },
        async getRelated(gets) {
          const related = {};
          for (const g of gets || []) {
            const id = String(g.id || '').trim();
            const table = String(g.table || '').trim();
            if (!id || !table) continue;
            const ref = doc(firestoreDb, table, id);
            const snap = await tx.get(ref);
            related[g.key || id] = { ref, id, table, data: snap.exists() ? { id, ...snap.data() } : null };
          }
          return related;
        },
        async setRelated(sets) {
          const now = new Date().toISOString();
          for (const s of sets || []) {
            const table = String(s.table || '').trim();
            const id = String(s.id || '').trim();
            if (!table || !id || !s.data) continue;
            tx.set(doc(firestoreDb, table, id), { ...s.data, updated_at: now }, { merge: true });
          }
        },
      };
      return executeStockOpTransaction(io, args);
    });
    return { data: result, error: null };
  } catch (err) {
    return fail(err?.message || String(err), err?.code || 'firestore');
  }
}
