import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  BookCopy,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileText,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldPlus,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  COVER_OPTIONS,
  formatDateId,
  formatDateTimeWib,
  formatRupiah,
} from '../lib/api.ts';
import {
  addStudyProgramByAdmin,
  confirmFineByAdmin,
  createAdminByAdmin,
  createBookByAdmin,
  deleteBookByAdmin,
  deleteCategoryByAdmin,
  deleteStudyProgramByAdmin,
  getAdminDashboard,
  getAdminLoans,
  getAdminMembers,
  getAdminNotifications,
  getAdminReports,
  requestBorrowerChangeByAdmin,
  saveCategoryByAdmin,
  setSimulationOpenMode,
  triggerAdminNotificationSync,
  updateBookByAdmin,
  updateLoanStatusByAdmin,
  updateSettingsByAdmin,
} from '../lib/localStore.ts';
import type {
  AdminDashboardStats,
  BookItem,
  CategoryItem,
  DayOperationalConfig,
  LibrarySettings,
  LoanRecord,
  NotificationItem,
  OperationalStatus,
  StudyProgramItem,
  UserProfile,
} from '../types.ts';
import { FineStatusIndicator, LoanStatusIndicator } from './StatusBadge.tsx';
import { UniversityLogo } from './UniversityLogo.tsx';

type AdminMenu =
  | 'dashboard'
  | 'buku'
  | 'kategori'
  | 'mahasiswa'
  | 'dosen'
  | 'pengajuan'
  | 'pengembalian'
  | 'denda'
  | 'notifikasi'
  | 'laporan'
  | 'pengaturan';

