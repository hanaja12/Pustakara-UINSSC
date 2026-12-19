import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  History,
  Home,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { formatDateId, formatDateTimeWib, formatRupiah } from '../lib/api.ts';
import {
  cancelLoan,
  createLoan,
  getMyBorrowerChanges,
  getMyLoans,
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  respondBorrowerChange,
  updateProfile,
} from '../lib/localStore.ts';
import { calendarDaysUntilDue, getJakartaParts } from '../lib/timeUtils.ts';
import type {
  BookItem,
  CategoryItem,
  LibrarySettings,
  LoanRecord,
  NotificationItem,
  OperationalStatus,
  StudyProgramItem,
  UserProfile,
} from '../types.ts';
import { BookCover } from './BookCover.tsx';
import { FineStatusIndicator, LoanStatusIndicator } from './StatusBadge.tsx';
import { UniversityLogo } from './UniversityLogo.tsx';

type MemberMenu =
  | 'beranda'
  | 'katalog'
  | 'peminjaman'
  | 'pengembalian'
  | 'notifikasi'
  | 'riwayat'
  | 'profil';

interface PendingChangeItem {
  id: number;
  loan_id: number;
  loan_code: string;
  loan_status: string;
  from_user_name: string;
  from_user_identifier: string;
  book_titles: string;
  reason: string;
  status: string;
  created_at: string;
}

interface MemberDashboardProps {
  user: UserProfile;
  books: BookItem[];
  categories: CategoryItem[];
  studyPrograms: StudyProgramItem[];
  settings: LibrarySettings;
  operationalStatus: OperationalStatus;
  onRefreshGlobal: () => Promise<void>;
  onSelectBook: (book: BookItem) => void;
  onGoPublicCatalog: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => Promise<void>;
  basket: BookItem[];
  onAddToBasket: (book: BookItem) => void;
  onRemoveFromBasket: (bookId: number) => void;
  onClearBasket: () => void;
  requestedMenu?: { menu: MemberMenu; nonce: number } | null;
}

