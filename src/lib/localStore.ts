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
import { SEED_BOOKS, SEED_CATEGORIES, SEED_SETTINGS, SEED_STUDY_PROGRAMS } from './seedData.ts';
import {
  calculateDueDate,
  calculateFine,
  calendarDaysUntilDue,
  evaluateOperationalStatus,
  formatJakartaDateLong,
  getJakartaParts,
} from './timeUtils.ts';

const DB_STORAGE_KEY = 'pustakara_uinssc_db_v2';
const SESSION_STORAGE_KEY = 'pustakara_uinssc_session_v2';
const SIMULATION_OPEN_KEY = 'pustakara_uinssc_sim_open_v1';

interface StoredUser extends UserProfile {
  password_hash: string;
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

interface LocalDatabase {
  users: StoredUser[];
  categories: CategoryItem[];
  study_programs: StudyProgramItem[];
  books: BookItem[];
  loans: StoredLoan[];
  loan_items: StoredLoanItem[];
  borrower_changes: StoredBorrowerChange[];
  notifications: StoredNotification[];
  loan_history: LoanHistoryLog[];
  settings: LibrarySettings;
  nextIds: {
    user: number;
    category: number;
    study_program: number;
    book: number;
    loan: number;
    loan_item: number;
    borrower_change: number;
    notification: number;
    history: number;
  };
}

let memoryFallbackDb: LocalDatabase | null = null;
let memoryFallbackSessionUserId: number | null = null;
let memorySimulationOpen = false;

export function getSimulationOpenMode(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SIMULATION_OPEN_KEY);
      if (raw !== null) return raw === '1';
    }
  } catch {
    // Fallback to memory flag
  }
  return memorySimulationOpen;
}

export function setSimulationOpenMode(enabled: boolean): OperationalStatus {
  memorySimulationOpen = enabled;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (enabled) {
        window.localStorage.setItem(SIMULATION_OPEN_KEY, '1');
      } else {
        window.localStorage.removeItem(SIMULATION_OPEN_KEY);
      }
    }
  } catch {
    // Ignore storage error
  }
  const db = loadDb();
  return getEffectiveOperationalStatus(db.settings.hours);
}

function getEffectiveOperationalStatus(hours: DayOperationalConfig[]): OperationalStatus {
  const base = evaluateOperationalStatus(hours);
  if (getSimulationOpenMode()) {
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

// Pure TypeScript SHA-256 for browser-universal password hashing without external/backend deps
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

function hashPasswordClient(password: string): string {
  const salt = createSalt();
  return `sha256:${salt}:${sha256Hex(`${salt}:${password}`)}`;
}

function verifyPasswordClient(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'sha256') return false;
  const [, salt, hash] = parts;
  return sha256Hex(`${salt}:${password}`) === hash;
}

function buildInitialDb(): LocalDatabase {
  return {
    users: [],
    categories: SEED_CATEGORIES.map((c) => ({ ...c, subfields: [...c.subfields] })),
    study_programs: SEED_STUDY_PROGRAMS.map((sp) => ({ ...sp })),
    books: SEED_BOOKS.map((b) => ({ ...b })),
    loans: [],
    loan_items: [],
    borrower_changes: [],
    notifications: [],
    loan_history: [],
    settings: {
      ...SEED_SETTINGS,
      hours: SEED_SETTINGS.hours.map((h) => ({ ...h })),
    },
    nextIds: {
      user: 1,
      category: SEED_CATEGORIES.length + 1,
      study_program: SEED_STUDY_PROGRAMS.length + 1,
      book: SEED_BOOKS.length + 1,
      loan: 1,
      loan_item: 1,
      borrower_change: 1,
      notification: 1,
      history: 1,
    },
  };
}

function loadDb(): LocalDatabase {
  if (memoryFallbackDb) return memoryFallbackDb;
  try {
    const raw = window.localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) {
      const initial = buildInitialDb();
      saveDb(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as LocalDatabase;
    if (!parsed || !Array.isArray(parsed.books) || !Array.isArray(parsed.categories)) {
      const initial = buildInitialDb();
      saveDb(initial);
      return initial;
    }
    return parsed;
  } catch {
    if (!memoryFallbackDb) memoryFallbackDb = buildInitialDb();
    return memoryFallbackDb;
  }
}

function saveDb(db: LocalDatabase): void {
  memoryFallbackDb = db;
  try {
    window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Fallback remains in memory if storage quota exceeded
  }
}

function getSessionUserId(): number | null {
  if (memoryFallbackSessionUserId !== null) return memoryFallbackSessionUserId;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const id = Number(raw);
    return Number.isFinite(id) ? id : null;
  } catch {
    return memoryFallbackSessionUserId;
  }
}

function setSessionUserId(id: number | null): void {
  memoryFallbackSessionUserId = id;
  try {
    if (id === null) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SESSION_STORAGE_KEY, String(id));
    }
  } catch {
    // Ignore storage restriction
  }
}