interface AdminDashboardProps {
  user: UserProfile;
  books: BookItem[];
  categories: CategoryItem[];
  studyPrograms: StudyProgramItem[];
  settings: LibrarySettings;
  operationalStatus: OperationalStatus;
  onRefreshGlobal: () => Promise<void>;
  onGoPublicPortal: () => void;
  onLogout: () => Promise<void>;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  books,
  categories,
  studyPrograms,
  settings,
  operationalStatus,
  onRefreshGlobal,
  onGoPublicPortal,
  onLogout,
}) => {
  const [activeMenu, setActiveMenu] = useState<AdminMenu>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [reports, setReports] = useState<{
    statusSummary: Array<{ status: string; count: number }>;
    topBooks: Array<{
      book_code: string;
      title: string;
      author: string;
      category_name: string;
      borrow_count: number;
      total_stock: number;
      available_stock: number;
    }>;
    fineRecords: Array<{
      loan_code: string;
      full_name: string;
      identifier: string;
      role: string;
      due_at: string;
      returned_at: string | null;
      fine_amount: number;
      fine_status: string;
      fine_paid_at: string | null;
    }>;
  } | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [bookSearch, setBookSearch] = useState('');
  const [loanStatusFilter, setLoanStatusFilter] = useState<string>('Semua');
  const [expandedLoanId, setExpandedLoanId] = useState<number | null>(null);

  // Modals: Book Form
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<BookItem | null>(null);
  const [bookForm, setBookForm] = useState({
    book_code: '',
    isbn: '',
    title: '',
    author: '',
    publisher: '',
    publish_year: new Date().getFullYear(),
    category_id: categories[0]?.id || 1,
    subfield: categories[0]?.subfields[0] || '',
    study_program: studyPrograms[0]?.name || 'Umum / Lintas Prodi',
    classification_no: '',
    shelf_location: '',
    total_stock: 5,
    cover_image: COVER_OPTIONS[0].value,
    description: '',
  });

  // Modals: Reject Loan & Change Borrower
  const [rejectLoanTarget, setRejectLoanTarget] = useState<LoanRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [changeBorrowerLoan, setChangeBorrowerLoan] = useState<LoanRecord | null>(null);
  const [replacementUserId, setReplacementUserId] = useState<number>(0);
  const [replacementReason, setReplacementReason] = useState('');

  // Category & Study Program forms
  const [catForm, setCatForm] = useState({
    id: 0,
    name: '',
    subfieldsText: '',
    description: '',
  });
  const [prodiForm, setProdiForm] = useState({
    faculty: 'Fakultas Ilmu Tarbiyah dan Keguruan (FITK)',
    name: '',
    code: '',
  });

  // Settings & New Admin forms
  const [hoursDraft, setHoursDraft] = useState<DayOperationalConfig[]>(settings.hours);
  const [maxBooksDraft, setMaxBooksDraft] = useState(settings.max_books_per_user);
  const [durationDraft, setDurationDraft] = useState(settings.loan_duration_days);
  const [fineDraft, setFineDraft] = useState(settings.fine_per_book_per_day);
  const [cutoffDraft, setCutoffDraft] = useState(settings.return_cutoff_time);
  const [logoDraft, setLogoDraft] = useState<string | null>(settings.official_logo_data_url);

  const [newAdminForm, setNewAdminForm] = useState({
    full_name: '',
    identifier: '',
    recovery_pin: '',
    password: '',
  });

  const loadAdminAll = useCallback(async () => {
    try {
      const statsData = await getAdminDashboard();
      const [loansData, membersData, notifsData, reportsData] = await Promise.all([
        getAdminLoans(),
        getAdminMembers(),
        getAdminNotifications(),
        getAdminReports(),
      ]);
      setStats(statsData);
      setLoans(loansData);
      setMembers(membersData);
      setNotifications(notifsData);
      setReports(reportsData);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    loadAdminAll();
  }, [loadAdminAll]);

  useEffect(() => {
    setHoursDraft(settings.hours);
    setMaxBooksDraft(settings.max_books_per_user);
    setDurationDraft(settings.loan_duration_days);
    setFineDraft(settings.fine_per_book_per_day);
    setCutoffDraft(settings.return_cutoff_time);
    setLogoDraft(settings.official_logo_data_url);
  }, [settings]);

  const mahasiswaList = useMemo(
    () => members.filter((m) => m.role === 'mahasiswa'),
    [members]
  );
  const dosenList = useMemo(
    () => members.filter((m) => m.role === 'dosen'),
    [members]
  );

  const filteredBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.book_code.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.isbn.toLowerCase().includes(q) ||
        (b.category_name || '').toLowerCase().includes(q)
    );
  }, [books, bookSearch]);

  const filteredLoans = useMemo(() => {
    if (loanStatusFilter === 'Semua') return loans;
    return loans.filter((l) => l.status === loanStatusFilter);
  }, [loans, loanStatusFilter]);

  const activeReturnLoans = useMemo(
    () => loans.filter((l) => l.status === 'Sedang Dipinjam' || l.status === 'Terlambat'),
    [loans]
  );

  const fineLoans = useMemo(() => loans.filter((l) => l.fine_amount > 0), [loans]);

  function openAddBookModal() {
    setEditingBook(null);
    const defaultCat = categories[0];
    setBookForm({
      book_code: `BK-${String(books.length + 1).padStart(3, '0')}`,
      isbn: '',
      title: '',
      author: '',
      publisher: '',
      publish_year: new Date().getFullYear(),
      category_id: defaultCat?.id || 1,
      subfield: defaultCat?.subfields[0] || '',
      study_program: studyPrograms[0]?.name || 'Umum / Lintas Prodi',
      classification_no: '',
      shelf_location: 'Rak A-01',
      total_stock: 5,
      cover_image: COVER_OPTIONS[0].value,
      description: '',
    });
    setBookModalOpen(true);
  }

  function openEditBookModal(book: BookItem) {
    setEditingBook(book);
    setBookForm({
      book_code: book.book_code,
      isbn: book.isbn,
      title: book.title,
      author: book.author,
      publisher: book.publisher,
      publish_year: book.publish_year,
      category_id: book.category_id,
      subfield: book.subfield,
      study_program: book.study_program,
      classification_no: book.classification_no,
      shelf_location: book.shelf_location,
      total_stock: book.total_stock,
      cover_image: book.cover_image,
      description: book.description,
    });
    setBookModalOpen(true);
  }

  async function handleSaveBook(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editingBook) {
        await updateBookByAdmin(editingBook.id, bookForm);
        setFeedback({ type: 'ok', text: 'Data buku berhasil diperbarui.' });
      } else {
        await createBookByAdmin(bookForm);
        setFeedback({ type: 'ok', text: 'Buku baru berhasil ditambahkan ke katalog.' });
      }
      setBookModalOpen(false);
      await Promise.all([onRefreshGlobal(), loadAdminAll()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan data buku.',
      });
    }
  }

  async function handleDeleteBook(book: BookItem) {
    setFeedback(null);
    try {
      await deleteBookByAdmin(book.id);
      setFeedback({ type: 'ok', text: `Buku "${book.title}" dihapus.` });
      await Promise.all([onRefreshGlobal(), loadAdminAll()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus buku.',
      });
    }
  }

  async function handleUpdateLoanStatus(
    loanId: number,
    status: LoanRecord['status'],
    rejection_reason?: string
  ) {
    setFeedback(null);
    try {
      await updateLoanStatusByAdmin(loanId, status, rejection_reason);
      setRejectLoanTarget(null);
      setRejectReason('');
      setFeedback({ type: 'ok', text: `Status peminjaman diubah menjadi "${status}".` });
      await Promise.all([loadAdminAll(), onRefreshGlobal()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui status transaksi.',
      });
    }
  }

  async function handleConfirmFine(loanId: number) {
    setFeedback(null);
    try {
      await confirmFineByAdmin(loanId);
      setFeedback({ type: 'ok', text: 'Pembayaran denda berhasil dikonfirmasi.' });
      await loadAdminAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengonfirmasi pembayaran denda.',
      });
    }
  }

  async function handleSubmitChangeBorrower(e: React.FormEvent) {
    e.preventDefault();
    if (!changeBorrowerLoan) return;
    setFeedback(null);
    try {
      await requestBorrowerChangeByAdmin(
        changeBorrowerLoan.id,
        replacementUserId,
        replacementReason
      );
      setChangeBorrowerLoan(null);
      setReplacementUserId(0);
      setReplacementReason('');
      setFeedback({
        type: 'ok',
        text: 'Usulan penggantian peminjam dikirim ke pengguna pengganti untuk dikonfirmasi.',
      });
      await loadAdminAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengajukan penggantian peminjam.',
      });
    }
  }

  async function handleSaveCategory(e: React.FormEvent) {
    e.preventDefault();
    const subfields = catForm.subfieldsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await saveCategoryByAdmin({
        id: catForm.id > 0 ? catForm.id : undefined,
        name: catForm.name,
        subfields,
        description: catForm.description,
      });
      setCatForm({ id: 0, name: '', subfieldsText: '', description: '' });
      setFeedback({ type: 'ok', text: 'Kategori koleksi berhasil disimpan.' });
      await Promise.all([onRefreshGlobal(), loadAdminAll()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan kategori.',
      });
    }
  }

  async function handleDeleteCategory(id: number) {
    try {
      await deleteCategoryByAdmin(id);
      setFeedback({ type: 'ok', text: 'Kategori dihapus.' });
      await Promise.all([onRefreshGlobal(), loadAdminAll()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus kategori.',
      });
    }
  }

  async function handleAddProdi(e: React.FormEvent) {
    e.preventDefault();
    try {
      await addStudyProgramByAdmin(prodiForm);
      setProdiForm({ ...prodiForm, name: '', code: '' });
      setFeedback({ type: 'ok', text: 'Program studi berhasil ditambahkan.' });
      await onRefreshGlobal();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menambah program studi.',
      });
    }
  }

  async function handleDeleteProdi(id: number) {
    try {
      await deleteStudyProgramByAdmin(id);
      await onRefreshGlobal();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus program studi.',
      });
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await updateSettingsByAdmin({
        hours: hoursDraft,
        max_books_per_user: maxBooksDraft,
        loan_duration_days: durationDraft,
        fine_per_book_per_day: fineDraft,
        return_cutoff_time: cutoffDraft,
        official_logo_data_url: logoDraft,
      });
      setFeedback({ type: 'ok', text: 'Pengaturan operasional & identitas resmi berhasil disimpan.' });
      await onRefreshGlobal();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.',
      });
    }
  }

  function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 700_000) {
      setFeedback({ type: 'err', text: 'Ukuran file logo maksimal 700 KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDraft(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await createAdminByAdmin(newAdminForm);
      setNewAdminForm({ full_name: '', identifier: '', recovery_pin: '', password: '' });
      setFeedback({ type: 'ok', text: 'Akun Pustakawan / Admin baru berhasil dibuat.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat akun admin.',
      });
    }
  }

  function handleExportCsv() {
    const headers = ['Kode', 'Peminjam', 'ID', 'Peran', 'Buku', 'Status', 'Jatuh Tempo', 'Denda', 'Status Denda'];
    const rows = loans.map((l) => [
      l.loan_code,
      l.borrower_name,
      l.borrower_identifier,
      l.borrower_role,
      l.items.map((i) => i.title).join(' | '),
      l.status,
      l.due_at ? formatDateTimeWib(l.due_at) : '-',
      String(l.fine_amount),
      l.fine_status,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-pustakara-uinssc.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const adminMenus: Array<{
    key: AdminMenu;
    label: string;
    Icon: React.FC<{ className?: string }>;
    badge?: number;
  }> = [
    { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { key: 'buku', label: 'Data Buku', Icon: BookOpen },
    { key: 'kategori', label: 'Kategori Buku', Icon: Layers },
    { key: 'mahasiswa', label: 'Data Mahasiswa', Icon: GraduationCap },
    { key: 'dosen', label: 'Data Dosen', Icon: Users },
    {
      key: 'pengajuan',
      label: 'Pengajuan Peminjaman',
      Icon: BookCopy,
      badge: stats?.totalPendingLoans,
    },
    {
      key: 'pengembalian',
      label: 'Pengembalian',
      Icon: RotateCcw,
      badge: activeReturnLoans.length,
    },
    { key: 'denda', label: 'Denda', Icon: AlertTriangle, badge: stats?.totalOverdueLoans },
    { key: 'notifikasi', label: 'Notifikasi', Icon: Bell },
    { key: 'laporan', label: 'Laporan', Icon: FileText },
    { key: 'pengaturan', label: 'Pengaturan', Icon: Settings },
  ];

  const selectedBookCategory = categories.find((c) => c.id === Number(bookForm.category_id));
  const chartMax = Math.max(
    1,
    ...(stats?.monthlySeries.flatMap((m) => [m.peminjaman, m.pengembalian]) || [1])
  );

  return (
    <div className="min-h-screen bg-[#F5F7F6] text-[#082E1F]">
      <div className="flex min-h-screen flex-col lg:flex-row">
        {/* Dark Emerald Admin Sidebar */}
        <aside
          className={`${
            mobileNavOpen ? 'block' : 'hidden'
          } w-full shrink-0 bg-[#082E1F] text-[#EBF4EF] lg:block lg:w-68`}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <div className="flex items-center gap-3">
              <UniversityLogo
                logoUrl={settings.official_logo_data_url}
                size="sm"
                variant="dark"
              />
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold text-white truncate">
                  PUSTAKARA Admin
                </p>
                <p className="text-[11px] text-[#BBD5C8] truncate">UINSSC Cirebon</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="text-[#BBD5C8] lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="border-b border-white/10 px-5 py-3.5 text-xs">
            <p className="text-[#BBD5C8]">Pustakawan Aktif</p>
            <p className="mt-0.5 truncate font-semibold text-white">{user.full_name}</p>
          </div>

          <nav className="space-y-1 p-3">
            {adminMenus.map(({ key, label, Icon, badge }) => {
              const active = activeMenu === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setActiveMenu(key);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#C59B27] text-[#082E1F] font-semibold'
                      : 'text-[#DCEBE3] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </span>
                  {typeof badge === 'number' && badge > 0 && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-[#082E1F]' : 'text-[#E2B94B]'
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={onLogout}
              className="mt-4 flex w-full items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-xs font-medium text-[#FCA5A5] hover:bg-white/10 transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Logout</span>
            </button>
          </nav>
        </aside>

        {/* Main Workspace */}
        <div className="min-w-0 flex-1 flex flex-col">
          {/* Top Console Header */}
          <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-[#DCE4DF] bg-[#FFFFFF] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DF] text-[#082E1F] lg:hidden"
                aria-label="Buka menu admin"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div>
                <p className="text-xs text-[#57685F]">
                  Konsol Pengelolaan Perpustakaan ·{' '}
                  <span className="font-mono tabular-nums">{operationalStatus.jakartaTimeStr}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  loadAdminAll();
                  onRefreshGlobal();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DF] px-3 py-1.5 text-xs font-medium text-[#082E1F] hover:bg-[#F5F7F6]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Muat Ulang</span>
              </button>
              <button
                type="button"
                onClick={onGoPublicPortal}
                className="rounded-lg bg-[#0D5C3B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
              >
                Lihat Portal Publik
              </button>
            </div>
          </header>

          <main className="flex-1 p-5 sm:p-7">
            {feedback && (
              <div
                className={`mb-5 flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'border-[#0D5C3B]/30 bg-[#EBF4EF] text-[#082E1F]'
                    : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                <span>{feedback.text}</span>
                <button type="button" onClick={() => setFeedback(null)}>
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* 1. DASHBOARD */}
            {activeMenu === 'dashboard' && stats && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Dashboard Perpustakaan UINSSC
                  </h1>
                  <p className="mt-1 text-xs text-[#57685F]">
                    Ringkasan koleksi, keanggotaan, sirkulasi peminjaman, keterlambatan, dan denda.
                  </p>
                </div>

                {/* 9 Required KPIs */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Koleksi Buku</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#082E1F]">
                      {stats.totalBooks} Judul
                    </p>
                    <p className="mt-1 text-xs text-[#4A5D53] tabular-nums">
                      Total {stats.totalStockCopies} eksemplar terdaftar
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Buku Tersedia</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#0D5C3B]">
                      {stats.totalAvailableCopies} Eksemplar
                    </p>
                    <p className="mt-1 text-xs text-[#4A5D53]">Siap dipinjam sivitas</p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Buku Sedang Dipinjam</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#9B7716]">
                      {stats.totalBorrowedCopies} Buku
                    </p>
                    <p className="mt-1 text-xs text-[#4A5D53]">Termasuk status Terlambat</p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Anggota Mahasiswa</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#082E1F]">
                      {stats.totalMahasiswa} Mahasiswa
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Anggota Dosen</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#082E1F]">
                      {stats.totalDosen} Dosen
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Pengajuan Menunggu</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#9B7716]">
                      {stats.totalPendingLoans} Pengajuan
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Pengembalian</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#0D5C3B]">
                      {stats.totalReturnedLoans} Transaksi
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Keterlambatan</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#B91C1C]">
                      {stats.totalOverdueLoans} Transaksi
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <p className="text-xs text-[#57685F]">Total Denda Belum Dibayar</p>
                    <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#B91C1C]">
                      {formatRupiah(stats.totalUnpaidFineAmount)}
                    </p>
                  </div>
                </div>

                {/* Grafik Peminjaman & Pengembalian + Distribusi Kategori */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <div className="flex items-center justify-between border-b border-[#EDE8DC] pb-3">
                      <div className="flex items-center gap-2">
                        <BarChart3 className="h-4 w-4 text-[#0D5C3B]" />
                        <h2 className="text-sm font-semibold text-[#082E1F]">
                          Grafik Peminjaman & Pengembalian (7 Hari Terakhir)
                        </h2>
                      </div>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 text-[#0D5C3B]">
                          <span className="h-2.5 w-2.5 rounded-sm bg-[#0D5C3B]" />
                          Peminjaman
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[#9B7716]">
                          <span className="h-2.5 w-2.5 rounded-sm bg-[#C59B27]" />
                          Pengembalian
                        </span>
                      </div>
                    </div>

                    <div className="mt-5 flex h-48 items-end justify-between gap-2 border-b border-[#EDE8DC] pb-2">
                      {stats.monthlySeries.map((pt) => (
                        <div key={pt.label} className="flex flex-1 flex-col items-center gap-1">
                          <div className="flex h-36 w-full items-end justify-center gap-1.5">
                            <div
                              className="w-3.5 rounded-t bg-[#0D5C3B] transition-all"
                              style={{
                                height: `${Math.max(6, Math.round((pt.peminjaman / chartMax) * 100))}%`,
                              }}
                              title={`Peminjaman: ${pt.peminjaman}`}
                            />
                            <div
                              className="w-3.5 rounded-t bg-[#C59B27] transition-all"
                              style={{
                                height: `${Math.max(6, Math.round((pt.pengembalian / chartMax) * 100))}%`,
                              }}
                              title={`Pengembalian: ${pt.pengembalian}`}
                            />
                          </div>
                          <span className="text-[10px] font-medium text-[#57685F] tabular-nums">
                            {pt.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <h2 className="border-b border-[#EDE8DC] pb-3 text-sm font-semibold text-[#082E1F]">
                      Distribusi Koleksi per Bidang Keilmuan
                    </h2>
                    <div className="mt-4 space-y-3">
                      {stats.categoryBreakdown.map((c) => {
                        const pct = Math.round(
                          (c.totalCopies / Math.max(1, stats.totalStockCopies)) * 100
                        );
                        return (
                          <div key={c.name} className="text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-[#082E1F]">{c.name}</span>
                              <span className="font-mono text-[#57685F] tabular-nums">
                                {c.totalBooks} judul · {c.totalCopies} eks ({pct}%)
                              </span>
                            </div>
                            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#EDF2EF]">
                              <div
                                className="h-full rounded-full bg-[#0D5C3B]"
                                style={{ width: `${Math.max(3, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 2. DATA BUKU */}
            {activeMenu === 'buku' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                      Pengelolaan Data Buku
                    </h1>
                    <p className="mt-1 text-xs text-[#57685F]">
                      Tambah, edit, hapus koleksi buku dan kelola stok ketersediaan.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openAddBookModal}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Tambah Buku</span>
                  </button>
                </div>

                <input
                  type="search"
                  value={bookSearch}
                  onChange={(e) => setBookSearch(e.target.value)}
                  placeholder="Cari kode buku, judul, penulis, ISBN, atau kategori..."
                  className="w-full max-w-md rounded-lg border border-[#DCE4DF] bg-white px-3.5 py-2 text-xs text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                />

                <div className="overflow-x-auto rounded-xl border border-[#DCE4DF] bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#EDE8DC] bg-[#F8FAF9] text-[#57685F]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Kode / ISBN</th>
                        <th className="px-4 py-3 font-semibold">Judul & Penulis</th>
                        <th className="px-4 py-3 font-semibold">Kategori / Sub-bidang</th>
                        <th className="px-4 py-3 font-semibold">Rak & Klasifikasi</th>
                        <th className="px-4 py-3 font-semibold text-right">Stok</th>
                        <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDE8DC]">
                      {filteredBooks.map((b) => (
                        <tr key={b.id} className="hover:bg-[#FAF8F3]">
                          <td className="px-4 py-3 font-mono tabular-nums">
                            <div className="font-semibold text-[#082E1F]">{b.book_code}</div>
                            <div className="text-[11px] text-[#57685F]">{b.isbn}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#082E1F]">{b.title}</div>
                            <div className="text-[11px] text-[#4A5D53]">
                              {b.author} · {b.publisher} ({b.publish_year})
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#082E1F]">{b.category_name}</div>
                            <div className="text-[11px] text-[#57685F]">
                              {b.subfield} · {b.study_program}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px] text-[#4A5D53]">
                            <div>{b.shelf_location}</div>
                            <div>{b.classification_no}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                            <span
                              className={b.available_stock > 0 ? 'text-[#0D5C3B]' : 'text-[#B91C1C]'}
                            >
                              {b.available_stock}
                            </span>
                            <span className="text-[#57685F]">/{b.total_stock}</span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditBookModal(b)}
                                className="rounded p-1.5 text-[#0D5C3B] hover:bg-[#EBF4EF]"
                                title="Edit buku"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBook(b)}
                                className="rounded p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2]"
                                title="Hapus buku"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 3. KATEGORI BUKU & PROGRAM STUDI */}
            {activeMenu === 'kategori' && (
              <div className="space-y-8">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Kategori Keilmuan & Program Studi
                  </h1>
                  <p className="mt-1 text-xs text-[#57685F]">
                    Kelola 8 bidang keilmuan utama, sub-bidang, serta daftar Program Studi resmi
                    UIN Siber Syekh Nurjati Cirebon.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_0.8fr]">
                  <div className="space-y-3">
                    {categories.map((cat) => (
                      <div
                        key={cat.id}
                        className="rounded-xl border border-[#DCE4DF] bg-white p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-semibold text-[#082E1F]">
                              {cat.name}{' '}
                              <span className="font-mono text-xs font-normal text-[#57685F]">
                                ({cat.book_count ?? 0} buku)
                              </span>
                            </h3>
                            <p className="mt-1 text-xs text-[#4A5D53]">{cat.description}</p>
                            <p className="mt-2 text-[11px] text-[#57685F]">
                              Sub-bidang: {cat.subfields.join(' · ')}
                            </p>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setCatForm({
                                  id: cat.id,
                                  name: cat.name,
                                  subfieldsText: cat.subfields.join(', '),
                                  description: cat.description,
                                })
                              }
                              className="rounded p-1.5 text-[#0D5C3B] hover:bg-[#EBF4EF]"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCategory(cat.id)}
                              className="rounded p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-6">
                    <form
                      onSubmit={handleSaveCategory}
                      className="rounded-xl border border-[#DCE4DF] bg-white p-5 space-y-3"
                    >
                      <h2 className="text-sm font-semibold text-[#082E1F]">
                        {catForm.id > 0 ? 'Edit Kategori' : 'Tambah Kategori Baru'}
                      </h2>
                      <input
                        type="text"
                        required
                        value={catForm.name}
                        onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                        placeholder="Nama kategori keilmuan"
                        className="w-full rounded-lg border border-[#DCE4DF] px-3 py-2 text-xs focus:border-[#0D5C3B] focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        required
                        value={catForm.subfieldsText}
                        onChange={(e) => setCatForm({ ...catForm, subfieldsText: e.target.value })}
                        placeholder="Daftar sub-bidang (pisahkan dengan koma)"
                        className="w-full rounded-lg border border-[#DCE4DF] px-3 py-2 text-xs focus:border-[#0D5C3B] focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={catForm.description}
                        onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                        placeholder="Deskripsi singkat kategori"
                        className="w-full rounded-lg border border-[#DCE4DF] px-3 py-2 text-xs focus:border-[#0D5C3B] focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          className="rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                        >
                          {catForm.id > 0 ? 'Perbarui Kategori' : 'Simpan Kategori'}
                        </button>
                        {catForm.id > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCatForm({ id: 0, name: '', subfieldsText: '', description: '' })
                            }
                            className="rounded-lg border border-[#DCE4DF] px-3 py-2 text-xs"
                          >
                            Batal
                          </button>
                        )}
                      </div>
                    </form>

                    {/* Study Programs Management */}
                    <div className="rounded-xl border border-[#DCE4DF] bg-white p-5 space-y-4">
                      <h2 className="text-sm font-semibold text-[#082E1F]">
                        Daftar Program Studi Resmi Universitas
                      </h2>
                      <form onSubmit={handleAddProdi} className="space-y-2.5">
                        <input
                          type="text"
                          required
                          value={prodiForm.faculty}
                          onChange={(e) => setProdiForm({ ...prodiForm, faculty: e.target.value })}
                          placeholder="Nama Fakultas"
                          className="w-full rounded-lg border border-[#DCE4DF] px-3 py-2 text-xs"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            required
                            value={prodiForm.name}
                            onChange={(e) => setProdiForm({ ...prodiForm, name: e.target.value })}
                            placeholder="Nama Program Studi"
                            className="flex-1 rounded-lg border border-[#DCE4DF] px-3 py-2 text-xs"
                          />
                          <input
                            type="text"
                            required
                            value={prodiForm.code}
                            onChange={(e) => setProdiForm({ ...prodiForm, code: e.target.value })}
                            placeholder="Kode"
                            className="w-20 rounded-lg border border-[#DCE4DF] px-3 py-2 text-xs uppercase"
                          />
                        </div>
                        <button
                          type="submit"
                          className="rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                        >
                          Tambah Program Studi
                        </button>
                      </form>

                      <div className="max-h-64 divide-y divide-[#EDE8DC] overflow-y-auto border-t border-[#EDE8DC]">
                        {studyPrograms.map((sp) => (
                          <div
                            key={sp.id}
                            className="flex items-center justify-between py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-[#082E1F]">{sp.name}</span>{' '}
                              <span className="font-mono text-[11px] text-[#57685F]">
                                ({sp.code})
                              </span>
                              <p className="text-[11px] text-[#57685F]">{sp.faculty}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteProdi(sp.id)}
                              className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 4 & 5. DATA MAHASISWA & DATA DOSEN */}
            {(activeMenu === 'mahasiswa' || activeMenu === 'dosen') && (
              <div className="space-y-5">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    {activeMenu === 'mahasiswa' ? 'Data Anggota Mahasiswa' : 'Data Anggota Dosen'}
                  </h1>
                  <p className="mt-1 text-xs text-[#57685F]">
                    Daftar akun terdaftar beserta informasi fakultas, program studi, dan jumlah
                    pinjaman aktif.
                  </p>
                </div>

                {(() => {
                  const list = activeMenu === 'mahasiswa' ? mahasiswaList : dosenList;
                  if (list.length === 0) {
                    return (
                      <div className="rounded-xl border border-[#DCE4DF] bg-white p-10 text-center text-xs text-[#57685F]">
                        Belum ada anggota {activeMenu} yang mendaftar.
                      </div>
                    );
                  }
                  return (
                    <div className="overflow-x-auto rounded-xl border border-[#DCE4DF] bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#EDE8DC] bg-[#F8FAF9] text-[#57685F]">
                          <tr>
                            <th className="px-4 py-3 font-semibold">
                              {activeMenu === 'mahasiswa' ? 'NIM' : 'NIP / NIDN'}
                            </th>
                            <th className="px-4 py-3 font-semibold">Nama Lengkap</th>
                            <th className="px-4 py-3 font-semibold">Fakultas & Program Studi</th>
                            <th className="px-4 py-3 font-semibold text-right">Pinjaman Aktif</th>
                            <th className="px-4 py-3 font-semibold text-right">Terdaftar</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDE8DC]">
                          {list.map((m) => (
                            <tr key={m.id} className="hover:bg-[#FAF8F3]">
                              <td className="px-4 py-3 font-mono font-semibold text-[#082E1F]">
                                {m.identifier}
                              </td>
                              <td className="px-4 py-3 font-semibold text-[#082E1F]">
                                {m.full_name}
                              </td>
                              <td className="px-4 py-3">
                                <div className="text-[#082E1F]">{m.study_program}</div>
                                <div className="text-[11px] text-[#57685F]">{m.faculty}</div>
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0D5C3B]">
                                {m.active_loans_count ?? 0}/{settings.max_books_per_user}
                              </td>
                              <td className="px-4 py-3 text-right text-[#57685F] tabular-nums">
                                {formatDateId(m.created_at)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* 6. PENGAJUAN PEMINJAMAN */}
            {activeMenu === 'pengajuan' && (
              <div className="space-y-5">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Pemeriksaan & Pengajuan Peminjaman
                  </h1>
                  <p className="mt-1 text-xs text-[#57685F]">
                    Setujui, tolak, siapkan pengambilan, serahkan buku, atau lakukan penggantian
                    peminjam sebelum pengajuan disetujui.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#DCE4DF] bg-white p-2">
                  {[
                    'Semua',
                    'Menunggu',
                    'Disetujui',
                    'Siap Diambil',
                    'Sedang Dipinjam',
                    'Terlambat',
                    'Dikembalikan',
                    'Ditolak',
                    'Dibatalkan',
                  ].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setLoanStatusFilter(st)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        loanStatusFilter === st
                          ? 'bg-[#0D5C3B] text-white'
                          : 'text-[#4A5D53] hover:bg-[#F5F7F6]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                {filteredLoans.length === 0 ? (
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-10 text-center text-xs text-[#57685F]">
                    Tidak ada transaksi pada filter status ini.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredLoans.map((loan) => (
                      <div
                        key={loan.id}
                        className="rounded-xl border border-[#DCE4DF] bg-white p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE8DC] pb-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-mono text-sm font-semibold text-[#082E1F]">
                              {loan.loan_code}
                            </span>
                            <LoanStatusIndicator status={loan.status} />
                            <span className="text-xs text-[#57685F]">
                              {loan.borrower_name} ({loan.borrower_role} · {loan.borrower_identifier})
                            </span>
                          </div>
                          <span className="text-xs text-[#57685F] tabular-nums">
                            Diajukan: {formatDateTimeWib(loan.requested_at)}
                          </span>
                        </div>

                        <div className="mt-3 space-y-1.5 text-xs">
                          {loan.items.map((it) => (
                            <div key={it.id} className="flex items-center justify-between">
                              <span className="font-medium text-[#082E1F]">
                                {it.title}{' '}
                                <span className="font-mono text-[#57685F]">
                                  ({it.book_code} · {it.shelf_location})
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>

                        {loan.pending_change_request && (
                          <div className="mt-3 rounded-lg border border-[#C59B27]/50 bg-[#F9F3E1] px-3.5 py-2.5 text-xs text-[#6B500B]">
                            Usulan ganti peminjam ke{' '}
                            <span className="font-semibold text-[#082E1F]">
                              {loan.pending_change_request.to_user_name} (
                              {loan.pending_change_request.to_user_identifier})
                            </span>{' '}
                            sedang menunggu konfirmasi pengguna pengganti.
                          </div>
                        )}

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EDE8DC] pt-3">
                          <div className="flex items-center gap-4 text-xs text-[#4A5D53] tabular-nums">
                            {loan.due_at && (
                              <span>Jatuh tempo: {formatDateTimeWib(loan.due_at)}</span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedLoanId(expandedLoanId === loan.id ? null : loan.id)
                              }
                              className="font-semibold text-[#0D5C3B] hover:underline"
                            >
                              {expandedLoanId === loan.id
                                ? 'Sembunyikan Riwayat'
                                : `Lihat Riwayat (${loan.history?.length || 0})`}
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {loan.status === 'Menunggu' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateLoanStatus(loan.id, 'Disetujui')}
                                  className="rounded-lg bg-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                                >
                                  Setujui
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateLoanStatus(loan.id, 'Sedang Dipinjam')}
                                  className="rounded-lg bg-[#C59B27] px-3 py-1.5 text-xs font-semibold text-[#082E1F] hover:bg-[#B2881E]"
                                >
                                  Serahkan Buku
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setChangeBorrowerLoan(loan);
                                    const firstEligible = members.find(
                                      (m) => m.id !== loan.user_id
                                    );
                                    setReplacementUserId(firstEligible?.id || 0);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-[#0D5C3B] hover:bg-[#EBF4EF]"
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                  <span>Ganti Peminjam</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRejectLoanTarget(loan)}
                                  className="rounded-lg border border-[#B91C1C]/40 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                                >
                                  Tolak
                                </button>
                              </>
                            )}

                            {loan.status === 'Disetujui' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateLoanStatus(loan.id, 'Siap Diambil')}
                                  className="rounded-lg border border-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-[#0D5C3B] hover:bg-[#EBF4EF]"
                                >
                                  Tandai Siap Diambil
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateLoanStatus(loan.id, 'Sedang Dipinjam')}
                                  className="rounded-lg bg-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                                >
                                  Serahkan Buku (Dipinjam)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRejectLoanTarget(loan)}
                                  className="rounded-lg border border-[#B91C1C]/40 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                                >
                                  Tolak
                                </button>
                              </>
                            )}

                            {loan.status === 'Siap Diambil' && (
                              <button
                                type="button"
                                onClick={() => handleUpdateLoanStatus(loan.id, 'Sedang Dipinjam')}
                                className="rounded-lg bg-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                              >
                                Serahkan Buku (Dipinjam)
                              </button>
                            )}

                            {(loan.status === 'Sedang Dipinjam' || loan.status === 'Terlambat') && (
                              <button
                                type="button"
                                onClick={() => handleUpdateLoanStatus(loan.id, 'Dikembalikan')}
                                className="rounded-lg bg-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                              >
                                Konfirmasi Pengembalian
                              </button>
                            )}
                          </div>
                        </div>

                        {expandedLoanId === loan.id && loan.history && (
                          <div className="mt-4 rounded-lg border border-[#EDE8DC] bg-[#FAF8F3] p-3.5 text-xs">
                            <p className="font-semibold text-[#082E1F]">
                              Riwayat Perubahan Status & Peminjam
                            </p>
                            <div className="mt-2 space-y-2">
                              {loan.history.map((h) => (
                                <div key={h.id} className="border-b border-[#EDE8DC] pb-1.5 last:border-b-0">
                                  <div className="flex items-center justify-between text-[11px] text-[#57685F]">
                                    <span className="font-semibold text-[#082E1F]">{h.action}</span>
                                    <span className="tabular-nums">{formatDateTimeWib(h.created_at)}</span>
                                  </div>
                                  <p className="mt-0.5 text-[#3D5247]">{h.detail}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 7. PENGEMBALIAN */}
            {activeMenu === 'pengembalian' && (
              <div className="space-y-5">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Pengelolaan Pengembalian Buku
                  </h1>
                  <p className="mt-1 text-xs text-[#57685F]">
                    Konfirmasi pengembalian buku untuk mengembalikan stok dan menghentikan
                    penambahan denda keterlambatan.
                  </p>
                </div>

                {activeReturnLoans.length === 0 ? (
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-10 text-center text-xs text-[#57685F]">
                    Tidak ada buku yang sedang dipinjam saat ini.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#DCE4DF] bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#EDE8DC] bg-[#F8FAF9] text-[#57685F]">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Kode</th>
                          <th className="px-4 py-3 font-semibold">Peminjam</th>
                          <th className="px-4 py-3 font-semibold">Buku</th>
                          <th className="px-4 py-3 font-semibold">Batas Pengembalian</th>
                          <th className="px-4 py-3 font-semibold">Status</th>
                          <th className="px-4 py-3 font-semibold text-right">Denda</th>
                          <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDE8DC]">
                        {activeReturnLoans.map((l) => (
                          <tr key={l.id}>
                            <td className="px-4 py-3 font-mono font-semibold">{l.loan_code}</td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{l.borrower_name}</div>
                              <div className="text-[11px] text-[#57685F]">
                                {l.borrower_identifier}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {l.items.map((i) => i.title).join('; ')}
                            </td>
                            <td className="px-4 py-3 tabular-nums">
                              {formatDateTimeWib(l.due_at)}
                            </td>
                            <td className="px-4 py-3">
                              <LoanStatusIndicator status={l.status} />
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                              {formatRupiah(l.fine_amount)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleUpdateLoanStatus(l.id, 'Dikembalikan')}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Konfirmasi Kembali</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 8. DENDA */}
            {activeMenu === 'denda' && (
              <div className="space-y-5">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Pengelolaan Denda Keterlambatan
                  </h1>
                  <p className="mt-1 text-xs text-[#57685F]">
                    Tarif denda Rp{settings.fine_per_book_per_day.toLocaleString('id-ID')} per buku
                    per hari keterlambatan. Konfirmasi pembayaran setelah pemustaka melunasi
                    denda.
                  </p>
                </div>

                {fineLoans.length === 0 ? (
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-10 text-center text-xs text-[#57685F]">
                    Belum ada catatan denda keterlambatan.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#DCE4DF] bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#EDE8DC] bg-[#F8FAF9] text-[#57685F]">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Kode</th>
                          <th className="px-4 py-3 font-semibold">Peminjam</th>
                          <th className="px-4 py-3 font-semibold">Status Buku</th>
                          <th className="px-4 py-3 font-semibold text-right">Jumlah Denda</th>
                          <th className="px-4 py-3 font-semibold">Status Pembayaran</th>
                          <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDE8DC]">
                        {fineLoans.map((l) => (
                          <tr key={l.id}>
                            <td className="px-4 py-3 font-mono font-semibold">{l.loan_code}</td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{l.borrower_name}</div>
                              <div className="text-[11px] text-[#57685F]">
                                {l.borrower_identifier}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <LoanStatusIndicator status={l.status} />
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#B91C1C]">
                              {formatRupiah(l.fine_amount)}
                            </td>
                            <td className="px-4 py-3">
                              <FineStatusIndicator status={l.fine_status} />
                            </td>
                            <td className="px-4 py-3 text-right">
                              {l.fine_status === 'Belum dibayar' ? (
                                <button
                                  type="button"
                                  onClick={() => handleConfirmFine(l.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>Konfirmasi Lunas</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-[#57685F]">
                                  {formatDateId(l.fine_paid_at)}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 9. NOTIFIKASI */}
            {activeMenu === 'notifikasi' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                      Log Notifikasi Pengingat & Status
                    </h1>
                    <p className="mt-1 text-xs text-[#57685F]">
                      Notifikasi H-2, H-1, Hari H, dan Terlambat dijadwalkan otomatis oleh sistem.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await triggerAdminNotificationSync();
                      await loadAdminAll();
                      setFeedback({
                        type: 'ok',
                        text: 'Evaluasi jadwal pengingat & keterlambatan berhasil dijalankan.',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Jalankan Sinkronisasi Jadwal</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {notifications.length === 0 ? (
                    <div className="rounded-xl border border-[#DCE4DF] bg-white p-10 text-center text-xs text-[#57685F]">
                      Belum ada notifikasi yang diterbitkan sistem.
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl border border-[#DCE4DF] bg-white p-4 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#0D5C3B]">
                            {n.type} · {n.borrower_name}
                          </span>
                          <span className="text-[#57685F] tabular-nums">
                            {formatDateTimeWib(n.created_at)}
                          </span>
                        </div>
                        <p className="mt-1 font-semibold text-[#082E1F]">{n.title}</p>
                        <p className="mt-1 text-[#4A5D53]">{n.message}</p>
                        <p className="mt-1.5 text-[11px] text-[#57685F]">
                          Buku: {n.book_title} · Jatuh tempo: {n.due_date_str} ({n.due_time_str}) ·{' '}
                          {n.remaining_info} · {n.fine_info}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 10. LAPORAN */}
            {activeMenu === 'laporan' && reports && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                      Laporan Perpustakaan UINSSC
                    </h1>
                    <p className="mt-1 text-xs text-[#57685F]">
                      Rekapitulasi transaksi sirkulasi, koleksi populer, dan laporan denda.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                  >
                    <Download className="h-4 w-4" />
                    <span>Unduh Laporan CSV</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <h2 className="border-b border-[#EDE8DC] pb-3 text-sm font-semibold text-[#082E1F]">
                      Ringkasan Status Transaksi
                    </h2>
                    <div className="mt-3 divide-y divide-[#EDE8DC] text-xs">
                      {reports.statusSummary.length === 0 ? (
                        <p className="py-4 text-[#57685F]">Belum ada transaksi.</p>
                      ) : (
                        reports.statusSummary.map((s) => (
                          <div key={s.status} className="flex items-center justify-between py-2.5">
                            <span className="font-medium text-[#082E1F]">{s.status}</span>
                            <span className="font-mono font-semibold tabular-nums">{s.count}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#DCE4DF] bg-white p-5">
                    <h2 className="border-b border-[#EDE8DC] pb-3 text-sm font-semibold text-[#082E1F]">
                      10 Koleksi Paling Sering Dipinjam
                    </h2>
                    <div className="mt-3 divide-y divide-[#EDE8DC] text-xs">
                      {reports.topBooks.map((b) => (
                        <div key={b.book_code} className="flex items-center justify-between py-2.5">
                          <div className="min-w-0 pr-4">
                            <p className="truncate font-semibold text-[#082E1F]">{b.title}</p>
                            <p className="text-[11px] text-[#57685F]">{b.category_name}</p>
                          </div>
                          <span className="font-mono font-semibold text-[#0D5C3B] tabular-nums shrink-0">
                            {b.borrow_count}x
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 11. PENGATURAN */}
            {activeMenu === 'pengaturan' && (
              <div className="space-y-8 max-w-4xl">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Pengaturan Sistem & Identitas Resmi
                  </h1>
                  <p className="mt-1 text-xs text-[#57685F]">
                    Atur jam operasional (Asia/Jakarta), kebijakan denda & kuota, logo resmi
                    universitas, serta tambah akun admin/pustakawan.
                  </p>
                </div>

                {/* Mode Simulasi Jam Buka (Demo / Uji Coba) */}
                <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#C59B27]/50 bg-[#F9F3E1] p-5 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-[#0D5C3B]" />
                      <h2 className="text-sm font-semibold text-[#082E1F]">
                        Mode Simulasi Jam Buka (Uji Coba / Demo)
                      </h2>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#4A5D53]">
                      Aktifkan mode ini agar fitur pengajuan peminjaman tetap dapat diuji kapan saja
                      meskipun di luar jam 08.00–16.00 WIB atau pada hari Sabtu dan Minggu.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = !operationalStatus.isSimulationOpen;
                      await setSimulationOpenMode(next);
                      await onRefreshGlobal();
                      setFeedback({
                        type: 'ok',
                        text: next
                          ? 'Mode Simulasi Jam Buka diaktifkan. Layanan peminjaman dibuka untuk uji coba.'
                          : 'Mode Simulasi Jam Buka dinonaktifkan. Sistem kembali mengikuti jadwal operasional WIB.',
                      });
                    }}
                    className={`shrink-0 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      operationalStatus.isSimulationOpen
                        ? 'bg-[#0D5C3B] text-white hover:bg-[#082E1F]'
                        : 'border border-[#0D5C3B] bg-white text-[#0D5C3B] hover:bg-[#EBF4EF]'
                    }`}
                  >
                    {operationalStatus.isSimulationOpen
                      ? 'Mode Simulasi Aktif (Matikan)'
                      : 'Aktifkan Mode Simulasi Jam Buka'}
                  </button>
                </div>

                <form
                  onSubmit={handleSaveSettings}
                  className="space-y-6 rounded-xl border border-[#DCE4DF] bg-white p-6"
                >
                  {/* Official Logo Upload */}
                  <div className="border-b border-[#EDE8DC] pb-5">
                    <h2 className="text-sm font-semibold text-[#082E1F]">
                      Logo Resmi UIN Siber Syekh Nurjati Cirebon
                    </h2>
                    <p className="mt-1 text-xs text-[#57685F]">
                      Unggah file logo resmi universitas (PNG/JPG/WEBP/SVG). Logo ditampilkan utuh
                      tanpa mengubah bentuk aslinya.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-4">
                      <UniversityLogo logoUrl={logoDraft} size="lg" />
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#0D5C3B] px-4 py-2 text-xs font-semibold text-[#0D5C3B] hover:bg-[#EBF4EF]">
                        <Upload className="h-4 w-4" />
                        <span>Pilih File Logo Resmi</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={handleLogoFileChange}
                          className="hidden"
                        />
                      </label>
                      {logoDraft && (
                        <button
                          type="button"
                          onClick={() => setLogoDraft(null)}
                          className="text-xs font-semibold text-[#B91C1C] hover:underline"
                        >
                          Hapus Logo Kustom
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Operational Hours */}
                  <div className="border-b border-[#EDE8DC] pb-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-[#082E1F]">
                          Jam Operasional Layanan Peminjaman (WIB)
                        </h2>
                        <p className="mt-0.5 text-xs text-[#57685F]">
                          Pengajuan peminjaman oleh Mahasiswa & Dosen hanya diizinkan pada jam buka.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setHoursDraft([
                            { dayIndex: 1, dayName: 'Senin', isOpen: true, openTime: '08:00', closeTime: '16:00' },
                            { dayIndex: 2, dayName: 'Selasa', isOpen: true, openTime: '08:00', closeTime: '16:00' },
                            { dayIndex: 3, dayName: 'Rabu', isOpen: true, openTime: '08:00', closeTime: '16:00' },
                            { dayIndex: 4, dayName: 'Kamis', isOpen: true, openTime: '08:00', closeTime: '16:00' },
                            { dayIndex: 5, dayName: 'Jumat', isOpen: true, openTime: '08:00', closeTime: '16:00' },
                            { dayIndex: 6, dayName: 'Sabtu', isOpen: false, openTime: '08:00', closeTime: '16:00' },
                            { dayIndex: 0, dayName: 'Minggu', isOpen: false, openTime: '08:00', closeTime: '16:00' },
                          ])
                        }
                        className="text-xs font-semibold text-[#0D5C3B] hover:underline"
                      >
                        Reset Jadwal Standar (Sen–Jum 08.00–16.00)
                      </button>
                    </div>

                    <div className="mt-4 space-y-2">
                      {hoursDraft.map((day, idx) => (
                        <div
                          key={day.dayIndex}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EDE8DC] bg-[#FAF8F3] px-4 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-3 w-36">
                            <input
                              type="checkbox"
                              checked={day.isOpen}
                              onChange={(e) => {
                                const next = [...hoursDraft];
                                next[idx] = { ...day, isOpen: e.target.checked };
                                setHoursDraft(next);
                              }}
                              className="h-4 w-4 accent-[#0D5C3B]"
                            />
                            <span className="font-semibold text-[#082E1F]">{day.dayName}</span>
                          </div>

                          {day.isOpen ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="time"
                                value={day.openTime}
                                onChange={(e) => {
                                  const next = [...hoursDraft];
                                  next[idx] = { ...day, openTime: e.target.value };
                                  setHoursDraft(next);
                                }}
                                className="rounded border border-[#D8D0C0] bg-white px-2 py-1 font-mono"
                              />
                              <span>s/d</span>
                              <input
                                type="time"
                                value={day.closeTime}
                                onChange={(e) => {
                                  const next = [...hoursDraft];
                                  next[idx] = { ...day, closeTime: e.target.value };
                                  setHoursDraft(next);
                                }}
                                className="rounded border border-[#D8D0C0] bg-white px-2 py-1 font-mono"
                              />
                            </div>
                          ) : (
                            <span className="font-medium text-[#B91C1C]">Tutup</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Borrowing Rules */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Maks. Buku per Peminjam
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={maxBooksDraft}
                        onChange={(e) => setMaxBooksDraft(Number(e.target.value))}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Lama Pinjam (Hari)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={durationDraft}
                        onChange={(e) => setDurationDraft(Number(e.target.value))}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Denda / Buku / Hari (Rp)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={fineDraft}
                        onChange={(e) => setFineDraft(Number(e.target.value))}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Jam Batas Kembali (WIB)
                      </label>
                      <input
                        type="time"
                        value={cutoffDraft}
                        onChange={(e) => setCutoffDraft(e.target.value)}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="rounded-lg bg-[#0D5C3B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                  >
                    Simpan Semua Pengaturan
                  </button>
                </form>

                {/* Create New Admin / Pustakawan Account */}
                <form
                  onSubmit={handleCreateAdmin}
                  className="space-y-4 rounded-xl border border-[#DCE4DF] bg-white p-6"
                >
                  <div className="flex items-center gap-2">
                    <ShieldPlus className="h-5 w-5 text-[#0D5C3B]" />
                    <h2 className="text-sm font-semibold text-[#082E1F]">
                      Tambah Akun Pustakawan / Admin Baru
                    </h2>
                  </div>
                  <p className="text-xs text-[#57685F]">
                    Sesuai kebijakan keamanan, akun Admin hanya dapat ditambahkan oleh pengelola
                    utama dari dalam dashboard ini.
                  </p>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={newAdminForm.full_name}
                      onChange={(e) =>
                        setNewAdminForm({ ...newAdminForm, full_name: e.target.value })
                      }
                      placeholder="Nama lengkap pustakawan"
                      className="rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      required
                      value={newAdminForm.identifier}
                      onChange={(e) =>
                        setNewAdminForm({ ...newAdminForm, identifier: e.target.value })
                      }
                      placeholder="NIP / NIM"
                      className="rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs font-mono"
                    />
                    <input
                      type="password"
                      required
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      value={newAdminForm.recovery_pin}
                      onChange={(e) =>
                        setNewAdminForm({
                          ...newAdminForm,
                          recovery_pin: e.target.value.replace(/\D/g, '').slice(0, 6),
                        })
                      }
                      placeholder="Kode PIN Pemulihan (6 digit)"
                      className="rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs font-mono"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newAdminForm.password}
                      onChange={(e) =>
                        setNewAdminForm({ ...newAdminForm, password: e.target.value })
                      }
                      placeholder="Password awal (min. 8 karakter)"
                      className="rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                  >
                    Daftarkan Pustakawan Baru
                  </button>
                </form>
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Modal: Add / Edit Book */}
      {bookModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082E1F]/60 p-4"
          onClick={() => setBookModalOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#DCE4DF] bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EDE8DC] pb-3">
              <h2 className="font-display text-xl font-semibold text-[#082E1F]">
                {editingBook ? 'Edit Data Buku' : 'Tambah Koleksi Buku Baru'}
              </h2>
              <button type="button" onClick={() => setBookModalOpen(false)}>
                <X className="h-5 w-5 text-[#57685F]" />
              </button>
            </div>

            <form onSubmit={handleSaveBook} className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Kode Buku</label>
                <input
                  type="text"
                  required
                  value={bookForm.book_code}
                  onChange={(e) => setBookForm({ ...bookForm, book_code: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">ISBN / ISSN</label>
                <input
                  type="text"
                  required
                  value={bookForm.isbn}
                  onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium">Judul Buku</label>
                <input
                  type="text"
                  required
                  value={bookForm.title}
                  onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Penulis</label>
                <input
                  type="text"
                  required
                  value={bookForm.author}
                  onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Penerbit</label>
                <input
                  type="text"
                  required
                  value={bookForm.publisher}
                  onChange={(e) => setBookForm({ ...bookForm, publisher: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Tahun Terbit</label>
                <input
                  type="number"
                  required
                  value={bookForm.publish_year}
                  onChange={(e) =>
                    setBookForm({ ...bookForm, publish_year: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Jumlah Stok</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={bookForm.total_stock}
                  onChange={(e) =>
                    setBookForm({ ...bookForm, total_stock: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Kategori Keilmuan</label>
                <select
                  value={bookForm.category_id}
                  onChange={(e) => {
                    const catId = Number(e.target.value);
                    const cat = categories.find((c) => c.id === catId);
                    setBookForm({
                      ...bookForm,
                      category_id: catId,
                      subfield: cat?.subfields[0] || '',
                    });
                  }}
                  className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-xs"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Sub-Bidang</label>
                <select
                  value={bookForm.subfield}
                  onChange={(e) => setBookForm({ ...bookForm, subfield: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-xs"
                >
                  {(selectedBookCategory?.subfields || []).map((sf) => (
                    <option key={sf} value={sf}>
                      {sf}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Program Studi Terkait</label>
                <select
                  value={bookForm.study_program}
                  onChange={(e) => setBookForm({ ...bookForm, study_program: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-xs"
                >
                  {studyPrograms.map((sp) => (
                    <option key={sp.id} value={sp.name}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Nomor Klasifikasi</label>
                <input
                  type="text"
                  required
                  value={bookForm.classification_no}
                  onChange={(e) => setBookForm({ ...bookForm, classification_no: e.target.value })}
                  placeholder="297.122 ABD m"
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Lokasi Rak</label>
                <input
                  type="text"
                  required
                  value={bookForm.shelf_location}
                  onChange={(e) => setBookForm({ ...bookForm, shelf_location: e.target.value })}
                  placeholder="Rak A-01"
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Sampul Buku</label>
                <select
                  value={bookForm.cover_image}
                  onChange={(e) => setBookForm({ ...bookForm, cover_image: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-xs"
                >
                  {COVER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium">Deskripsi Buku</label>
                <textarea
                  rows={3}
                  value={bookForm.description}
                  onChange={(e) => setBookForm({ ...bookForm, description: e.target.value })}
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookModalOpen(false)}
                  className="rounded-lg border border-[#D8D0C0] px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0D5C3B] px-5 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                >
                  {editingBook ? 'Simpan Perubahan' : 'Simpan Buku'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Reject Loan */}
      {rejectLoanTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082E1F]/60 p-4"
          onClick={() => setRejectLoanTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#DCE4DF] bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-lg font-semibold text-[#082E1F]">
              Tolak Pengajuan {rejectLoanTarget.loan_code}
            </h2>
            <p className="mt-1 text-xs text-[#57685F]">
              Berikan alasan penolakan untuk peminjam ({rejectLoanTarget.borrower_name}).
            </p>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Contoh: Buku sedang dalam perbaikan jilid."
              className="mt-3 w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectLoanTarget(null)}
                className="rounded-lg border border-[#D8D0C0] px-4 py-2 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleUpdateLoanStatus(rejectLoanTarget.id, 'Ditolak', rejectReason)}
                className="rounded-lg bg-[#B91C1C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#991B1B]"
              >
                Tolak Pengajuan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Change Borrower (Section I) */}
      {changeBorrowerLoan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082E1F]/60 p-4"
          onClick={() => setChangeBorrowerLoan(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[#DCE4DF] bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-lg font-semibold text-[#082E1F]">
              Ganti Peminjam ({changeBorrowerLoan.loan_code})
            </h2>
            <p className="mt-1 text-xs text-[#57685F]">
              Peminjam saat ini: {changeBorrowerLoan.borrower_name}. Pengguna pengganti wajib
              melakukan konfirmasi sebelum identitas peminjam diperbarui.
            </p>
            <form onSubmit={handleSubmitChangeBorrower} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium">Pilih Pengguna Pengganti</label>
                <select
                  required
                  value={replacementUserId}
                  onChange={(e) => setReplacementUserId(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-xs"
                >
                  <option value={0}>-- Pilih Mahasiswa / Dosen terdaftar --</option>
                  {members
                    .filter((m) => m.id !== changeBorrowerLoan.user_id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} ({m.role} · {m.identifier} · aktif {m.active_loans_count ?? 0}/3)
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Alasan Pengalihan</label>
                <textarea
                  rows={2}
                  required
                  value={replacementReason}
                  onChange={(e) => setReplacementReason(e.target.value)}
                  placeholder="Contoh: Dialihkan ke rekan tim riset karena pemohon berhalangan."
                  className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setChangeBorrowerLoan(null)}
                  className="rounded-lg border border-[#D8D0C0] px-4 py-2 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!replacementUserId}
                  className="rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F] disabled:opacity-50"
                >
                  Kirim Permintaan Konfirmasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
