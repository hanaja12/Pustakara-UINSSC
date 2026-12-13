import crypto from 'crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { db, hashPassword, hashSessionToken, verifyPassword } from './db.ts';
import {
  formatRupiah,
  generateLoanCode,
  getActiveLoanItemCountForUser,
  getLibrarySettings,
  syncLoansAndNotifications,
} from './engine.ts';
import {
  calculateDueDate,
  calculateFine,
  evaluateOperationalStatus,
  formatJakartaDateId,
  getJakartaParts,
} from './timeUtils.ts';
import type {
  DayOperationalConfig,
  LoanItemDetail,
  LoanRecord,
  LoanStatus,
  UserProfile,
  UserRole,
} from '../src/types.ts';

interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  authMode?: 'bearer' | 'cookie';
  sessionTokenHash?: string;
}

const SESSION_COOKIE_NAME = 'pustakara_sid';
const SESSION_TTL_DAYS = 7;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      result[k] = decodeURIComponent(v);
    }
  }
  return result;
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = SESSION_TTL_DAYS * 24 * 60 * 60;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function verifyMutationOrigin(req: Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'PUSTAKARA') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const url = new URL(origin);
      return url.host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function authenticateMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  let rawToken: string | undefined;
  let authMode: 'bearer' | 'cookie' | undefined;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
    authMode = 'bearer';
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      rawToken = cookies[SESSION_COOKIE_NAME];
      authMode = 'cookie';
    }
  }

  if (!rawToken) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu untuk melanjutkan.' });
    return;
  }

  if (
    authMode === 'cookie' &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())
  ) {
    if (!verifyMutationOrigin(req)) {
      res.status(403).json({ error: 'Permintaan lintas sumber ditolak.' });
      return;
    }
  }

  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare(
      `
      SELECT u.id, u.role, u.full_name, u.identifier, u.faculty, u.study_program,
             u.email, u.phone, u.is_active, u.created_at, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `
    )
    .get(tokenHash) as (UserProfile & { expires_at: string }) | undefined;

  if (!row || Date.parse(row.expires_at) <= Date.now() || row.is_active !== 1) {
    if (row) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    res.status(401).json({ error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' });
    return;
  }

  const { expires_at: _exp, ...user } = row;
  req.user = user;
  req.authMode = authMode;
  req.sessionTokenHash = tokenHash;
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: 'Anda tidak memiliki hak akses untuk membuka halaman atau fitur ini.',
      });
      return;
    }
    next();
  };
}

function createSessionForUser(req: Request, res: Response, userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt.toISOString(), now.toISOString());
  setSessionCookie(req, res, rawToken);
  return rawToken;
}

function hydrateLoans(loanRows: Array<Record<string, unknown>>): LoanRecord[] {
  if (loanRows.length === 0) return [];
  const itemsStmt = db.prepare(`
    SELECT li.id, li.loan_id, li.book_id, b.book_code, b.isbn, b.title, b.author,
           b.shelf_location, b.cover_image, li.quantity, li.status, li.returned_at, li.fine_amount
    FROM loan_items li
    JOIN books b ON b.id = li.book_id
    WHERE li.loan_id = ?
    ORDER BY li.id ASC
  `);
  const historyStmt = db.prepare(`
    SELECT h.id, h.loan_id, h.actor_id, u.full_name as actor_name, h.action,
           h.old_value, h.new_value, h.detail, h.created_at
    FROM loan_history_logs h
    LEFT JOIN users u ON u.id = h.actor_id
    WHERE h.loan_id = ?
    ORDER BY h.id DESC
  `);
  const changeReqStmt = db.prepare(`
    SELECT bcr.*, uf.full_name as from_user_name, ut.full_name as to_user_name,
           ut.identifier as to_user_identifier
    FROM borrower_change_requests bcr
    JOIN users uf ON uf.id = bcr.from_user_id
    JOIN users ut ON ut.id = bcr.to_user_id
    WHERE bcr.loan_id = ? AND bcr.status = 'Menunggu Konfirmasi'
    ORDER BY bcr.id DESC
    LIMIT 1
  `);

  return loanRows.map((row) => {
    const id = Number(row.id);
    const items = itemsStmt.all(id) as LoanItemDetail[];
    const history = historyStmt.all(id) as LoanRecord['history'];
    const pendingChange = (changeReqStmt.get(id) as LoanRecord['pending_change_request']) || null;
    return {
      ...(row as unknown as Omit<LoanRecord, 'items' | 'history' | 'pending_change_request'>),
      items,
      history,
      pending_change_request: pendingChange,
    };
  });
}

