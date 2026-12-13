import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  CalendarClock,
  ChevronRight,
  Clock,
  GraduationCap,
  Layers,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  BookItem,
  CategoryItem,
  LibrarySettings,
  OperationalStatus,
  StudyProgramItem,
  UserProfile,
} from '../types.ts';
import type { AuthModalTab } from './AuthModal.tsx';
import { UniversityLogo } from './UniversityLogo.tsx';

interface PublicPortalProps {
  books: BookItem[];
  categories: CategoryItem[];
  studyPrograms: StudyProgramItem[];
  settings: LibrarySettings;
  operationalStatus: OperationalStatus;
  totals: { titles: number; copies: number; available: number };
  user: UserProfile | null;
  onOpenAuth: (tab: AuthModalTab) => void;
  onGoToDashboard: () => void;
  onSelectBook: (book: BookItem) => void;
}

export const PublicPortal: React.FC<PublicPortalProps> = ({
  books,
  categories,
  studyPrograms,
  settings,
  operationalStatus,
  totals,
  user,
  onOpenAuth,
  onGoToDashboard,
  onSelectBook,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all'>('all');
  const [selectedSubfield, setSelectedSubfield] = useState<string>('all');
  const [selectedStudyProgram, setSelectedStudyProgram] = useState<string>('all');
  const [catalogTab, setCatalogTab] = useState<'available' | 'newest' | 'popular'>('available');

  const activeCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId]
  );

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = books.filter((b) => {
      if (selectedCategoryId !== 'all' && b.category_id !== selectedCategoryId) return false;
      if (selectedSubfield !== 'all' && b.subfield !== selectedSubfield) return false;
      if (selectedStudyProgram !== 'all' && b.study_program !== selectedStudyProgram) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.isbn.toLowerCase().includes(q) ||
        b.book_code.toLowerCase().includes(q) ||
        (b.category_name || '').toLowerCase().includes(q) ||
        b.subfield.toLowerCase().includes(q) ||
        b.study_program.toLowerCase().includes(q)
      );
    });

    if (catalogTab === 'popular') {
      return [...list].sort((a, b) => b.borrow_count - a.borrow_count);
    }
    if (catalogTab === 'newest') {
      return [...list].sort((a, b) => b.publish_year - a.publish_year || b.id - a.id);
    }
    return [...list].sort((a, b) => b.available_stock - a.available_stock || b.id - a.id);
  }, [books, searchQuery, selectedCategoryId, selectedSubfield, selectedStudyProgram, catalogTab]);

  const newestBooks = useMemo(
    () => [...books].sort((a, b) => b.publish_year - a.publish_year || b.id - a.id).slice(0, 4),
    [books]
  );

  const popularBooks = useMemo(
    () => [...books].sort((a, b) => b.borrow_count - a.borrow_count).slice(0, 4),
    [books]
  );

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const el = document.getElementById('katalog');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#082E1F]">
      {/* Top Navigation Bar — 3-Zone Contract */}
      <header className="sticky top-0 z-40 border-b border-[#0D5C3B]/10 bg-[#FFFFFF]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-3.5">
          <a
            href="#beranda"
            className="font-display text-lg font-bold tracking-tight text-[#082E1F] whitespace-nowrap shrink-0"
          >
            PUSTAKARA UINSSC
          </a>

          <nav className="hidden items-center gap-6 text-sm font-medium text-[#3D5247] md:flex">
            <a
              href="#beranda"
              className="hover:text-[#0D5C3B] transition-colors whitespace-nowrap shrink-0"
            >
              Beranda
            </a>
            <a
              href="#kategori"
              className="hover:text-[#0D5C3B] transition-colors whitespace-nowrap shrink-0"
            >
              Kategori
            </a>
            <a
              href="#katalog"
              className="hover:text-[#0D5C3B] transition-colors whitespace-nowrap shrink-0"
            >
              Katalog Buku
            </a>
            <a
              href="#layanan"
              className="hover:text-[#0D5C3B] transition-colors whitespace-nowrap shrink-0"
            >
              Jam & Layanan
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={onGoToDashboard}
                className="rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F] transition-colors whitespace-nowrap shrink-0"
              >
                Buka Dashboard
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="rounded-lg bg-[#0D5C3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#082E1F] transition-colors whitespace-nowrap shrink-0"
              >
                Masuk / Daftar
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="beranda" className="border-b border-[#EDE8DC] bg-[#FFFFFF]">
        <div className="mx-auto max-w-7xl px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-3.5">
                  <UniversityLogo logoUrl={settings.official_logo_data_url} size="lg" />
                  <div>
                    <p className="text-xs font-semibold tracking-wide text-[#9B7716]">
                      UIN Siber Syekh Nurjati Cirebon
                    </p>
                    <p className="text-xs text-[#4A5D53]">
                      Sistem Informasi Perpustakaan Universitas
                    </p>
                  </div>
                </div>

                <h1 className="mt-6 font-display text-4xl font-semibold leading-[1.12] tracking-tight text-[#082E1F] sm:text-5xl [text-wrap:balance]">
                  PUSTAKARA: Satu Akses, Beragam Pengetahuan
                </h1>

                <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#3D5247]">
                  Jelajahi koleksi literatur keislaman, pendidikan, hukum syariah, ekonomi, dan
                  teknologi informasi. Pengunjung dapat menelusuri katalog secara terbuka dan
                  mengajukan peminjaman setelah masuk ke akun sivitas akademika.
                </p>

                {/* Primary Search Bar */}
                <form
                  onSubmit={handleSearchSubmit}
                  className="mt-7 flex flex-col gap-2.5 sm:flex-row"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57685F]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari judul buku, penulis, ISBN, kategori, atau program studi..."
                      className="w-full rounded-lg border border-[#D8D0C0] bg-[#FAF8F3] py-3 pl-10 pr-4 text-sm text-[#082E1F] placeholder:text-[#6C7B73] focus:border-[#0D5C3B] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0D5C3B] px-5 py-3 text-sm font-semibold text-white hover:bg-[#082E1F] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Cari Koleksi</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>

                {/* Login & Registration CTA row */}
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {user ? (
                    <button
                      type="button"
                      onClick={onGoToDashboard}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#C59B27] px-5 py-2.5 text-sm font-semibold text-[#082E1F] hover:bg-[#B2881E] transition-colors"
                    >
                      <span>Masuk ke Ruang {user.role === 'admin' ? 'Admin' : user.role === 'dosen' ? 'Dosen' : 'Mahasiswa'}</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('login')}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#0D5C3B] bg-[#FFFFFF] px-4 py-2.5 text-sm font-semibold text-[#0D5C3B] hover:bg-[#EBF4EF] transition-colors"
                      >
                        Masuk Akun
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('register_mahasiswa')}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#C59B27] px-4 py-2.5 text-sm font-semibold text-[#082E1F] hover:bg-[#B2881E] transition-colors"
                      >
                        Registrasi Mahasiswa
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('register_dosen')}
                        className="inline-flex items-center gap-2 rounded-lg border border-[#D8D0C0] bg-[#FAF8F3] px-4 py-2.5 text-sm font-semibold text-[#082E1F] hover:bg-[#EDE8DC] transition-colors"
                      >
                        Registrasi Dosen
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="relative min-h-[280px] overflow-hidden rounded-xl border border-[#EDE8DC] bg-[#EBF4EF]">
              <img
                src="/src/assets/images/hero_pustakara_library_1797129585222.jpg"
                alt="Ruang Baca Perpustakaan UIN Siber Syekh Nurjati Cirebon"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover lg:h-full"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#082E1F]/90 via-[#082E1F]/45 to-transparent p-5 text-white">
                <p className="text-xs font-medium text-[#F9F3E1]">
                  {operationalStatus.currentDayName}, {operationalStatus.jakartaDateStr} ·{' '}
                  <span className="font-mono tabular-nums">{operationalStatus.jakartaTimeStr}</span>
                </p>
                <p className="mt-0.5 text-sm font-semibold">
                  {operationalStatus.isOpenNow
                    ? `Layanan Peminjaman Buka (${operationalStatus.todayHoursLabel})`
                    : `Layanan Peminjaman Tutup (${operationalStatus.todayHoursLabel})`}
                </p>
              </div>
            </div>
          </div>

          {/* 4-column Institutional Strip below Hero */}
          <div className="mt-10 grid grid-cols-1 divide-y divide-[#EDE8DC] rounded-xl border border-[#EDE8DC] bg-[#FAF8F3] sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
            <div className="p-5">
              <p className="text-xs font-medium text-[#57685F]">Total Koleksi Katalog</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#082E1F] tabular-nums">
                {totals.titles} Judul
              </p>
              <p className="mt-1 text-xs text-[#4A5D53] tabular-nums">
                {totals.available} dari {totals.copies} eksemplar tersedia
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-[#57685F]">Jam Layanan Peminjaman</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#082E1F] tabular-nums">
                08.00–16.00 WIB
              </p>
              <p className="mt-1 text-xs text-[#4A5D53]">Senin–Jumat · Sabtu & Minggu Tutup</p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-[#57685F]">Kuota & Durasi Pinjam</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#082E1F] tabular-nums">
                Maks. {settings.max_books_per_user} Buku
              </p>
              <p className="mt-1 text-xs text-[#4A5D53] tabular-nums">
                {settings.loan_duration_days} hari kalender · Batas pukul 16.00 WIB
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-[#57685F]">Ketentuan Keterlambatan</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#082E1F] tabular-nums">
                Rp{settings.fine_per_book_per_day.toLocaleString('id-ID')}/hari
              </p>
              <p className="mt-1 text-xs text-[#4A5D53]">Per buku setelah jatuh tempo terlewati</p>
            </div>
          </div>
        </div>
      </section>

      {/* Kategori Koleksi Buku (8 Academic Fields) */}
      <section id="kategori" className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#082E1F] sm:text-3xl">
              Bidang Keilmuan & Kategori Koleksi
            </h2>
            <p className="mt-1 text-sm text-[#4A5D53]">
              Pilih rumpun keilmuan untuk menelusuri sub-bidang dan buku terkait.
            </p>
          </div>
          {selectedCategoryId !== 'all' && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId('all');
                setSelectedSubfield('all');
              }}
              className="text-xs font-semibold text-[#0D5C3B] hover:underline"
            >
              Tampilkan Semua Kategori
            </button>
          )}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((cat) => {
            const isSelected = selectedCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setSelectedCategoryId(isSelected ? 'all' : cat.id);
                  setSelectedSubfield('all');
                  const el = document.getElementById('katalog');
                  if (el && !isSelected) el.scrollIntoView({ behavior: 'smooth' });
                }}
                className={`flex flex-col justify-between rounded-xl border p-5 text-left transition-colors ${
                  isSelected
                    ? 'border-[#0D5C3B] bg-[#0D5C3B] text-white'
                    : 'border-[#E2DCCE] bg-[#FFFFFF] text-[#082E1F] hover:border-[#0D5C3B]/45'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Layers
                      className={`h-4 w-4 ${isSelected ? 'text-[#F9F3E1]' : 'text-[#C59B27]'}`}
                    />
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        isSelected ? 'text-[#EBF4EF]' : 'text-[#57685F]'
                      }`}
                    >
                      {cat.book_count ?? 0} judul
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold leading-snug">{cat.name}</h3>
                  <p
                    className={`mt-1.5 line-clamp-2 text-xs leading-relaxed ${
                      isSelected ? 'text-[#EBF4EF]' : 'text-[#57685F]'
                    }`}
                  >
                    {cat.subfields.slice(0, 3).join(' · ')}
                    {cat.subfields.length > 3 ? ` · +${cat.subfields.length - 3} lainnya` : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {activeCategory && (
          <div className="mt-5 rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#082E1F]">
                Sub-bidang dalam {activeCategory.name}
              </p>
              <span className="text-xs text-[#57685F]">{activeCategory.description}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedSubfield('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedSubfield === 'all'
                    ? 'bg-[#0D5C3B] text-white'
                    : 'bg-[#FAF8F3] text-[#3D5247] hover:bg-[#EDE8DC]'
                }`}
              >
                Semua Sub-bidang
              </button>
              {activeCategory.subfields.map((sf) => (
                <button
                  key={sf}
                  type="button"
                  onClick={() => setSelectedSubfield(sf)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedSubfield === sf
                      ? 'bg-[#0D5C3B] text-white'
                      : 'bg-[#FAF8F3] text-[#3D5247] hover:bg-[#EDE8DC]'
                  }`}
                >
                  {sf}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Spotlight: Buku Terbaru & Buku Populer */}
      <section className="border-y border-[#EDE8DC] bg-[#FFFFFF]">
        <div className="mx-auto max-w-7xl px-6 py-12">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
            {/* Buku Terbaru */}
            <div>
              <div className="flex items-center justify-between border-b border-[#EDE8DC] pb-3">
                <h2 className="font-display text-xl font-semibold text-[#082E1F]">
                  Buku Terbaru
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setCatalogTab('newest');
                    document.getElementById('katalog')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-xs font-semibold text-[#0D5C3B] hover:underline"
                >
                  Lihat Semua
                </button>
              </div>
              <div className="mt-4 divide-y divide-[#EDE8DC]">
                {newestBooks.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onSelectBook(book)}
                    className="flex w-full items-center gap-4 py-3.5 text-left hover:bg-[#FAF8F3] px-2 rounded-lg transition-colors"
                  >
                    <img
                      src={book.cover_image}
                      alt={book.title}
                      referrerPolicy="no-referrer"
                      className="h-16 w-12 shrink-0 rounded object-cover border border-[#EDE8DC]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#082E1F]">{book.title}</p>
                      <p className="mt-0.5 truncate text-xs text-[#4A5D53]">
                        {book.author} · {book.publish_year}
                      </p>
                      <p className="mt-1 text-xs text-[#57685F] tabular-nums">
                        {book.category_name} · Stok {book.available_stock}/{book.total_stock}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Buku Populer */}
            <div>
              <div className="flex items-center justify-between border-b border-[#EDE8DC] pb-3">
                <h2 className="font-display text-xl font-semibold text-[#082E1F]">
                  Buku Populer
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setCatalogTab('popular');
                    document.getElementById('katalog')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-xs font-semibold text-[#0D5C3B] hover:underline"
                >
                  Lihat Semua
                </button>
              </div>
              <div className="mt-4 divide-y divide-[#EDE8DC]">
                {popularBooks.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onSelectBook(book)}
                    className="flex w-full items-center gap-4 py-3.5 text-left hover:bg-[#FAF8F3] px-2 rounded-lg transition-colors"
                  >
                    <img
                      src={book.cover_image}
                      alt={book.title}
                      referrerPolicy="no-referrer"
                      className="h-16 w-12 shrink-0 rounded object-cover border border-[#EDE8DC]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#082E1F]">{book.title}</p>
                      <p className="mt-0.5 truncate text-xs text-[#4A5D53]">
                        {book.author} · {book.shelf_location}
                      </p>
                      <p className="mt-1 text-xs text-[#9B7716] font-medium tabular-nums">
                        Dipinjam {book.borrow_count} kali · Tersedia {book.available_stock}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Daftar Buku Tersedia (Full Searchable Catalog) */}
      <section id="katalog" className="mx-auto max-w-7xl px-6 py-12">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#082E1F] sm:text-3xl">
              Daftar Koleksi Buku
            </h2>
            <p className="mt-1 text-sm text-[#4A5D53]">
              Menampilkan {filteredBooks.length} buku. Klik buku untuk melihat detail lokasi rak dan
              ketersediaan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedStudyProgram}
              onChange={(e) => setSelectedStudyProgram(e.target.value)}
              aria-label="Filter Program Studi"
              className="rounded-lg border border-[#D8D0C0] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
            >
              <option value="all">Semua Program Studi</option>
              {studyPrograms.map((sp) => (
                <option key={sp.id} value={sp.name}>
                  {sp.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-[#EDE8DC] p-1">
              {(
                [
                  ['available', 'Tersedia'],
                  ['newest', 'Terbaru'],
                  ['popular', 'Populer'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCatalogTab(key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    catalogTab === key
                      ? 'bg-[#FFFFFF] text-[#082E1F] shadow-sm'
                      : 'text-[#4A5D53] hover:text-[#082E1F]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredBooks.length === 0 ? (
          <div className="mt-8 rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] p-12 text-center">
            <BookOpen className="mx-auto h-8 w-8 text-[#57685F]" />
            <p className="mt-3 text-sm font-semibold text-[#082E1F]">
              Tidak ada koleksi yang sesuai dengan filter pencarian.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategoryId('all');
                setSelectedSubfield('all');
                setSelectedStudyProgram('all');
              }}
              className="mt-4 rounded-lg border border-[#0D5C3B] px-4 py-2 text-xs font-semibold text-[#0D5C3B] hover:bg-[#EBF4EF]"
            >
              Reset Pencarian
            </button>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {filteredBooks.map((book) => (
              <article
                key={book.id}
                onClick={() => onSelectBook(book)}
                className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-[#E2DCCE] bg-[#FFFFFF] transition-colors hover:border-[#0D5C3B]/50"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#F4F0E6]">
                  <img
                    src={book.cover_image}
                    alt={book.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <p className="text-xs text-[#57685F]">
                      <span>{book.category_name}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{book.publish_year}</span>
                    </p>
                    <h3 className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug text-[#082E1F] group-hover:text-[#0D5C3B]">
                      {book.title}
                    </h3>
                    <p className="mt-1 truncate text-xs text-[#4A5D53]">{book.author}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[#EDE8DC] pt-3 text-xs">
                    <span className="font-mono text-[#57685F]">{book.shelf_location}</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        book.available_stock > 0 ? 'text-[#0D5C3B]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {book.available_stock > 0
                        ? `${book.available_stock} tersedia`
                        : 'Stok habis'}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Jam Operasional & Informasi Layanan */}
      <section id="layanan" className="border-t border-[#EDE8DC] bg-[#FFFFFF]">
        <div className="mx-auto max-w-7xl px-6 py-12">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            {/* Jam Operasional */}
            <div className="rounded-xl border border-[#E2DCCE] bg-[#FAF8F3] p-6">
              <div className="flex items-center gap-2.5">
                <CalendarClock className="h-5 w-5 text-[#0D5C3B]" />
                <h2 className="font-display text-xl font-semibold text-[#082E1F]">
                  Jam Operasional Perpustakaan (WIB)
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#4A5D53]">
                Pengajuan peminjaman buku hanya dilayani selama jam operasional berlangsung (zona
                waktu Asia/Jakarta).
              </p>

              <div className="mt-4 divide-y divide-[#E2DCCE] rounded-lg border border-[#E2DCCE] bg-[#FFFFFF]">
                {settings.hours.map((day) => (
                  <div
                    key={day.dayIndex}
                    className="flex items-center justify-between px-4 py-2.5 text-sm"
                  >
                    <span className="font-medium text-[#082E1F]">{day.dayName}</span>
                    {day.isOpen ? (
                      <span className="font-mono text-xs font-medium text-[#0D5C3B] tabular-nums">
                        {day.openTime.replace(':', '.')}–{day.closeTime.replace(':', '.')} WIB
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-[#B91C1C]">Tutup</span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Layanan Peminjaman & Pengembalian */}
            <div className="rounded-xl border border-[#E2DCCE] bg-[#FAF8F3] p-6">
              <div className="flex items-center gap-2.5">
                <BookMarked className="h-5 w-5 text-[#0D5C3B]" />
                <h2 className="font-display text-xl font-semibold text-[#082E1F]">
                  Layanan Peminjaman & Pengembalian
                </h2>
              </div>

              <div className="mt-4 space-y-4 text-sm text-[#2D4438]">
                <div className="flex gap-3 rounded-lg border border-[#E2DCCE] bg-[#FFFFFF] p-4">
                  <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-[#C59B27]" />
                  <div>
                    <p className="font-semibold text-[#082E1F]">Hak Akses Mahasiswa & Dosen</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#4A5D53]">
                      Setiap Mahasiswa dan Dosen terdaftar berhak meminjam maksimal{' '}
                      {settings.max_books_per_user} buku secara bersamaan selama{' '}
                      {settings.loan_duration_days} hari kalender sejak buku diserahkan.
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 rounded-lg border border-[#E2DCCE] bg-[#FFFFFF] p-4">
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#0D5C3B]" />
                  <div>
                    <p className="font-semibold text-[#082E1F]">Batas Pengembalian Pukul 16.00 WIB</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#4A5D53]">
                      Sistem menghitung tanggal jatuh tempo secara otomatis. Apabila batas
                      pengembalian jatuh pada hari Sabtu atau Minggu, jatuh tempo digeser ke hari
                      operasional berikutnya pukul 16.00 WIB.
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 rounded-lg border border-[#E2DCCE] bg-[#FFFFFF] p-4">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" />
                  <div>
                    <p className="font-semibold text-[#082E1F]">Denda & Pengingat Otomatis</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#4A5D53]">
                      Pengingat otomatis dikirim pada H-2, H-1, dan Hari H. Keterlambatan dikenakan
                      denda Rp{settings.fine_per_book_per_day.toLocaleString('id-ID')} per buku per
                      hari hingga admin mengonfirmasi pengembalian.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#E2DCCE] bg-[#082E1F] text-[#EBF4EF]">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-6 py-8 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <UniversityLogo
              logoUrl={settings.official_logo_data_url}
              size="sm"
              variant="dark"
            />
            <div>
              <p className="font-display text-sm font-semibold text-white">PUSTAKARA UINSSC</p>
              <p className="text-xs text-[#BBD5C8]">
                Sistem Informasi Perpustakaan UIN Siber Syekh Nurjati Cirebon
              </p>
            </div>
          </div>
          <p className="text-xs text-[#BBD5C8]">
            Satu Akses, Beragam Pengetahuan · Zona Waktu Asia/Jakarta (WIB)
          </p>
        </div>
      </footer>
    </div>
  );
};
