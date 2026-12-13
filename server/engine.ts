import { db } from './db.ts';
import {
  calculateFine,
  calendarDaysUntilDue,
  formatJakartaDateId,
  getJakartaParts,
} from './timeUtils.ts';
import type { DayOperationalConfig, LibrarySettings } from '../src/types.ts';

export function getLibrarySettings(): LibrarySettings {
  const row = db.prepare('SELECT * FROM library_settings WHERE id = 1').get() as {
    hours_json: string;
    max_books_per_user: number;
    loan_duration_days: number;
    fine_per_book_per_day: number;
    return_cutoff_time: string;
    official_logo_data_url: string | null;
    updated_at: string;
  };
  return {
    hours: JSON.parse(row.hours_json) as DayOperationalConfig[],
    max_books_per_user: row.max_books_per_user,
    loan_duration_days: row.loan_duration_days,
    fine_per_book_per_day: row.fine_per_book_per_day,
    return_cutoff_time: row.return_cutoff_time,
    official_logo_data_url: row.official_logo_data_url,
    updated_at: row.updated_at,
  };
}

export function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

/**
 * Evaluates all active loans ('Sedang Dipinjam' | 'Terlambat') against Asia/Jakarta
 * real-time clock, automatically updates overdue statuses & fines, and creates
 * scheduled H-2, H-1, Hari H, and Terlambat reminder notifications.
 */