function getBooksList(filters?: {
  q?: string;
  categoryId?: number;
  subfield?: string;
  studyProgram?: string;
  sort?: string;
}) {
  let sql = `
    SELECT b.*, c.name as category_name
    FROM books b
    JOIN categories c ON c.id = b.category_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (filters?.q && filters.q.trim()) {
    const like = `%${filters.q.trim()}%`;
    sql += ` AND (b.title LIKE ? OR b.author LIKE ? OR b.isbn LIKE ? OR b.book_code LIKE ? OR c.name LIKE ? OR b.subfield LIKE ? OR b.study_program LIKE ?)`;
    params.push(like, like, like, like, like, like, like);
  }
  if (filters?.categoryId && Number.isFinite(filters.categoryId)) {
    sql += ` AND b.category_id = ?`;
    params.push(filters.categoryId);
  }
  if (filters?.subfield && filters.subfield.trim()) {
    sql += ` AND b.subfield = ?`;
    params.push(filters.subfield.trim());
  }
  if (filters?.studyProgram && filters.studyProgram.trim()) {
    sql += ` AND b.study_program = ?`;
    params.push(filters.studyProgram.trim());
  }

  if (filters?.sort === 'popular') {
    sql += ` ORDER BY b.borrow_count DESC, b.id DESC`;
  } else if (filters?.sort === 'available') {
    sql += ` ORDER BY b.available_stock DESC, b.id DESC`;
  } else {
    sql += ` ORDER BY b.publish_year DESC, b.id DESC`;
  }

  return db.prepare(sql).all(...params);
}

export function createApiRouter() {
  const router = express.Router();

  // ============================================================================
  // PUBLIC CATALOG & BOOTSTRAP
  // ============================================================================
  router.get('/public/bootstrap', (_req, res) => {
    try {
      syncLoansAndNotifications();
      const settings = getLibrarySettings();
      const operationalStatus = evaluateOperationalStatus(settings.hours);

      const catRows = db
        .prepare(
          `
          SELECT c.*, (SELECT COUNT(*) FROM books b WHERE b.category_id = c.id) as book_count
          FROM categories c
          ORDER BY c.id ASC
        `
        )
        .all() as Array<{
        id: number;
        name: string;
        subfields_json: string;
        description: string;
        book_count: number;
        created_at: string;
      }>;

      const categories = catRows.map((c) => ({
        id: c.id,
        name: c.name,
        subfields: JSON.parse(c.subfields_json) as string[],
        description: c.description,
        book_count: c.book_count,
        created_at: c.created_at,
      }));

      const studyPrograms = db
        .prepare('SELECT * FROM study_programs ORDER BY faculty ASC, name ASC')
        .all();

      const books = getBooksList({ sort: 'newest' });
      const totals = db
        .prepare(
          `
          SELECT COUNT(*) as titles, COALESCE(SUM(total_stock), 0) as copies,
                 COALESCE(SUM(available_stock), 0) as available
          FROM books
        `
        )
        .get() as { titles: number; copies: number; available: number };

      res.json({
        settings,
        operationalStatus,
        categories,
        studyPrograms,
        books,
        totals,
      });
    } catch (err) {
      console.error('Bootstrap error:', err);
      res.status(500).json({ error: 'Gagal memuat data perpustakaan.' });
    }
  });

  router.get('/books', (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const categoryId = req.query.categoryId ? Number(req.query.categoryId) : undefined;
      const subfield = typeof req.query.subfield === 'string' ? req.query.subfield : undefined;
      const studyProgram =
        typeof req.query.studyProgram === 'string' ? req.query.studyProgram : undefined;
      const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';

      const books = getBooksList({ q, categoryId, subfield, studyProgram, sort });
      res.json({ books });
    } catch (err) {
      console.error('Books query error:', err);
      res.status(500).json({ error: 'Gagal memuat daftar buku.' });
    }
  });

  router.get('/books/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID buku tidak valid.' });
      return;
    }
    const book = db
      .prepare(
        `
        SELECT b.*, c.name as category_name
        FROM books b
        JOIN categories c ON c.id = b.category_id
        WHERE b.id = ?
      `
      )
      .get(id);
    if (!book) {
      res.status(404).json({ error: 'Buku tidak ditemukan.' });
      return;
    }
    res.json({ book });
  });

  // ============================================================================
  // AUTHENTICATION & REGISTRATION
  // ============================================================================
  router.get('/auth/admin-status', (_req, res) => {
    const adminExists = Boolean(
      db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()
    );
    const envPasscodeConfigured = Boolean(
      process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0
    );
    res.json({ adminClaimed: adminExists, envPasscodeConfigured });
  });

  router.post('/auth/admin-claim', (req, res) => {
    try {
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      if (envPasscode) {
        res.status(403).json({
          error:
            'Kredensial admin telah dikelola melalui konfigurasi server. Silakan masuk melalui tab Masuk Admin.',
        });
        return;
      }

      const { full_name, identifier, email, phone, password, confirm_password } = req.body || {};
      if (
        !full_name ||
        !identifier ||
        !email ||
        !phone ||
        !password ||
        password !== confirm_password
      ) {
        res.status(400).json({
          error: 'Lengkapi seluruh data pustakawan dan pastikan konfirmasi password cocok.',
        });
        return;
      }
      if (String(password).length < 8) {
        res.status(400).json({ error: 'Password admin minimal 8 karakter.' });
        return;
      }

      const cleanEmail = String(email).trim().toLowerCase();
      const cleanId = String(identifier).trim();
      const now = new Date().toISOString();
      const passwordHash = hashPassword(String(password));

      let createdUserId: number;
      const tx = db.transaction(() => {
        const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
        if (existingAdmin) {
          throw new Error('ADMIN_ALREADY_CLAIMED');
        }
        const conflict = db
          .prepare('SELECT id FROM users WHERE email = ? OR identifier = ?')
          .get(cleanEmail, cleanId);
        if (conflict) {
          throw new Error('USER_CONFLICT');
        }
        const info = db
          .prepare(
            `
            INSERT INTO users (
              role, full_name, identifier, faculty, study_program,
              email, phone, password_hash, is_active, created_at
            ) VALUES ('admin', ?, ?, 'Unit Perpustakaan Pusat', 'Pustakawan Utama', ?, ?, ?, 1, ?)
          `
          )
          .run(String(full_name).trim(), cleanId, cleanEmail, String(phone).trim(), passwordHash, now);
        createdUserId = Number(info.lastInsertRowid);
      });

      tx();

      const user = db
        .prepare(
          'SELECT id, role, full_name, identifier, faculty, study_program, email, phone, is_active, created_at FROM users WHERE id = ?'
        )
        .get(createdUserId!) as UserProfile;
      const token = createSessionForUser(req, res, user.id);
      res.status(201).json({ user, token });
    } catch (err) {
      if (err instanceof Error && err.message === 'ADMIN_ALREADY_CLAIMED') {
        res.status(409).json({ error: 'Akun pustakawan utama sudah diaktivasi sebelumnya.' });
        return;
      }
      if (err instanceof Error && err.message === 'USER_CONFLICT') {
        res.status(409).json({ error: 'Email atau NIP sudah terdaftar.' });
        return;
      }
      console.error('Admin claim error:', err);
      res.status(500).json({ error: 'Gagal mengaktivasi akun admin.' });
    }
  });

  router.post('/auth/register', (req, res) => {
    try {
      const {
        role,
        full_name,
        identifier,
        faculty,
        study_program,
        email,
        phone,
        password,
        confirm_password,
      } = req.body || {};

      // Strictly forbid public registration of 'admin'
      if (role !== 'mahasiswa' && role !== 'dosen') {
        res.status(403).json({
          error: 'Pendaftaran umum hanya diperbolehkan untuk Mahasiswa dan Dosen.',
        });
        return;
      }

      if (
        !full_name ||
        !identifier ||
        !faculty ||
        !study_program ||
        !email ||
        !phone ||
        !password ||
        !confirm_password
      ) {
        res.status(400).json({ error: 'Seluruh kolom formulir pendaftaran wajib diisi.' });
        return;
      }

      if (String(password).length < 6) {
        res.status(400).json({ error: 'Password minimal 6 karakter.' });
        return;
      }

      if (password !== confirm_password) {
        res.status(400).json({ error: 'Password dan konfirmasi password tidak cocok.' });
        return;
      }

      const cleanEmail = String(email).trim().toLowerCase();
      const cleanId = String(identifier).trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Format email aktif tidak valid.' });
        return;
      }

      const existing = db
        .prepare('SELECT id, email, identifier FROM users WHERE email = ? OR identifier = ?')
        .get(cleanEmail, cleanId) as { id: number; email: string; identifier: string } | undefined;
      if (existing) {
        res.status(409).json({
          error:
            existing.email.toLowerCase() === cleanEmail
              ? 'Email tersebut sudah terdaftar di sistem.'
              : `${role === 'mahasiswa' ? 'NIM' : 'NIP/NIDN'} tersebut sudah terdaftar di sistem.`,
        });
        return;
      }

      const now = new Date().toISOString();
      const passwordHash = hashPassword(String(password));

      const info = db
        .prepare(
          `
          INSERT INTO users (
            role, full_name, identifier, faculty, study_program,
            email, phone, password_hash, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `
        )
        .run(
          role,
          String(full_name).trim(),
          cleanId,
          String(faculty).trim(),
          String(study_program).trim(),
          cleanEmail,
          String(phone).trim(),
          passwordHash,
          now
        );

      const user = db
        .prepare(
          'SELECT id, role, full_name, identifier, faculty, study_program, email, phone, is_active, created_at FROM users WHERE id = ?'
        )
        .get(Number(info.lastInsertRowid)) as UserProfile;

      const token = createSessionForUser(req, res, user.id);
      res.status(201).json({ user, token });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Gagal memproses pendaftaran akun.' });
    }
  });

  router.post('/auth/login', (req, res) => {
    try {
      const { account, password, expected_portal } = req.body || {};
      if (!account || !password) {
        res.status(400).json({ error: 'Masukkan email / NIM / NIP dan password Anda.' });
        return;
      }

      const cleanAccount = String(account).trim();
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();

      // Check ADMIN_PASSCODE override when logging into admin portal
      if (expected_portal === 'admin' && envPasscode && String(password) === envPasscode) {
        let adminUser = db
          .prepare("SELECT * FROM users WHERE role = 'admin' AND (email = ? OR identifier = ?) LIMIT 1")
          .get(cleanAccount.toLowerCase(), cleanAccount) as
          | (UserProfile & { password_hash: string })
          | undefined;
        if (!adminUser) {
          adminUser = db
            .prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1")
            .get() as (UserProfile & { password_hash: string }) | undefined;
        }
        if (!adminUser) {
          const now = new Date().toISOString();
          const info = db
            .prepare(
              `
              INSERT INTO users (
                role, full_name, identifier, faculty, study_program,
                email, phone, password_hash, is_active, created_at
              ) VALUES ('admin', 'Pustakawan Utama UINSSC', 'ADMIN-UINSSC-01', 'Unit Perpustakaan Pusat', 'Pustakawan Utama', 'admin@pustakara.uinssc.ac.id', '0231-481264', ?, 1, ?)
            `
            )
            .run(hashPassword(envPasscode), now);
          adminUser = db
            .prepare('SELECT * FROM users WHERE id = ?')
            .get(Number(info.lastInsertRowid)) as UserProfile & { password_hash: string };
        }

        const { password_hash: _ph, ...safeAdmin } = adminUser;
        const token = createSessionForUser(req, res, safeAdmin.id);
        res.json({ user: safeAdmin, token });
        return;
      }

      const userRow = db
        .prepare('SELECT * FROM users WHERE email = ? OR identifier = ? LIMIT 1')
        .get(cleanAccount.toLowerCase(), cleanAccount) as
        | (UserProfile & { password_hash: string })
        | undefined;

      if (!userRow || !verifyPassword(String(password), userRow.password_hash)) {
        res.status(401).json({ error: 'Email / NIM / NIP atau password salah.' });
        return;
      }

      if (userRow.is_active !== 1) {
        res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh pengelola.' });
        return;
      }

      if (expected_portal === 'admin' && userRow.role !== 'admin') {
        res.status(403).json({ error: 'Portal ini khusus untuk akun Admin / Pustakawan.' });
        return;
      }
      if (expected_portal === 'member' && userRow.role === 'admin') {
        res.status(403).json({ error: 'Akun Admin silakan masuk melalui tab Masuk Admin.' });
        return;
      }

      const { password_hash: _ph, ...safeUser } = userRow;
      const token = createSessionForUser(req, res, safeUser.id);
      res.json({ user: safeUser, token });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Gagal memproses login.' });
    }
  });

  router.post('/auth/logout', authenticateMiddleware, (req: AuthenticatedRequest, res) => {
    if (req.sessionTokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/auth/me', authenticateMiddleware, (req: AuthenticatedRequest, res) => {
    syncLoansAndNotifications();
    const user = req.user!;
    const activeLoansCount = getActiveLoanItemCountForUser(user.id);
    const unreadNotifications = (
      db
        .prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0')
        .get(user.id) as { c: number }
    ).c;
    const pendingChangeCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM borrower_change_requests WHERE to_user_id = ? AND status = 'Menunggu Konfirmasi'"
        )
        .get(user.id) as { c: number }
    ).c;

    res.json({
      user: { ...user, active_loans_count: activeLoansCount },
      unreadNotifications,
      pendingChangeCount,
    });
  });

  router.patch('/auth/profile', authenticateMiddleware, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { full_name, phone, faculty, study_program } = req.body || {};
    if (!full_name || !phone || !faculty || !study_program) {
      res.status(400).json({ error: 'Semua data profil wajib diisi.' });
      return;
    }

    db.prepare(
      `
      UPDATE users
      SET full_name = ?, phone = ?, faculty = ?, study_program = ?
      WHERE id = ?
    `
    ).run(
      String(full_name).trim(),
      String(phone).trim(),
      String(faculty).trim(),
      String(study_program).trim(),
      user.id
    );

    const updated = db
      .prepare(
        'SELECT id, role, full_name, identifier, faculty, study_program, email, phone, is_active, created_at FROM users WHERE id = ?'
      )
      .get(user.id) as UserProfile;
    res.json({ user: updated });
  });

  // ============================================================================
  // MEMBER BORROWING, CANCELLATION, NOTIFICATIONS, BORROWER REPLACEMENT
  // ============================================================================
  router.post(
    '/loans',
    authenticateMiddleware,
    requireRole('mahasiswa', 'dosen'),
    (req: AuthenticatedRequest, res) => {
      try {
        syncLoansAndNotifications();
        const user = req.user!;
        const settings = getLibrarySettings();
        const opStatus = evaluateOperationalStatus(settings.hours);

        if (!opStatus.isOpenNow) {
          res.status(403).json({
            error: opStatus.reason,
            operationalStatus: opStatus,
          });
          return;
        }

        const rawBookIds = Array.isArray(req.body?.bookIds) ? req.body.bookIds : [];
        const uniqueBookIds: number[] = Array.from(
          new Set(rawBookIds.map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0))
        );

        if (uniqueBookIds.length === 0) {
          res.status(400).json({ error: 'Pilih minimal 1 buku untuk diajukan peminjaman.' });
          return;
        }
        if (uniqueBookIds.length > settings.max_books_per_user) {
          res.status(400).json({
            error: `Maksimal pengajuan adalah ${settings.max_books_per_user} buku.`,
          });
          return;
        }

        const notes = req.body?.notes ? String(req.body.notes).trim().slice(0, 300) : null;
        const now = new Date();
        const nowIso = now.toISOString();

        let createdLoanId = 0;

        const tx = db.transaction(() => {
          const activeCount = getActiveLoanItemCountForUser(user.id);
          if (activeCount + uniqueBookIds.length > settings.max_books_per_user) {
            throw new Error(
              `MAX_LIMIT:${activeCount}:${settings.max_books_per_user}`
            );
          }

          // Check duplicate book already borrowed/pending by this user
          const existingActiveBookRows = db
            .prepare(
              `
              SELECT li.book_id, b.title
              FROM loan_items li
              JOIN loans l ON l.id = li.loan_id
              JOIN books b ON b.id = li.book_id
              WHERE l.user_id = ?
                AND l.status IN ('Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat')
            `
            )
            .all(user.id) as Array<{ book_id: number; title: string }>;

          const activeBookIdSet = new Set(existingActiveBookRows.map((r) => r.book_id));

          const selectedBooks: Array<{ id: number; title: string; available_stock: number }> = [];
          for (const bookId of uniqueBookIds) {
            const book = db
              .prepare('SELECT id, title, available_stock FROM books WHERE id = ?')
              .get(bookId) as { id: number; title: string; available_stock: number } | undefined;

            if (!book) {
              throw new Error(`NOT_FOUND:${bookId}`);
            }
            if (book.available_stock <= 0) {
              throw new Error(`OUT_OF_STOCK:${book.title}`);
            }
            if (activeBookIdSet.has(book.id)) {
              throw new Error(`DUPLICATE_BOOK:${book.title}`);
            }
            selectedBooks.push(book);
          }

          const loanCode = generateLoanCode();
          const loanInfo = db
            .prepare(
              `
              INSERT INTO loans (
                loan_code, user_id, status, requested_at, fine_amount, fine_status, notes, updated_at
              ) VALUES (?, ?, 'Menunggu', ?, 0, 'Tidak ada denda', ?, ?)
            `
            )
            .run(loanCode, user.id, nowIso, notes, nowIso);

          createdLoanId = Number(loanInfo.lastInsertRowid);

          const insertItem = db.prepare(`
            INSERT INTO loan_items (loan_id, book_id, quantity, stock_deducted, status, fine_amount)
            VALUES (?, ?, 1, 0, 'Menunggu', 0)
          `);
          for (const b of selectedBooks) {
            insertItem.run(createdLoanId, b.id);
          }

          const titlesJoined = selectedBooks.map((b) => b.title).join('; ');
          db.prepare(
            `
            INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
            VALUES (?, ?, 'Pengajuan Peminjaman', NULL, 'Menunggu', ?, ?)
          `
          ).run(
            createdLoanId,
            user.id,
            `Pengajuan peminjaman ${selectedBooks.length} buku: ${titlesJoined}`,
            nowIso
          );

          db.prepare(
            `
            INSERT INTO notifications (
              user_id, loan_id, type, dedup_key, title, message,
              borrower_name, book_title, due_date_str, due_time_str,
              remaining_info, fine_info, is_read, created_at
            ) VALUES (?, ?, 'Status', ?, ?, ?, ?, ?, '-', '-', 'Menunggu persetujuan pustakawan', 'Rp0', 0, ?)
          `
          ).run(
            user.id,
            createdLoanId,
            `Status:Menunggu:${createdLoanId}`,
            `Pengajuan Diterima (${loanCode})`,
            `Pengajuan peminjaman buku "${titlesJoined}" telah dicatat dan sedang menunggu pemeriksaan pustakawan.`,
            user.full_name,
            titlesJoined,
            nowIso
          );
        });

        tx();

        const createdRow = db
          .prepare(
            `
            SELECT l.*, u.full_name as borrower_name, u.identifier as borrower_identifier,
                   u.role as borrower_role, u.faculty as borrower_faculty,
                   u.study_program as borrower_study_program, u.email as borrower_email,
                   u.phone as borrower_phone
            FROM loans l
            JOIN users u ON u.id = l.user_id
            WHERE l.id = ?
          `
          )
          .get(createdLoanId) as Record<string, unknown>;

        res.status(201).json({ loan: hydrateLoans([createdRow])[0] });
      } catch (err) {
        if (err instanceof Error) {
          if (err.message.startsWith('MAX_LIMIT:')) {
            const [, active, max] = err.message.split(':');
            res.status(400).json({
              error: `Batas maksimal peminjaman terlampaui (${max} buku). Anda saat ini memiliki ${active} buku dalam status aktif/menunggu.`,
            });
            return;
          }
          if (err.message.startsWith('OUT_OF_STOCK:')) {
            const title = err.message.slice('OUT_OF_STOCK:'.length);
            res.status(400).json({ error: `Stok buku "${title}" sedang habis.` });
            return;
          }
          if (err.message.startsWith('DUPLICATE_BOOK:')) {
            const title = err.message.slice('DUPLICATE_BOOK:'.length);
            res.status(400).json({
              error: `Anda sudah memiliki pengajuan atau peminjaman aktif untuk buku "${title}".`,
            });
            return;
          }
          if (err.message.startsWith('NOT_FOUND:')) {
            res.status(404).json({ error: 'Buku yang dipilih tidak ditemukan.' });
            return;
          }
        }
        console.error('Create loan error:', err);
        res.status(500).json({ error: 'Gagal mengajukan peminjaman.' });
      }
    }
  );

  router.get(
    '/loans/my',
    authenticateMiddleware,
    requireRole('mahasiswa', 'dosen'),
    (req: AuthenticatedRequest, res) => {
      syncLoansAndNotifications();
      const user = req.user!;
      const rows = db
        .prepare(
          `
          SELECT l.*, u.full_name as borrower_name, u.identifier as borrower_identifier,
                 u.role as borrower_role, u.faculty as borrower_faculty,
                 u.study_program as borrower_study_program, u.email as borrower_email,
                 u.phone as borrower_phone
          FROM loans l
          JOIN users u ON u.id = l.user_id
          WHERE l.user_id = ?
          ORDER BY l.id DESC
        `
        )
        .all(user.id) as Array<Record<string, unknown>>;

      res.json({ loans: hydrateLoans(rows) });
    }
  );

  router.post(
    '/loans/:id/cancel',
    authenticateMiddleware,
    requireRole('mahasiswa', 'dosen'),
    (req: AuthenticatedRequest, res) => {
      const user = req.user!;
      const loanId = Number(req.params.id);
      if (!Number.isFinite(loanId)) {
        res.status(400).json({ error: 'ID transaksi tidak valid.' });
        return;
      }

      const nowIso = new Date().toISOString();
      try {
        const tx = db.transaction(() => {
          const loan = db
            .prepare('SELECT id, user_id, status, loan_code FROM loans WHERE id = ?')
            .get(loanId) as
            | { id: number; user_id: number; status: LoanStatus; loan_code: string }
            | undefined;
          if (!loan || loan.user_id !== user.id) {
            throw new Error('NOT_FOUND');
          }
          if (loan.status !== 'Menunggu') {
            throw new Error('CANNOT_CANCEL');
          }

          db.prepare(
            "UPDATE loans SET status = 'Dibatalkan', updated_at = ? WHERE id = ?"
          ).run(nowIso, loanId);
          db.prepare(
            "UPDATE loan_items SET status = 'Dibatalkan' WHERE loan_id = ?"
          ).run(loanId);
          db.prepare(
            `
            UPDATE borrower_change_requests
            SET status = 'Dibatalkan', resolved_at = ?
            WHERE loan_id = ? AND status = 'Menunggu Konfirmasi'
          `
          ).run(nowIso, loanId);
          db.prepare(
            `
            INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
            VALUES (?, ?, 'Pembatalan Pemohon', 'Menunggu', 'Dibatalkan', 'Pengajuan dibatalkan oleh peminjam sebelum disetujui.', ?)
          `
          ).run(loanId, user.id, nowIso);
        });
        tx();
        res.json({ ok: true });
      } catch (err) {
        if (err instanceof Error && err.message === 'NOT_FOUND') {
          res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
          return;
        }
        if (err instanceof Error && err.message === 'CANNOT_CANCEL') {
          res.status(400).json({
            error: 'Hanya pengajuan dengan status Menunggu yang dapat dibatalkan.',
          });
          return;
        }
        res.status(500).json({ error: 'Gagal membatalkan pengajuan.' });
      }
    }
  );

  router.get('/notifications', authenticateMiddleware, (req: AuthenticatedRequest, res) => {
    syncLoansAndNotifications();
    const user = req.user!;
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100')
      .all(user.id);
    res.json({ notifications });
  });

  router.post(
    '/notifications/:id/read',
    authenticateMiddleware,
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
        id,
        req.user!.id
      );
      res.json({ ok: true });
    }
  );

  router.post('/notifications/read-all', authenticateMiddleware, (req: AuthenticatedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  router.get(
    '/borrower-changes/my',
    authenticateMiddleware,
    requireRole('mahasiswa', 'dosen'),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `
          SELECT bcr.*, l.loan_code, l.status as loan_status,
                 uf.full_name as from_user_name, uf.identifier as from_user_identifier,
                 GROUP_CONCAT(b.title, '; ') as book_titles
          FROM borrower_change_requests bcr
          JOIN loans l ON l.id = bcr.loan_id
          JOIN users uf ON uf.id = bcr.from_user_id
          JOIN loan_items li ON li.loan_id = l.id
          JOIN books b ON b.id = li.book_id
          WHERE bcr.to_user_id = ?
          GROUP BY bcr.id
          ORDER BY bcr.id DESC
        `
        )
        .all(req.user!.id);
      res.json({ requests: rows });
    }
  );

  router.post(
    '/borrower-changes/:id/respond',
    authenticateMiddleware,
    requireRole('mahasiswa', 'dosen'),
    (req: AuthenticatedRequest, res) => {
      const user = req.user!;
      const reqId = Number(req.params.id);
      const accept = Boolean(req.body?.accept);
      const nowIso = new Date().toISOString();
      const settings = getLibrarySettings();

      try {
        const tx = db.transaction(() => {
          const changeReq = db
            .prepare('SELECT * FROM borrower_change_requests WHERE id = ?')
            .get(reqId) as
            | {
                id: number;
                loan_id: number;
                from_user_id: number;
                to_user_id: number;
                status: string;
                reason: string;
              }
            | undefined;

          if (!changeReq || changeReq.to_user_id !== user.id) {
            throw new Error('NOT_FOUND');
          }
          if (changeReq.status !== 'Menunggu Konfirmasi') {
            throw new Error('ALREADY_RESOLVED');
          }

          const loan = db
            .prepare('SELECT id, loan_code, user_id, status FROM loans WHERE id = ?')
            .get(changeReq.loan_id) as
            | { id: number; loan_code: string; user_id: number; status: LoanStatus }
            | undefined;

          if (!loan || loan.status !== 'Menunggu') {
            throw new Error('LOAN_NOT_ELIGIBLE');
          }

          const fromUser = db
            .prepare('SELECT id, full_name FROM users WHERE id = ?')
            .get(changeReq.from_user_id) as { id: number; full_name: string };

          const items = db
            .prepare(
              'SELECT b.title FROM loan_items li JOIN books b ON b.id = li.book_id WHERE li.loan_id = ?'
            )
            .all(loan.id) as Array<{ title: string }>;
          const bookTitles = items.map((i) => i.title).join('; ');

          if (!accept) {
            db.prepare(
              "UPDATE borrower_change_requests SET status = 'Ditolak', resolved_at = ? WHERE id = ?"
            ).run(nowIso, reqId);
            db.prepare(
              `
              INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
              VALUES (?, ?, 'Penolakan Pengalihan Peminjam', ?, ?, ?, ?)
            `
            ).run(
              loan.id,
              user.id,
              fromUser.full_name,
              fromUser.full_name,
              `${user.full_name} menolak pengalihan peminjam.`,
              nowIso
            );
            return;
          }

          const targetActiveCount = getActiveLoanItemCountForUser(user.id);
          if (targetActiveCount + items.length > settings.max_books_per_user) {
            throw new Error(`MAX_LIMIT:${targetActiveCount}:${settings.max_books_per_user}`);
          }

          db.prepare(
            "UPDATE borrower_change_requests SET status = 'Dikonfirmasi', resolved_at = ? WHERE id = ?"
          ).run(nowIso, reqId);

          db.prepare('UPDATE loans SET user_id = ?, updated_at = ? WHERE id = ?').run(
            user.id,
            nowIso,
            loan.id
          );

          db.prepare(
            `
            INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
            VALUES (?, ?, 'Konfirmasi Pengalihan Peminjam', ?, ?, ?, ?)
          `
          ).run(
            loan.id,
            user.id,
            fromUser.full_name,
            user.full_name,
            `Peminjam dialihkan dari ${fromUser.full_name} ke ${user.full_name} setelah konfirmasi pengguna pengganti. Alasan: ${changeReq.reason}`,
            nowIso
          );

          // Notify both parties
          db.prepare(
            `
            INSERT INTO notifications (
              user_id, loan_id, type, dedup_key, title, message,
              borrower_name, book_title, due_date_str, due_time_str,
              remaining_info, fine_info, is_read, created_at
            ) VALUES (?, ?, 'Ganti Peminjam', NULL, ?, ?, ?, ?, '-', '-', 'Pengalihan peminjam dikonfirmasi', 'Rp0', 0, ?)
          `
          ).run(
            fromUser.id,
            loan.id,
            `Pengalihan Peminjam Selesai (${loan.loan_code})`,
            `Pengajuan peminjaman "${bookTitles}" telah resmi dialihkan kepada ${user.full_name}.`,
            user.full_name,
            bookTitles,
            nowIso
          );

          db.prepare(
            `
            INSERT INTO notifications (
              user_id, loan_id, type, dedup_key, title, message,
              borrower_name, book_title, due_date_str, due_time_str,
              remaining_info, fine_info, is_read, created_at
            ) VALUES (?, ?, 'Ganti Peminjam', NULL, ?, ?, ?, ?, '-', '-', 'Anda tercatat sebagai peminjam resmi', 'Rp0', 0, ?)
          `
          ).run(
            user.id,
            loan.id,
            `Pengalihan Peminjam Berhasil (${loan.loan_code})`,
            `Anda telah mengonfirmasi pengalihan peminjaman untuk buku "${bookTitles}". Status saat ini: Menunggu persetujuan pustakawan.`,
            user.full_name,
            bookTitles,
            nowIso
          );
        });

        tx();
        res.json({ ok: true });
      } catch (err) {
        if (err instanceof Error) {
          if (err.message === 'NOT_FOUND') {
            res.status(404).json({ error: 'Permintaan pengalihan tidak ditemukan.' });
            return;
          }
          if (err.message === 'ALREADY_RESOLVED') {
            res.status(400).json({ error: 'Permintaan pengalihan sudah diproses sebelumnya.' });
            return;
          }
          if (err.message === 'LOAN_NOT_ELIGIBLE') {
            res.status(400).json({
              error: 'Perubahan peminjam tidak dapat dilakukan karena status pengajuan bukan lagi Menunggu.',
            });
            return;
          }
          if (err.message.startsWith('MAX_LIMIT:')) {
            const [, active, max] = err.message.split(':');
            res.status(400).json({
              error: `Kuota peminjaman Anda tidak mencukupi (aktif ${active} dari maksimal ${max} buku).`,
            });
            return;
          }
        }
        res.status(500).json({ error: 'Gagal memproses konfirmasi pengalihan.' });
      }
    }
  );

  // ============================================================================
  // ADMIN / PUSTAKAWAN ROUTES
  // ============================================================================
  const adminOnly = [authenticateMiddleware, requireRole('admin')] as const;

  router.get('/admin/dashboard', ...adminOnly, (_req, res) => {
    syncLoansAndNotifications();

    const bookTotals = db
      .prepare(
        `
        SELECT COUNT(*) as totalBooks,
               COALESCE(SUM(total_stock), 0) as totalStockCopies,
               COALESCE(SUM(available_stock), 0) as totalAvailableCopies
        FROM books
      `
      )
      .get() as { totalBooks: number; totalStockCopies: number; totalAvailableCopies: number };

    const totalBorrowedCopies = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM loan_items WHERE status IN ('Sedang Dipinjam', 'Terlambat')"
        )
        .get() as { c: number }
    ).c;

    const totalMahasiswa = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'mahasiswa'").get() as { c: number }
    ).c;

    const totalDosen = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'dosen'").get() as { c: number }
    ).c;

    const totalPendingLoans = (
      db.prepare("SELECT COUNT(*) as c FROM loans WHERE status = 'Menunggu'").get() as { c: number }
    ).c;

    const totalReturnedLoans = (
      db.prepare("SELECT COUNT(*) as c FROM loans WHERE status = 'Dikembalikan'").get() as {
        c: number;
      }
    ).c;

    const totalOverdueLoans = (
      db.prepare("SELECT COUNT(*) as c FROM loans WHERE status = 'Terlambat'").get() as {
        c: number;
      }
    ).c;

    const totalUnpaidFineAmount = (
      db
        .prepare(
          "SELECT COALESCE(SUM(fine_amount), 0) as s FROM loans WHERE fine_status = 'Belum dibayar'"
        )
        .get() as { s: number }
    ).s;

    // Last 7 days daily series (Jakarta dates) for Peminjaman & Pengembalian chart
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

      const borrowedDay = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM loans WHERE borrowed_at IS NOT NULL AND substr(datetime(borrowed_at, '+7 hours'), 1, 10) = ?"
          )
          .get(parts.isoDate) as { c: number }
      ).c;

      const requestedDay = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM loans WHERE substr(datetime(requested_at, '+7 hours'), 1, 10) = ?"
          )
          .get(parts.isoDate) as { c: number }
      ).c;

      const returnedDay = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM loans WHERE returned_at IS NOT NULL AND substr(datetime(returned_at, '+7 hours'), 1, 10) = ?"
          )
          .get(parts.isoDate) as { c: number }
      ).c;

      monthlySeries.push({
        label: dayLabel,
        peminjaman: Math.max(borrowedDay, requestedDay),
        pengembalian: returnedDay,
      });
    }

    const categoryBreakdown = db
      .prepare(
        `
        SELECT c.name, COUNT(b.id) as totalBooks, COALESCE(SUM(b.total_stock), 0) as totalCopies
        FROM categories c
        LEFT JOIN books b ON b.category_id = c.id
        GROUP BY c.id
        ORDER BY c.id ASC
      `
      )
      .all();

    res.json({
      stats: {
        totalBooks: bookTotals.totalBooks,
        totalStockCopies: bookTotals.totalStockCopies,
        totalAvailableCopies: bookTotals.totalAvailableCopies,
        totalBorrowedCopies,
        totalMahasiswa,
        totalDosen,
        totalPendingLoans,
        totalReturnedLoans,
        totalOverdueLoans,
        totalUnpaidFineAmount,
        monthlySeries,
        categoryBreakdown,
      },
    });
  });

  // Books CRUD
  router.post('/admin/books', ...adminOnly, (req, res) => {
    try {
      const {
        book_code,
        isbn,
        title,
        author,
        publisher,
        publish_year,
        category_id,
        subfield,
        study_program,
        classification_no,
        shelf_location,
        total_stock,
        cover_image,
        description,
      } = req.body || {};

      if (
        !book_code ||
        !isbn ||
        !title ||
        !author ||
        !publisher ||
        !publish_year ||
        !category_id ||
        !subfield ||
        !study_program ||
        !classification_no ||
        !shelf_location ||
        total_stock === undefined
      ) {
        res.status(400).json({ error: 'Seluruh metadata buku wajib dilengkapi.' });
        return;
      }

      const stockNum = Number(total_stock);
      if (!Number.isInteger(stockNum) || stockNum < 0) {
        res.status(400).json({ error: 'Jumlah stok harus berupa bilangan bulat >= 0.' });
        return;
      }

      const now = new Date().toISOString();
      const defaultCover = '/src/assets/images/cover_pendidikan_islam_1797129585034.jpg';

      const info = db
        .prepare(
          `
          INSERT INTO books (
            book_code, isbn, title, author, publisher, publish_year,
            category_id, subfield, study_program, classification_no, shelf_location,
            total_stock, available_stock, cover_image, description, borrow_count,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
        `
        )
        .run(
          String(book_code).trim(),
          String(isbn).trim(),
          String(title).trim(),
          String(author).trim(),
          String(publisher).trim(),
          Number(publish_year),
          Number(category_id),
          String(subfield).trim(),
          String(study_program).trim(),
          String(classification_no).trim(),
          String(shelf_location).trim(),
          stockNum,
          stockNum,
          cover_image && String(cover_image).trim() ? String(cover_image).trim() : defaultCover,
          description ? String(description).trim() : '',
          now,
          now
        );

      const book = db
        .prepare('SELECT b.*, c.name as category_name FROM books b JOIN categories c ON c.id = b.category_id WHERE b.id = ?')
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ book });
    } catch (err) {
      if (err instanceof Error && err.message.includes('UNIQUE')) {
        res.status(409).json({ error: 'Kode buku sudah digunakan.' });
        return;
      }
      console.error('Create book error:', err);
      res.status(500).json({ error: 'Gagal menambahkan buku.' });
    }
  });

  router.put('/admin/books/:id', ...adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID buku tidak valid.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM books WHERE id = ?').get(id) as
      | { id: number; total_stock: number; available_stock: number; cover_image: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Buku tidak ditemukan.' });
      return;
    }

    const {
      book_code,
      isbn,
      title,
      author,
      publisher,
      publish_year,
      category_id,
      subfield,
      study_program,
      classification_no,
      shelf_location,
      total_stock,
      cover_image,
      description,
    } = req.body || {};

    const newTotalStock = Number(total_stock);
    const activeReservedOrBorrowed = existing.total_stock - existing.available_stock;
    if (!Number.isInteger(newTotalStock) || newTotalStock < activeReservedOrBorrowed) {
      res.status(400).json({
        error: `Total stok tidak boleh kurang dari jumlah eksemplar yang sedang dipinjam/disiapkan (${activeReservedOrBorrowed}).`,
      });
      return;
    }

    const newAvailable = newTotalStock - activeReservedOrBorrowed;
    const now = new Date().toISOString();

    try {
      db.prepare(
        `
        UPDATE books
        SET book_code = ?, isbn = ?, title = ?, author = ?, publisher = ?,
            publish_year = ?, category_id = ?, subfield = ?, study_program = ?,
            classification_no = ?, shelf_location = ?, total_stock = ?, available_stock = ?,
            cover_image = ?, description = ?, updated_at = ?
        WHERE id = ?
      `
      ).run(
        String(book_code).trim(),
        String(isbn).trim(),
        String(title).trim(),
        String(author).trim(),
        String(publisher).trim(),
        Number(publish_year),
        Number(category_id),
        String(subfield).trim(),
        String(study_program).trim(),
        String(classification_no).trim(),
        String(shelf_location).trim(),
        newTotalStock,
        newAvailable,
        cover_image && String(cover_image).trim()
          ? String(cover_image).trim()
          : existing.cover_image,
        description ? String(description).trim() : '',
        now,
        id
      );

      const book = db
        .prepare('SELECT b.*, c.name as category_name FROM books b JOIN categories c ON c.id = b.category_id WHERE b.id = ?')
        .get(id);
      res.json({ book });
    } catch (err) {
      if (err instanceof Error && err.message.includes('UNIQUE')) {
        res.status(409).json({ error: 'Kode buku sudah digunakan oleh buku lain.' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui data buku.' });
    }
  });

  router.delete('/admin/books/:id', ...adminOnly, (req, res) => {
    const id = Number(req.params.id);
    const activeLoanRef = db
      .prepare(
        "SELECT id FROM loan_items WHERE book_id = ? AND status IN ('Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat') LIMIT 1"
      )
      .get(id);
    if (activeLoanRef) {
      res.status(400).json({
        error: 'Buku tidak dapat dihapus karena masih terkait dengan transaksi peminjaman aktif.',
      });
      return;
    }

    const anyHistory = db.prepare('SELECT id FROM loan_items WHERE book_id = ? LIMIT 1').get(id);
    if (anyHistory) {
      res.status(400).json({
        error:
          'Buku memiliki riwayat transaksi di arsip sirkulasi. Setel stok menjadi 0 bila ingin menghentikan peminjaman.',
      });
      return;
    }

    db.prepare('DELETE FROM books WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // Categories & Study Programs Management
  router.post('/admin/categories', ...adminOnly, (req, res) => {
    const { name, subfields, description } = req.body || {};
    if (!name || !Array.isArray(subfields)) {
      res.status(400).json({ error: 'Nama kategori dan daftar sub-bidang wajib diisi.' });
      return;
    }
    try {
      const now = new Date().toISOString();
      const cleanSubs = subfields.map((s: unknown) => String(s).trim()).filter(Boolean);
      const info = db
        .prepare(
          'INSERT INTO categories (name, subfields_json, description, created_at) VALUES (?, ?, ?, ?)'
        )
        .run(String(name).trim(), JSON.stringify(cleanSubs), String(description || '').trim(), now);
      res.status(201).json({ id: Number(info.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'Kategori dengan nama tersebut sudah ada.' });
    }
  });

  router.put('/admin/categories/:id', ...adminOnly, (req, res) => {
    const id = Number(req.params.id);
    const { name, subfields, description } = req.body || {};
    if (!name || !Array.isArray(subfields)) {
      res.status(400).json({ error: 'Nama kategori dan daftar sub-bidang wajib diisi.' });
      return;
    }
    const cleanSubs = subfields.map((s: unknown) => String(s).trim()).filter(Boolean);
    db.prepare(
      'UPDATE categories SET name = ?, subfields_json = ?, description = ? WHERE id = ?'
    ).run(String(name).trim(), JSON.stringify(cleanSubs), String(description || '').trim(), id);
    res.json({ ok: true });
  });

  router.delete('/admin/categories/:id', ...adminOnly, (req, res) => {
    const id = Number(req.params.id);
    const used = db.prepare('SELECT id FROM books WHERE category_id = ? LIMIT 1').get(id);
    if (used) {
      res.status(400).json({
        error: 'Kategori tidak dapat dihapus karena masih digunakan oleh koleksi buku.',
      });
      return;
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  router.post('/admin/study-programs', ...adminOnly, (req, res) => {
    const { faculty, name, code } = req.body || {};
    if (!faculty || !name || !code) {
      res.status(400).json({ error: 'Fakultas, nama program studi, dan kode wajib diisi.' });
      return;
    }
    try {
      const now = new Date().toISOString();
      const info = db
        .prepare('INSERT INTO study_programs (faculty, name, code, created_at) VALUES (?, ?, ?, ?)')
        .run(String(faculty).trim(), String(name).trim(), String(code).trim().toUpperCase(), now);
      res.status(201).json({ id: Number(info.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'Program studi tersebut sudah terdaftar.' });
    }
  });

  router.delete('/admin/study-programs/:id', ...adminOnly, (req, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM study_programs WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // Members Directory & Additional Admin Creation
  router.get('/admin/members', ...adminOnly, (req, res) => {
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;
    let sql = `
      SELECT u.id, u.role, u.full_name, u.identifier, u.faculty, u.study_program,
             u.email, u.phone, u.is_active, u.created_at,
             (
               SELECT COUNT(*) FROM loan_items li
               JOIN loans l ON l.id = li.loan_id
               WHERE l.user_id = u.id
                 AND l.status IN ('Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat')
             ) as active_loans_count
      FROM users u
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (role && ['mahasiswa', 'dosen', 'admin'].includes(role)) {
      sql += ' AND u.role = ?';
      params.push(role);
    } else {
      sql += " AND u.role IN ('mahasiswa', 'dosen')";
    }
    sql += ' ORDER BY u.id DESC';
    const members = db.prepare(sql).all(...params);
    res.json({ members });
  });

  router.post('/admin/admins', ...adminOnly, (req, res) => {
    const { full_name, identifier, email, phone, password } = req.body || {};
    if (!full_name || !identifier || !email || !phone || !password || String(password).length < 8) {
      res.status(400).json({
        error: 'Lengkapi seluruh data pustakawan baru (password minimal 8 karakter).',
      });
      return;
    }
    try {
      const now = new Date().toISOString();
      const info = db
        .prepare(
          `
          INSERT INTO users (
            role, full_name, identifier, faculty, study_program,
            email, phone, password_hash, is_active, created_at
          ) VALUES ('admin', ?, ?, 'Unit Perpustakaan Pusat', 'Pustakawan', ?, ?, ?, 1, ?)
        `
        )
        .run(
          String(full_name).trim(),
          String(identifier).trim(),
          String(email).trim().toLowerCase(),
          String(phone).trim(),
          hashPassword(String(password)),
          now
        );
      res.status(201).json({ id: Number(info.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'Email atau NIP admin sudah terdaftar.' });
    }
  });

  // Loans Management & State Transitions
  router.get('/admin/loans', ...adminOnly, (req, res) => {
    syncLoansAndNotifications();
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    let sql = `
      SELECT l.*, u.full_name as borrower_name, u.identifier as borrower_identifier,
             u.role as borrower_role, u.faculty as borrower_faculty,
             u.study_program as borrower_study_program, u.email as borrower_email,
             u.phone as borrower_phone
      FROM loans l
      JOIN users u ON u.id = l.user_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (status && status !== 'Semua') {
      sql += ' AND l.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY l.id DESC';

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json({ loans: hydrateLoans(rows) });
  });

  router.patch('/admin/loans/:id/status', ...adminOnly, (req: AuthenticatedRequest, res) => {
    const loanId = Number(req.params.id);
    const nextStatus = req.body?.status as LoanStatus;
    const rejectionReason = req.body?.rejection_reason
      ? String(req.body.rejection_reason).trim()
      : null;

    const allowedTargets: LoanStatus[] = [
      'Disetujui',
      'Ditolak',
      'Siap Diambil',
      'Sedang Dipinjam',
      'Dikembalikan',
    ];
    if (!allowedTargets.includes(nextStatus)) {
      res.status(400).json({ error: 'Status transaksi tujuan tidak valid.' });
      return;
    }

    const settings = getLibrarySettings();
    const now = new Date();
    const nowIso = now.toISOString();

    try {
      const tx = db.transaction(() => {
        const loan = db
          .prepare(
            `
            SELECT l.*, u.full_name as borrower_name
            FROM loans l
            JOIN users u ON u.id = l.user_id
            WHERE l.id = ?
          `
          )
          .get(loanId) as
          | {
              id: number;
              loan_code: string;
              user_id: number;
              status: LoanStatus;
              due_at: string | null;
              fine_status: string;
              borrower_name: string;
            }
          | undefined;

        if (!loan) throw new Error('NOT_FOUND');

        const items = db
          .prepare(
            `
            SELECT li.id, li.book_id, li.stock_deducted, li.status, b.title, b.available_stock
            FROM loan_items li
            JOIN books b ON b.id = li.book_id
            WHERE li.loan_id = ?
          `
          )
          .all(loanId) as Array<{
          id: number;
          book_id: number;
          stock_deducted: number;
          status: LoanStatus;
          title: string;
          available_stock: number;
        }>;

        const bookTitles = items.map((i) => i.title).join('; ');

        // Valid transition guardrails
        if (loan.status === 'Dikembalikan' || loan.status === 'Dibatalkan' || loan.status === 'Ditolak') {
          throw new Error(`FINAL_STATE:${loan.status}`);
        }

        if (nextStatus === 'Disetujui' || nextStatus === 'Siap Diambil' || nextStatus === 'Sedang Dipinjam') {
          if (nextStatus === 'Disetujui' && loan.status !== 'Menunggu') {
            throw new Error('INVALID_TRANSITION');
          }
          if (nextStatus === 'Siap Diambil' && !['Menunggu', 'Disetujui'].includes(loan.status)) {
            throw new Error('INVALID_TRANSITION');
          }
          if (
            nextStatus === 'Sedang Dipinjam' &&
            !['Menunggu', 'Disetujui', 'Siap Diambil'].includes(loan.status)
          ) {
            throw new Error('INVALID_TRANSITION');
          }

          // Atomically reserve/deduct stock if not yet deducted
          for (const item of items) {
            if (item.stock_deducted === 0) {
              const upd = db
                .prepare(
                  'UPDATE books SET available_stock = available_stock - 1, updated_at = ? WHERE id = ? AND available_stock > 0'
                )
                .run(nowIso, item.book_id);
              if (upd.changes === 0) {
                throw new Error(`OUT_OF_STOCK:${item.title}`);
              }
              db.prepare('UPDATE loan_items SET stock_deducted = 1 WHERE id = ?').run(item.id);
            }
          }

          if (nextStatus === 'Disetujui') {
            db.prepare(
              "UPDATE loans SET status = 'Disetujui', approved_at = ?, processed_by = ?, updated_at = ? WHERE id = ?"
            ).run(nowIso, req.user!.id, nowIso, loanId);
            db.prepare("UPDATE loan_items SET status = 'Disetujui' WHERE loan_id = ?").run(loanId);
          } else if (nextStatus === 'Siap Diambil') {
            db.prepare(
              "UPDATE loans SET status = 'Siap Diambil', approved_at = COALESCE(approved_at, ?), ready_at = ?, processed_by = ?, updated_at = ? WHERE id = ?"
            ).run(nowIso, nowIso, req.user!.id, nowIso, loanId);
            db.prepare("UPDATE loan_items SET status = 'Siap Diambil' WHERE loan_id = ?").run(loanId);
          } else {
            // 'Sedang Dipinjam': Handover! Calculate automatic due_at = +7 days at 16:00 WIB (skip Sat/Sun)
            const dueAtIso = calculateDueDate(
              now,
              settings.loan_duration_days,
              settings.return_cutoff_time
            );
            db.prepare(
              `
              UPDATE loans
              SET status = 'Sedang Dipinjam',
                  approved_at = COALESCE(approved_at, ?),
                  ready_at = COALESCE(ready_at, ?),
                  borrowed_at = ?,
                  due_at = ?,
                  processed_by = ?,
                  updated_at = ?
              WHERE id = ?
            `
            ).run(nowIso, nowIso, nowIso, dueAtIso, req.user!.id, nowIso, loanId);
            db.prepare("UPDATE loan_items SET status = 'Sedang Dipinjam' WHERE loan_id = ?").run(
              loanId
            );

            // Cancel any pending borrower change request because book has now been handed over
            db.prepare(
              "UPDATE borrower_change_requests SET status = 'Dibatalkan', resolved_at = ? WHERE loan_id = ? AND status = 'Menunggu Konfirmasi'"
            ).run(nowIso, loanId);

            for (const item of items) {
              db.prepare('UPDATE books SET borrow_count = borrow_count + 1 WHERE id = ?').run(
                item.book_id
              );
            }
          }
        } else if (nextStatus === 'Ditolak') {
          if (!['Menunggu', 'Disetujui', 'Siap Diambil'].includes(loan.status)) {
            throw new Error('INVALID_TRANSITION');
          }
          for (const item of items) {
            if (item.stock_deducted === 1) {
              db.prepare(
                'UPDATE books SET available_stock = MIN(total_stock, available_stock + 1), updated_at = ? WHERE id = ?'
              ).run(nowIso, item.book_id);
              db.prepare('UPDATE loan_items SET stock_deducted = 0 WHERE id = ?').run(item.id);
            }
          }
          db.prepare(
            "UPDATE loans SET status = 'Ditolak', rejection_reason = ?, processed_by = ?, updated_at = ? WHERE id = ?"
          ).run(rejectionReason || 'Ditolak oleh pustakawan', req.user!.id, nowIso, loanId);
          db.prepare("UPDATE loan_items SET status = 'Ditolak' WHERE loan_id = ?").run(loanId);
          db.prepare(
            "UPDATE borrower_change_requests SET status = 'Dibatalkan', resolved_at = ? WHERE loan_id = ? AND status = 'Menunggu Konfirmasi'"
          ).run(nowIso, loanId);
        } else if (nextStatus === 'Dikembalikan') {
          if (!['Sedang Dipinjam', 'Terlambat'].includes(loan.status)) {
            throw new Error('INVALID_TRANSITION');
          }
          const { daysLate, fineAmount } = calculateFine(
            loan.due_at,
            now,
            items.length,
            settings.fine_per_book_per_day
          );
          const fineStatus =
            fineAmount > 0
              ? loan.fine_status === 'Sudah dibayar'
                ? 'Sudah dibayar'
                : 'Belum dibayar'
              : 'Tidak ada denda';

          for (const item of items) {
            if (item.stock_deducted === 1) {
              db.prepare(
                'UPDATE books SET available_stock = MIN(total_stock, available_stock + 1), updated_at = ? WHERE id = ?'
              ).run(nowIso, item.book_id);
            }
            const perItemFine = daysLate * settings.fine_per_book_per_day;
            db.prepare(
              "UPDATE loan_items SET status = 'Dikembalikan', stock_deducted = 0, returned_at = ?, fine_amount = ? WHERE id = ?"
            ).run(nowIso, perItemFine, item.id);
          }

          db.prepare(
            `
            UPDATE loans
            SET status = 'Dikembalikan',
                returned_at = ?,
                fine_amount = ?,
                fine_status = ?,
                processed_by = ?,
                updated_at = ?
            WHERE id = ?
          `
          ).run(nowIso, fineAmount, fineStatus, req.user!.id, nowIso, loanId);
        }

        // Audit log & user status notification
        db.prepare(
          `
          INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
          VALUES (?, ?, 'Perubahan Status', ?, ?, ?, ?)
        `
        ).run(
          loanId,
          req.user!.id,
          loan.status,
          nextStatus,
          rejectionReason
            ? `Status diubah menjadi ${nextStatus}. Catatan: ${rejectionReason}`
            : `Status transaksi diperbarui menjadi ${nextStatus} oleh ${req.user!.full_name}.`,
          nowIso
        );

        const refreshedLoan = db
          .prepare('SELECT due_at, fine_amount, fine_status FROM loans WHERE id = ?')
          .get(loanId) as { due_at: string | null; fine_amount: number; fine_status: string };

        const dueDateStr = refreshedLoan.due_at ? formatJakartaDateId(refreshedLoan.due_at) : '-';
        const dueTimeStr = refreshedLoan.due_at
          ? `${settings.return_cutoff_time.replace(':', '.')} WIB`
          : '-';
        const fineInfo =
          refreshedLoan.fine_amount > 0
            ? `${formatRupiah(refreshedLoan.fine_amount)} (${refreshedLoan.fine_status})`
            : 'Tidak ada denda (Rp0)';

        db.prepare(
          `
          INSERT INTO notifications (
            user_id, loan_id, type, dedup_key, title, message,
            borrower_name, book_title, due_date_str, due_time_str,
            remaining_info, fine_info, is_read, created_at
          ) VALUES (?, ?, 'Status', NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `
        ).run(
          loan.user_id,
          loanId,
          `Status Peminjaman: ${nextStatus} (${loan.loan_code})`,
          `Status peminjaman buku "${bookTitles}" kini menjadi "${nextStatus}".${
            nextStatus === 'Sedang Dipinjam' ? ` Batas pengembalian: ${dueDateStr} pukul ${dueTimeStr}.` : ''
          }`,
          loan.borrower_name,
          bookTitles,
          dueDateStr,
          dueTimeStr,
          `Status: ${nextStatus}`,
          fineInfo,
          nowIso
        );
      });

      tx();
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'NOT_FOUND') {
          res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
          return;
        }
        if (err.message.startsWith('OUT_OF_STOCK:')) {
          res.status(400).json({
            error: `Stok buku "${err.message.slice('OUT_OF_STOCK:'.length)}" tidak mencukupi.`,
          });
          return;
        }
        if (err.message.startsWith('FINAL_STATE:') || err.message === 'INVALID_TRANSITION') {
          res.status(400).json({ error: 'Transisi status transaksi tidak diizinkan.' });
          return;
        }
      }
      console.error('Status update error:', err);
      res.status(500).json({ error: 'Gagal memperbarui status transaksi.' });
    }
  });

  router.post('/admin/loans/:id/confirm-fine', ...adminOnly, (req: AuthenticatedRequest, res) => {
    const loanId = Number(req.params.id);
    const nowIso = new Date().toISOString();

    const loan = db
      .prepare('SELECT id, loan_code, user_id, fine_amount, fine_status FROM loans WHERE id = ?')
      .get(loanId) as
      | {
          id: number;
          loan_code: string;
          user_id: number;
          fine_amount: number;
          fine_status: string;
        }
      | undefined;

    if (!loan) {
      res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
      return;
    }
    if (loan.fine_amount <= 0) {
      res.status(400).json({ error: 'Transaksi ini tidak memiliki tagihan denda.' });
      return;
    }

    db.prepare(
      "UPDATE loans SET fine_status = 'Sudah dibayar', fine_paid_at = ?, updated_at = ? WHERE id = ?"
    ).run(nowIso, nowIso, loanId);

    db.prepare(
      `
      INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
      VALUES (?, ?, 'Pembayaran Denda', ?, 'Sudah dibayar', ?, ?)
    `
    ).run(
      loanId,
      req.user!.id,
      loan.fine_status,
      `Pembayaran denda sebesar ${formatRupiah(loan.fine_amount)} dikonfirmasi oleh ${req.user!.full_name}.`,
      nowIso
    );

    res.json({ ok: true });
  });

  // Borrower Replacement Initiation by Admin (Section I)
  router.post(
    '/admin/loans/:id/change-borrower',
    ...adminOnly,
    (req: AuthenticatedRequest, res) => {
      const loanId = Number(req.params.id);
      const toUserId = Number(req.body?.to_user_id);
      const reason = String(req.body?.reason || '').trim();
      const settings = getLibrarySettings();

      if (!Number.isFinite(toUserId) || !reason) {
        res.status(400).json({
          error: 'Pilih pengguna pengganti terdaftar dan sertakan alasan perubahan peminjam.',
        });
        return;
      }

      const nowIso = new Date().toISOString();

      try {
        const tx = db.transaction(() => {
          const loan = db
            .prepare(
              `
              SELECT l.id, l.loan_code, l.user_id, l.status, u.full_name as borrower_name
              FROM loans l
              JOIN users u ON u.id = l.user_id
              WHERE l.id = ?
            `
            )
            .get(loanId) as
            | {
                id: number;
                loan_code: string;
                user_id: number;
                status: LoanStatus;
                borrower_name: string;
              }
            | undefined;

          if (!loan) throw new Error('NOT_FOUND');

          // Rule I: Allowed ONLY before approved / handed over ('Menunggu')
          if (loan.status !== 'Menunggu') {
            throw new Error('CANNOT_CHANGE_AFTER_APPROVAL');
          }
          if (loan.user_id === toUserId) {
            throw new Error('SAME_USER');
          }

          const targetUser = db
            .prepare(
              "SELECT id, full_name, role, is_active FROM users WHERE id = ? AND role IN ('mahasiswa', 'dosen') AND is_active = 1"
            )
            .get(toUserId) as
            | { id: number; full_name: string; role: UserRole; is_active: number }
            | undefined;

          if (!targetUser) throw new Error('TARGET_NOT_FOUND');

          const items = db
            .prepare(
              'SELECT b.title FROM loan_items li JOIN books b ON b.id = li.book_id WHERE li.loan_id = ?'
            )
            .all(loanId) as Array<{ title: string }>;
          const bookTitles = items.map((i) => i.title).join('; ');

          const targetActiveCount = getActiveLoanItemCountForUser(toUserId);
          if (targetActiveCount + items.length > settings.max_books_per_user) {
            throw new Error(`TARGET_LIMIT:${targetActiveCount}:${settings.max_books_per_user}`);
          }

          // Cancel any prior pending request on this loan
          db.prepare(
            "UPDATE borrower_change_requests SET status = 'Dibatalkan', resolved_at = ? WHERE loan_id = ? AND status = 'Menunggu Konfirmasi'"
          ).run(nowIso, loanId);

          db.prepare(
            `
            INSERT INTO borrower_change_requests (
              loan_id, from_user_id, to_user_id, initiated_by_admin_id, status, reason, created_at
            ) VALUES (?, ?, ?, ?, 'Menunggu Konfirmasi', ?, ?)
          `
          ).run(loanId, loan.user_id, toUserId, req.user!.id, reason, nowIso);

          db.prepare(
            `
            INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
            VALUES (?, ?, 'Usulan Penggantian Peminjam', ?, ?, ?, ?)
          `
          ).run(
            loanId,
            req.user!.id,
            loan.borrower_name,
            `${targetUser.full_name} (Menunggu Konfirmasi)`,
            `Admin mengusulkan penggantian peminjam kepada ${targetUser.full_name}. Alasan: ${reason}`,
            nowIso
          );

          db.prepare(
            `
            INSERT INTO notifications (
              user_id, loan_id, type, dedup_key, title, message,
              borrower_name, book_title, due_date_str, due_time_str,
              remaining_info, fine_info, is_read, created_at
            ) VALUES (?, ?, 'Ganti Peminjam', NULL, ?, ?, ?, ?, '-', '-', 'Menunggu konfirmasi Anda', 'Rp0', 0, ?)
          `
          ).run(
            toUserId,
            loanId,
            `Konfirmasi Pengalihan Peminjam (${loan.loan_code})`,
            `Pustakawan mengusulkan pengalihan pengajuan peminjaman buku "${bookTitles}" dari ${loan.borrower_name} kepada Anda. Silakan konfirmasi pada halaman Peminjaman Saya atau Notifikasi.`,
            targetUser.full_name,
            bookTitles,
            nowIso
          );
        });

        tx();
        res.json({ ok: true });
      } catch (err) {
        if (err instanceof Error) {
          if (err.message === 'NOT_FOUND') {
            res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
            return;
          }
          if (err.message === 'CANNOT_CHANGE_AFTER_APPROVAL') {
            res.status(400).json({
              error:
                'Penggantian peminjam hanya diperbolehkan saat status masih Menunggu (sebelum disetujui atau buku diserahkan).',
            });
            return;
          }
          if (err.message === 'SAME_USER') {
            res.status(400).json({ error: 'Pengguna pengganti tidak boleh sama dengan peminjam saat ini.' });
            return;
          }
          if (err.message === 'TARGET_NOT_FOUND') {
            res.status(404).json({ error: 'Pengguna pengganti tidak ditemukan.' });
            return;
          }
          if (err.message.startsWith('TARGET_LIMIT:')) {
            const [, active, max] = err.message.split(':');
            res.status(400).json({
              error: `Kuota peminjaman pengguna pengganti tidak mencukupi (aktif ${active} dari maksimal ${max} buku).`,
            });
            return;
          }
        }
        res.status(500).json({ error: 'Gagal memproses usulan penggantian peminjam.' });
      }
    }
  );

  // Admin Notifications & Manual Trigger
  router.get('/admin/notifications', ...adminOnly, (_req, res) => {
    syncLoansAndNotifications();
    const notifications = db
      .prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 150')
      .all();
    res.json({ notifications });
  });

  router.post('/admin/notifications/sync', ...adminOnly, (_req, res) => {
    syncLoansAndNotifications();
    res.json({ ok: true });
  });

  // Admin Settings (Operational Hours, Rules, Official Logo Upload)
  router.put('/admin/settings', ...adminOnly, (req, res) => {
    try {
      const current = getLibrarySettings();
      const {
        hours,
        max_books_per_user,
        loan_duration_days,
        fine_per_book_per_day,
        return_cutoff_time,
        official_logo_data_url,
      } = req.body || {};

      let nextHours: DayOperationalConfig[] = current.hours;
      if (Array.isArray(hours) && hours.length === 7) {
        nextHours = hours.map((h: DayOperationalConfig) => ({
          dayIndex: Number(h.dayIndex),
          dayName: String(h.dayName),
          isOpen: Boolean(h.isOpen),
          openTime: String(h.openTime || '08:00').slice(0, 5),
          closeTime: String(h.closeTime || '16:00').slice(0, 5),
        }));
      }

      let nextLogo = current.official_logo_data_url;
      if (official_logo_data_url === null) {
        nextLogo = null;
      } else if (typeof official_logo_data_url === 'string' && official_logo_data_url.length > 0) {
        const isSafeImageDataUrl =
          /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(
            official_logo_data_url
          );
        if (!isSafeImageDataUrl || official_logo_data_url.length > 2_000_000) {
          res.status(400).json({
            error: 'Format logo resmi harus berupa gambar PNG, JPG, WEBP, atau SVG (maks 1,5 MB).',
          });
          return;
        }
        nextLogo = official_logo_data_url;
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `
        UPDATE library_settings
        SET hours_json = ?,
            max_books_per_user = ?,
            loan_duration_days = ?,
            fine_per_book_per_day = ?,
            return_cutoff_time = ?,
            official_logo_data_url = ?,
            updated_at = ?
        WHERE id = 1
      `
      ).run(
        JSON.stringify(nextHours),
        Math.max(1, Number(max_books_per_user ?? current.max_books_per_user)),
        Math.max(1, Number(loan_duration_days ?? current.loan_duration_days)),
        Math.max(0, Number(fine_per_book_per_day ?? current.fine_per_book_per_day)),
        String(return_cutoff_time || current.return_cutoff_time).slice(0, 5),
        nextLogo,
        nowIso
      );

      const updated = getLibrarySettings();
      const operationalStatus = evaluateOperationalStatus(updated.hours);
      res.json({ settings: updated, operationalStatus });
    } catch (err) {
      console.error('Update settings error:', err);
      res.status(500).json({ error: 'Gagal menyimpan pengaturan perpustakaan.' });
    }
  });

  // Admin Reports
  router.get('/admin/reports', ...adminOnly, (_req, res) => {
    syncLoansAndNotifications();
    const statusSummary = db
      .prepare('SELECT status, COUNT(*) as count FROM loans GROUP BY status')
      .all();
    const topBooks = db
      .prepare(
        `
        SELECT b.book_code, b.title, b.author, c.name as category_name,
               b.borrow_count, b.total_stock, b.available_stock
        FROM books b
        JOIN categories c ON c.id = b.category_id
        ORDER BY b.borrow_count DESC
        LIMIT 10
      `
      )
      .all();
    const fineRecords = db
      .prepare(
        `
        SELECT l.loan_code, u.full_name, u.identifier, u.role, l.due_at, l.returned_at,
               l.fine_amount, l.fine_status, l.fine_paid_at
        FROM loans l
        JOIN users u ON u.id = l.user_id
        WHERE l.fine_amount > 0
        ORDER BY l.id DESC
      `
      )
      .all();
    res.json({ statusSummary, topBooks, fineRecords });
  });

  return router;
}
