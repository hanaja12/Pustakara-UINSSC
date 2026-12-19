import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  AdminDashboardStats,
  BookItem,
  CategoryItem,
  DayOperationalConfig,
  LibrarySettings,
  LoanHistoryLog,
  LoanItemDetail,
  LoanRecord,
  LoanStatus,
  NotificationItem,
  OperationalStatus,
  StudyProgramItem,
  UserProfile,
  UserRole,
} from '../types.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import { SEED_BOOKS, SEED_CATEGORIES, SEED_SETTINGS, SEED_STUDY_PROGRAMS } from './seedData.ts';
import {
  calculateDueDate,
  calculateFine,
  calendarDaysUntilDue,
  evaluateOperationalStatus,
  formatJakartaDateLong,
  getJakartaParts,
} from './timeUtils.ts';

const SESSION_STORAGE_KEY = 'pustakara_uinssc_session_uid';
const SEED_VERSION = 2;

interface StoredUser extends UserProfile {
  password_hash: string;
  recovery_pin_hash: string;
  updated_at?: string;
}

interface StoredLoanItem extends LoanItemDetail {
  stock_deducted: number;
}

interface StoredLoan {
  id: number;
  loan_code: string;
  user_id: number;
  status: LoanStatus;
  requested_at: string;
  approved_at: string | null;
  ready_at: string | null;
  borrowed_at: string | null;
  due_at: string | null;
  returned_at: string | null;
  fine_amount: number;
  fine_status: 'Tidak ada denda' | 'Belum dibayar' | 'Sudah dibayar';
  fine_paid_at: string | null;
  notes: string | null;
  rejection_reason: string | null;
  processed_by: number | null;
  updated_at: string;
}

interface StoredBorrowerChange {
  id: number;
  loan_id: number;
  from_user_id: number;
  to_user_id: number;
  initiated_by_admin_id: number;
  status: 'Menunggu Konfirmasi' | 'Dikonfirmasi' | 'Ditolak' | 'Dibatalkan';
  reason: string;
  created_at: string;
  resolved_at: string | null;
}

interface StoredNotification extends NotificationItem {
  dedup_key: string | null;
}

interface CounterDoc {
  user: number;
  category: number;
  study_program: number;
  book: number;
  loan: number;
  loan_item: number;
  borrower_change: number;
  notification: number;
  history: number;
}

type CounterKey = keyof CounterDoc;

let memorySessionUserId: number | null = null;
let cachedSimulationOpen = false;
let seedPromise: Promise<void> | null = null;

// Pure TypeScript SHA-256 for browser-universal salted hashing (password & 6-digit recovery PIN)
function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const w = new Uint32Array(64);
  const rotr = (n: number, c: number) => (n >>> c) | (n << (32 - c));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] = view.getUint32(i + t * 4, false);
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

function createSalt(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return Math.random().toString(16).slice(2) + Date.now().toString(16);
}

function hashSecretClient(secret: string): string {
  const salt = createSalt();
  return `sha256:${salt}:${sha256Hex(`${salt}:${secret}`)}`;
}

function verifySecretClient(secret: string, stored: string): boolean {
  if (!stored) return false;
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'sha256') return false;
  const [, salt, hash] = parts;
  return sha256Hex(`${salt}:${secret}`) === hash;
}

function isValidRecoveryPin(pin: string): boolean {
  return /^\d{6}$/.test((pin || '').trim());
}

// Ephemeral session user ID (only stores active session UID in sessionStorage, NOT app data)
function getSessionUserId(): number | null {
  if (memorySessionUserId !== null) return memorySessionUserId;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const id = Number(raw);
      return Number.isInteger(id) && id > 0 ? id : null;
    }
  } catch {
    return memorySessionUserId;
  }
  return null;
}

function setSessionUserId(id: number | null): void {
  memorySessionUserId = id;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (id === null) {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, String(id));
      }
    }
  } catch {
    // Fallback remains in memory
  }
}

function stripSecrets(u: StoredUser): UserProfile {
  return {
    id: u.id,
    role: u.role,
    full_name: u.full_name,
    identifier: u.identifier,
    faculty: u.faculty,
    study_program: u.study_program,
    email: u.email || '',
    phone: u.phone || '',
    is_active: u.is_active,
    created_at: u.created_at,
  };
}

function formatRupiahLocal(amount: number): string {
  return `Rp${Number(amount || 0).toLocaleString('id-ID')}`;
}

function formatDateTimeWibLocal(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const datePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(':', '.');
  return `${datePart}, ${timePart} WIB`;
}

function buildEffectiveOperationalStatus(
  hours: DayOperationalConfig[],
  simulationOpen: boolean
): OperationalStatus {
  const base = evaluateOperationalStatus(hours);
  if (simulationOpen) {
    return {
      ...base,
      isOpenNow: true,
      isSimulationOpen: true,
      todayHoursLabel: 'Mode Simulasi Buka (Demo)',
      reason:
        'Mode Simulasi Jam Buka aktif — layanan pengajuan peminjaman dibuka untuk keperluan uji coba/demo.',
    };
  }
  return { ...base, isSimulationOpen: false };
}

function sanitizeSettingsForRules(settings: LibrarySettings): LibrarySettings {
  return {
    hours: settings.hours.slice(0, 7).map((h) => ({
      dayIndex: Number(h.dayIndex),
      dayName: String(h.dayName),
      isOpen: Boolean(h.isOpen),
      openTime: String(h.openTime || '08:00').slice(0, 5),
      closeTime: String(h.closeTime || '16:00').slice(0, 5),
    })),
    max_books_per_user: Math.max(1, Math.min(20, Math.floor(Number(settings.max_books_per_user)))),
    loan_duration_days: Math.max(1, Math.min(60, Math.floor(Number(settings.loan_duration_days)))),
    fine_per_book_per_day: Math.max(
      0,
      Math.min(100000, Math.floor(Number(settings.fine_per_book_per_day)))
    ),
    return_cutoff_time: String(settings.return_cutoff_time || '16:00').slice(0, 5),
    official_logo_data_url: settings.official_logo_data_url ?? null,
    simulation_open_mode: Boolean(settings.simulation_open_mode),
    updated_at: settings.updated_at || new Date().toISOString(),
  };
}

function getDefaultCounters(): CounterDoc {
  return {
    user: 1,
    category: SEED_CATEGORIES.length + 1,
    study_program: SEED_STUDY_PROGRAMS.length + 1,
    book: SEED_BOOKS.length + 1,
    loan: 1,
    loan_item: 1,
    borrower_change: 1,
    notification: 1,
    history: 1,
  };
}

async function allocateIds(
  counts: Partial<Record<CounterKey, number>>
): Promise<Partial<Record<CounterKey, number[]>>> {
  const countersRef = doc(db, 'meta', 'counters');
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(countersRef);
      const current: CounterDoc = snap.exists()
        ? { ...getDefaultCounters(), ...(snap.data() as Partial<CounterDoc>) }
        : getDefaultCounters();

      const next: CounterDoc = { ...current };
      const allocated: Partial<Record<CounterKey, number[]>> = {};

      (Object.keys(counts) as CounterKey[]).forEach((key) => {
        const qty = counts[key] || 0;
        if (qty <= 0) return;
        const start = Number(current[key] || 1);
        const ids: number[] = [];
        for (let i = 0; i < qty; i++) {
          ids.push(start + i);
        }
        allocated[key] = ids;
        next[key] = start + qty;
      });

      tx.set(countersRef, next);
      return allocated;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/counters');
  }
}

async function ensureFirestoreSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const seedRef = doc(db, 'meta', 'seed');
    try {
      const seedSnap = await getDoc(seedRef);
      if (seedSnap.exists() && seedSnap.data()?.seeded === true) {
        return;
      }

      const [existingCats, existingProdis, existingBooks, existingSettings, existingCounters] =
        await Promise.all([
          getDocs(collection(db, 'categories')),
          getDocs(collection(db, 'study_programs')),
          getDocs(collection(db, 'books')),
          getDoc(doc(db, 'settings', 'library')),
          getDoc(doc(db, 'meta', 'counters')),
        ]);

      const catIds = new Set(existingCats.docs.map((d) => d.id));
      const prodiIds = new Set(existingProdis.docs.map((d) => d.id));
      const bookIds = new Set(existingBooks.docs.map((d) => d.id));

      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);

      for (const cat of SEED_CATEGORIES) {
        if (catIds.has(String(cat.id))) continue;
        batch.set(doc(db, 'categories', String(cat.id)), {
          id: cat.id,
          name: cat.name,
          subfields: [...cat.subfields],
          description: cat.description,
          created_at: cat.created_at || nowIso,
        });
      }

      for (const sp of SEED_STUDY_PROGRAMS) {
        if (prodiIds.has(String(sp.id))) continue;
        batch.set(doc(db, 'study_programs', String(sp.id)), {
          id: sp.id,
          faculty: sp.faculty,
          name: sp.name,
          code: sp.code,
          created_at: sp.created_at || nowIso,
        });
      }

      for (const b of SEED_BOOKS) {
        if (bookIds.has(String(b.id))) continue;
        batch.set(doc(db, 'books', String(b.id)), {
          id: b.id,
          book_code: b.book_code,
          isbn: b.isbn,
          title: b.title,
          author: b.author,
          publisher: b.publisher,
          publish_year: b.publish_year,
          category_id: b.category_id,
          category_name: b.category_name || '-',
          subfield: b.subfield,
          study_program: b.study_program,
          classification_no: b.classification_no,
          shelf_location: b.shelf_location,
          total_stock: b.total_stock,
          available_stock: b.available_stock,
          cover_image: b.cover_image || 'svg:auto',
          description: b.description || '',
          borrow_count: b.borrow_count || 0,
          created_at: b.created_at || nowIso,
          updated_at: b.updated_at || nowIso,
        });
      }

      if (!existingSettings.exists()) {
        batch.set(
          doc(db, 'settings', 'library'),
          sanitizeSettingsForRules({
            ...SEED_SETTINGS,
            simulation_open_mode: false,
            updated_at: nowIso,
          })
        );
      }

      if (!existingCounters.exists()) {
        batch.set(doc(db, 'meta', 'counters'), getDefaultCounters());
      }

      batch.set(seedRef, {
        seeded: true,
        seed_version: SEED_VERSION,
        seeded_at: nowIso,
      });

      await batch.commit();
    } catch (err) {
      seedPromise = null;
      handleFirestoreError(err, OperationType.WRITE, 'meta/seed');
    }
  })();
  return seedPromise;
}

async function fetchSettings(): Promise<LibrarySettings> {
  const ref = doc(db, 'settings', 'library');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const defaults = sanitizeSettingsForRules({
        ...SEED_SETTINGS,
        simulation_open_mode: false,
        updated_at: new Date().toISOString(),
      });
      await setDoc(ref, defaults);
      cachedSimulationOpen = false;
      return defaults;
    }
    const data = snap.data() as LibrarySettings;
    cachedSimulationOpen = Boolean(data.simulation_open_mode);
    return {
      ...SEED_SETTINGS,
      ...data,
      official_logo_data_url: data.official_logo_data_url ?? null,
      simulation_open_mode: Boolean(data.simulation_open_mode),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/library');
  }
}