function stripPassword(u: StoredUser): UserProfile {
  const { password_hash: _ph, ...safe } = u;
  return safe;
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

function getActiveLoanItemCount(db: LocalDatabase, userId: number): number {
  const activeSet = new Set(['Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat']);
  const activeLoanIds = new Set(
    db.loans.filter((l) => l.user_id === userId && activeSet.has(l.status)).map((l) => l.id)
  );
  return db.loan_items.filter((li) => activeLoanIds.has(li.loan_id)).length;
}

function insertNotificationIfUnique(
  db: LocalDatabase,
  payload: Omit<StoredNotification, 'id'>
): void {
  if (payload.dedup_key && db.notifications.some((n) => n.dedup_key === payload.dedup_key)) {
    return;
  }
  const id = db.nextIds.notification++;
  db.notifications.push({ ...payload, id });
}

function syncLoansAndNotificationsInternal(db: LocalDatabase): boolean {
  let mutated = false;
  const now = new Date();
  const nowIso = now.toISOString();
  const todayParts = getJakartaParts(now);
  const settings = db.settings;

  for (const loan of db.loans) {
    if ((loan.status !== 'Sedang Dipinjam' && loan.status !== 'Terlambat') || !loan.due_at) {
      continue;
    }

    const borrower = db.users.find((u) => u.id === loan.user_id);
    if (!borrower) continue;

    const items = db.loan_items.filter(
      (li) => li.loan_id === loan.id && (li.status === 'Sedang Dipinjam' || li.status === 'Terlambat')
    );
    if (items.length === 0) continue;

    const bookTitles = items.map((i) => i.title).join('; ');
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
          db.loan_history.push({
            id: db.nextIds.history++,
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
        loan.status = 'Terlambat';
        loan.fine_amount = fineAmount;
        loan.fine_status = nextFineStatus;
        loan.updated_at = nowIso;

        const perBookFine = daysLate * settings.fine_per_book_per_day;
        for (const it of items) {
          it.status = 'Terlambat';
          it.fine_amount = perBookFine;
        }
        mutated = true;
      }

      const dedupKey = `Terlambat:${loan.id}:${todayParts.isoDate}`;
      if (!db.notifications.some((n) => n.dedup_key === dedupKey)) {
        const fineLabel = `${formatRupiahLocal(fineAmount)} (${nextFineStatus})`;
        insertNotificationIfUnique(db, {
          user_id: loan.user_id,
          loan_id: loan.id,
          type: 'Terlambat',
          dedup_key: dedupKey,
          title: `Keterlambatan Pengembalian (${loan.loan_code})`,
          message: `Peminjaman atas nama ${borrower.full_name} untuk buku "${bookTitles}" telah melewati batas pengembalian pada ${dueDateStr} pukul ${dueTimeStr}. Denda berjalan: ${fineLabel}.`,
          borrower_name: borrower.full_name,
          book_title: bookTitles,
          due_date_str: dueDateStr,
          due_time_str: dueTimeStr,
          remaining_info: `Terlambat ${daysLate} hari`,
          fine_info: fineLabel,
          is_read: 0,
          created_at: nowIso,
        });
        mutated = true;
      }
    } else {
      const daysDiff = calendarDaysUntilDue(todayParts.isoDate, loan.due_at);
      if (daysDiff === 2) {
        const key = `H-2:${loan.id}`;
        if (!db.notifications.some((n) => n.dedup_key === key)) {
          insertNotificationIfUnique(db, {
            user_id: loan.user_id,
            loan_id: loan.id,
            type: 'H-2',
            dedup_key: key,
            title: `Pengingat H-2 Pengembalian (${loan.loan_code})`,
            message: `Pengingat 2 hari sebelum batas pengembalian untuk ${borrower.full_name}. Harap mengembalikan buku "${bookTitles}" paling lambat ${dueDateStr} pukul ${dueTimeStr}.`,
            borrower_name: borrower.full_name,
            book_title: bookTitles,
            due_date_str: dueDateStr,
            due_time_str: dueTimeStr,
            remaining_info: '2 hari lagi sebelum jatuh tempo',
            fine_info: 'Tidak ada denda (Rp0)',
            is_read: 0,
            created_at: nowIso,
          });
          mutated = true;
        }
      } else if (daysDiff === 1) {
        const key = `H-1:${loan.id}`;
        if (!db.notifications.some((n) => n.dedup_key === key)) {
          insertNotificationIfUnique(db, {
            user_id: loan.user_id,
            loan_id: loan.id,
            type: 'H-1',
            dedup_key: key,
            title: `Pengingat H-1 Pengembalian (${loan.loan_code})`,
            message: `Besok adalah batas pengembalian buku "${bookTitles}" atas nama ${borrower.full_name} (${dueDateStr} pukul ${dueTimeStr}).`,
            borrower_name: borrower.full_name,
            book_title: bookTitles,
            due_date_str: dueDateStr,
            due_time_str: dueTimeStr,
            remaining_info: '1 hari lagi sebelum jatuh tempo',
            fine_info: 'Tidak ada denda (Rp0)',
            is_read: 0,
            created_at: nowIso,
          });
          mutated = true;
        }
      } else if (daysDiff === 0) {
        const key = `Hari H:${loan.id}`;
        if (!db.notifications.some((n) => n.dedup_key === key)) {
          insertNotificationIfUnique(db, {
            user_id: loan.user_id,
            loan_id: loan.id,
            type: 'Hari H',
            dedup_key: key,
            title: `Hari Terakhir Pengembalian (${loan.loan_code})`,
            message: `Hari ini adalah batas akhir pengembalian buku "${bookTitles}" untuk ${borrower.full_name} paling lambat pukul ${dueTimeStr}.`,
            borrower_name: borrower.full_name,
            book_title: bookTitles,
            due_date_str: dueDateStr,
            due_time_str: dueTimeStr,
            remaining_info: `Hari ini (batas pukul ${dueTimeStr})`,
            fine_info: 'Tidak ada denda jika dikembalikan sebelum 16.00 WIB',
            is_read: 0,
            created_at: nowIso,
          });
          mutated = true;
        }
      }
    }
  }

  for (const user of db.users) {
    if (user.role !== 'mahasiswa' && user.role !== 'dosen') continue;
    const activeCount = getActiveLoanItemCount(db, user.id);
    if (activeCount > settings.max_books_per_user) {
      const quotaKey = `QuotaExceeded:${user.id}:${activeCount}:${settings.max_books_per_user}`;
      if (!db.notifications.some((n) => n.dedup_key === quotaKey)) {
        insertNotificationIfUnique(db, {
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
        mutated = true;
      }
    }
  }

  return mutated;
}

function requireActiveUser(db: LocalDatabase): StoredUser {
  const uid = getSessionUserId();
  if (uid === null) {
    throw new Error('Silakan masuk terlebih dahulu untuk melanjutkan.');
  }
  const user = db.users.find((u) => u.id === uid && u.is_active === 1);
  if (!user) {
    setSessionUserId(null);
    throw new Error('Sesi Anda telah berakhir. Silakan masuk kembali.');
  }
  return user;
}

function requireAdminUser(db: LocalDatabase): StoredUser {
  const user = requireActiveUser(db);
  if (user.role !== 'admin') {
    throw new Error('Anda tidak memiliki hak akses untuk membuka halaman atau fitur ini.');
  }
  return user;
}

function hydrateLoansList(db: LocalDatabase, rawLoans: StoredLoan[]): LoanRecord[] {
  return [...rawLoans]
    .sort((a, b) => b.id - a.id)
    .map((l) => {
      const u = db.users.find((usr) => usr.id === l.user_id);
      const items = db.loan_items.filter((li) => li.loan_id === l.id);
      const history = db.loan_history
        .filter((h) => h.loan_id === l.id)
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          ...h,
          actor_name:
            h.actor_name || db.users.find((usr) => usr.id === h.actor_id)?.full_name || 'Sistem',
        }));

      const pendingRaw = db.borrower_changes
        .filter((bc) => bc.loan_id === l.id && bc.status === 'Menunggu Konfirmasi')
        .sort((a, b) => b.id - a.id)[0];

      const pendingChange = pendingRaw
        ? {
            ...pendingRaw,
            from_user_name: db.users.find((x) => x.id === pendingRaw.from_user_id)?.full_name,
            to_user_name: db.users.find((x) => x.id === pendingRaw.to_user_id)?.full_name,
            to_user_identifier: db.users.find((x) => x.id === pendingRaw.to_user_id)?.identifier,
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
        approved_at: l.approved_at,
        ready_at: l.ready_at,
        borrowed_at: l.borrowed_at,
        due_at: l.due_at,
        returned_at: l.returned_at,
        fine_amount: l.fine_amount,
        fine_status: l.fine_status,
        fine_paid_at: l.fine_paid_at,
        notes: l.notes,
        rejection_reason: l.rejection_reason,
        updated_at: l.updated_at,
        items,
        history,
        pending_change_request: pendingChange,
      };
    });
}