export const MemberDashboard: React.FC<MemberDashboardProps> = ({
  user,
  books,
  categories,
  studyPrograms,
  settings,
  operationalStatus,
  onRefreshGlobal,
  onSelectBook,
  onGoPublicCatalog,
  onUserUpdated,
  onLogout,
  basket,
  onAddToBasket,
  onRemoveFromBasket,
  onClearBasket,
  requestedMenu,
}) => {
  const [activeMenu, setActiveMenu] = useState<MemberMenu>('beranda');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);

  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [changeRequests, setChangeRequests] = useState<PendingChangeItem[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Catalog filters
  const [searchQ, setSearchQ] = useState('');
  const [catFilter, setCatFilter] = useState<number | 'all'>('all');
  const [prodiFilter, setProdiFilter] = useState<string>('all');
  const [loanNotes, setLoanNotes] = useState('');
  const [submittingLoan, setSubmittingLoan] = useState(false);

  // Profile edit state
  const [profileName, setProfileName] = useState(user.full_name);
  const [profileFaculty, setProfileFaculty] = useState(user.faculty);
  const [profileProdi, setProfileProdi] = useState(user.study_program);
  const [savingProfile, setSavingProfile] = useState(false);

  const loadMemberData = useCallback(async () => {
    try {
      const [loansData, notifsData, changesData] = await Promise.all([
        getMyLoans(),
        getMyNotifications(),
        getMyBorrowerChanges(),
      ]);
      setLoans(loansData);
      setNotifications(notifsData);
      setChangeRequests(changesData);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    loadMemberData();
  }, [loadMemberData]);

  useEffect(() => {
    setProfileName(user.full_name);
    setProfileFaculty(user.faculty);
    setProfileProdi(user.study_program);
  }, [user]);

  useEffect(() => {
    if (requestedMenu) {
      setActiveMenu(requestedMenu.menu);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [requestedMenu]);

  const activeStatuses = useMemo(
    () => new Set(['Menunggu', 'Disetujui', 'Siap Diambil', 'Sedang Dipinjam', 'Terlambat']),
    []
  );

  const activeLoans = useMemo(
    () => loans.filter((l) => activeStatuses.has(l.status)),
    [loans, activeStatuses]
  );

  const activeBookCount = useMemo(
    () => activeLoans.reduce((acc, l) => acc + l.items.length, 0),
    [activeLoans]
  );

  const remainingQuota = Math.max(0, settings.max_books_per_user - activeBookCount);

  const borrowedOrOverdueLoans = useMemo(
    () => loans.filter((l) => l.status === 'Sedang Dipinjam' || l.status === 'Terlambat'),
    [loans]
  );

  const pendingApprovals = useMemo(
    () => loans.filter((l) => ['Menunggu', 'Disetujui', 'Siap Diambil'].includes(l.status)),
    [loans]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => n.is_read === 0).length,
    [notifications]
  );

  const pendingBorrowerChanges = useMemo(
    () => changeRequests.filter((c) => c.status === 'Menunggu Konfirmasi'),
    [changeRequests]
  );

  const totalUnpaidFine = useMemo(
    () =>
      loans
        .filter((l) => l.fine_status === 'Belum dibayar')
        .reduce((sum, l) => sum + l.fine_amount, 0),
    [loans]
  );

  const deadlineWarnings = useMemo(() => {
    const todayIso = getJakartaParts(new Date()).isoDate;
    const nowMs = Date.now();
    const overdue: Array<{ loan: LoanRecord; daysLateEstimate: number }> = [];
    const approaching: Array<{ loan: LoanRecord; daysLeft: number }> = [];

    for (const loan of loans) {
      if (loan.status !== 'Sedang Dipinjam' && loan.status !== 'Terlambat') continue;
      if (!loan.due_at) continue;
      const dueMs = Date.parse(loan.due_at);
      if (loan.status === 'Terlambat' || (!Number.isNaN(dueMs) && nowMs > dueMs)) {
        const daysLateEstimate = !Number.isNaN(dueMs)
          ? Math.max(1, Math.ceil((nowMs - dueMs) / (24 * 60 * 60 * 1000)))
          : 1;
        overdue.push({ loan, daysLateEstimate });
      } else {
        const daysLeft = calendarDaysUntilDue(todayIso, loan.due_at);
        if (daysLeft >= 0 && daysLeft <= 2) {
          approaching.push({ loan, daysLeft });
        }
      }
    }

    return { overdue, approaching };
  }, [loans]);

  const hasUrgentAlerts =
    deadlineWarnings.overdue.length > 0 ||
    deadlineWarnings.approaching.length > 0 ||
    activeBookCount >= settings.max_books_per_user;

  const filteredBooks = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return books.filter((b) => {
      if (catFilter !== 'all' && b.category_id !== catFilter) return false;
      if (prodiFilter !== 'all' && b.study_program !== prodiFilter) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.isbn.toLowerCase().includes(q) ||
        (b.category_name || '').toLowerCase().includes(q) ||
        b.subfield.toLowerCase().includes(q) ||
        b.study_program.toLowerCase().includes(q)
      );
    });
  }, [books, searchQ, catFilter, prodiFilter]);

  const faculties = useMemo(
    () => Array.from(new Set(studyPrograms.map((s) => s.faculty))),
    [studyPrograms]
  );

  async function handleSubmitLoan() {
    if (basket.length === 0) return;
    setFeedback(null);
    setSubmittingLoan(true);
    try {
      await createLoan({
        bookIds: basket.map((b) => b.id),
        notes: loanNotes || undefined,
      });
      onClearBasket();
      setLoanNotes('');
      await Promise.all([loadMemberData(), onRefreshGlobal()]);
      setFeedback({
        type: 'ok',
        text: 'Pengajuan peminjaman berhasil dikirim dan menunggu persetujuan pustakawan.',
      });
      setActiveMenu('peminjaman');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengajuan peminjaman.',
      });
    } finally {
      setSubmittingLoan(false);
    }
  }

  async function handleCancelLoan(loanId: number) {
    setFeedback(null);
    try {
      await cancelLoan(loanId);
      await Promise.all([loadMemberData(), onRefreshGlobal()]);
      setFeedback({ type: 'ok', text: 'Pengajuan peminjaman berhasil dibatalkan.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membatalkan pengajuan.',
      });
    }
  }

  async function handleRespondChangeRequest(reqId: number, accept: boolean) {
    setFeedback(null);
    try {
      await respondBorrowerChange(reqId, accept);
      await Promise.all([loadMemberData(), onRefreshGlobal()]);
      setFeedback({
        type: 'ok',
        text: accept
          ? 'Pengalihan peminjam dikonfirmasi. Transaksi kini tercatat atas nama Anda.'
          : 'Permintaan pengalihan peminjam ditolak.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses pengalihan peminjam.',
      });
    }
  }

  async function handleMarkRead(id: number) {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
    await markNotificationRead(id);
  }

  async function handleMarkAllRead() {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    await markAllNotificationsRead();
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setFeedback(null);
    try {
      const updatedUser = await updateProfile({
        full_name: profileName,
        faculty: profileFaculty,
        study_program: profileProdi,
      });
      onUserUpdated(updatedUser);
      setFeedback({ type: 'ok', text: 'Profil akun Anda berhasil diperbarui.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui profil.',
      });
    } finally {
      setSavingProfile(false);
    }
  }

  const menuItems: Array<{ key: MemberMenu; label: string; Icon: React.FC<{ className?: string }>; count?: number }> = [
    { key: 'beranda', label: 'Beranda', Icon: Home },
    { key: 'katalog', label: 'Katalog Buku', Icon: BookOpen },
    { key: 'peminjaman', label: 'Peminjaman Saya', Icon: BookMarked, count: activeLoans.length },
    { key: 'pengembalian', label: 'Pengembalian', Icon: RotateCcw, count: borrowedOrOverdueLoans.length },
    { key: 'notifikasi', label: 'Notifikasi', Icon: Bell, count: unreadCount },
    { key: 'riwayat', label: 'Riwayat', Icon: History },
    { key: 'profil', label: 'Profil', Icon: User },
  ];

  const roleLabel = user.role === 'dosen' ? 'Dosen' : 'Mahasiswa';

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#082E1F]">
      {/* Top Scholar Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E2DCCE] bg-[#FFFFFF]">
        <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2DCCE] text-[#082E1F] lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" />
            </button>
            <UniversityLogo logoUrl={settings.official_logo_data_url} size="sm" />
            <div className="min-w-0">
              <p className="font-display text-base font-semibold leading-tight text-[#082E1F] truncate">
                PUSTAKARA UINSSC
              </p>
              <p className="text-xs text-[#57685F] truncate">
                Ruang Pustaka {roleLabel} · {user.identifier}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onGoPublicCatalog}
              className="hidden rounded-lg border border-[#D8D0C0] px-3 py-1.5 text-xs font-medium text-[#082E1F] hover:bg-[#FAF8F3] sm:inline-flex"
            >
              Halaman Utama
            </button>

            {/* Notification Bell Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setBellOpen((v) => !v)}
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                  deadlineWarnings.overdue.length > 0
                    ? 'border-[#B91C1C]/40 bg-[#FEF2F2] text-[#B91C1C] hover:border-[#B91C1C]'
                    : deadlineWarnings.approaching.length > 0 || unreadCount > 0
                    ? 'border-[#C59B27] bg-[#F9F3E1] text-[#082E1F] hover:border-[#0D5C3B]'
                    : 'border-[#E2DCCE] bg-[#FAF8F3] text-[#082E1F] hover:border-[#0D5C3B]'
                }`}
                aria-label="Notifikasi pengingat"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B91C1C] px-1 text-[10px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] shadow-xl z-50">
                  <div className="flex items-center justify-between gap-2 border-b border-[#EDE8DC] px-4 py-3">
                    <span className="text-xs font-semibold text-[#082E1F]">
                      Notifikasi ({unreadCount} belum dibaca)
                    </span>
                    <div className="flex items-center gap-3">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-xs font-medium text-[#57685F] hover:text-[#082E1F]"
                        >
                          Tandai Dibaca
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setBellOpen(false);
                          setActiveMenu('notifikasi');
                        }}
                        className="text-xs font-semibold text-[#0D5C3B] hover:underline"
                      >
                        Lihat Semua
                      </button>
                    </div>
                  </div>
                  {hasUrgentAlerts && (
                    <div className="border-b border-[#EDE8DC] bg-[#F9F3E1]/70 px-4 py-2.5 text-[11px] text-[#082E1F]">
                      {deadlineWarnings.overdue.length > 0 && (
                        <p className="font-semibold text-[#B91C1C]">
                          {deadlineWarnings.overdue.length} peminjaman melewati batas pengembalian.
                        </p>
                      )}
                      {deadlineWarnings.approaching.length > 0 && (
                        <p className="font-semibold text-[#6B500B]">
                          {deadlineWarnings.approaching.length} peminjaman mendekati jatuh tempo.
                        </p>
                      )}
                      {activeBookCount >= settings.max_books_per_user && (
                        <p className="text-[#4A5D53]">
                          Kuota aktif: {activeBookCount}/{settings.max_books_per_user} buku.
                        </p>
                      )}
                    </div>
                  )}
                  <div className="max-h-80 divide-y divide-[#EDE8DC] overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-center text-xs text-[#57685F]">
                        Belum ada notifikasi.
                      </p>
                    ) : (
                      notifications.slice(0, 6).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            handleMarkRead(n.id);
                            setBellOpen(false);
                            setActiveMenu('notifikasi');
                          }}
                          className={`block w-full px-4 py-3 text-left hover:bg-[#FAF8F3] ${
                            n.is_read === 0 ? 'bg-[#F9F3E1]/40' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-semibold">
                            <span
                              className={
                                n.type === 'Terlambat'
                                  ? 'text-[#B91C1C]'
                                  : n.type === 'Hari H' || n.type === 'H-1'
                                  ? 'text-[#9B7716]'
                                  : 'text-[#0D5C3B]'
                              }
                            >
                              {n.type}
                            </span>
                            <span className="text-[#57685F]">{formatDateTimeWib(n.created_at)}</span>
                          </div>
                          <p className="mt-1 text-xs font-semibold text-[#082E1F]">{n.title}</p>
                          <p className="mt-0.5 line-clamp-2 text-xs text-[#4A5D53]">
                            {n.book_title} · {n.remaining_info}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col lg:flex-row">
        {/* Sidebar Navigation */}
        <aside
          className={`${
            mobileNavOpen ? 'block' : 'hidden'
          } w-full shrink-0 border-b border-[#E2DCCE] bg-[#FFFFFF] p-4 lg:block lg:min-h-[calc(100vh-61px)] lg:w-64 lg:border-b-0 lg:border-r`}
        >
          <div className="mb-4 rounded-xl border border-[#EDE8DC] bg-[#FAF8F3] p-3.5">
            <p className="text-xs font-medium text-[#57685F]">
              {roleLabel} · {user.study_program}
            </p>
            <p className="mt-0.5 truncate text-sm font-semibold text-[#082E1F]">
              {user.full_name}
            </p>
            <div className="mt-2.5 flex items-center justify-between border-t border-[#E2DCCE] pt-2 text-xs">
              <span className="text-[#4A5D53]">Kuota Pinjam</span>
              <span className="font-mono font-semibold text-[#0D5C3B] tabular-nums">
                {activeBookCount}/{settings.max_books_per_user} buku
              </span>
            </div>
          </div>

          <nav className="space-y-1">
            {menuItems.map(({ key, label, Icon, count }) => {
              const active = activeMenu === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setActiveMenu(key);
                    setMobileNavOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#0D5C3B] text-white'
                      : 'text-[#2D4438] hover:bg-[#FAF8F3] hover:text-[#082E1F]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </span>
                  {typeof count === 'number' && count > 0 && (
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        active ? 'text-[#F9F3E1]' : 'text-[#57685F]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={onLogout}
              className="mt-4 flex w-full items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-sm font-medium text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Logout</span>
            </button>
          </nav>
        </aside>

        {/* Main Content Viewport */}
        <main className="min-w-0 flex-1 p-5 sm:p-8">
          {feedback && (
            <div
              className={`mb-5 flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
                feedback.type === 'ok'
                  ? 'border-[#0D5C3B]/30 bg-[#EBF4EF] text-[#082E1F]'
                  : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="ml-4 text-current opacity-70 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Pending Borrower Change Request Alert Banner */}
          {pendingBorrowerChanges.length > 0 && (
            <div className="mb-6 rounded-xl border border-[#C59B27] bg-[#F9F3E1] p-5">
              <div className="flex items-start gap-3">
                <UserCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7716]" />
                <div className="flex-1">
                  <h3 className="text-sm font-semibold text-[#082E1F]">
                    Konfirmasi Pengalihan Peminjam ({pendingBorrowerChanges.length})
                  </h3>
                  <div className="mt-3 space-y-3">
                    {pendingBorrowerChanges.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-lg border border-[#E2DCCE] bg-[#FFFFFF] p-4"
                      >
                        <p className="text-xs font-semibold text-[#082E1F]">
                          Transaksi {req.loan_code} · Buku: {req.book_titles}
                        </p>
                        <p className="mt-1 text-xs text-[#4A5D53]">
                          Peminjam awal: {req.from_user_name} ({req.from_user_identifier}). Alasan:{' '}
                          {req.reason}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleRespondChangeRequest(req.id, true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D5C3B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F]"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Konfirmasi Pengalihan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRespondChangeRequest(req.id, false)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D0C0] px-3.5 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Tolak Pengalihan</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 1. BERANDA */}
          {activeMenu === 'beranda' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-6">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-xs font-semibold text-[#9B7716]">
                      Assalamu&apos;alaikum, Selamat Datang di PUSTAKARA
                    </p>
                    <h1 className="mt-1 font-display text-2xl font-semibold text-[#082E1F] sm:text-3xl">
                      {user.full_name}
                    </h1>
                    <p className="mt-1 text-xs text-[#4A5D53]">
                      {roleLabel} · {user.identifier} · {user.faculty} · {user.study_program}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveMenu('katalog')}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0D5C3B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#082E1F] whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>Telusuri & Ajukan Buku</span>
                  </button>
                </div>
              </div>

              {/* Automatic In-App Warning Banners (Overdue / Approaching Deadline / Quota Limit) */}
              {deadlineWarnings.overdue.length > 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] p-5 text-xs text-[#7F1D1D]"
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" />
                      <div className="space-y-1.5">
                        <h2 className="text-sm font-semibold text-[#991B1B]">
                          Peringatan: {deadlineWarnings.overdue.length} Peminjaman Melewati Batas
                          Pengembalian
                        </h2>
                        <ul className="space-y-1 text-[#7F1D1D]">
                          {deadlineWarnings.overdue.map(({ loan, daysLateEstimate }) => (
                            <li key={loan.id} className="tabular-nums">
                              <span className="font-mono font-semibold">{loan.loan_code}</span> ·{' '}
                              {loan.items.map((i) => i.title).join('; ')} — Batas:{' '}
                              {formatDateTimeWib(loan.due_at)} (Terlambat {daysLateEstimate} hari ·
                              Denda: {formatRupiah(loan.fine_amount)})
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveMenu('pengembalian')}
                        className="rounded-lg bg-[#B91C1C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#991B1B] whitespace-nowrap"
                      >
                        Lihat Pengembalian & Denda
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMenu('notifikasi')}
                        className="rounded-lg border border-[#B91C1C]/40 bg-white px-3.5 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEF2F2] whitespace-nowrap"
                      >
                        Detail Notifikasi
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {deadlineWarnings.approaching.length > 0 && (
                <div
                  role="status"
                  className="rounded-xl border border-[#C59B27] bg-[#F9F3E1] p-5 text-xs text-[#6B500B]"
                >
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="flex items-start gap-3">
                      <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#9B7716]" />
                      <div className="space-y-1.5">
                        <h2 className="text-sm font-semibold text-[#082E1F]">
                          Pengingat Batas Waktu: {deadlineWarnings.approaching.length} Peminjaman
                          Mendekati Jatuh Tempo
                        </h2>
                        <ul className="space-y-1 text-[#4A5D53]">
                          {deadlineWarnings.approaching.map(({ loan, daysLeft }) => {
                            const remText =
                              daysLeft === 0
                                ? `Hari ini (Hari H) paling lambat ${settings.return_cutoff_time.replace(':', '.')} WIB`
                                : daysLeft === 1
                                ? 'Besok (H-1)'
                                : '2 hari lagi (H-2)';
                            return (
                              <li key={loan.id} className="tabular-nums">
                                <span className="font-mono font-semibold text-[#082E1F]">
                                  {loan.loan_code}
                                </span>{' '}
                                · {loan.items.map((i) => i.title).join('; ')} —{' '}
                                <span className="font-semibold text-[#9B7716]">{remText}</span> (
                                {formatDateTimeWib(loan.due_at)})
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveMenu('pengembalian')}
                        className="rounded-lg bg-[#0D5C3B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#082E1F] whitespace-nowrap"
                      >
                        Cek Jadwal Kembali
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveMenu('notifikasi')}
                        className="rounded-lg border border-[#C59B27] bg-white px-3.5 py-2 text-xs font-semibold text-[#082E1F] hover:bg-[#FAF8F3] whitespace-nowrap"
                      >
                        Buka Notifikasi
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {activeBookCount >= settings.max_books_per_user && (
                <div
                  role="status"
                  className={`rounded-xl border px-5 py-3.5 text-xs ${
                    activeBookCount > settings.max_books_per_user
                      ? 'border-[#B91C1C]/40 bg-[#FEF2F2] text-[#991B1B]'
                      : 'border-[#C59B27]/60 bg-[#F9F3E1] text-[#6B500B]'
                  }`}
                >
                  <span className="font-semibold text-[#082E1F]">
                    {activeBookCount > settings.max_books_per_user
                      ? `Melebihi Batas Peminjaman (${activeBookCount}/${settings.max_books_per_user} buku): `
                      : `Batas Kuota Peminjaman Tercapai (${activeBookCount}/${settings.max_books_per_user} buku): `}
                  </span>
                  Anda belum dapat mengajukan buku tambahan sebelum mengembalikan buku yang sedang
                  dipinjam atau membatalkan pengajuan yang masih berstatus Menunggu.
                </div>
              )}

              {/* Operational Status Alert */}
              {!operationalStatus.isOpenNow && (
                <div className="rounded-xl border border-[#C59B27]/50 bg-[#F9F3E1] px-5 py-3.5 text-xs text-[#6B500B]">
                  <span className="font-semibold text-[#082E1F]">
                    Di Luar Jam Operasional ({operationalStatus.jakartaTimeStr}):{' '}
                  </span>
                  {operationalStatus.reason}
                </div>
              )}

              {/* Summary Strip */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5">
                  <p className="text-xs font-medium text-[#57685F]">Sedang Dipinjam / Terlambat</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-[#082E1F] tabular-nums">
                    {borrowedOrOverdueLoans.reduce((s, l) => s + l.items.length, 0)} Buku
                  </p>
                  <p className="mt-1 text-xs text-[#4A5D53]">
                    Dalam {borrowedOrOverdueLoans.length} transaksi aktif
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5">
                  <p className="text-xs font-medium text-[#57685F]">Sisa Kuota Peminjaman</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-[#0D5C3B] tabular-nums">
                    {remainingQuota} Buku
                  </p>
                  <p className="mt-1 text-xs text-[#4A5D53] tabular-nums">
                    Dari batas maksimal {settings.max_books_per_user} buku
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5">
                  <p className="text-xs font-medium text-[#57685F]">Pengajuan Berjalan</p>
                  <p className="mt-1.5 font-display text-2xl font-semibold text-[#9B7716] tabular-nums">
                    {pendingApprovals.length} Ajuan
                  </p>
                  <p className="mt-1 text-xs text-[#4A5D53]">Menunggu / Disetujui / Siap Diambil</p>
                </div>
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5">
                  <p className="text-xs font-medium text-[#57685F]">Tagihan Denda Aktif</p>
                  <p
                    className={`mt-1.5 font-display text-2xl font-semibold tabular-nums ${
                      totalUnpaidFine > 0 ? 'text-[#B91C1C]' : 'text-[#0D5C3B]'
                    }`}
                  >
                    {formatRupiah(totalUnpaidFine)}
                  </p>
                  <p className="mt-1 text-xs text-[#4A5D53]">Rp1.000/buku/hari keterlambatan</p>
                </div>
              </div>

              {/* Active Loans & Latest Notifications */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5">
                  <div className="flex items-center justify-between border-b border-[#EDE8DC] pb-3">
                    <h2 className="font-display text-lg font-semibold text-[#082E1F]">
                      Peminjaman & Pengajuan Aktif
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveMenu('peminjaman')}
                      className="text-xs font-semibold text-[#0D5C3B] hover:underline"
                    >
                      Kelola Semua
                    </button>
                  </div>
                  {loadingData ? (
                    <p className="py-8 text-center text-xs text-[#57685F]">Memuat data...</p>
                  ) : activeLoans.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#57685F]">
                      Anda belum memiliki peminjaman atau pengajuan aktif.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-[#EDE8DC]">
                      {activeLoans.slice(0, 4).map((loan) => (
                        <div key={loan.id} className="py-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-[#082E1F]">
                              {loan.loan_code}
                            </span>
                            <LoanStatusIndicator status={loan.status} />
                          </div>
                          <p className="mt-1 text-xs font-medium text-[#2D4438]">
                            {loan.items.map((i) => i.title).join('; ')}
                          </p>
                          <p className="mt-1 text-xs text-[#57685F] tabular-nums">
                            {loan.due_at
                              ? `Jatuh tempo: ${formatDateTimeWib(loan.due_at)}`
                              : `Diajukan: ${formatDateTimeWib(loan.requested_at)}`}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5">
                  <div className="flex items-center justify-between border-b border-[#EDE8DC] pb-3">
                    <h2 className="font-display text-lg font-semibold text-[#082E1F]">
                      Notifikasi Pengingat
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveMenu('notifikasi')}
                      className="text-xs font-semibold text-[#0D5C3B] hover:underline"
                    >
                      Buka Semua
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[#57685F]">
                      Belum ada notifikasi pengingat.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-[#EDE8DC]">
                      {notifications.slice(0, 4).map((n) => (
                        <div key={n.id} className="py-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#0D5C3B]">{n.type}</span>
                            <span className="text-[#57685F]">{n.remaining_info}</span>
                          </div>
                          <p className="mt-1 text-xs font-semibold text-[#082E1F]">{n.book_title}</p>
                          <p className="mt-0.5 text-xs text-[#4A5D53]">
                            Batas: {n.due_date_str} ({n.due_time_str}) · {n.fine_info}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. KATALOG BUKU & PENGAJUAN */}
          {activeMenu === 'katalog' && (
            <div className="space-y-6">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Katalog & Pengajuan Peminjaman
                  </h1>
                  <p className="mt-1 text-xs text-[#4A5D53]">
                    Sisa kuota peminjaman Anda: {remainingQuota} dari {settings.max_books_per_user}{' '}
                    buku.
                  </p>
                </div>
              </div>

              {operationalStatus.isSimulationOpen ? (
                <div className="rounded-xl border border-[#0D5C3B]/30 bg-[#EBF4EF] px-4 py-3 text-xs font-medium text-[#082E1F]">
                  Mode Simulasi Jam Buka aktif — layanan pengajuan peminjaman dibuka untuk keperluan uji
                  coba/demo.
                </div>
              ) : !operationalStatus.isOpenNow ? (
                <div className="rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
                  {operationalStatus.reason}
                </div>
              ) : null}

              {/* Basket Pengajuan */}
              {basket.length > 0 && (
                <div className="rounded-xl border border-[#0D5C3B]/30 bg-[#FFFFFF] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE8DC] pb-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[#082E1F]">
                        Daftar Buku yang Akan Diajukan ({basket.length}/{remainingQuota} tersedia di
                        kuota)
                      </h2>
                      <p className="text-xs text-[#57685F]">
                        Lama peminjaman {settings.loan_duration_days} hari kalender · batas pukul{' '}
                        {settings.return_cutoff_time.replace(':', '.')} WIB
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onClearBasket}
                      className="text-xs font-medium text-[#B91C1C] hover:underline"
                    >
                      Kosongkan Pilihan
                    </button>
                  </div>

                  <div className="mt-3 divide-y divide-[#EDE8DC]">
                    {basket.map((item) => (
                      <div key={item.id} className="flex items-center justify-between py-2.5 text-xs">
                        <div>
                          <p className="font-semibold text-[#082E1F]">{item.title}</p>
                          <p className="text-[#57685F]">
                            {item.book_code} · {item.author} · {item.shelf_location}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveFromBasket(item.id)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[#B91C1C] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={loanNotes}
                      onChange={(e) => setLoanNotes(e.target.value)}
                      placeholder="Catatan pengajuan (opsional, mis. untuk tugas mata kuliah)"
                      className="flex-1 rounded-lg border border-[#D8D0C0] px-3 py-2 text-xs text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={
                        submittingLoan || !operationalStatus.isOpenNow || basket.length > remainingQuota
                      }
                      onClick={handleSubmitLoan}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0D5C3B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#082E1F] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                    >
                      <PackageCheck className="h-4 w-4" />
                      <span>
                        {!operationalStatus.isOpenNow
                          ? 'Tutup (Di Luar Jam Operasional)'
                          : basket.length > remainingQuota
                          ? 'Melebihi Sisa Kuota'
                          : submittingLoan
                          ? 'Mengirim...'
                          : 'Ajukan Peminjaman'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Search & Filter Controls */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57685F]" />
                  <input
                    type="search"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Cari judul, penulis, ISBN..."
                    className="w-full rounded-lg border border-[#D8D0C0] bg-white py-2.5 pl-9 pr-3 text-xs text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                </div>
                <select
                  value={catFilter}
                  onChange={(e) =>
                    setCatFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                  className="rounded-lg border border-[#D8D0C0] bg-white px-3 py-2.5 text-xs text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                >
                  <option value="all">Semua Kategori Keilmuan</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={prodiFilter}
                  onChange={(e) => setProdiFilter(e.target.value)}
                  className="rounded-lg border border-[#D8D0C0] bg-white px-3 py-2.5 text-xs text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                >
                  <option value="all">Semua Program Studi</option>
                  {studyPrograms.map((sp) => (
                    <option key={sp.id} value={sp.name}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredBooks.map((book) => {
                  const inBasket = basket.some((b) => b.id === book.id);
                  return (
                    <div
                      key={book.id}
                      className="flex flex-col justify-between rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-4"
                    >
                      <div>
                        <div className="flex gap-3.5">
                          <button
                            type="button"
                            onClick={() => onSelectBook(book)}
                            className="shrink-0 text-left"
                            aria-label={`Lihat detail ${book.title}`}
                          >
                            <BookCover
                              book={book}
                              size="sm"
                              className="h-24 w-[70px] shrink-0"
                            />
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] text-[#57685F] truncate">
                              {book.category_name} · {book.publish_year}
                            </p>
                            <button
                              type="button"
                              onClick={() => onSelectBook(book)}
                              className="mt-1 line-clamp-2 text-left text-sm font-semibold text-[#082E1F] hover:text-[#0D5C3B]"
                            >
                              {book.title}
                            </button>
                            <p className="mt-0.5 truncate text-xs text-[#4A5D53]">{book.author}</p>
                            <p className="mt-1.5 text-xs font-medium tabular-nums text-[#0D5C3B]">
                              Stok tersedia: {book.available_stock}/{book.total_stock} ·{' '}
                              {book.shelf_location}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#EDE8DC] pt-3">
                        <button
                          type="button"
                          onClick={() => onSelectBook(book)}
                          className="text-xs font-semibold text-[#4A5D53] hover:text-[#082E1F]"
                        >
                          Detail Buku
                        </button>
                        <button
                          type="button"
                          disabled={
                            book.available_stock <= 0 ||
                            inBasket ||
                            !operationalStatus.isOpenNow ||
                            remainingQuota === 0
                          }
                          onClick={() => onAddToBasket(book)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D5C3B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#082E1F] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>
                            {book.available_stock <= 0
                              ? 'Habis'
                              : inBasket
                              ? 'Dipilih'
                              : remainingQuota === 0
                              ? 'Kuota Penuh'
                              : !operationalStatus.isOpenNow
                              ? 'Tutup'
                              : 'Ajukan'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. PEMINJAMAN SAYA */}
          {activeMenu === 'peminjaman' && (
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                  Peminjaman & Pengajuan Saya
                </h1>
                <p className="mt-1 text-xs text-[#4A5D53]">
                  Pantau status pemeriksaan pustakawan, batas pengembalian, atau batalkan pengajuan
                  yang masih berstatus Menunggu.
                </p>
              </div>

              {activeLoans.length === 0 ? (
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-10 text-center">
                  <BookMarked className="mx-auto h-8 w-8 text-[#57685F]" />
                  <p className="mt-3 text-sm font-semibold text-[#082E1F]">
                    Tidak ada peminjaman atau pengajuan aktif.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveMenu('katalog')}
                    className="mt-4 rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F]"
                  >
                    Cari Buku di Katalog
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {activeLoans.map((loan) => (
                    <div
                      key={loan.id}
                      className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE8DC] pb-3">
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-sm font-semibold text-[#082E1F]">
                            {loan.loan_code}
                          </span>
                          <LoanStatusIndicator status={loan.status} />
                        </div>
                        <span className="text-xs text-[#57685F] tabular-nums">
                          Diajukan: {formatDateTimeWib(loan.requested_at)}
                        </span>
                      </div>

                      <div className="mt-3 divide-y divide-[#EDE8DC]">
                        {loan.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-4 py-2.5 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-[#082E1F]">{item.title}</p>
                              <p className="text-[#57685F]">
                                {item.book_code} · {item.author} · {item.shelf_location}
                              </p>
                            </div>
                            <LoanStatusIndicator status={item.status} />
                          </div>
                        ))}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EDE8DC] pt-3 text-xs">
                        <div className="space-y-1 text-[#4A5D53] tabular-nums">
                          {loan.borrowed_at && (
                            <p>
                              Tanggal Pinjam:{' '}
                              <span className="font-medium text-[#082E1F]">
                                {formatDateTimeWib(loan.borrowed_at)}
                              </span>
                            </p>
                          )}
                          {loan.due_at && (
                            <p>
                              Batas Pengembalian:{' '}
                              <span className="font-semibold text-[#0D5C3B]">
                                {formatDateTimeWib(loan.due_at)}
                              </span>
                            </p>
                          )}
                          {loan.fine_amount > 0 && (
                            <p className="text-[#B91C1C] font-semibold">
                              Denda berjalan: {formatRupiah(loan.fine_amount)} ({loan.fine_status})
                            </p>
                          )}
                        </div>

                        {loan.status === 'Menunggu' && (
                          <button
                            type="button"
                            onClick={() => handleCancelLoan(loan.id)}
                            className="rounded-lg border border-[#B91C1C]/40 px-3.5 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            Batalkan Pengajuan
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 4. PENGEMBALIAN & DENDA */}
          {activeMenu === 'pengembalian' && (
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                  Daftar Pengembalian & Denda
                </h1>
                <p className="mt-1 text-xs text-[#4A5D53]">
                  Buku wajib dikembalikan paling lambat pukul {settings.return_cutoff_time.replace(':', '.')} WIB
                  pada tanggal jatuh tempo. Denda keterlambatan Rp{settings.fine_per_book_per_day.toLocaleString('id-ID')}/buku/hari.
                </p>
              </div>

              {borrowedOrOverdueLoans.length === 0 ? (
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-10 text-center">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-[#0D5C3B]" />
                  <p className="mt-3 text-sm font-semibold text-[#082E1F]">
                    Tidak ada buku yang sedang menunggu pengembalian.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#E2DCCE] bg-[#FFFFFF]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#EDE8DC] bg-[#FAF8F3] text-[#57685F]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Kode Transaksi</th>
                        <th className="px-4 py-3 font-semibold">Daftar Buku</th>
                        <th className="px-4 py-3 font-semibold">Tanggal Pinjam</th>
                        <th className="px-4 py-3 font-semibold">Batas Pengembalian</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold text-right">Denda</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDE8DC]">
                      {borrowedOrOverdueLoans.map((loan) => (
                        <tr key={loan.id} className="hover:bg-[#FAF8F3]">
                          <td className="px-4 py-3 font-mono font-semibold text-[#082E1F]">
                            {loan.loan_code}
                          </td>
                          <td className="px-4 py-3 text-[#082E1F]">
                            {loan.items.map((i) => i.title).join('; ')}
                          </td>
                          <td className="px-4 py-3 text-[#4A5D53] tabular-nums">
                            {formatDateTimeWib(loan.borrowed_at)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-[#0D5C3B] tabular-nums">
                            {formatDateTimeWib(loan.due_at)}
                          </td>
                          <td className="px-4 py-3">
                            <LoanStatusIndicator status={loan.status} />
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            <div className="font-semibold text-[#082E1F]">
                              {formatRupiah(loan.fine_amount)}
                            </div>
                            <FineStatusIndicator status={loan.fine_status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* 5. NOTIFIKASI */}
          {activeMenu === 'notifikasi' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                    Pusat Notifikasi Pengingat
                  </h1>
                  <p className="mt-1 text-xs text-[#4A5D53]">
                    Pengingat otomatis H-2, H-1, Hari H, status pengajuan, dan pemberitahuan
                    keterlambatan beserta denda.
                  </p>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="rounded-lg border border-[#0D5C3B] px-3.5 py-2 text-xs font-semibold text-[#0D5C3B] hover:bg-[#EBF4EF]"
                  >
                    Tandai Semua Dibaca
                  </button>
                )}
              </div>

              {notifications.length === 0 ? (
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-10 text-center">
                  <Bell className="mx-auto h-8 w-8 text-[#57685F]" />
                  <p className="mt-3 text-sm font-semibold text-[#082E1F]">
                    Belum ada notifikasi.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-xl border p-4 ${
                        n.is_read === 0
                          ? 'border-[#C59B27]/60 bg-[#FFFFFF]'
                          : 'border-[#E2DCCE] bg-[#FFFFFF]/80'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            n.type === 'Terlambat'
                              ? 'text-[#B91C1C]'
                              : n.type === 'Hari H' || n.type === 'H-1'
                              ? 'text-[#9B7716]'
                              : 'text-[#0D5C3B]'
                          }`}
                        >
                          {n.type === 'Terlambat' ? (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          ) : (
                            <Clock className="h-3.5 w-3.5" />
                          )}
                          <span>{n.type}</span>
                        </span>
                        <div className="flex items-center gap-3 text-xs text-[#57685F]">
                          <span className="tabular-nums">{formatDateTimeWib(n.created_at)}</span>
                          {n.is_read === 0 && (
                            <button
                              type="button"
                              onClick={() => handleMarkRead(n.id)}
                              className="font-semibold text-[#0D5C3B] hover:underline"
                            >
                              Tandai Dibaca
                            </button>
                          )}
                        </div>
                      </div>

                      <h3 className="mt-2 text-sm font-semibold text-[#082E1F]">{n.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#3D5247]">{n.message}</p>

                      <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-[#EDE8DC] pt-3 text-xs sm:grid-cols-3">
                        <div>
                          <dt className="text-[#57685F]">Nama Peminjam</dt>
                          <dd className="font-medium text-[#082E1F]">{n.borrower_name}</dd>
                        </div>
                        <div>
                          <dt className="text-[#57685F]">Judul Buku</dt>
                          <dd className="font-medium text-[#082E1F]">{n.book_title}</dd>
                        </div>
                        <div>
                          <dt className="text-[#57685F]">Batas Pengembalian</dt>
                          <dd className="font-medium text-[#082E1F] tabular-nums">
                            {n.due_date_str} ({n.due_time_str})
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#57685F]">Informasi Sisa Waktu</dt>
                          <dd className="font-medium text-[#0D5C3B]">{n.remaining_info}</dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="text-[#57685F]">Informasi Denda</dt>
                          <dd className="font-medium text-[#082E1F]">{n.fine_info}</dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 6. RIWAYAT */}
          {activeMenu === 'riwayat' && (
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                  Riwayat Peminjaman & Pengembalian
                </h1>
                <p className="mt-1 text-xs text-[#4A5D53]">
                  Seluruh catatan transaksi peminjaman Anda yang tersimpan secara permanen.
                </p>
              </div>

              {loans.length === 0 ? (
                <div className="rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-10 text-center">
                  <History className="mx-auto h-8 w-8 text-[#57685F]" />
                  <p className="mt-3 text-sm font-semibold text-[#082E1F]">
                    Belum ada riwayat transaksi.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#E2DCCE] bg-[#FFFFFF]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#EDE8DC] bg-[#FAF8F3] text-[#57685F]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Kode</th>
                        <th className="px-4 py-3 font-semibold">Buku</th>
                        <th className="px-4 py-3 font-semibold">Pengajuan</th>
                        <th className="px-4 py-3 font-semibold">Jatuh Tempo</th>
                        <th className="px-4 py-3 font-semibold">Dikembalikan</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold text-right">Denda</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDE8DC]">
                      {loans.map((loan) => (
                        <tr key={loan.id} className="hover:bg-[#FAF8F3]">
                          <td className="px-4 py-3 font-mono font-semibold text-[#082E1F]">
                            {loan.loan_code}
                          </td>
                          <td className="px-4 py-3 text-[#082E1F]">
                            {loan.items.map((i) => i.title).join('; ')}
                          </td>
                          <td className="px-4 py-3 text-[#4A5D53] tabular-nums">
                            {formatDateId(loan.requested_at)}
                          </td>
                          <td className="px-4 py-3 text-[#4A5D53] tabular-nums">
                            {formatDateId(loan.due_at)}
                          </td>
                          <td className="px-4 py-3 text-[#4A5D53] tabular-nums">
                            {formatDateId(loan.returned_at)}
                          </td>
                          <td className="px-4 py-3">
                            <LoanStatusIndicator status={loan.status} />
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            <div>{formatRupiah(loan.fine_amount)}</div>
                            <FineStatusIndicator status={loan.fine_status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* 7. PROFIL */}
          {activeMenu === 'profil' && (
            <div className="max-w-2xl space-y-5">
              <div>
                <h1 className="font-display text-2xl font-semibold text-[#082E1F]">
                  Profil Akun {roleLabel}
                </h1>
                <p className="mt-1 text-xs text-[#4A5D53]">
                  Anda hanya dapat melihat dan memperbarui data akun milik Anda sendiri.
                </p>
              </div>

              <form
                onSubmit={handleSaveProfile}
                className="space-y-4 rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-6"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#57685F]">
                      Peran Akun
                    </label>
                    <input
                      type="text"
                      disabled
                      value={roleLabel}
                      className="w-full rounded-lg border border-[#EDE8DC] bg-[#FAF8F3] px-3 py-2 text-sm text-[#57685F]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#57685F]">
                      {user.role === 'mahasiswa' ? 'NIM' : 'NIP / NIDN'}
                    </label>
                    <input
                      type="text"
                      disabled
                      value={user.identifier}
                      className="w-full rounded-lg border border-[#EDE8DC] bg-[#FAF8F3] px-3 py-2 font-mono text-sm text-[#57685F]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                      Nama Lengkap
                    </label>
                    <input
                      type="text"
                      required
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                      Fakultas
                    </label>
                    <select
                      value={profileFaculty}
                      onChange={(e) => setProfileFaculty(e.target.value)}
                      className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    >
                      {faculties.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                      Program Studi
                    </label>
                    <select
                      value={profileProdi}
                      onChange={(e) => setProfileProdi(e.target.value)}
                      className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    >
                      {studyPrograms.map((sp) => (
                        <option key={sp.id} value={sp.name}>
                          {sp.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="rounded-lg bg-[#0D5C3B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#082E1F] disabled:opacity-60"
                  >
                    {savingProfile ? 'Menyimpan...' : 'Simpan Perubahan Profil'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