export function syncLoansAndNotifications(): void {
  const settings = getLibrarySettings();
  const now = new Date();
  const nowIso = now.toISOString();
  const todayParts = getJakartaParts(now);

  const activeLoans = db
    .prepare(
      `
      SELECT
        l.id, l.loan_code, l.user_id, l.status, l.due_at, l.fine_status,
        u.full_name as borrower_name
      FROM loans l
      JOIN users u ON u.id = l.user_id
      WHERE l.status IN ('Sedang Dipinjam', 'Terlambat')
        AND l.due_at IS NOT NULL
    `
    )
    .all() as Array<{
    id: number;
    loan_code: string;
    user_id: number;
    status: string;
    due_at: string;
    fine_status: string;
    borrower_name: string;
  }>;

  if (activeLoans.length === 0) return;

  const getItemsStmt = db.prepare(`
    SELECT li.id, li.book_id, b.title
    FROM loan_items li
    JOIN books b ON b.id = li.book_id
    WHERE li.loan_id = ? AND li.status IN ('Sedang Dipinjam', 'Terlambat')
  `);

  const insertNotifStmt = db.prepare(`
    INSERT OR IGNORE INTO notifications (
      user_id, loan_id, type, dedup_key, title, message,
      borrower_name, book_title, due_date_str, due_time_str,
      remaining_info, fine_info, is_read, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);

  const tx = db.transaction(() => {
    for (const loan of activeLoans) {
      const items = getItemsStmt.all(loan.id) as Array<{
        id: number;
        book_id: number;
        title: string;
      }>;
      if (items.length === 0) continue;

      const bookTitles = items.map((i) => i.title).join('; ');
      const dueDateStr = formatJakartaDateId(loan.due_at);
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

        db.prepare(
          `
          UPDATE loans
          SET status = 'Terlambat',
              fine_amount = ?,
              fine_status = ?,
              updated_at = ?
          WHERE id = ?
        `
        ).run(fineAmount, nextFineStatus, nowIso, loan.id);

        const perBookFine = daysLate * settings.fine_per_book_per_day;
        db.prepare(
          `
          UPDATE loan_items
          SET status = 'Terlambat', fine_amount = ?
          WHERE loan_id = ? AND status IN ('Sedang Dipinjam', 'Terlambat')
        `
        ).run(perBookFine, loan.id);

        if (loan.status !== 'Terlambat') {
          db.prepare(
            `
            INSERT INTO loan_history_logs (loan_id, actor_id, action, old_value, new_value, detail, created_at)
            VALUES (?, NULL, 'Otomatis Terlambat', ?, 'Terlambat', ?, ?)
          `
          ).run(
            loan.id,
            loan.status,
            `Melewati batas pengembalian (${dueDateStr} ${dueTimeStr}). Terlambat ${daysLate} hari.`,
            nowIso
          );
        }

        const dedupKey = `Terlambat:${loan.id}:${todayParts.isoDate}`;
        const fineLabel = `${formatRupiah(fineAmount)} (${nextFineStatus})`;
        insertNotifStmt.run(
          loan.user_id,
          loan.id,
          'Terlambat',
          dedupKey,
          `Keterlambatan Pengembalian (${loan.loan_code})`,
          `Peminjaman atas nama ${loan.borrower_name} untuk buku "${bookTitles}" telah melewati batas pengembalian pada ${dueDateStr} pukul ${dueTimeStr}. Denda berjalan: ${fineLabel}.`,
          loan.borrower_name,
          bookTitles,
          dueDateStr,
          dueTimeStr,
          `Terlambat ${daysLate} hari`,
          fineLabel,
          nowIso
        );
      } else {
        const daysDiff = calendarDaysUntilDue(todayParts.isoDate, loan.due_at);
        if (daysDiff === 2) {
          insertNotifStmt.run(
            loan.user_id,
            loan.id,
            'H-2',
            `H-2:${loan.id}`,
            `Pengingat H-2 Pengembalian (${loan.loan_code})`,
            `Pengingat 2 hari sebelum batas pengembalian untuk ${loan.borrower_name}. Harap mengembalikan buku "${bookTitles}" paling lambat ${dueDateStr} pukul ${dueTimeStr}.`,
            loan.borrower_name,
            bookTitles,
            dueDateStr,
            dueTimeStr,
            '2 hari lagi sebelum jatuh tempo',
            'Tidak ada denda (Rp0)',
            nowIso
          );
        } else if (daysDiff === 1) {
          insertNotifStmt.run(
            loan.user_id,
            loan.id,
            'H-1',
            `H-1:${loan.id}`,
            `Pengingat H-1 Pengembalian (${loan.loan_code})`,
            `Besok adalah batas pengembalian buku "${bookTitles}" atas nama ${loan.borrower_name} (${dueDateStr} pukul ${dueTimeStr}).`,
            loan.borrower_name,
            bookTitles,
            dueDateStr,
            dueTimeStr,
            '1 hari lagi sebelum jatuh tempo',
            'Tidak ada denda (Rp0)',
            nowIso
          );
        } else if (daysDiff === 0) {
          insertNotifStmt.run(
            loan.user_id,
            loan.id,
            'Hari H',
            `Hari H:${loan.id}`,
            `Hari Terakhir Pengembalian (${loan.loan_code})`,
            `Hari ini adalah batas akhir pengembalian buku "${bookTitles}" untuk ${loan.borrower_name} paling lambat pukul ${dueTimeStr}.`,
            loan.borrower_name,
            bookTitles,
            dueDateStr,
            dueTimeStr,
            `Hari ini (batas pukul ${dueTimeStr})`,
            'Tidak ada denda jika dikembalikan sebelum 16.00 WIB',
            nowIso
          );
        }
      }
    }
  });

  tx();
}

export function getActiveLoanItemCountForUser(userId: number): number {
  const row = db
    .prepare(
      `
      SELECT COUNT(*) as cnt
      FROM loan_items li
      JOIN loans l ON l.id = li.loan_id
      WHERE l.user_id = ?
        AND l.status IN ('Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat')
    `
    )
    .get(userId) as { cnt: number };
  return row.cnt;
}

export function generateLoanCode(): string {
  const parts = getJakartaParts(new Date());
  const dateCompact = parts.isoDate.replace(/-/g, '');
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM loans WHERE loan_code LIKE ?')
    .get(`PJM-${dateCompact}-%`) as { c: number };
  const seq = String(countRow.c + 1).padStart(4, '0');
  return `PJM-${dateCompact}-${seq}`;
}