// ============================================================================
// PUBLIC BOOTSTRAP & CATALOG
// ============================================================================
export function getPublicBootstrap() {
  const db = loadDb();
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }
  const operationalStatus: OperationalStatus = getEffectiveOperationalStatus(db.settings.hours);

  const categories = db.categories.map((c) => ({
    ...c,
    book_count: db.books.filter((b) => b.category_id === c.id).length,
  }));

  const books = db.books
    .map((b) => ({
      ...b,
      category_name: db.categories.find((c) => c.id === b.category_id)?.name || b.category_name,
    }))
    .sort((a, b) => b.publish_year - a.publish_year || b.id - a.id);

  const copies = db.books.reduce((s, b) => s + b.total_stock, 0);
  const available = db.books.reduce((s, b) => s + b.available_stock, 0);

  return {
    settings: db.settings,
    operationalStatus,
    categories,
    studyPrograms: [...db.study_programs].sort(
      (a, b) => a.faculty.localeCompare(b.faculty) || a.name.localeCompare(b.name)
    ),
    books,
    totals: {
      titles: db.books.length,
      copies,
      available,
    },
  };
}

// ============================================================================
// AUTHENTICATION & PROFILE
// ============================================================================
export function getAdminStatus() {
  const db = loadDb();
  const adminClaimed = db.users.some((u) => u.role === 'admin');
  return { adminClaimed, envPasscodeConfigured: false };
}

export function getCurrentSessionUser(): UserProfile | null {
  const db = loadDb();
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }
  const uid = getSessionUserId();
  if (uid === null) return null;
  const user = db.users.find((u) => u.id === uid && u.is_active === 1);
  if (!user) {
    setSessionUserId(null);
    return null;
  }
  return {
    ...stripPassword(user),
    active_loans_count: getActiveLoanItemCount(db, user.id),
  };
}

export function claimAdmin(input: {
  full_name: string;
  identifier: string;
  email: string;
  phone: string;
  password: string;
  confirm_password: string;
}): UserProfile {
  const db = loadDb();
  if (db.users.some((u) => u.role === 'admin')) {
    throw new Error('Akun pustakawan utama sudah diaktivasi sebelumnya.');
  }
  if (
    !input.full_name?.trim() ||
    !input.identifier?.trim() ||
    !input.email?.trim() ||
    !input.phone?.trim() ||
    !input.password ||
    input.password !== input.confirm_password
  ) {
    throw new Error('Lengkapi seluruh data pustakawan dan pastikan konfirmasi password cocok.');
  }
  if (input.password.length < 8) {
    throw new Error('Password admin minimal 8 karakter.');
  }

  const cleanEmail = input.email.trim().toLowerCase();
  const cleanId = input.identifier.trim();
  if (db.users.some((u) => u.email.toLowerCase() === cleanEmail || u.identifier === cleanId)) {
    throw new Error('Email atau NIP sudah terdaftar.');
  }

  const now = new Date().toISOString();
  const newUser: StoredUser = {
    id: db.nextIds.user++,
    role: 'admin',
    full_name: input.full_name.trim(),
    identifier: cleanId,
    faculty: 'Unit Perpustakaan Pusat',
    study_program: 'Pustakawan Utama',
    email: cleanEmail,
    phone: input.phone.trim(),
    password_hash: hashPasswordClient(input.password),
    is_active: 1,
    created_at: now,
  };

  db.users.push(newUser);
  saveDb(db);
  setSessionUserId(newUser.id);
  return stripPassword(newUser);
}

export function registerMember(input: {
  role: 'mahasiswa' | 'dosen' | string;
  full_name: string;
  identifier: string;
  faculty: string;
  study_program: string;
  email?: string;
  phone?: string;
  password: string;
  confirm_password: string;
}): UserProfile {
  if (input.role !== 'mahasiswa' && input.role !== 'dosen') {
    throw new Error('Pendaftaran umum hanya diperbolehkan untuk Mahasiswa dan Dosen.');
  }
  if (
    !input.full_name?.trim() ||
    !input.identifier?.trim() ||
    !input.faculty?.trim() ||
    !input.study_program?.trim() ||
    !input.password ||
    !input.confirm_password
  ) {
    throw new Error('Seluruh kolom formulir pendaftaran wajib diisi.');
  }
  if (input.password.length < 6) {
    throw new Error('Password minimal 6 karakter.');
  }
  if (input.password !== input.confirm_password) {
    throw new Error('Password dan konfirmasi password tidak cocok.');
  }

  const cleanEmail = input.email ? input.email.trim().toLowerCase() : '';
  const cleanPhone = input.phone ? input.phone.trim() : '';
  const cleanId = input.identifier.trim();
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Format email aktif tidak valid.');
  }

  const db = loadDb();
  const conflict = db.users.find(
    (u) =>
      u.identifier.toLowerCase() === cleanId.toLowerCase() ||
      (cleanEmail !== '' && u.email !== '' && u.email.toLowerCase() === cleanEmail)
  );
  if (conflict) {
    throw new Error(
      cleanEmail !== '' && conflict.email.toLowerCase() === cleanEmail
        ? 'Email tersebut sudah terdaftar di sistem.'
        : `${input.role === 'mahasiswa' ? 'NIM' : 'NIP/NIDN'} tersebut sudah terdaftar di sistem.`
    );
  }

  const now = new Date().toISOString();
  const newUser: StoredUser = {
    id: db.nextIds.user++,
    role: input.role,
    full_name: input.full_name.trim(),
    identifier: cleanId,
    faculty: input.faculty.trim(),
    study_program: input.study_program.trim(),
    email: cleanEmail,
    phone: cleanPhone,
    password_hash: hashPasswordClient(input.password),
    is_active: 1,
    created_at: now,
  };

  db.users.push(newUser);
  saveDb(db);
  setSessionUserId(newUser.id);
  return stripPassword(newUser);
}

export function loginUser(input: {
  account: string;
  password: string;
  expected_portal: 'member' | 'admin';
}): UserProfile {
  const cleanAccount = (input.account || '').trim();
  if (!cleanAccount || !input.password) {
    throw new Error(
      input.expected_portal === 'admin'
        ? 'Masukkan email / NIP admin dan password Anda.'
        : 'Masukkan NIM / NIP / NIDN dan password Anda.'
    );
  }

  const db = loadDb();
  const cleanAccountLower = cleanAccount.toLowerCase();
  const user = db.users.find(
    (u) =>
      u.identifier.toLowerCase() === cleanAccountLower ||
      (u.email !== '' && u.email.toLowerCase() === cleanAccountLower)
  );

  if (!user || !verifyPasswordClient(input.password, user.password_hash)) {
    throw new Error(
      input.expected_portal === 'admin'
        ? 'Email / NIP admin atau password salah.'
        : 'NIM / NIP / NIDN atau password salah.'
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

  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }

  setSessionUserId(user.id);
  return {
    ...stripPassword(user),
    active_loans_count: getActiveLoanItemCount(db, user.id),
  };
}

export function logoutUser(): void {
  setSessionUserId(null);
}

export function updateProfile(input: {
  full_name: string;
  phone?: string;
  faculty: string;
  study_program: string;
}): UserProfile {
  const db = loadDb();
  const user = requireActiveUser(db);
  if (
    !input.full_name?.trim() ||
    !input.faculty?.trim() ||
    !input.study_program?.trim()
  ) {
    throw new Error('Nama lengkap, fakultas, dan program studi wajib diisi.');
  }
  user.full_name = input.full_name.trim();
  if (input.phone !== undefined) {
    user.phone = input.phone.trim();
  }
  user.faculty = input.faculty.trim();
  user.study_program = input.study_program.trim();
  saveDb(db);
  return stripPassword(user);
}

// ============================================================================
// MEMBER LOANS, NOTIFICATIONS & BORROWER REPLACEMENT
// ============================================================================
export function getMyLoans(): LoanRecord[] {
  const db = loadDb();
  const user = requireActiveUser(db);
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }
  const myLoans = db.loans.filter((l) => l.user_id === user.id);
  return hydrateLoansList(db, myLoans);
}