async function fetchAllCollection<T>(colName: string): Promise<T[]> {
  try {
    const snap = await getDocs(collection(db, colName));
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function fetchUserById(uid: number): Promise<StoredUser | null> {
  try {
    const snap = await getDoc(doc(db, 'users', String(uid)));
    return snap.exists() ? (snap.data() as StoredUser) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

async function requireActiveUser(): Promise<StoredUser> {
  const uid = getSessionUserId();
  if (uid === null) {
    throw new Error('Silakan masuk terlebih dahulu untuk melanjutkan.');
  }
  const user = await fetchUserById(uid);
  if (!user || user.is_active !== 1) {
    setSessionUserId(null);
    throw new Error('Sesi Anda telah berakhir. Silakan masuk kembali.');
  }
  return user;
}

async function requireAdminUser(): Promise<StoredUser> {
  const user = await requireActiveUser();
  if (user.role !== 'admin') {
    throw new Error('Anda tidak memiliki hak akses untuk membuka halaman atau fitur ini.');
  }
  return user;
}

function getActiveLoanItemCountFromArrays(
  loans: StoredLoan[],
  loanItems: StoredLoanItem[],
  userId: number
): number {
  const activeSet = new Set(['Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat']);
  const activeLoanIds = new Set(
    loans.filter((l) => l.user_id === userId && activeSet.has(l.status)).map((l) => l.id)
  );
  return loanItems.filter((li) => activeLoanIds.has(li.loan_id)).length;
}

function hydrateLoansList(
  rawLoans: StoredLoan[],
  users: StoredUser[],
  loanItems: StoredLoanItem[],
  historyLogs: LoanHistoryLog[],
  borrowerChanges: StoredBorrowerChange[]
): LoanRecord[] {
  return [...rawLoans]
    .sort((a, b) => b.id - a.id)
    .map((l) => {
      const u = users.find((usr) => usr.id === l.user_id);
      const items = loanItems.filter((li) => li.loan_id === l.id);
      const history = historyLogs
        .filter((h) => h.loan_id === l.id)
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          actor_name:
            h.actor_name || users.find((usr) => usr.id === h.actor_id)?.full_name || 'Sistem',
        }));

      const pendingRaw = borrowerChanges
        .filter((bc) => bc.loan_id === l.id && bc.status === 'Menunggu Konfirmasi')
        .sort((a, b) => b.id - a.id)[0];

      const pendingChange = pendingRaw
        ? {
            ...pendingRaw,
            from_user_name: users.find((x) => x.id === pendingRaw.from_user_id)?.full_name,
            to_user_name: users.find((x) => x.id === pendingRaw.to_user_id)?.full_name,
            to_user_identifier: users.find((x) => x.id === pendingRaw.to_user_id)?.identifier,
          }
        : null;

      return {
        id: l.id,
        loan_code: l.loan_code,
        user_id: l.user_id,
        borrower_name: u?.full_name || 'Pengguna',
        borrower_identifier: u?.identifier || '-',
        borrower_role: u?.role || 'mahasiswa',
        borrower_faculty: u?.faculty || '-',
        borrower_study_program: u?.study_program || '-',
        borrower_email: u?.email || '-',
        borrower_phone: u?.phone || '-',
        status: l.status,
        requested_at: l.requested_at,
        approved_at: l.approved_at ?? null,
        ready_at: l.ready_at ?? null,
        borrowed_at: l.borrowed_at ?? null,
        due_at: l.due_at ?? null,
        returned_at: l.returned_at ?? null,
        fine_amount: l.fine_amount,
        fine_status: l.fine_status,
        fine_paid_at: l.fine_paid_at ?? null,
        notes: l.notes ?? null,
        rejection_reason: l.rejection_reason ?? null,
        updated_at: l.updated_at,
        items,
        history,
        pending_change_request: pendingChange,
      };
    });
}

async function syncLoansAndNotificationsFirestore(targetUserId?: number): Promise<void> {
  const settings = await fetchSettings();
  const [users, loans, loanItems, notifications] = await Promise.all([
    fetchAllCollection<StoredUser>('users'),
    targetUserId
      ? getDocs(query(collection(db, 'loans'), where('user_id', '==', targetUserId))).then((s) =>
          s.docs.map((d) => d.data() as StoredLoan)
        )
      : fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
    targetUserId
      ? getDocs(
          query(collection(db, 'notifications'), where('user_id', '==', targetUserId))
        ).then((s) => s.docs.map((d) => d.data() as StoredNotification))
      : fetchAllCollection<StoredNotification>('notifications'),
  ]);

  const now = new Date();
  const nowIso = now.toISOString();
  const todayParts = getJakartaParts(now);

  const loanUpdates: Array<{ id: number; data: Record<string, unknown> }> = [];
  const itemUpdates: Array<{ id: number; data: Record<string, unknown> }> = [];
  const historyCreates: Array<Omit<LoanHistoryLog, 'id'>> = [];
  const notifCreates: Array<Omit<StoredNotification, 'id'>> = [];
  const existingDedupKeys = new Set(
    notifications.map((n) => n.dedup_key).filter((k): k is string => Boolean(k))
  );

  for (const loan of loans) {
    if ((loan.status !== 'Sedang Dipinjam' && loan.status !== 'Terlambat') || !loan.due_at) {
      continue;
    }

    const borrower = users.find((u) => u.id === loan.user_id);
    if (!borrower) continue;

    const items = loanItems.filter(
      (li) => li.loan_id === loan.id && (li.status === 'Sedang Dipinjam' || li.status === 'Terlambat')
    );
    if (items.length === 0) continue;

    const bookTitles = items.map((i) => i.title).join('; ').slice(0, 580);
    const dueDateStr = formatJakartaDateLong(loan.due_at);
    const dueTimeStr = `${settings.return_cutoff_time.replace(':', '.')} WIB`;

    const { daysLate, fineAmount } = calculateFine(
      loan.due_at,
      now,
      items.length,
      settings.fine_per_book_per_day
    );

    if (daysLate > 0) {
      const nextFineStatus =
        loan.fine_status === 'Sudah dibayar' ? 'Sudah dibayar' : 'Belum dibayar';

      if (
        loan.status !== 'Terlambat' ||
        loan.fine_amount !== fineAmount ||
        loan.fine_status !== nextFineStatus
      ) {
        if (loan.status !== 'Terlambat') {
          historyCreates.push({
            loan_id: loan.id,
            actor_id: null,
            actor_name: 'Sistem',
            action: 'Otomatis Terlambat',
            old_value: loan.status,
            new_value: 'Terlambat',
            detail: `Melewati batas pengembalian (${dueDateStr} ${dueTimeStr}). Terlambat ${daysLate} hari.`,
            created_at: nowIso,
          });
        }
        loanUpdates.push({
          id: loan.id,
          data: {
            status: 'Terlambat',
            fine_amount: fineAmount,
            fine_status: nextFineStatus,
            updated_at: nowIso,
          },
        });
        const perBookFine = daysLate * settings.fine_per_book_per_day;
        for (const it of items) {
          itemUpdates.push({
            id: it.id,
            data: { status: 'Terlambat', fine_amount: perBookFine },
          });
        }
      }

      const dedupKey = `Terlambat:${loan.id}:${todayParts.isoDate}`;
      if (!existingDedupKeys.has(dedupKey)) {
        existingDedupKeys.add(dedupKey);
        const fineLabel = `${formatRupiahLocal(fineAmount)} (${nextFineStatus})`;
        notifCreates.push({
          user_id: loan.user_id,
          loan_id: loan.id,
          type: 'Terlambat',
          dedup_key: dedupKey,
          title: `Keterlambatan Pengembalian (${loan.loan_code})`,
          message: `Peminjaman atas nama ${borrower.full_name} untuk buku "${bookTitles}" telah melewati batas pengembalian pada ${dueDateStr} pukul ${dueTimeStr}. Denda berjalan: ${fineLabel}.`.slice(
            0,
            980
          ),
          borrower_name: borrower.full_name,
          book_title: bookTitles,
          due_date_str: dueDateStr,
          due_time_str: dueTimeStr,
          remaining_info: `Terlambat ${daysLate} hari`,
          fine_info: fineLabel,
          is_read: 0,
          created_at: nowIso,
        });
      }
    } else {
      const daysDiff = calendarDaysUntilDue(todayParts.isoDate, loan.due_at);
      if (daysDiff === 2) {
        const key = `H-2:${loan.id}`;
        if (!existingDedupKeys.has(key)) {
          existingDedupKeys.add(key);
          notifCreates.push({
            user_id: loan.user_id,
            loan_id: loan.id,
            type: 'H-2',
            dedup_key: key,
            title: `Pengingat H-2 Pengembalian (${loan.loan_code})`,
            message: `Pengingat 2 hari sebelum batas pengembalian untuk ${borrower.full_name}. Harap mengembalikan buku "${bookTitles}" paling lambat ${dueDateStr} pukul ${dueTimeStr}.`.slice(
              0,
              980
            ),
            borrower_name: borrower.full_name,
            book_title: bookTitles,
            due_date_str: dueDateStr,
            due_time_str: dueTimeStr,
            remaining_info: '2 hari lagi sebelum jatuh tempo',
            fine_info: 'Tidak ada denda (Rp0)',
            is_read: 0,
            created_at: nowIso,
          });
        }
      } else if (daysDiff === 1) {
        const key = `H-1:${loan.id}`;
        if (!existingDedupKeys.has(key)) {
          existingDedupKeys.add(key);
          notifCreates.push({
            user_id: loan.user_id,
            loan_id: loan.id,
            type: 'H-1',
            dedup_key: key,
            title: `Pengingat H-1 Pengembalian (${loan.loan_code})`,
            message: `Besok adalah batas pengembalian buku "${bookTitles}" atas nama ${borrower.full_name} (${dueDateStr} pukul ${dueTimeStr}).`.slice(
              0,
              980
            ),
            borrower_name: borrower.full_name,
            book_title: bookTitles,
            due_date_str: dueDateStr,
            due_time_str: dueTimeStr,
            remaining_info: '1 hari lagi sebelum jatuh tempo',
            fine_info: 'Tidak ada denda (Rp0)',
            is_read: 0,
            created_at: nowIso,
          });
        }
      } else if (daysDiff === 0) {
        const key = `Hari H:${loan.id}`;
        if (!existingDedupKeys.has(key)) {
          existingDedupKeys.add(key);
          notifCreates.push({
            user_id: loan.user_id,
            loan_id: loan.id,
            type: 'Hari H',
            dedup_key: key,
            title: `Hari Terakhir Pengembalian (${loan.loan_code})`,
            message: `Hari ini adalah batas akhir pengembalian buku "${bookTitles}" untuk ${borrower.full_name} paling lambat pukul ${dueTimeStr}.`.slice(
              0,
              980
            ),
            borrower_name: borrower.full_name,
            book_title: bookTitles,
            due_date_str: dueDateStr,
            due_time_str: dueTimeStr,
            remaining_info: `Hari ini (batas pukul ${dueTimeStr})`,
            fine_info: 'Tidak ada denda jika dikembalikan sebelum batas waktu',
            is_read: 0,
            created_at: nowIso,
          });
        }
      }
    }
  }

  const usersToCheck = targetUserId
    ? users.filter((u) => u.id === targetUserId)
    : users;
  for (const user of usersToCheck) {
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') continue;
    const activeCount = getActiveLoanItemCountFromArrays(loans, loanItems, user.id);
    if (activeCount > settings.max_books_per_user) {
      const quotaKey = `QuotaExceeded:${user.id}:${activeCount}:${settings.max_books_per_user}`;
      if (!existingDedupKeys.has(quotaKey)) {
        existingDedupKeys.add(quotaKey);
        notifCreates.push({
          user_id: user.id,
          loan_id: null,
          type: 'Status',
          dedup_key: quotaKey,
          title: 'Melebihi Batas Maksimal Peminjaman',
          message: `Jumlah peminjaman aktif atas nama ${user.full_name} saat ini (${activeCount} buku) melebihi batas maksimal ${settings.max_books_per_user} buku. Harap segera mengembalikan buku yang telah dipinjam.`,
          borrower_name: user.full_name,
          book_title: `${activeCount} buku aktif`,
          due_date_str: '-',
          due_time_str: '-',
          remaining_info: `Melebihi batas (${activeCount}/${settings.max_books_per_user} buku)`,
          fine_info: 'Tidak dapat meminjam buku baru sampai kuota kembali tersedia',
          is_read: 0,
          created_at: nowIso,
        });
      }
    }
  }

  if (
    loanUpdates.length === 0 &&
    itemUpdates.length === 0 &&
    historyCreates.length === 0 &&
    notifCreates.length === 0
  ) {
    return;
  }

  const allocated =
    historyCreates.length > 0 || notifCreates.length > 0
      ? await allocateIds({
          history: historyCreates.length,
          notification: notifCreates.length,
        })
      : {};

  try {
    const batch = writeBatch(db);
    for (const lu of loanUpdates) {
      batch.update(doc(db, 'loans', String(lu.id)), lu.data);
    }
    for (const iu of itemUpdates) {
      batch.update(doc(db, 'loan_items', String(iu.id)), iu.data);
    }
    const hIds = allocated.history || [];
    historyCreates.forEach((h, idx) => {
      batch.set(doc(db, 'loan_history', String(hIds[idx])), {
        id: hIds[idx],
        loan_id: h.loan_id,
        actor_id: h.actor_id ?? null,
        actor_name: h.actor_name || 'Sistem',
        action: h.action,
        old_value: h.old_value ?? null,
        new_value: h.new_value ?? null,
        detail: h.detail.slice(0, 580),
        created_at: h.created_at,
      });
    });
    const nIds = allocated.notification || [];
    notifCreates.forEach((n, idx) => {
      batch.set(doc(db, 'notifications', String(nIds[idx])), {
        id: nIds[idx],
        user_id: n.user_id,
        loan_id: n.loan_id ?? null,
        type: n.type,
        dedup_key: n.dedup_key ?? null,
        title: n.title.slice(0, 195),
        message: n.message.slice(0, 980),
        borrower_name: n.borrower_name.slice(0, 115),
        book_title: n.book_title.slice(0, 580),
        due_date_str: n.due_date_str.slice(0, 75),
        due_time_str: n.due_time_str.slice(0, 38),
        remaining_info: n.remaining_info.slice(0, 155),
        fine_info: n.fine_info.slice(0, 155),
        is_read: n.is_read,
        created_at: n.created_at,
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'sync_loans_notifications');
  }
}

// ============================================================================
// SIMULATION OPEN MODE (PERSISTED IN FIRESTORE settings/library)
// ============================================================================
export function getSimulationOpenMode(): boolean {
  return cachedSimulationOpen;
}

export async function setSimulationOpenMode(enabled: boolean): Promise<OperationalStatus> {
  await ensureFirestoreSeeded();
  const settings = await fetchSettings();
  const updated = sanitizeSettingsForRules({
    ...settings,
    simulation_open_mode: enabled,
    updated_at: new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, 'settings', 'library'), updated);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'settings/library');
  }
  cachedSimulationOpen = enabled;
  return buildEffectiveOperationalStatus(updated.hours, enabled);
}

// ============================================================================
// PUBLIC BOOTSTRAP & CATALOG
// ============================================================================
export async function getPublicBootstrap() {
  await ensureFirestoreSeeded();

  const [settings, rawCategories, rawStudyPrograms, rawBooks] = await Promise.all([
    fetchSettings(),
    fetchAllCollection<CategoryItem>('categories'),
    fetchAllCollection<StudyProgramItem>('study_programs'),
    fetchAllCollection<BookItem>('books'),
  ]);

  const operationalStatus = buildEffectiveOperationalStatus(
    settings.hours,
    Boolean(settings.simulation_open_mode)
  );

  const categories = [...rawCategories]
    .sort((a, b) => a.id - b.id)
    .map((c) => ({
      ...c,
      book_count: rawBooks.filter((b) => b.category_id === c.id).length,
    }));

  const books = [...rawBooks]
    .map((b) => ({
      ...b,
      category_name:
        rawCategories.find((c) => c.id === b.category_id)?.name || b.category_name || '-',
    }))
    .sort((a, b) => b.publish_year - a.publish_year || b.id - a.id);

  const copies = rawBooks.reduce((s, b) => s + b.total_stock, 0);
  const available = rawBooks.reduce((s, b) => s + b.available_stock, 0);

  return {
    settings,
    operationalStatus,
    categories,
    studyPrograms: [...rawStudyPrograms].sort(
      (a, b) => a.faculty.localeCompare(b.faculty) || a.name.localeCompare(b.name)
    ),
    books,
    totals: {
      titles: rawBooks.length,
      copies,
      available,
    },
  };
}

// ============================================================================
// AUTHENTICATION, RECOVERY PIN & PASSWORD RESET
// ============================================================================
export async function getAdminStatus(): Promise<{
  adminClaimed: boolean;
  envPasscodeConfigured: boolean;
}> {
  await ensureFirestoreSeeded();
  try {
    const q = query(collection(db, 'users'), where('role', '==', 'admin'));
    const snap = await getDocs(q);
    return { adminClaimed: !snap.empty, envPasscodeConfigured: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function getCurrentSessionUser(): Promise<UserProfile | null> {
  await ensureFirestoreSeeded();
  const uid = getSessionUserId();
  if (uid === null) return null;

  const user = await fetchUserById(uid);
  if (!user || user.is_active !== 1) {
    setSessionUserId(null);
    return null;
  }

  if (user.role === 'mahasiswa' || user.role === 'dosen') {
    await syncLoansAndNotificationsFirestore(user.id);
    const [loans, loanItems] = await Promise.all([
      getDocs(query(collection(db, 'loans'), where('user_id', '==', user.id))).then((s) =>
        s.docs.map((d) => d.data() as StoredLoan)
      ),
      fetchAllCollection<StoredLoanItem>('loan_items'),
    ]);
    return {
      ...stripSecrets(user),
      active_loans_count: getActiveLoanItemCountFromArrays(loans, loanItems, user.id),
    };
  }

  return stripSecrets(user);
}

export async function claimAdmin(input: {
  full_name: string;
  identifier: string;
  recovery_pin: string;
  password: string;
  confirm_password: string;
}): Promise<UserProfile> {
  await ensureFirestoreSeeded();

  const existingAdmins = await getDocs(
    query(collection(db, 'users'), where('role', '==', 'admin'))
  );
  if (!existingAdmins.empty) {
    throw new Error('Akun pustakawan utama sudah diaktivasi sebelumnya.');
  }

  const cleanName = input.full_name?.trim() || '';
  const cleanId = input.identifier?.trim() || '';
  const cleanPin = (input.recovery_pin || '').trim();

  if (!cleanName || !cleanId || !input.password || input.password !== input.confirm_password) {
    throw new Error(
      'Lengkapi seluruh data pustakawan dan pastikan konfirmasi kata sandi cocok.'
    );
  }
  if (!isValidRecoveryPin(cleanPin)) {
    throw new Error('Kode PIN Pemulihan wajib terdiri dari tepat 6 digit angka.');
  }
  if (input.password.length < 8) {
    throw new Error('Kata sandi admin minimal 8 karakter.');
  }

  const users = await fetchAllCollection<StoredUser>('users');
  if (users.some((u) => u.identifier.toLowerCase() === cleanId.toLowerCase())) {
    throw new Error('NIP / NIM tersebut sudah terdaftar.');
  }

  const allocated = await allocateIds({ user: 1 });
  const newId = allocated.user![0];
  const now = new Date().toISOString();

  const newUser: StoredUser = {
    id: newId,
    role: 'admin',
    full_name: cleanName,
    identifier: cleanId,
    faculty: 'Unit Perpustakaan Pusat',
    study_program: 'Pustakawan Utama',
    email: '',
    phone: '',
    password_hash: hashSecretClient(input.password),
    recovery_pin_hash: hashSecretClient(cleanPin),
    is_active: 1,
    created_at: now,
  };

  try {
    await setDoc(doc(db, 'users', String(newId)), newUser);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newId}`);
  }

  setSessionUserId(newId);
  return stripSecrets(newUser);
}

export async function registerMember(input: {
  role: 'mahasiswa' | 'dosen' | string;
  full_name: string;
  identifier: string;
  faculty: string;
  study_program: string;
  recovery_pin: string;
  email?: string;
  phone?: string;
  password: string;
  confirm_password: string;
}): Promise<UserProfile> {
  await ensureFirestoreSeeded();

  if (input.role !== 'mahasiswa' && input.role !== 'dosen') {
    throw new Error('Pendaftaran umum hanya diperbolehkan untuk Mahasiswa dan Dosen.');
  }

  const cleanName = input.full_name?.trim() || '';
  const cleanId = input.identifier?.trim() || '';
  const cleanFaculty = input.faculty?.trim() || '';
  const cleanProdi = input.study_program?.trim() || '';
  const cleanPin = (input.recovery_pin || '').trim();

  if (!cleanName || !cleanId || !cleanFaculty || !cleanProdi || !input.password || !input.confirm_password) {
    throw new Error('Seluruh kolom formulir pendaftaran wajib diisi.');
  }
  if (!isValidRecoveryPin(cleanPin)) {
    throw new Error('Kode PIN Pemulihan wajib terdiri dari tepat 6 digit angka.');
  }
  if (input.password.length < 6) {
    throw new Error('Kata sandi minimal 6 karakter.');
  }
  if (input.password !== input.confirm_password) {
    throw new Error('Kata sandi dan konfirmasi kata sandi tidak cocok.');
  }

  const cleanEmail = input.email ? input.email.trim().toLowerCase() : '';
  const cleanPhone = input.phone ? input.phone.trim() : '';

  const users = await fetchAllCollection<StoredUser>('users');
  const conflict = users.find((u) => u.identifier.toLowerCase() === cleanId.toLowerCase());
  if (conflict) {
    throw new Error(
      `${input.role === 'mahasiswa' ? 'NIM' : 'NIP/NIDN'} tersebut sudah terdaftar di sistem.`
    );
  }

  const allocated = await allocateIds({ user: 1 });
  const newId = allocated.user![0];
  const now = new Date().toISOString();

  const newUser: StoredUser = {
    id: newId,
    role: input.role,
    full_name: cleanName,
    identifier: cleanId,
    faculty: cleanFaculty,
    study_program: cleanProdi,
    email: cleanEmail,
    phone: cleanPhone,
    password_hash: hashSecretClient(input.password),
    recovery_pin_hash: hashSecretClient(cleanPin),
    is_active: 1,
    created_at: now,
  };

  try {
    await setDoc(doc(db, 'users', String(newId)), newUser);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newId}`);
  }

  setSessionUserId(newId);
  return stripSecrets(newUser);
}

export async function loginUser(input: {
  account: string;
  password: string;
  expected_portal: 'member' | 'admin';
}): Promise<UserProfile> {
  await ensureFirestoreSeeded();

  const cleanAccount = (input.account || '').trim();
  if (!cleanAccount || !input.password) {
    throw new Error(
      input.expected_portal === 'admin'
        ? 'Masukkan NIP / NIM admin dan kata sandi Anda.'
        : 'Masukkan NIM / NIP / NIDN dan kata sandi Anda.'
    );
  }

  const users = await fetchAllCollection<StoredUser>('users');
  const cleanLower = cleanAccount.toLowerCase();
  const user = users.find((u) => u.identifier.toLowerCase() === cleanLower);

  if (!user || !verifySecretClient(input.password, user.password_hash)) {
    throw new Error(
      input.expected_portal === 'admin'
        ? 'NIP / NIM admin atau kata sandi salah.'
        : 'NIM / NIP / NIDN atau kata sandi salah.'
    );
  }
  if (user.is_active !== 1) {
    throw new Error('Akun Anda sedang dinonaktifkan oleh pengelola.');
  }
  if (input.expected_portal === 'admin' && user.role !== 'admin') {
    throw new Error('Portal ini khusus untuk akun Admin / Pustakawan.');
  }
  if (input.expected_portal === 'member' && user.role === 'admin') {
    throw new Error('Akun Admin silakan masuk melalui tab Admin / Pustakawan.');
  }

  if (user.role === 'mahasiswa' || user.role === 'dosen') {
    await syncLoansAndNotificationsFirestore(user.id);
  }

  setSessionUserId(user.id);

  if (user.role === 'mahasiswa' || user.role === 'dosen') {
    const [loans, loanItems] = await Promise.all([
      getDocs(query(collection(db, 'loans'), where('user_id', '==', user.id))).then((s) =>
        s.docs.map((d) => d.data() as StoredLoan)
      ),
      fetchAllCollection<StoredLoanItem>('loan_items'),
    ]);
    return {
      ...stripSecrets(user),
      active_loans_count: getActiveLoanItemCountFromArrays(loans, loanItems, user.id),
    };
  }

  return stripSecrets(user);
}

export async function resetPasswordWithPin(input: {
  identifier: string;
  recovery_pin: string;
  new_password: string;
  confirm_password: string;
  expected_portal: 'member' | 'admin';
}): Promise<void> {
  await ensureFirestoreSeeded();

  const cleanId = (input.identifier || '').trim();
  const cleanPin = (input.recovery_pin || '').trim();

  if (!cleanId || !cleanPin || !input.new_password || !input.confirm_password) {
    throw new Error('Lengkapi NIP / NIM, Kode PIN Pemulihan, dan kata sandi baru.');
  }
  if (!isValidRecoveryPin(cleanPin)) {
    throw new Error('Kode PIN Pemulihan harus terdiri dari tepat 6 digit angka.');
  }
  const minLen = input.expected_portal === 'admin' ? 8 : 6;
  if (input.new_password.length < minLen) {
    throw new Error(`Kata sandi baru minimal ${minLen} karakter.`);
  }
  if (input.new_password !== input.confirm_password) {
    throw new Error('Kata sandi baru dan konfirmasi kata sandi tidak cocok.');
  }

  const users = await fetchAllCollection<StoredUser>('users');
  const user = users.find((u) => u.identifier.toLowerCase() === cleanId.toLowerCase());

  if (!user) {
    throw new Error('Akun dengan NIP / NIM tersebut tidak ditemukan.');
  }
  if (input.expected_portal === 'admin' && user.role !== 'admin') {
    throw new Error('NIP / NIM tersebut bukan akun Admin / Pustakawan.');
  }
  if (input.expected_portal === 'member' && user.role === 'admin') {
    throw new Error('Gunakan tab Admin / Pustakawan untuk mengatur ulang kata sandi admin.');
  }
  if (user.is_active !== 1) {
    throw new Error('Akun Anda sedang dinonaktifkan oleh pengelola.');
  }
  if (!user.recovery_pin_hash || !verifySecretClient(cleanPin, user.recovery_pin_hash)) {
    throw new Error('Kode PIN Pemulihan tidak cocok. Pastikan Anda memasukkan 6 digit yang benar.');
  }

  try {
    await updateDoc(doc(db, 'users', String(user.id)), {
      password_hash: hashSecretClient(input.new_password),
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
  }
}

export async function logoutUser(): Promise<void> {
  setSessionUserId(null);
}

export async function updateProfile(input: {
  full_name: string;
  phone?: string;
  faculty: string;
  study_program: string;
}): Promise<UserProfile> {
  const user = await requireActiveUser();
  if (!input.full_name?.trim() || !input.faculty?.trim() || !input.study_program?.trim()) {
    throw new Error('Nama lengkap, fakultas, dan program studi wajib diisi.');
  }

  const updates: Record<string, unknown> = {
    full_name: input.full_name.trim(),
    faculty: input.faculty.trim(),
    study_program: input.study_program.trim(),
    updated_at: new Date().toISOString(),
  };
  if (input.phone !== undefined) {
    updates.phone = input.phone.trim();
  }

  try {
    await updateDoc(doc(db, 'users', String(user.id)), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.id}`);
  }

  return stripSecrets({
    ...user,
    full_name: updates.full_name as string,
    faculty: updates.faculty as string,
    study_program: updates.study_program as string,
    phone: input.phone !== undefined ? input.phone.trim() : user.phone,
  });
}

// ============================================================================
// MEMBER LOANS, NOTIFICATIONS & BORROWER REPLACEMENT
// ============================================================================
export async function getMyLoans(): Promise<LoanRecord[]> {
  const user = await requireActiveUser();
  await syncLoansAndNotificationsFirestore(user.id);

  const [myLoans, users, loanItems, historyLogs, borrowerChanges] = await Promise.all([
    getDocs(query(collection(db, 'loans'), where('user_id', '==', user.id))).then((s) =>
      s.docs.map((d) => d.data() as StoredLoan)
    ),
    fetchAllCollection<StoredUser>('users'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
    fetchAllCollection<LoanHistoryLog>('loan_history'),
    fetchAllCollection<StoredBorrowerChange>('borrower_changes'),
  ]);

  return hydrateLoansList(myLoans, users, loanItems, historyLogs, borrowerChanges);
}

export async function getMyNotifications(): Promise<NotificationItem[]> {
  const user = await requireActiveUser();
  await syncLoansAndNotificationsFirestore(user.id);

  try {
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('user_id', '==', user.id))
    );
    return snap.docs
      .map((d) => d.data() as StoredNotification)
      .sort((a, b) => b.id - a.id)
      .slice(0, 100);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationRead(id: number): Promise<void> {
  const user = await requireActiveUser();
  const ref = doc(db, 'notifications', String(id));
  try {
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.user_id === user.id) {
      await updateDoc(ref, { is_read: 1 });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  const user = await requireActiveUser();
  try {
    const snap = await getDocs(
      query(
        collection(db, 'notifications'),
        where('user_id', '==', user.id),
        where('is_read', '==', 0)
      )
    );
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => {
      batch.update(d.ref, { is_read: 1 });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export async function getMyBorrowerChanges() {
  const user = await requireActiveUser();
  const [changes, loans, users, loanItems] = await Promise.all([
    getDocs(query(collection(db, 'borrower_changes'), where('to_user_id', '==', user.id))).then(
      (s) => s.docs.map((d) => d.data() as StoredBorrowerChange)
    ),
    fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<StoredUser>('users'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
  ]);

  return changes
    .sort((a, b) => b.id - a.id)
    .map((bc) => {
      const loan = loans.find((l) => l.id === bc.loan_id);
      const fromUser = users.find((u) => u.id === bc.from_user_id);
      const titles = loanItems
        .filter((li) => li.loan_id === bc.loan_id)
        .map((li) => li.title)
        .join('; ');
      return {
        id: bc.id,
        loan_id: bc.loan_id,
        loan_code: loan?.loan_code || '-',
        loan_status: loan?.status || 'Menunggu',
        from_user_name: fromUser?.full_name || '-',
        from_user_identifier: fromUser?.identifier || '-',
        book_titles: titles,
        reason: bc.reason,
        status: bc.status,
        created_at: bc.created_at,
      };
    });
}

export async function createLoan(input: { bookIds: number[]; notes?: string }): Promise<LoanRecord> {
  const user = await requireActiveUser();
  if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
    throw new Error('Hanya Mahasiswa dan Dosen yang dapat mengajukan peminjaman buku.');
  }

  const settings = await fetchSettings();
  const opStatus = buildEffectiveOperationalStatus(
    settings.hours,
    Boolean(settings.simulation_open_mode)
  );
  if (!opStatus.isOpenNow) {
    throw new Error(opStatus.reason);
  }

  const uniqueBookIds = Array.from(
    new Set((input.bookIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))
  );
  if (uniqueBookIds.length === 0) {
    throw new Error('Pilih minimal 1 buku untuk diajukan peminjaman.');
  }
  if (uniqueBookIds.length > settings.max_books_per_user) {
    throw new Error(`Maksimal pengajuan adalah ${settings.max_books_per_user} buku.`);
  }

  const [allLoans, allLoanItems, allBooks] = await Promise.all([
    fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
    fetchAllCollection<BookItem>('books'),
  ]);

  const activeCount = getActiveLoanItemCountFromArrays(allLoans, allLoanItems, user.id);
  if (activeCount + uniqueBookIds.length > settings.max_books_per_user) {
    throw new Error(
      `Batas maksimal peminjaman terlampaui (${settings.max_books_per_user} buku). Anda saat ini memiliki ${activeCount} buku dalam status aktif/menunggu.`
    );
  }

  const activeSet = new Set(['Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat']);
  const userActiveLoanIds = new Set(
    allLoans.filter((l) => l.user_id === user.id && activeSet.has(l.status)).map((l) => l.id)
  );
  const activeBookIds = new Set(
    allLoanItems.filter((li) => userActiveLoanIds.has(li.loan_id)).map((li) => li.book_id)
  );

  const selectedBooks: BookItem[] = [];
  for (const bookId of uniqueBookIds) {
    const book = allBooks.find((b) => b.id === bookId);
    if (!book) throw new Error('Buku yang dipilih tidak ditemukan.');
    if (book.available_stock <= 0) throw new Error(`Stok buku "${book.title}" sedang habis.`);
    if (activeBookIds.has(book.id)) {
      throw new Error(`Anda sudah memiliki pengajuan atau peminjaman aktif untuk buku "${book.title}".`);
    }
    selectedBooks.push(book);
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const parts = getJakartaParts(now);
  const dateCompact = parts.isoDate.replace(/-/g, '');
  const seq =
    allLoans.filter((l) => l.loan_code.startsWith(`PJM-${dateCompact}-`)).length + 1;
  const loanCode = `PJM-${dateCompact}-${String(seq).padStart(4, '0')}`;

  const allocated = await allocateIds({
    loan: 1,
    loan_item: selectedBooks.length,
    history: 1,
    notification: 1,
  });

  const loanId = allocated.loan![0];
  const itemIds = allocated.loan_item!;
  const historyId = allocated.history![0];
  const notifId = allocated.notification![0];

  const newLoan: StoredLoan = {
    id: loanId,
    loan_code: loanCode,
    user_id: user.id,
    status: 'Menunggu',
    requested_at: nowIso,
    approved_at: null,
    ready_at: null,
    borrowed_at: null,
    due_at: null,
    returned_at: null,
    fine_amount: 0,
    fine_status: 'Tidak ada denda',
    fine_paid_at: null,
    notes: input.notes ? input.notes.trim().slice(0, 300) : null,
    rejection_reason: null,
    processed_by: null,
    updated_at: nowIso,
  };

  const createdItems: StoredLoanItem[] = selectedBooks.map((b, idx) => ({
    id: itemIds[idx],
    loan_id: loanId,
    book_id: b.id,
    book_code: b.book_code,
    isbn: b.isbn,
    title: b.title,
    author: b.author,
    shelf_location: b.shelf_location,
    cover_image: b.cover_image || 'svg:auto',
    quantity: 1,
    stock_deducted: 0,
    status: 'Menunggu',
    returned_at: null,
    fine_amount: 0,
  }));

  const titlesJoined = selectedBooks.map((b) => b.title).join('; ').slice(0, 580);
  const historyDoc: LoanHistoryLog = {
    id: historyId,
    loan_id: loanId,
    actor_id: user.id,
    actor_name: user.full_name,
    action: 'Pengajuan Peminjaman',
    old_value: null,
    new_value: 'Menunggu',
    detail: `Pengajuan peminjaman ${selectedBooks.length} buku: ${titlesJoined}`.slice(0, 580),
    created_at: nowIso,
  };

  const notifDoc: StoredNotification = {
    id: notifId,
    user_id: user.id,
    loan_id: loanId,
    type: 'Status',
    dedup_key: `Status:Menunggu:${loanId}`,
    title: `Pengajuan Diterima (${loanCode})`,
    message: `Pengajuan peminjaman buku "${titlesJoined}" telah dicatat dan sedang menunggu pemeriksaan pustakawan.`.slice(
      0,
      980
    ),
    borrower_name: user.full_name,
    book_title: titlesJoined,
    due_date_str: '-',
    due_time_str: '-',
    remaining_info: 'Menunggu persetujuan pustakawan',
    fine_info: 'Rp0',
    is_read: 0,
    created_at: nowIso,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'loans', String(loanId)), newLoan);
    createdItems.forEach((it) => batch.set(doc(db, 'loan_items', String(it.id)), it));
    batch.set(doc(db, 'loan_history', String(historyId)), historyDoc);
    batch.set(doc(db, 'notifications', String(notifId)), notifDoc);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `loans/${loanId}`);
  }

  return hydrateLoansList([newLoan], [user], createdItems, [historyDoc], [])[0];
}

export async function cancelLoan(loanId: number): Promise<void> {
  const user = await requireActiveUser();
  const loanRef = doc(db, 'loans', String(loanId));
  const loanSnap = await getDoc(loanRef);
  if (!loanSnap.exists()) throw new Error('Transaksi tidak ditemukan.');
  const loan = loanSnap.data() as StoredLoan;
  if (loan.user_id !== user.id) throw new Error('Transaksi tidak ditemukan.');
  if (loan.status !== 'Menunggu') {
    throw new Error('Hanya pengajuan dengan status Menunggu yang dapat dibatalkan.');
  }

  const [itemSnap, changeSnap] = await Promise.all([
    getDocs(query(collection(db, 'loan_items'), where('loan_id', '==', loanId))),
    getDocs(
      query(
        collection(db, 'borrower_changes'),
        where('loan_id', '==', loanId),
        where('status', '==', 'Menunggu Konfirmasi')
      )
    ),
  ]);

  const allocated = await allocateIds({ history: 1 });
  const historyId = allocated.history![0];
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);
    batch.update(loanRef, { status: 'Dibatalkan', updated_at: nowIso });
    itemSnap.docs.forEach((d) => batch.update(d.ref, { status: 'Dibatalkan' }));
    changeSnap.docs.forEach((d) =>
      batch.update(d.ref, { status: 'Dibatalkan', resolved_at: nowIso })
    );
    batch.set(doc(db, 'loan_history', String(historyId)), {
      id: historyId,
      loan_id: loanId,
      actor_id: user.id,
      actor_name: user.full_name,
      action: 'Pembatalan Pemohon',
      old_value: 'Menunggu',
      new_value: 'Dibatalkan',
      detail: 'Pengajuan dibatalkan oleh peminjam sebelum disetujui.',
      created_at: nowIso,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `loans/${loanId}`);
  }
}

export async function respondBorrowerChange(reqId: number, accept: boolean): Promise<void> {
  const user = await requireActiveUser();
  const reqRef = doc(db, 'borrower_changes', String(reqId));
  const reqSnap = await getDoc(reqRef);
  if (!reqSnap.exists()) throw new Error('Permintaan pengalihan tidak ditemukan.');
  const changeReq = reqSnap.data() as StoredBorrowerChange;
  if (changeReq.to_user_id !== user.id) {
    throw new Error('Permintaan pengalihan tidak ditemukan.');
  }
  if (changeReq.status !== 'Menunggu Konfirmasi') {
    throw new Error('Permintaan pengalihan sudah diproses sebelumnya.');
  }

  const loanRef = doc(db, 'loans', String(changeReq.loan_id));
  const loanSnap = await getDoc(loanRef);
  if (!loanSnap.exists()) {
    throw new Error('Transaksi peminjaman tidak ditemukan.');
  }
  const loan = loanSnap.data() as StoredLoan;
  if (loan.status !== 'Menunggu') {
    throw new Error(
      'Perubahan peminjam tidak dapat dilakukan karena status pengajuan bukan lagi Menunggu.'
    );
  }

  const [fromUser, itemsSnap, allLoans, allLoanItems, settings] = await Promise.all([
    fetchUserById(changeReq.from_user_id),
    getDocs(query(collection(db, 'loan_items'), where('loan_id', '==', loan.id))),
    fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
    fetchSettings(),
  ]);

  const items = itemsSnap.docs.map((d) => d.data() as StoredLoanItem);
  const bookTitles = items.map((i) => i.title).join('; ').slice(0, 580);
  const nowIso = new Date().toISOString();

  if (!accept) {
    const allocated = await allocateIds({ history: 1 });
    const historyId = allocated.history![0];
    try {
      const batch = writeBatch(db);
      batch.update(reqRef, { status: 'Ditolak', resolved_at: nowIso });
      batch.set(doc(db, 'loan_history', String(historyId)), {
        id: historyId,
        loan_id: loan.id,
        actor_id: user.id,
        actor_name: user.full_name,
        action: 'Penolakan Pengalihan Peminjam',
        old_value: fromUser?.full_name || '-',
        new_value: fromUser?.full_name || '-',
        detail: `${user.full_name} menolak pengalihan peminjam.`,
        created_at: nowIso,
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `borrower_changes/${reqId}`);
    }
    return;
  }

  const targetActive = getActiveLoanItemCountFromArrays(allLoans, allLoanItems, user.id);
  if (targetActive + items.length > settings.max_books_per_user) {
    throw new Error(
      `Kuota peminjaman Anda tidak mencukupi (aktif ${targetActive} dari maksimal ${settings.max_books_per_user} buku).`
    );
  }

  const notifCount = fromUser ? 2 : 1;
  const allocated = await allocateIds({ history: 1, notification: notifCount });
  const historyId = allocated.history![0];
  const nIds = allocated.notification!;

  try {
    const batch = writeBatch(db);
    batch.update(reqRef, { status: 'Dikonfirmasi', resolved_at: nowIso });
    batch.update(loanRef, { user_id: user.id, updated_at: nowIso });
    batch.set(doc(db, 'loan_history', String(historyId)), {
      id: historyId,
      loan_id: loan.id,
      actor_id: user.id,
      actor_name: user.full_name,
      action: 'Konfirmasi Pengalihan Peminjam',
      old_value: fromUser?.full_name || '-',
      new_value: user.full_name,
      detail: `Peminjam dialihkan dari ${fromUser?.full_name || '-'} ke ${user.full_name} setelah konfirmasi pengguna pengganti. Alasan: ${changeReq.reason}`.slice(
        0,
        580
      ),
      created_at: nowIso,
    });

    let idx = 0;
    if (fromUser) {
      batch.set(doc(db, 'notifications', String(nIds[idx])), {
        id: nIds[idx],
        user_id: fromUser.id,
        loan_id: loan.id,
        type: 'Ganti Peminjam',
        dedup_key: null,
        title: `Pengalihan Peminjam Selesai (${loan.loan_code})`,
        message: `Pengajuan peminjaman "${bookTitles}" telah resmi dialihkan kepada ${user.full_name}.`.slice(
          0,
          980
        ),
        borrower_name: user.full_name,
        book_title: bookTitles,
        due_date_str: '-',
        due_time_str: '-',
        remaining_info: 'Pengalihan peminjam dikonfirmasi',
        fine_info: 'Rp0',
        is_read: 0,
        created_at: nowIso,
      });
      idx++;
    }

    batch.set(doc(db, 'notifications', String(nIds[idx])), {
      id: nIds[idx],
      user_id: user.id,
      loan_id: loan.id,
      type: 'Ganti Peminjam',
      dedup_key: null,
      title: `Pengalihan Peminjam Berhasil (${loan.loan_code})`,
      message: `Anda telah mengonfirmasi pengalihan peminjaman untuk buku "${bookTitles}". Status saat ini: Menunggu persetujuan pustakawan.`.slice(
        0,
        980
      ),
      borrower_name: user.full_name,
      book_title: bookTitles,
      due_date_str: '-',
      due_time_str: '-',
      remaining_info: 'Anda tercatat sebagai peminjam resmi',
      fine_info: 'Rp0',
      is_read: 0,
      created_at: nowIso,
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `borrower_changes/${reqId}`);
  }
}

// ============================================================================
// ADMIN / PUSTAKAWAN OPERATIONS
// ============================================================================
export async function getAdminDashboard(): Promise<AdminDashboardStats> {
  await requireAdminUser();
  await syncLoansAndNotificationsFirestore();

  const [books, categories, users, loans, loanItems] = await Promise.all([
    fetchAllCollection<BookItem>('books'),
    fetchAllCollection<CategoryItem>('categories'),
    fetchAllCollection<StoredUser>('users'),
    fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
  ]);

  const totalBooks = books.length;
  const totalStockCopies = books.reduce((s, b) => s + b.total_stock, 0);
  const totalAvailableCopies = books.reduce((s, b) => s + b.available_stock, 0);
  const totalBorrowedCopies = loanItems.filter(
    (li) => li.status === 'Sedang Dipinjam' || li.status === 'Terlambat'
  ).length;

  const totalMahasiswa = users.filter((u) => u.role === 'mahasiswa').length;
  const totalDosen = users.filter((u) => u.role === 'dosen').length;
  const totalPendingLoans = loans.filter((l) => l.status === 'Menunggu').length;
  const totalReturnedLoans = loans.filter((l) => l.status === 'Dikembalikan').length;
  const totalOverdueLoans = loans.filter((l) => l.status === 'Terlambat').length;
  const totalUnpaidFineAmount = loans
    .filter((l) => l.fine_status === 'Belum dibayar')
    .reduce((s, l) => s + l.fine_amount, 0);

  const monthlySeries: Array<{ label: string; peminjaman: number; pengembalian: number }> = [];
  const now = new Date();
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
    const parts = getJakartaParts(d);
    const dayLabel = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
    }).format(d);

    const borrowedDay = loans.filter(
      (l) => l.borrowed_at && getJakartaParts(new Date(l.borrowed_at)).isoDate === parts.isoDate
    ).length;
    const requestedDay = loans.filter(
      (l) => getJakartaParts(new Date(l.requested_at)).isoDate === parts.isoDate
    ).length;
    const returnedDay = loans.filter(
      (l) => l.returned_at && getJakartaParts(new Date(l.returned_at)).isoDate === parts.isoDate
    ).length;

    monthlySeries.push({
      label: dayLabel,
      peminjaman: Math.max(borrowedDay, requestedDay),
      pengembalian: returnedDay,
    });
  }

  const categoryBreakdown = categories.map((c) => {
    const catBooks = books.filter((b) => b.category_id === c.id);
    return {
      name: c.name,
      totalBooks: catBooks.length,
      totalCopies: catBooks.reduce((s, b) => s + b.total_stock, 0),
    };
  });

  return {
    totalBooks,
    totalStockCopies,
    totalAvailableCopies,
    totalBorrowedCopies,
    totalMahasiswa,
    totalDosen,
    totalPendingLoans,
    totalReturnedLoans,
    totalOverdueLoans,
    totalUnpaidFineAmount,
    monthlySeries,
    categoryBreakdown,
  };
}

export async function getAdminLoans(): Promise<LoanRecord[]> {
  await requireAdminUser();
  const [loans, users, loanItems, historyLogs, borrowerChanges] = await Promise.all([
    fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<StoredUser>('users'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
    fetchAllCollection<LoanHistoryLog>('loan_history'),
    fetchAllCollection<StoredBorrowerChange>('borrower_changes'),
  ]);

  return hydrateLoansList(loans, users, loanItems, historyLogs, borrowerChanges);
}

export async function getAdminMembers(role?: UserRole): Promise<UserProfile[]> {
  await requireAdminUser();
  const [users, loans, loanItems] = await Promise.all([
    fetchAllCollection<StoredUser>('users'),
    fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<StoredLoanItem>('loan_items'),
  ]);

  return users
    .filter((u) => (role ? u.role === role : u.role === 'mahasiswa' || u.role === 'dosen'))
    .sort((a, b) => b.id - a.id)
    .map((u) => ({
      ...stripSecrets(u),
      active_loans_count: getActiveLoanItemCountFromArrays(loans, loanItems, u.id),
    }));
}

export async function getAdminNotifications(): Promise<NotificationItem[]> {
  await requireAdminUser();
  const notifications = await fetchAllCollection<StoredNotification>('notifications');
  return notifications.sort((a, b) => b.id - a.id).slice(0, 150);
}

export async function triggerAdminNotificationSync(): Promise<void> {
  await requireAdminUser();
  await syncLoansAndNotificationsFirestore();
}

export async function getAdminReports() {
  await requireAdminUser();
  const [loans, books, categories, users] = await Promise.all([
    fetchAllCollection<StoredLoan>('loans'),
    fetchAllCollection<BookItem>('books'),
    fetchAllCollection<CategoryItem>('categories'),
    fetchAllCollection<StoredUser>('users'),
  ]);

  const statusMap = new Map<string, number>();
  for (const l of loans) {
    statusMap.set(l.status, (statusMap.get(l.status) || 0) + 1);
  }
  const statusSummary = Array.from(statusMap.entries()).map(([status, count]) => ({
    status,
    count,
  }));

  const topBooks = [...books]
    .sort((a, b) => b.borrow_count - a.borrow_count)
    .slice(0, 10)
    .map((b) => ({
      book_code: b.book_code,
      title: b.title,
      author: b.author,
      category_name: categories.find((c) => c.id === b.category_id)?.name || '-',
      borrow_count: b.borrow_count,
      total_stock: b.total_stock,
      available_stock: b.available_stock,
    }));

  const fineRecords = loans
    .filter((l) => l.fine_amount > 0)
    .sort((a, b) => b.id - a.id)
    .map((l) => {
      const u = users.find((usr) => usr.id === l.user_id);
      return {
        loan_code: l.loan_code,
        full_name: u?.full_name || '-',
        identifier: u?.identifier || '-',
        role: u?.role || '-',
        due_at: l.due_at || '-',
        returned_at: l.returned_at,
        fine_amount: l.fine_amount,
        fine_status: l.fine_status,
        fine_paid_at: l.fine_paid_at,
      };
    });

  return { statusSummary, topBooks, fineRecords };
}

export async function createBookByAdmin(input: {
  book_code: string;
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  publish_year: number;
  category_id: number;
  subfield: string;
  study_program: string;
  classification_no: string;
  shelf_location: string;
  total_stock: number;
  cover_image?: string;
  description?: string;
}): Promise<BookItem> {
  await requireAdminUser();
  const [books, categories] = await Promise.all([
    fetchAllCollection<BookItem>('books'),
    fetchAllCollection<CategoryItem>('categories'),
  ]);

  const code = input.book_code.trim();
  if (books.some((b) => b.book_code.toLowerCase() === code.toLowerCase())) {
    throw new Error('Kode buku sudah digunakan.');
  }
  const stockNum = Number(input.total_stock);
  if (!Number.isInteger(stockNum) || stockNum < 0) {
    throw new Error('Jumlah stok harus berupa bilangan bulat >= 0.');
  }

  const allocated = await allocateIds({ book: 1 });
  const newId = allocated.book![0];
  const now = new Date().toISOString();
  const category = categories.find((c) => c.id === Number(input.category_id));

  const book: BookItem = {
    id: newId,
    book_code: code,
    isbn: input.isbn.trim(),
    title: input.title.trim(),
    author: input.author.trim(),
    publisher: input.publisher.trim(),
    publish_year: Number(input.publish_year),
    category_id: Number(input.category_id),
    category_name: category?.name || '-',
    subfield: input.subfield.trim(),
    study_program: input.study_program.trim(),
    classification_no: input.classification_no.trim(),
    shelf_location: input.shelf_location.trim(),
    total_stock: stockNum,
    available_stock: stockNum,
    cover_image: input.cover_image?.trim() || 'svg:auto',
    description: (input.description?.trim() || '').slice(0, 1450),
    borrow_count: 0,
    created_at: now,
    updated_at: now,
  };

  try {
    await setDoc(doc(db, 'books', String(newId)), book);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `books/${newId}`);
  }
  return book;
}

export async function updateBookByAdmin(
  id: number,
  input: {
    book_code: string;
    isbn: string;
    title: string;
    author: string;
    publisher: string;
    publish_year: number;
    category_id: number;
    subfield: string;
    study_program: string;
    classification_no: string;
    shelf_location: string;
    total_stock: number;
    cover_image?: string;
    description?: string;
  }
): Promise<BookItem> {
  await requireAdminUser();
  const [books, categories] = await Promise.all([
    fetchAllCollection<BookItem>('books'),
    fetchAllCollection<CategoryItem>('categories'),
  ]);

  const book = books.find((b) => b.id === id);
  if (!book) throw new Error('Buku tidak ditemukan.');

  const code = input.book_code.trim();
  if (books.some((b) => b.id !== id && b.book_code.toLowerCase() === code.toLowerCase())) {
    throw new Error('Kode buku sudah digunakan oleh buku lain.');
  }

  const newTotalStock = Number(input.total_stock);
  const activeReservedOrBorrowed = book.total_stock - book.available_stock;
  if (!Number.isInteger(newTotalStock) || newTotalStock < activeReservedOrBorrowed) {
    throw new Error(
      `Total stok tidak boleh kurang dari jumlah eksemplar yang sedang dipinjam/disiapkan (${activeReservedOrBorrowed}).`
    );
  }

  const category = categories.find((c) => c.id === Number(input.category_id));
  const updated: BookItem = {
    ...book,
    book_code: code,
    isbn: input.isbn.trim(),
    title: input.title.trim(),
    author: input.author.trim(),
    publisher: input.publisher.trim(),
    publish_year: Number(input.publish_year),
    category_id: Number(input.category_id),
    category_name: category?.name || book.category_name || '-',
    subfield: input.subfield.trim(),
    study_program: input.study_program.trim(),
    classification_no: input.classification_no.trim(),
    shelf_location: input.shelf_location.trim(),
    total_stock: newTotalStock,
    available_stock: newTotalStock - activeReservedOrBorrowed,
    cover_image: input.cover_image?.trim() || book.cover_image || 'svg:auto',
    description: (input.description?.trim() || '').slice(0, 1450),
    updated_at: new Date().toISOString(),
  };

  try {
    await updateDoc(doc(db, 'books', String(id)), {
      book_code: updated.book_code,
      isbn: updated.isbn,
      title: updated.title,
      author: updated.author,
      publisher: updated.publisher,
      publish_year: updated.publish_year,
      category_id: updated.category_id,
      category_name: updated.category_name,
      subfield: updated.subfield,
      study_program: updated.study_program,
      classification_no: updated.classification_no,
      shelf_location: updated.shelf_location,
      total_stock: updated.total_stock,
      available_stock: updated.available_stock,
      cover_image: updated.cover_image,
      description: updated.description,
      updated_at: updated.updated_at,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `books/${id}`);
  }
  return updated;
}

export async function deleteBookByAdmin(id: number): Promise<void> {
  await requireAdminUser();
  const itemsSnap = await getDocs(
    query(collection(db, 'loan_items'), where('book_id', '==', id))
  );
  const items = itemsSnap.docs.map((d) => d.data() as StoredLoanItem);
  const activeSet = new Set(['Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat']);

  if (items.some((li) => activeSet.has(li.status))) {
    throw new Error(
      'Buku tidak dapat dihapus karena masih terkait dengan transaksi peminjaman aktif.'
    );
  }
  if (items.length > 0) {
    throw new Error(
      'Buku memiliki riwayat transaksi di arsip sirkulasi. Setel stok menjadi 0 bila ingin menghentikan peminjaman.'
    );
  }

  try {
    await deleteDoc(doc(db, 'books', String(id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `books/${id}`);
  }
}

export async function updateLoanStatusByAdmin(
  loanId: number,
  nextStatus: LoanStatus,
  rejectionReason?: string
): Promise<void> {
  const admin = await requireAdminUser();

  const allowedTargets: LoanStatus[] = [
    'Disetujui',
    'Ditolak',
    'Siap Diambil',
    'Sedang Dipinjam',
    'Dikembalikan',
  ];
  if (!allowedTargets.includes(nextStatus)) {
    throw new Error('Status transaksi tujuan tidak valid.');
  }

  const loanRef = doc(db, 'loans', String(loanId));
  const loanSnap = await getDoc(loanRef);
  if (!loanSnap.exists()) throw new Error('Transaksi tidak ditemukan.');
  const loan = loanSnap.data() as StoredLoan;

  if (loan.status === 'Dikembalikan' || loan.status === 'Dibatalkan' || loan.status === 'Ditolak') {
    throw new Error('Transisi status transaksi tidak diizinkan.');
  }

  const [settings, borrower, itemSnap, changeSnap] = await Promise.all([
    fetchSettings(),
    fetchUserById(loan.user_id),
    getDocs(query(collection(db, 'loan_items'), where('loan_id', '==', loanId))),
    getDocs(
      query(
        collection(db, 'borrower_changes'),
        where('loan_id', '==', loanId),
        where('status', '==', 'Menunggu Konfirmasi')
      )
    ),
  ]);

  const items = itemSnap.docs.map((d) => d.data() as StoredLoanItem);
  const bookTitles = items.map((i) => i.title).join('; ').slice(0, 580);
  const now = new Date();
  const nowIso = now.toISOString();
  const prevStatus = loan.status;

  const bookRefs = new Map<number, BookItem>();
  for (const item of items) {
    if (!bookRefs.has(item.book_id)) {
      const bs = await getDoc(doc(db, 'books', String(item.book_id)));
      if (bs.exists()) bookRefs.set(item.book_id, bs.data() as BookItem);
    }
  }

  const allocated = await allocateIds({
    history: 1,
    notification: borrower ? 1 : 0,
  });
  const historyId = allocated.history![0];
  const notifId = borrower ? allocated.notification![0] : null;

  const batch = writeBatch(db);
  let nextDueAt = loan.due_at;
  let nextFineAmount = loan.fine_amount;
  let nextFineStatus = loan.fine_status;

  if (nextStatus === 'Disetujui' || nextStatus === 'Siap Diambil' || nextStatus === 'Sedang Dipinjam') {
    if (nextStatus === 'Disetujui' && loan.status !== 'Menunggu') {
      throw new Error('Transisi status transaksi tidak diizinkan.');
    }
    if (nextStatus === 'Siap Diambil' && !['Menunggu', 'Disetujui'].includes(loan.status)) {
      throw new Error('Transisi status transaksi tidak diizinkan.');
    }
    if (
      nextStatus === 'Sedang Dipinjam' &&
      !['Menunggu', 'Disetujui', 'Siap Diambil'].includes(loan.status)
    ) {
      throw new Error('Transisi status transaksi tidak diizinkan.');
    }

    for (const item of items) {
      if (item.stock_deducted === 0) {
        const book = bookRefs.get(item.book_id);
        if (!book || book.available_stock <= 0) {
          throw new Error(`Stok buku "${item.title}" tidak mencukupi.`);
        }
      }
    }

    for (const item of items) {
      const book = bookRefs.get(item.book_id)!;
      let nextDeducted = item.stock_deducted;
      if (item.stock_deducted === 0) {
        book.available_stock -= 1;
        nextDeducted = 1;
        batch.update(doc(db, 'books', String(book.id)), {
          available_stock: book.available_stock,
          updated_at: nowIso,
        });
      }
      batch.update(doc(db, 'loan_items', String(item.id)), {
        stock_deducted: nextDeducted,
        status: nextStatus,
      });
    }

    if (nextStatus === 'Disetujui') {
      batch.update(loanRef, {
        status: 'Disetujui',
        approved_at: nowIso,
        processed_by: admin.id,
        updated_at: nowIso,
      });
    } else if (nextStatus === 'Siap Diambil') {
      batch.update(loanRef, {
        status: 'Siap Diambil',
        approved_at: loan.approved_at || nowIso,
        ready_at: nowIso,
        processed_by: admin.id,
        updated_at: nowIso,
      });
    } else {
      nextDueAt = calculateDueDate(now, settings.loan_duration_days, settings.return_cutoff_time);
      batch.update(loanRef, {
        status: 'Sedang Dipinjam',
        approved_at: loan.approved_at || nowIso,
        ready_at: loan.ready_at || nowIso,
        borrowed_at: nowIso,
        due_at: nextDueAt,
        processed_by: admin.id,
        updated_at: nowIso,
      });
      changeSnap.docs.forEach((d) =>
        batch.update(d.ref, { status: 'Dibatalkan', resolved_at: nowIso })
      );
      for (const item of items) {
        const book = bookRefs.get(item.book_id);
        if (book) {
          book.borrow_count += 1;
          batch.update(doc(db, 'books', String(book.id)), {
            borrow_count: book.borrow_count,
            updated_at: nowIso,
          });
        }
      }
    }
  } else if (nextStatus === 'Ditolak') {
    if (!['Menunggu', 'Disetujui', 'Siap Diambil'].includes(loan.status)) {
      throw new Error('Transisi status transaksi tidak diizinkan.');
    }
    for (const item of items) {
      if (item.stock_deducted === 1) {
        const book = bookRefs.get(item.book_id);
        if (book) {
          book.available_stock = Math.min(book.total_stock, book.available_stock + 1);
          batch.update(doc(db, 'books', String(book.id)), {
            available_stock: book.available_stock,
            updated_at: nowIso,
          });
        }
      }
      batch.update(doc(db, 'loan_items', String(item.id)), {
        stock_deducted: 0,
        status: 'Ditolak',
      });
    }
    batch.update(loanRef, {
      status: 'Ditolak',
      rejection_reason: (rejectionReason?.trim() || 'Ditolak oleh pustakawan').slice(0, 480),
      processed_by: admin.id,
      updated_at: nowIso,
    });
    changeSnap.docs.forEach((d) =>
      batch.update(d.ref, { status: 'Dibatalkan', resolved_at: nowIso })
    );
  } else if (nextStatus === 'Dikembalikan') {
    if (!['Sedang Dipinjam', 'Terlambat'].includes(loan.status)) {
      throw new Error('Transisi status transaksi tidak diizinkan.');
    }
    const { daysLate, fineAmount } = calculateFine(
      loan.due_at,
      now,
      items.length,
      settings.fine_per_book_per_day
    );
    nextFineAmount = fineAmount;
    nextFineStatus =
      fineAmount > 0
        ? loan.fine_status === 'Sudah dibayar'
          ? 'Sudah dibayar'
          : 'Belum dibayar'
        : 'Tidak ada denda';

    const perItemFine = daysLate * settings.fine_per_book_per_day;
    for (const item of items) {
      if (item.stock_deducted === 1) {
        const book = bookRefs.get(item.book_id);
        if (book) {
          book.available_stock = Math.min(book.total_stock, book.available_stock + 1);
          batch.update(doc(db, 'books', String(book.id)), {
            available_stock: book.available_stock,
            updated_at: nowIso,
          });
        }
      }
      batch.update(doc(db, 'loan_items', String(item.id)), {
        stock_deducted: 0,
        status: 'Dikembalikan',
        returned_at: nowIso,
        fine_amount: perItemFine,
      });
    }

    batch.update(loanRef, {
      status: 'Dikembalikan',
      returned_at: nowIso,
      fine_amount: nextFineAmount,
      fine_status: nextFineStatus,
      processed_by: admin.id,
      updated_at: nowIso,
    });
  }

  batch.set(doc(db, 'loan_history', String(historyId)), {
    id: historyId,
    loan_id: loanId,
    actor_id: admin.id,
    actor_name: admin.full_name,
    action: 'Perubahan Status',
    old_value: prevStatus,
    new_value: nextStatus,
    detail: (rejectionReason?.trim()
      ? `Status diubah menjadi ${nextStatus}. Catatan: ${rejectionReason.trim()}`
      : `Status transaksi diperbarui menjadi ${nextStatus} oleh ${admin.full_name}.`
    ).slice(0, 580),
    created_at: nowIso,
  });

  if (borrower && notifId !== null) {
    const dueDateStr = nextDueAt ? formatJakartaDateLong(nextDueAt) : '-';
    const dueTimeStr = nextDueAt ? `${settings.return_cutoff_time.replace(':', '.')} WIB` : '-';
    const fineInfo =
      nextFineAmount > 0
        ? `${formatRupiahLocal(nextFineAmount)} (${nextFineStatus})`
        : 'Tidak ada denda (Rp0)';

    batch.set(doc(db, 'notifications', String(notifId)), {
      id: notifId,
      user_id: loan.user_id,
      loan_id: loanId,
      type: 'Status',
      dedup_key: null,
      title: `Status Peminjaman: ${nextStatus} (${loan.loan_code})`,
      message: `Status peminjaman buku "${bookTitles}" kini menjadi "${nextStatus}".${
        nextStatus === 'Sedang Dipinjam'
          ? ` Batas pengembalian: ${dueDateStr} pukul ${dueTimeStr}.`
          : ''
      }`.slice(0, 980),
      borrower_name: borrower.full_name,
      book_title: bookTitles,
      due_date_str: dueDateStr,
      due_time_str: dueTimeStr,
      remaining_info: `Status: ${nextStatus}`,
      fine_info: fineInfo,
      is_read: 0,
      created_at: nowIso,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `loans/${loanId}`);
  }
}

export async function confirmFineByAdmin(loanId: number): Promise<void> {
  const admin = await requireAdminUser();
  const loanRef = doc(db, 'loans', String(loanId));
  const loanSnap = await getDoc(loanRef);
  if (!loanSnap.exists()) throw new Error('Transaksi tidak ditemukan.');
  const loan = loanSnap.data() as StoredLoan;
  if (loan.fine_amount <= 0) throw new Error('Transaksi ini tidak memiliki tagihan denda.');

  const allocated = await allocateIds({ history: 1 });
  const historyId = allocated.history![0];
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);
    batch.update(loanRef, {
      fine_status: 'Sudah dibayar',
      fine_paid_at: nowIso,
      updated_at: nowIso,
    });
    batch.set(doc(db, 'loan_history', String(historyId)), {
      id: historyId,
      loan_id: loanId,
      actor_id: admin.id,
      actor_name: admin.full_name,
      action: 'Pembayaran Denda',
      old_value: loan.fine_status,
      new_value: 'Sudah dibayar',
      detail: `Pembayaran denda sebesar ${formatRupiahLocal(loan.fine_amount)} dikonfirmasi oleh ${admin.full_name}.`,
      created_at: nowIso,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `loans/${loanId}`);
  }
}

export async function requestBorrowerChangeByAdmin(
  loanId: number,
  toUserId: number,
  reason: string
): Promise<void> {
  const admin = await requireAdminUser();
  if (!Number.isFinite(toUserId) || !reason.trim()) {
    throw new Error('Pilih pengguna pengganti terdaftar dan sertakan alasan perubahan peminjam.');
  }

  const loanRef = doc(db, 'loans', String(loanId));
  const loanSnap = await getDoc(loanRef);
  if (!loanSnap.exists()) throw new Error('Transaksi tidak ditemukan.');
  const loan = loanSnap.data() as StoredLoan;
  if (loan.status !== 'Menunggu') {
    throw new Error(
      'Penggantian peminjam hanya diperbolehkan saat status masih Menunggu (sebelum disetujui atau buku diserahkan).'
    );
  }
  if (loan.user_id === toUserId) {
    throw new Error('Pengguna pengganti tidak boleh sama dengan peminjam saat ini.');
  }

  const [targetUser, fromUser, allLoans, allLoanItems, settings, existingChangesSnap] =
    await Promise.all([
      fetchUserById(toUserId),
      fetchUserById(loan.user_id),
      fetchAllCollection<StoredLoan>('loans'),
      fetchAllCollection<StoredLoanItem>('loan_items'),
      fetchSettings(),
      getDocs(
        query(
          collection(db, 'borrower_changes'),
          where('loan_id', '==', loanId),
          where('status', '==', 'Menunggu Konfirmasi')
        )
      ),
    ]);

  if (
    !targetUser ||
    (targetUser.role !== 'mahasiswa' && targetUser.role !== 'dosen') ||
    targetUser.is_active !== 1
  ) {
    throw new Error('Pengguna pengganti tidak ditemukan.');
  }

  const items = allLoanItems.filter((li) => li.loan_id === loanId);
  const bookTitles = items.map((i) => i.title).join('; ').slice(0, 580);
  const targetActive = getActiveLoanItemCountFromArrays(allLoans, allLoanItems, toUserId);
  if (targetActive + items.length > settings.max_books_per_user) {
    throw new Error(
      `Kuota peminjaman pengguna pengganti tidak mencukupi (aktif ${targetActive} dari maksimal ${settings.max_books_per_user} buku).`
    );
  }

  const allocated = await allocateIds({
    borrower_change: 1,
    history: 1,
    notification: 1,
  });
  const bcId = allocated.borrower_change![0];
  const historyId = allocated.history![0];
  const notifId = allocated.notification![0];
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);
    existingChangesSnap.docs.forEach((d) =>
      batch.update(d.ref, { status: 'Dibatalkan', resolved_at: nowIso })
    );
    batch.set(doc(db, 'borrower_changes', String(bcId)), {
      id: bcId,
      loan_id: loanId,
      from_user_id: loan.user_id,
      to_user_id: toUserId,
      initiated_by_admin_id: admin.id,
      status: 'Menunggu Konfirmasi',
      reason: reason.trim().slice(0, 480),
      created_at: nowIso,
      resolved_at: null,
    });
    batch.set(doc(db, 'loan_history', String(historyId)), {
      id: historyId,
      loan_id: loanId,
      actor_id: admin.id,
      actor_name: admin.full_name,
      action: 'Usulan Penggantian Peminjam',
      old_value: fromUser?.full_name || '-',
      new_value: `${targetUser.full_name} (Menunggu Konfirmasi)`,
      detail: `Admin mengusulkan penggantian peminjam kepada ${targetUser.full_name}. Alasan: ${reason.trim()}`.slice(
        0,
        580
      ),
      created_at: nowIso,
    });
    batch.set(doc(db, 'notifications', String(notifId)), {
      id: notifId,
      user_id: toUserId,
      loan_id: loanId,
      type: 'Ganti Peminjam',
      dedup_key: null,
      title: `Konfirmasi Pengalihan Peminjam (${loan.loan_code})`,
      message: `Pustakawan mengusulkan pengalihan pengajuan peminjaman buku "${bookTitles}" dari ${fromUser?.full_name || '-'} kepada Anda. Silakan konfirmasi pada halaman Peminjaman Saya atau Notifikasi.`.slice(
        0,
        980
      ),
      borrower_name: targetUser.full_name,
      book_title: bookTitles,
      due_date_str: '-',
      due_time_str: '-',
      remaining_info: 'Menunggu konfirmasi Anda',
      fine_info: 'Rp0',
      is_read: 0,
      created_at: nowIso,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `borrower_changes/${bcId}`);
  }
}

export async function saveCategoryByAdmin(input: {
  id?: number;
  name: string;
  subfields: string[];
  description: string;
}): Promise<void> {
  await requireAdminUser();
  const name = input.name.trim();
  const cleanSubs = input.subfields.map((s) => s.trim()).filter(Boolean).slice(0, 30);
  if (!name || cleanSubs.length === 0) {
    throw new Error('Nama kategori dan daftar sub-bidang wajib diisi.');
  }

  const [categories, books] = await Promise.all([
    fetchAllCollection<CategoryItem>('categories'),
    fetchAllCollection<BookItem>('books'),
  ]);

  if (input.id && input.id > 0) {
    const cat = categories.find((c) => c.id === input.id);
    if (!cat) throw new Error('Kategori tidak ditemukan.');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'categories', String(cat.id)), {
        name,
        subfields: cleanSubs,
        description: input.description.trim().slice(0, 480),
      });
      books
        .filter((b) => b.category_id === cat.id)
        .forEach((b) =>
          batch.update(doc(db, 'books', String(b.id)), {
            category_name: name,
            updated_at: new Date().toISOString(),
          })
        );
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `categories/${cat.id}`);
    }
  } else {
    if (categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('Kategori dengan nama tersebut sudah ada.');
    }
    const allocated = await allocateIds({ category: 1 });
    const newId = allocated.category![0];
    try {
      await setDoc(doc(db, 'categories', String(newId)), {
        id: newId,
        name,
        subfields: cleanSubs,
        description: input.description.trim().slice(0, 480),
        created_at: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `categories/${newId}`);
    }
  }
}

export async function deleteCategoryByAdmin(id: number): Promise<void> {
  await requireAdminUser();
  const booksSnap = await getDocs(query(collection(db, 'books'), where('category_id', '==', id)));
  if (!booksSnap.empty) {
    throw new Error('Kategori tidak dapat dihapus karena masih digunakan oleh koleksi buku.');
  }
  try {
    await deleteDoc(doc(db, 'categories', String(id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${id}`);
  }
}

export async function addStudyProgramByAdmin(input: {
  faculty: string;
  name: string;
  code: string;
}): Promise<void> {
  await requireAdminUser();
  const name = input.name.trim();
  if (!input.faculty.trim() || !name || !input.code.trim()) {
    throw new Error('Fakultas, nama program studi, dan kode wajib diisi.');
  }
  const programs = await fetchAllCollection<StudyProgramItem>('study_programs');
  if (programs.some((sp) => sp.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('Program studi tersebut sudah terdaftar.');
  }
  const allocated = await allocateIds({ study_program: 1 });
  const newId = allocated.study_program![0];
  try {
    await setDoc(doc(db, 'study_programs', String(newId)), {
      id: newId,
      faculty: input.faculty.trim(),
      name,
      code: input.code.trim().toUpperCase().slice(0, 20),
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `study_programs/${newId}`);
  }
}

export async function deleteStudyProgramByAdmin(id: number): Promise<void> {
  await requireAdminUser();
  try {
    await deleteDoc(doc(db, 'study_programs', String(id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `study_programs/${id}`);
  }
}

export async function updateSettingsByAdmin(input: {
  hours: DayOperationalConfig[];
  max_books_per_user: number;
  loan_duration_days: number;
  fine_per_book_per_day: number;
  return_cutoff_time: string;
  official_logo_data_url: string | null;
}): Promise<void> {
  await requireAdminUser();

  if (input.official_logo_data_url) {
    const isSafe = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(
      input.official_logo_data_url
    );
    if (!isSafe || input.official_logo_data_url.length > 980_000) {
      throw new Error(
        'Format logo resmi harus berupa gambar PNG, JPG, WEBP, atau SVG (maks 700 KB).'
      );
    }
  }

  const current = await fetchSettings();
  const next = sanitizeSettingsForRules({
    hours: input.hours,
    max_books_per_user: input.max_books_per_user,
    loan_duration_days: input.loan_duration_days,
    fine_per_book_per_day: input.fine_per_book_per_day,
    return_cutoff_time: input.return_cutoff_time,
    official_logo_data_url: input.official_logo_data_url,
    simulation_open_mode: Boolean(current.simulation_open_mode),
    updated_at: new Date().toISOString(),
  });

  try {
    await setDoc(doc(db, 'settings', 'library'), next);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'settings/library');
  }
}

export async function createAdminByAdmin(input: {
  full_name: string;
  identifier: string;
  recovery_pin: string;
  password: string;
}): Promise<void> {
  await requireAdminUser();

  const cleanName = input.full_name?.trim() || '';
  const cleanId = input.identifier?.trim() || '';
  const cleanPin = (input.recovery_pin || '').trim();

  if (!cleanName || !cleanId || !input.password || input.password.length < 8) {
    throw new Error('Lengkapi seluruh data pustakawan baru (kata sandi minimal 8 karakter).');
  }
  if (!isValidRecoveryPin(cleanPin)) {
    throw new Error('Kode PIN Pemulihan wajib terdiri dari tepat 6 digit angka.');
  }

  const users = await fetchAllCollection<StoredUser>('users');
  if (users.some((u) => u.identifier.toLowerCase() === cleanId.toLowerCase())) {
    throw new Error('NIP / NIM admin sudah terdaftar.');
  }

  const allocated = await allocateIds({ user: 1 });
  const newId = allocated.user![0];

  const newUser: StoredUser = {
    id: newId,
    role: 'admin',
    full_name: cleanName,
    identifier: cleanId,
    faculty: 'Unit Perpustakaan Pusat',
    study_program: 'Pustakawan',
    email: '',
    phone: '',
    password_hash: hashSecretClient(input.password),
    recovery_pin_hash: hashSecretClient(cleanPin),
    is_active: 1,
    created_at: new Date().toISOString(),
  };

  try {
    await setDoc(doc(db, 'users', String(newId)), newUser);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newId}`);
  }
}

export { formatDateTimeWibLocal };
