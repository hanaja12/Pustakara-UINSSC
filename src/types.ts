export type UserRole = 'admin' | 'mahasiswa' | 'dosen';

export type LoanStatus =
  | 'Menunggu'
  | 'Disetujui'
  | 'Ditolak'
  | 'Siap Diambil'
  | 'Sedang Dipinjam'
  | 'Dikembalikan'
  | 'Terlambat'
  | 'Dibatalkan';

export type FineStatus = 'Tidak ada denda' | 'Belum dibayar' | 'Sudah dibayar';

export interface UserProfile {
  id: number;
  role: UserRole;
  full_name: string;
  identifier: string;
  faculty: string;
  study_program: string;
  email: string;
  phone: string;
  is_active: number;
  created_at: string;
  active_loans_count?: number;
}

export interface CategoryItem {
  id: number;
  name: string;
  subfields: string[];
  description: string;
  book_count?: number;
  created_at: string;
}

export interface StudyProgramItem {
  id: number;
  faculty: string;
  name: string;
  code: string;
  created_at: string;
}

export interface BookItem {
  id: number;
  book_code: string;
  isbn: string;
  title: string;
  author: string;
  publisher: string;
  publish_year: number;
  category_id: number;
  category_name?: string;
  subfield: string;
  study_program: string;
  classification_no: string;
  shelf_location: string;
  total_stock: number;
  available_stock: number;
  cover_image: string;
  description: string;
  borrow_count: number;
  created_at: string;
  updated_at: string;
}

export interface LoanItemDetail {
  id: number;
  loan_id: number;
  book_id: number;
  book_code: string;
  isbn: string;
  title: string;
  author: string;
  shelf_location: string;
  cover_image: string;
  quantity: number;
  status: LoanStatus;
  returned_at: string | null;
  fine_amount: number;
}

export interface LoanHistoryLog {
  id: number;
  loan_id: number;
  actor_id: number | null;
  actor_name?: string;
  action: string;
  old_value: string | null;
  new_value: string | null;
  detail: string;
  created_at: string;
}

export interface BorrowerChangeRequest {
  id: number;
  loan_id: number;
  loan_code?: string;
  from_user_id: number;
  from_user_name?: string;
  to_user_id: number;
  to_user_name?: string;
  to_user_identifier?: string;
  initiated_by_admin_id: number;
  status: 'Menunggu Konfirmasi' | 'Dikonfirmasi' | 'Ditolak' | 'Dibatalkan';
  reason: string;
  created_at: string;
  resolved_at: string | null;
}

export interface LoanRecord {
  id: number;
  loan_code: string;
  user_id: number;
  borrower_name: string;
  borrower_identifier: string;
  borrower_role: UserRole;
  borrower_faculty: string;
  borrower_study_program: string;
  borrower_email: string;
  borrower_phone: string;
  status: LoanStatus;
  requested_at: string;
  approved_at: string | null;
  ready_at: string | null;
  borrowed_at: string | null;
  due_at: string | null;
  returned_at: string | null;
  fine_amount: number;
  fine_status: FineStatus;
  fine_paid_at: string | null;
  notes: string | null;
  rejection_reason: string | null;
  updated_at: string;
  items: LoanItemDetail[];
  pending_change_request?: BorrowerChangeRequest | null;
  history?: LoanHistoryLog[];
}

export interface NotificationItem {
  id: number;
  user_id: number;
  loan_id: number | null;
  type: 'H-2' | 'H-1' | 'Hari H' | 'Terlambat' | 'Status' | 'Ganti Peminjam';
  title: string;
  message: string;
  borrower_name: string;
  book_title: string;
  due_date_str: string;
  due_time_str: string;
  remaining_info: string;
  fine_info: string;
  is_read: number;
  created_at: string;
}

export interface DayOperationalConfig {
  dayIndex: number; // 0 = Minggu, 1 = Senin ... 6 = Sabtu
  dayName: string;
  isOpen: boolean;
  openTime: string; // HH:MM
  closeTime: string; // HH:MM
}

export interface LibrarySettings {
  hours: DayOperationalConfig[];
  max_books_per_user: number;
  loan_duration_days: number;
  fine_per_book_per_day: number;
  return_cutoff_time: string;
  official_logo_data_url: string | null;
  simulation_open_mode?: boolean;
  updated_at: string;
}

export interface OperationalStatus {
  isOpenNow: boolean;
  isSimulationOpen?: boolean;
  jakartaTimeStr: string;
  jakartaDateStr: string;
  currentDayName: string;
  todayHoursLabel: string;
  reason: string;
}

export interface AdminDashboardStats {
  totalBooks: number;
  totalStockCopies: number;
  totalAvailableCopies: number;
  totalBorrowedCopies: number;
  totalMahasiswa: number;
  totalDosen: number;
  totalPendingLoans: number;
  totalReturnedLoans: number;
  totalOverdueLoans: number;
  totalUnpaidFineAmount: number;
  monthlySeries: Array<{
    label: string;
    peminjaman: number;
    pengembalian: number;
  }>;
  categoryBreakdown: Array<{
    name: string;
    totalBooks: number;
    totalCopies: number;
  }>;
}