export function getMyNotifications(): NotificationItem[] {
  const db = loadDb();
  const user = requireActiveUser(db);
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }
  return db.notifications
    .filter((n) => n.user_id === user.id)
    .sort((a, b) => b.id - a.id)
    .slice(0, 100);
}

export function markNotificationRead(id: number): void {
  const db = loadDb();
  const user = requireActiveUser(db);
  const n = db.notifications.find((item) => item.id === id && item.user_id === user.id);
  if (n) {
    n.is_read = 1;
    saveDb(db);
  }
}

export function markAllNotificationsRead(): void {
  const db = loadDb();
  const user = requireActiveUser(db);
  for (const n of db.notifications) {
    if (n.user_id === user.id) n.is_read = 1;
  }
  saveDb(db);
}

export function getMyBorrowerChanges() {
  const db = loadDb();
  const user = requireActiveUser(db);
  return db.borrower_changes
    .filter((bc) => bc.to_user_id === user.id)
    .sort((a, b) => b.id - a.id)
    .map((bc) => {
      const loan = db.loans.find((l) => l.id === bc.loan_id);
      const fromUser = db.users.find((u) => u.id === bc.from_user_id);
      const titles = db.loan_items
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

export function createLoan(input: { bookIds: number[]; notes?: string }): LoanRecord {
  const db = loadDb();
  const user = requireActiveUser(db);
  if (user.role !== 'mahasiswa' && user.role !== 'dosen') {
    throw new Error('Hanya Mahasiswa dan Dosen yang dapat mengajukan peminjaman buku.');
  }

  syncLoansAndNotificationsInternal(db);

  const opStatus = getEffectiveOperationalStatus(db.settings.hours);
  if (!opStatus.isOpenNow) {
    throw new Error(opStatus.reason);
  }

  const uniqueBookIds = Array.from(
    new Set((input.bookIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))
  );
  if (uniqueBookIds.length === 0) {
    throw new Error('Pilih minimal 1 buku untuk diajukan peminjaman.');
  }
  if (uniqueBookIds.length > db.settings.max_books_per_user) {
    throw new Error(`Maksimal pengajuan adalah ${db.settings.max_books_per_user} buku.`);
  }

  const activeCount = getActiveLoanItemCount(db, user.id);
  if (activeCount + uniqueBookIds.length > db.settings.max_books_per_user) {
    throw new Error(
      `Batas maksimal peminjaman terlampaui (${db.settings.max_books_per_user} buku). Anda saat ini memiliki ${activeCount} buku dalam status aktif/menunggu.`
    );
  }

  const activeSet = new Set(['Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat']);
  const userActiveLoanIds = new Set(
    db.loans.filter((l) => l.user_id === user.id && activeSet.has(l.status)).map((l) => l.id)
  );
  const activeBookIds = new Set(
    db.loan_items.filter((li) => userActiveLoanIds.has(li.loan_id)).map((li) => li.book_id)
  );

  const selectedBooks: BookItem[] = [];
  for (const bookId of uniqueBookIds) {
    const book = db.books.find((b) => b.id === bookId);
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
    db.loans.filter((l) => l.loan_code.startsWith(`PJM-${dateCompact}-`)).length + 1;
  const loanCode = `PJM-${dateCompact}-${String(seq).padStart(4, '0')}`;

  const loanId = db.nextIds.loan++;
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
  db.loans.push(newLoan);

  for (const b of selectedBooks) {
    db.loan_items.push({
      id: db.nextIds.loan_item++,
      loan_id: loanId,
      book_id: b.id,
      book_code: b.book_code,
      isbn: b.isbn,
      title: b.title,
      author: b.author,
      shelf_location: b.shelf_location,
      cover_image: b.cover_image,
      quantity: 1,
      stock_deducted: 0,
      status: 'Menunggu',
      returned_at: null,
      fine_amount: 0,
    });
  }

  const titlesJoined = selectedBooks.map((b) => b.title).join('; ');
  db.loan_history.push({
    id: db.nextIds.history++,
    loan_id: loanId,
    actor_id: user.id,
    actor_name: user.full_name,
    action: 'Pengajuan Peminjaman',
    old_value: null,
    new_value: 'Menunggu',
    detail: `Pengajuan peminjaman ${selectedBooks.length} buku: ${titlesJoined}`,
    created_at: nowIso,
  });

  insertNotificationIfUnique(db, {
    user_id: user.id,
    loan_id: loanId,
    type: 'Status',
    dedup_key: `Status:Menunggu:${loanId}`,
    title: `Pengajuan Diterima (${loanCode})`,
    message: `Pengajuan peminjaman buku "${titlesJoined}" telah dicatat dan sedang menunggu pemeriksaan pustakawan.`,
    borrower_name: user.full_name,
    book_title: titlesJoined,
    due_date_str: '-',
    due_time_str: '-',
    remaining_info: 'Menunggu persetujuan pustakawan',
    fine_info: 'Rp0',
    is_read: 0,
    created_at: nowIso,
  });

  saveDb(db);
  return hydrateLoansList(db, [newLoan])[0];
}

export function cancelLoan(loanId: number): void {
  const db = loadDb();
  const user = requireActiveUser(db);
  const loan = db.loans.find((l) => l.id === loanId && l.user_id === user.id);
  if (!loan) throw new Error('Transaksi tidak ditemukan.');
  if (loan.status !== 'Menunggu') {
    throw new Error('Hanya pengajuan dengan status Menunggu yang dapat dibatalkan.');
  }

  const nowIso = new Date().toISOString();
  loan.status = 'Dibatalkan';
  loan.updated_at = nowIso;

  for (const li of db.loan_items) {
    if (li.loan_id === loan.id) li.status = 'Dibatalkan';
  }
  for (const bc of db.borrower_changes) {
    if (bc.loan_id === loan.id && bc.status === 'Menunggu Konfirmasi') {
      bc.status = 'Dibatalkan';
      bc.resolved_at = nowIso;
    }
  }
  db.loan_history.push({
    id: db.nextIds.history++,
    loan_id: loan.id,
    actor_id: user.id,
    actor_name: user.full_name,
    action: 'Pembatalan Pemohon',
    old_value: 'Menunggu',
    new_value: 'Dibatalkan',
    detail: 'Pengajuan dibatalkan oleh peminjam sebelum disetujui.',
    created_at: nowIso,
  });

  saveDb(db);
}

export function respondBorrowerChange(reqId: number, accept: boolean): void {
  const db = loadDb();
  const user = requireActiveUser(db);
  const changeReq = db.borrower_changes.find((bc) => bc.id === reqId && bc.to_user_id === user.id);
  if (!changeReq) throw new Error('Permintaan pengalihan tidak ditemukan.');
  if (changeReq.status !== 'Menunggu Konfirmasi') {
    throw new Error('Permintaan pengalihan sudah diproses sebelumnya.');
  }

  const loan = db.loans.find((l) => l.id === changeReq.loan_id);
  if (!loan || loan.status !== 'Menunggu') {
    throw new Error(
      'Perubahan peminjam tidak dapat dilakukan karena status pengajuan bukan lagi Menunggu.'
    );
  }

  const fromUser = db.users.find((u) => u.id === changeReq.from_user_id);
  const items = db.loan_items.filter((li) => li.loan_id === loan.id);
  const bookTitles = items.map((i) => i.title).join('; ');
  const nowIso = new Date().toISOString();

  if (!accept) {
    changeReq.status = 'Ditolak';
    changeReq.resolved_at = nowIso;
    db.loan_history.push({
      id: db.nextIds.history++,
      loan_id: loan.id,
      actor_id: user.id,
      actor_name: user.full_name,
      action: 'Penolakan Pengalihan Peminjam',
      old_value: fromUser?.full_name || '-',
      new_value: fromUser?.full_name || '-',
      detail: `${user.full_name} menolak pengalihan peminjam.`,
      created_at: nowIso,
    });
    saveDb(db);
    return;
  }

  const targetActive = getActiveLoanItemCount(db, user.id);
  if (targetActive + items.length > db.settings.max_books_per_user) {
    throw new Error(
      `Kuota peminjaman Anda tidak mencukupi (aktif ${targetActive} dari maksimal ${db.settings.max_books_per_user} buku).`
    );
  }

  changeReq.status = 'Dikonfirmasi';
  changeReq.resolved_at = nowIso;
  loan.user_id = user.id;
  loan.updated_at = nowIso;

  db.loan_history.push({
    id: db.nextIds.history++,
    loan_id: loan.id,
    actor_id: user.id,
    actor_name: user.full_name,
    action: 'Konfirmasi Pengalihan Peminjam',
    old_value: fromUser?.full_name || '-',
    new_value: user.full_name,
    detail: `Peminjam dialihkan dari ${fromUser?.full_name || '-'} ke ${user.full_name} setelah konfirmasi pengguna pengganti. Alasan: ${changeReq.reason}`,
    created_at: nowIso,
  });

  if (fromUser) {
    insertNotificationIfUnique(db, {
      user_id: fromUser.id,
      loan_id: loan.id,
      type: 'Ganti Peminjam',
      dedup_key: null,
      title: `Pengalihan Peminjam Selesai (${loan.loan_code})`,
      message: `Pengajuan peminjaman "${bookTitles}" telah resmi dialihkan kepada ${user.full_name}.`,
      borrower_name: user.full_name,
      book_title: bookTitles,
      due_date_str: '-',
      due_time_str: '-',
      remaining_info: 'Pengalihan peminjam dikonfirmasi',
      fine_info: 'Rp0',
      is_read: 0,
      created_at: nowIso,
    });
  }

  insertNotificationIfUnique(db, {
    user_id: user.id,
    loan_id: loan.id,
    type: 'Ganti Peminjam',
    dedup_key: null,
    title: `Pengalihan Peminjam Berhasil (${loan.loan_code})`,
    message: `Anda telah mengonfirmasi pengalihan peminjaman untuk buku "${bookTitles}". Status saat ini: Menunggu persetujuan pustakawan.`,
    borrower_name: user.full_name,
    book_title: bookTitles,
    due_date_str: '-',
    due_time_str: '-',
    remaining_info: 'Anda tercatat sebagai peminjam resmi',
    fine_info: 'Rp0',
    is_read: 0,
    created_at: nowIso,
  });

  saveDb(db);
}

// ============================================================================
// ADMIN / PUSTAKAWAN OPERATIONS
// ============================================================================
export function getAdminDashboard(): AdminDashboardStats {
  const db = loadDb();
  requireAdminUser(db);
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }

  const totalBooks = db.books.length;
  const totalStockCopies = db.books.reduce((s, b) => s + b.total_stock, 0);
  const totalAvailableCopies = db.books.reduce((s, b) => s + b.available_stock, 0);
  const totalBorrowedCopies = db.loan_items.filter(
    (li) => li.status === 'Sedang Dipinjam' || li.status === 'Terlambat'
  ).length;

  const totalMahasiswa = db.users.filter((u) => u.role === 'mahasiswa').length;
  const totalDosen = db.users.filter((u) => u.role === 'dosen').length;
  const totalPendingLoans = db.loans.filter((l) => l.status === 'Menunggu').length;
  const totalReturnedLoans = db.loans.filter((l) => l.status === 'Dikembalikan').length;
  const totalOverdueLoans = db.loans.filter((l) => l.status === 'Terlambat').length;
  const totalUnpaidFineAmount = db.loans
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

    const borrowedDay = db.loans.filter(
      (l) => l.borrowed_at && getJakartaParts(new Date(l.borrowed_at)).isoDate === parts.isoDate
    ).length;
    const requestedDay = db.loans.filter(
      (l) => getJakartaParts(new Date(l.requested_at)).isoDate === parts.isoDate
    ).length;
    const returnedDay = db.loans.filter(
      (l) => l.returned_at && getJakartaParts(new Date(l.returned_at)).isoDate === parts.isoDate
    ).length;

    monthlySeries.push({
      label: dayLabel,
      peminjaman: Math.max(borrowedDay, requestedDay),
      pengembalian: returnedDay,
    });
  }

  const categoryBreakdown = db.categories.map((c) => {
    const catBooks = db.books.filter((b) => b.category_id === c.id);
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

export function getAdminLoans(): LoanRecord[] {
  const db = loadDb();
  requireAdminUser(db);
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }
  return hydrateLoansList(db, db.loans);
}

export function getAdminMembers(role?: UserRole): UserProfile[] {
  const db = loadDb();
  requireAdminUser(db);
  return db.users
    .filter((u) => (role ? u.role === role : u.role === 'mahasiswa' || u.role === 'dosen'))
    .sort((a, b) => b.id - a.id)
    .map((u) => ({
      ...stripPassword(u),
      active_loans_count: getActiveLoanItemCount(db, u.id),
    }));
}

export function getAdminNotifications(): NotificationItem[] {
  const db = loadDb();
  requireAdminUser(db);
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }
  return [...db.notifications].sort((a, b) => b.id - a.id).slice(0, 150);
}

export function triggerAdminNotificationSync(): void {
  const db = loadDb();
  requireAdminUser(db);
  syncLoansAndNotificationsInternal(db);
  saveDb(db);
}

export function getAdminReports() {
  const db = loadDb();
  requireAdminUser(db);
  if (syncLoansAndNotificationsInternal(db)) {
    saveDb(db);
  }

  const statusMap = new Map<string, number>();
  for (const l of db.loans) {
    statusMap.set(l.status, (statusMap.get(l.status) || 0) + 1);
  }
  const statusSummary = Array.from(statusMap.entries()).map(([status, count]) => ({
    status,
    count,
  }));

  const topBooks = [...db.books]
    .sort((a, b) => b.borrow_count - a.borrow_count)
    .slice(0, 10)
    .map((b) => ({
      book_code: b.book_code,
      title: b.title,
      author: b.author,
      category_name: db.categories.find((c) => c.id === b.category_id)?.name || '-',
      borrow_count: b.borrow_count,
      total_stock: b.total_stock,
      available_stock: b.available_stock,
    }));

  const fineRecords = db.loans
    .filter((l) => l.fine_amount > 0)
    .sort((a, b) => b.id - a.id)
    .map((l) => {
      const u = db.users.find((usr) => usr.id === l.user_id);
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

export function createBookByAdmin(input: {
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
}): BookItem {
  const db = loadDb();
  requireAdminUser(db);

  const code = input.book_code.trim();
  if (db.books.some((b) => b.book_code.toLowerCase() === code.toLowerCase())) {
    throw new Error('Kode buku sudah digunakan.');
  }
  const stockNum = Number(input.total_stock);
  if (!Number.isInteger(stockNum) || stockNum < 0) {
    throw new Error('Jumlah stok harus berupa bilangan bulat >= 0.');
  }

  const now = new Date().toISOString();
  const category = db.categories.find((c) => c.id === Number(input.category_id));
  const book: BookItem = {
    id: db.nextIds.book++,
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
    description: input.description?.trim() || '',
    borrow_count: 0,
    created_at: now,
    updated_at: now,
  };

  db.books.push(book);
  saveDb(db);
  return book;
}

export function updateBookByAdmin(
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
): BookItem {
  const db = loadDb();
  requireAdminUser(db);

  const book = db.books.find((b) => b.id === id);
  if (!book) throw new Error('Buku tidak ditemukan.');

  const code = input.book_code.trim();
  if (db.books.some((b) => b.id !== id && b.book_code.toLowerCase() === code.toLowerCase())) {
    throw new Error('Kode buku sudah digunakan oleh buku lain.');
  }

  const newTotalStock = Number(input.total_stock);
  const activeReservedOrBorrowed = book.total_stock - book.available_stock;
  if (!Number.isInteger(newTotalStock) || newTotalStock < activeReservedOrBorrowed) {
    throw new Error(
      `Total stok tidak boleh kurang dari jumlah eksemplar yang sedang dipinjam/disiapkan (${activeReservedOrBorrowed}).`
    );
  }

  const category = db.categories.find((c) => c.id === Number(input.category_id));
  book.book_code = code;
  book.isbn = input.isbn.trim();
  book.title = input.title.trim();
  book.author = input.author.trim();
  book.publisher = input.publisher.trim();
  book.publish_year = Number(input.publish_year);
  book.category_id = Number(input.category_id);
  book.category_name = category?.name || book.category_name;
  book.subfield = input.subfield.trim();
  book.study_program = input.study_program.trim();
  book.classification_no = input.classification_no.trim();
  book.shelf_location = input.shelf_location.trim();
  book.total_stock = newTotalStock;
  book.available_stock = newTotalStock - activeReservedOrBorrowed;
  book.cover_image = input.cover_image?.trim() || book.cover_image;
  book.description = input.description?.trim() || '';
  book.updated_at = new Date().toISOString();

  saveDb(db);
  return book;
}

export function deleteBookByAdmin(id: number): void {
  const db = loadDb();
  requireAdminUser(db);

  const activeSet = new Set(['Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat']);
  const hasActive = db.loan_items.some((li) => li.book_id === id && activeSet.has(li.status));
  if (hasActive) {
    throw new Error(
      'Buku tidak dapat dihapus karena masih terkait dengan transaksi peminjaman aktif.'
    );
  }
  const hasAny = db.loan_items.some((li) => li.book_id === id);
  if (hasAny) {
    throw new Error(
      'Buku memiliki riwayat transaksi di arsip sirkulasi. Setel stok menjadi 0 bila ingin menghentikan peminjaman.'
    );
  }

  db.books = db.books.filter((b) => b.id !== id);
  saveDb(db);
}

export function updateLoanStatusByAdmin(
  loanId: number,
  nextStatus: LoanStatus,
  rejectionReason?: string
): void {
  const db = loadDb();
  const admin = requireAdminUser(db);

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

  const loan = db.loans.find((l) => l.id === loanId);
  if (!loan) throw new Error('Transaksi tidak ditemukan.');

  if (loan.status === 'Dikembalikan' || loan.status === 'Dibatalkan' || loan.status === 'Ditolak') {
    throw new Error('Transisi status transaksi tidak diizinkan.');
  }

  const borrower = db.users.find((u) => u.id === loan.user_id);
  const items = db.loan_items.filter((li) => li.loan_id === loanId);
  const bookTitles = items.map((i) => i.title).join('; ');
  const now = new Date();
  const nowIso = now.toISOString();
  const prevStatus = loan.status;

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

    // Reserve stock atomically if not yet reserved
    for (const item of items) {
      if (item.stock_deducted === 0) {
        const book = db.books.find((b) => b.id === item.book_id);
        if (!book || book.available_stock <= 0) {
          throw new Error(`Stok buku "${item.title}" tidak mencukupi.`);
        }
      }
    }
    for (const item of items) {
      if (item.stock_deducted === 0) {
        const book = db.books.find((b) => b.id === item.book_id)!;
        book.available_stock -= 1;
        book.updated_at = nowIso;
        item.stock_deducted = 1;
      }
      item.status = nextStatus;
    }

    if (nextStatus === 'Disetujui') {
      loan.status = 'Disetujui';
      loan.approved_at = nowIso;
    } else if (nextStatus === 'Siap Diambil') {
      loan.status = 'Siap Diambil';
      loan.approved_at = loan.approved_at || nowIso;
      loan.ready_at = nowIso;
    } else {
      const dueAtIso = calculateDueDate(
        now,
        db.settings.loan_duration_days,
        db.settings.return_cutoff_time
      );
      loan.status = 'Sedang Dipinjam';
      loan.approved_at = loan.approved_at || nowIso;
      loan.ready_at = loan.ready_at || nowIso;
      loan.borrowed_at = nowIso;
      loan.due_at = dueAtIso;

      for (const bc of db.borrower_changes) {
        if (bc.loan_id === loanId && bc.status === 'Menunggu Konfirmasi') {
          bc.status = 'Dibatalkan';
          bc.resolved_at = nowIso;
        }
      }
      for (const item of items) {
        const book = db.books.find((b) => b.id === item.book_id);
        if (book) book.borrow_count += 1;
      }
    }
    loan.processed_by = admin.id;
    loan.updated_at = nowIso;
  } else if (nextStatus === 'Ditolak') {
    if (!['Menunggu', 'Disetujui', 'Siap Diambil'].includes(loan.status)) {
      throw new Error('Transisi status transaksi tidak diizinkan.');
    }
    for (const item of items) {
      if (item.stock_deducted === 1) {
        const book = db.books.find((b) => b.id === item.book_id);
        if (book) {
          book.available_stock = Math.min(book.total_stock, book.available_stock + 1);
          book.updated_at = nowIso;
        }
        item.stock_deducted = 0;
      }
      item.status = 'Ditolak';
    }
    loan.status = 'Ditolak';
    loan.rejection_reason = rejectionReason?.trim() || 'Ditolak oleh pustakawan';
    loan.processed_by = admin.id;
    loan.updated_at = nowIso;

    for (const bc of db.borrower_changes) {
      if (bc.loan_id === loanId && bc.status === 'Menunggu Konfirmasi') {
        bc.status = 'Dibatalkan';
        bc.resolved_at = nowIso;
      }
    }
  } else if (nextStatus === 'Dikembalikan') {
    if (!['Sedang Dipinjam', 'Terlambat'].includes(loan.status)) {
      throw new Error('Transisi status transaksi tidak diizinkan.');
    }
    const { daysLate, fineAmount } = calculateFine(
      loan.due_at,
      now,
      items.length,
      db.settings.fine_per_book_per_day
    );
    const fineStatus =
      fineAmount > 0
        ? loan.fine_status === 'Sudah dibayar'
          ? 'Sudah dibayar'
          : 'Belum dibayar'
        : 'Tidak ada denda';

    const perItemFine = daysLate * db.settings.fine_per_book_per_day;
    for (const item of items) {
      if (item.stock_deducted === 1) {
        const book = db.books.find((b) => b.id === item.book_id);
        if (book) {
          book.available_stock = Math.min(book.total_stock, book.available_stock + 1);
          book.updated_at = nowIso;
        }
      }
      item.stock_deducted = 0;
      item.status = 'Dikembalikan';
      item.returned_at = nowIso;
      item.fine_amount = perItemFine;
    }

    loan.status = 'Dikembalikan';
    loan.returned_at = nowIso;
    loan.fine_amount = fineAmount;
    loan.fine_status = fineStatus;
    loan.processed_by = admin.id;
    loan.updated_at = nowIso;
  }

  db.loan_history.push({
    id: db.nextIds.history++,
    loan_id: loan.id,
    actor_id: admin.id,
    actor_name: admin.full_name,
    action: 'Perubahan Status',
    old_value: prevStatus,
    new_value: nextStatus,
    detail: rejectionReason?.trim()
      ? `Status diubah menjadi ${nextStatus}. Catatan: ${rejectionReason.trim()}`
      : `Status transaksi diperbarui menjadi ${nextStatus} oleh ${admin.full_name}.`,
    created_at: nowIso,
  });

  if (borrower) {
    const dueDateStr = loan.due_at ? formatJakartaDateLong(loan.due_at) : '-';
    const dueTimeStr = loan.due_at
      ? `${db.settings.return_cutoff_time.replace(':', '.')} WIB`
      : '-';
    const fineInfo =
      loan.fine_amount > 0
        ? `${formatRupiahLocal(loan.fine_amount)} (${loan.fine_status})`
        : 'Tidak ada denda (Rp0)';

    insertNotificationIfUnique(db, {
      user_id: loan.user_id,
      loan_id: loan.id,
      type: 'Status',
      dedup_key: null,
      title: `Status Peminjaman: ${nextStatus} (${loan.loan_code})`,
      message: `Status peminjaman buku "${bookTitles}" kini menjadi "${nextStatus}".${
        nextStatus === 'Sedang Dipinjam'
          ? ` Batas pengembalian: ${dueDateStr} pukul ${dueTimeStr}.`
          : ''
      }`,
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

  saveDb(db);
}

export function confirmFineByAdmin(loanId: number): void {
  const db = loadDb();
  const admin = requireAdminUser(db);
  const loan = db.loans.find((l) => l.id === loanId);
  if (!loan) throw new Error('Transaksi tidak ditemukan.');
  if (loan.fine_amount <= 0) throw new Error('Transaksi ini tidak memiliki tagihan denda.');

  const nowIso = new Date().toISOString();
  const prevFineStatus = loan.fine_status;
  loan.fine_status = 'Sudah dibayar';
  loan.fine_paid_at = nowIso;
  loan.updated_at = nowIso;

  db.loan_history.push({
    id: db.nextIds.history++,
    loan_id: loan.id,
    actor_id: admin.id,
    actor_name: admin.full_name,
    action: 'Pembayaran Denda',
    old_value: prevFineStatus,
    new_value: 'Sudah dibayar',
    detail: `Pembayaran denda sebesar ${formatRupiahLocal(loan.fine_amount)} dikonfirmasi oleh ${admin.full_name}.`,
    created_at: nowIso,
  });

  saveDb(db);
}

export function requestBorrowerChangeByAdmin(
  loanId: number,
  toUserId: number,
  reason: string
): void {
  const db = loadDb();
  const admin = requireAdminUser(db);
  if (!Number.isFinite(toUserId) || !reason.trim()) {
    throw new Error('Pilih pengguna pengganti terdaftar dan sertakan alasan perubahan peminjam.');
  }

  const loan = db.loans.find((l) => l.id === loanId);
  if (!loan) throw new Error('Transaksi tidak ditemukan.');
  if (loan.status !== 'Menunggu') {
    throw new Error(
      'Penggantian peminjam hanya diperbolehkan saat status masih Menunggu (sebelum disetujui atau buku diserahkan).'
    );
  }
  if (loan.user_id === toUserId) {
    throw new Error('Pengguna pengganti tidak boleh sama dengan peminjam saat ini.');
  }

  const targetUser = db.users.find(
    (u) => u.id === toUserId && (u.role === 'mahasiswa' || u.role === 'dosen') && u.is_active === 1
  );
  if (!targetUser) throw new Error('Pengguna pengganti tidak ditemukan.');

  const fromUser = db.users.find((u) => u.id === loan.user_id);
  const items = db.loan_items.filter((li) => li.loan_id === loanId);
  const bookTitles = items.map((i) => i.title).join('; ');
  const targetActive = getActiveLoanItemCount(db, toUserId);
  if (targetActive + items.length > db.settings.max_books_per_user) {
    throw new Error(
      `Kuota peminjaman pengguna pengganti tidak mencukupi (aktif ${targetActive} dari maksimal ${db.settings.max_books_per_user} buku).`
    );
  }

  const nowIso = new Date().toISOString();
  for (const bc of db.borrower_changes) {
    if (bc.loan_id === loanId && bc.status === 'Menunggu Konfirmasi') {
      bc.status = 'Dibatalkan';
      bc.resolved_at = nowIso;
    }
  }

  db.borrower_changes.push({
    id: db.nextIds.borrower_change++,
    loan_id: loanId,
    from_user_id: loan.user_id,
    to_user_id: toUserId,
    initiated_by_admin_id: admin.id,
    status: 'Menunggu Konfirmasi',
    reason: reason.trim(),
    created_at: nowIso,
    resolved_at: null,
  });

  db.loan_history.push({
    id: db.nextIds.history++,
    loan_id: loanId,
    actor_id: admin.id,
    actor_name: admin.full_name,
    action: 'Usulan Penggantian Peminjam',
    old_value: fromUser?.full_name || '-',
    new_value: `${targetUser.full_name} (Menunggu Konfirmasi)`,
    detail: `Admin mengusulkan penggantian peminjam kepada ${targetUser.full_name}. Alasan: ${reason.trim()}`,
    created_at: nowIso,
  });

  insertNotificationIfUnique(db, {
    user_id: toUserId,
    loan_id: loanId,
    type: 'Ganti Peminjam',
    dedup_key: null,
    title: `Konfirmasi Pengalihan Peminjam (${loan.loan_code})`,
    message: `Pustakawan mengusulkan pengalihan pengajuan peminjaman buku "${bookTitles}" dari ${fromUser?.full_name || '-'} kepada Anda. Silakan konfirmasi pada halaman Peminjaman Saya atau Notifikasi.`,
    borrower_name: targetUser.full_name,
    book_title: bookTitles,
    due_date_str: '-',
    due_time_str: '-',
    remaining_info: 'Menunggu konfirmasi Anda',
    fine_info: 'Rp0',
    is_read: 0,
    created_at: nowIso,
  });

  saveDb(db);
}

export function saveCategoryByAdmin(input: {
  id?: number;
  name: string;
  subfields: string[];
  description: string;
}): void {
  const db = loadDb();
  requireAdminUser(db);
  const name = input.name.trim();
  const cleanSubs = input.subfields.map((s) => s.trim()).filter(Boolean);
  if (!name || cleanSubs.length === 0) {
    throw new Error('Nama kategori dan daftar sub-bidang wajib diisi.');
  }

  if (input.id && input.id > 0) {
    const cat = db.categories.find((c) => c.id === input.id);
    if (!cat) throw new Error('Kategori tidak ditemukan.');
    cat.name = name;
    cat.subfields = cleanSubs;
    cat.description = input.description.trim();
    for (const b of db.books) {
      if (b.category_id === cat.id) b.category_name = name;
    }
  } else {
    if (db.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('Kategori dengan nama tersebut sudah ada.');
    }
    db.categories.push({
      id: db.nextIds.category++,
      name,
      subfields: cleanSubs,
      description: input.description.trim(),
      created_at: new Date().toISOString(),
    });
  }

  saveDb(db);
}

export function deleteCategoryByAdmin(id: number): void {
  const db = loadDb();
  requireAdminUser(db);
  if (db.books.some((b) => b.category_id === id)) {
    throw new Error('Kategori tidak dapat dihapus karena masih digunakan oleh koleksi buku.');
  }
  db.categories = db.categories.filter((c) => c.id !== id);
  saveDb(db);
}

export function addStudyProgramByAdmin(input: {
  faculty: string;
  name: string;
  code: string;
}): void {
  const db = loadDb();
  requireAdminUser(db);
  const name = input.name.trim();
  if (!input.faculty.trim() || !name || !input.code.trim()) {
    throw new Error('Fakultas, nama program studi, dan kode wajib diisi.');
  }
  if (db.study_programs.some((sp) => sp.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('Program studi tersebut sudah terdaftar.');
  }
  db.study_programs.push({
    id: db.nextIds.study_program++,
    faculty: input.faculty.trim(),
    name,
    code: input.code.trim().toUpperCase(),
    created_at: new Date().toISOString(),
  });
  saveDb(db);
}

export function deleteStudyProgramByAdmin(id: number): void {
  const db = loadDb();
  requireAdminUser(db);
  db.study_programs = db.study_programs.filter((sp) => sp.id !== id);
  saveDb(db);
}

export function updateSettingsByAdmin(input: {
  hours: DayOperationalConfig[];
  max_books_per_user: number;
  loan_duration_days: number;
  fine_per_book_per_day: number;
  return_cutoff_time: string;
  official_logo_data_url: string | null;
}): void {
  const db = loadDb();
  requireAdminUser(db);

  if (input.official_logo_data_url) {
    const isSafe = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(
      input.official_logo_data_url
    );
    if (!isSafe || input.official_logo_data_url.length > 2_000_000) {
      throw new Error(
        'Format logo resmi harus berupa gambar PNG, JPG, WEBP, atau SVG (maks 1,5 MB).'
      );
    }
  }

  db.settings = {
    hours: input.hours.map((h) => ({
      dayIndex: Number(h.dayIndex),
      dayName: String(h.dayName),
      isOpen: Boolean(h.isOpen),
      openTime: String(h.openTime || '08:00').slice(0, 5),
      closeTime: String(h.closeTime || '16:00').slice(0, 5),
    })),
    max_books_per_user: Math.max(1, Number(input.max_books_per_user)),
    loan_duration_days: Math.max(1, Number(input.loan_duration_days)),
    fine_per_book_per_day: Math.max(0, Number(input.fine_per_book_per_day)),
    return_cutoff_time: String(input.return_cutoff_time || '16:00').slice(0, 5),
    official_logo_data_url: input.official_logo_data_url,
    updated_at: new Date().toISOString(),
  };

  saveDb(db);
}

export function createAdminByAdmin(input: {
  full_name: string;
  identifier: string;
  email: string;
  phone: string;
  password: string;
}): void {
  const db = loadDb();
  requireAdminUser(db);

  if (
    !input.full_name?.trim() ||
    !input.identifier?.trim() ||
    !input.email?.trim() ||
    !input.phone?.trim() ||
    !input.password ||
    input.password.length < 8
  ) {
    throw new Error('Lengkapi seluruh data pustakawan baru (password minimal 8 karakter).');
  }

  const cleanEmail = input.email.trim().toLowerCase();
  const cleanId = input.identifier.trim();
  if (db.users.some((u) => u.email.toLowerCase() === cleanEmail || u.identifier === cleanId)) {
    throw new Error('Email atau NIP admin sudah terdaftar.');
  }

  db.users.push({
    id: db.nextIds.user++,
    role: 'admin',
    full_name: input.full_name.trim(),
    identifier: cleanId,
    faculty: 'Unit Perpustakaan Pusat',
    study_program: 'Pustakawan',
    email: cleanEmail,
    phone: input.phone.trim(),
    password_hash: hashPasswordClient(input.password),
    is_active: 1,
    created_at: new Date().toISOString(),
  });

  saveDb(db);
}

export { formatDateTimeWibLocal };
