import { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { AuthModal, type AuthModalTab } from './components/AuthModal.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { BookDetailModal } from './components/BookDetailModal.tsx';
import { MemberDashboard } from './components/MemberDashboard.tsx';
import { PublicPortal } from './components/PublicPortal.tsx';
import {
  getCurrentSessionUser,
  getPublicBootstrap,
  logoutUser,
  setSimulationOpenMode,
} from './lib/localStore.ts';
import type {
  BookItem,
  CategoryItem,
  LibrarySettings,
  OperationalStatus,
  StudyProgramItem,
  UserProfile,
} from './types.ts';

interface BootstrapPayload {
  settings: LibrarySettings;
  operationalStatus: OperationalStatus;
  categories: CategoryItem[];
  studyPrograms: StudyProgramItem[];
  books: BookItem[];
  totals: { titles: number; copies: number; available: number };
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [viewMode, setViewMode] = useState<'public' | 'dashboard'>('public');
  const [initializing, setInitializing] = useState(true);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<AuthModalTab>('login');
  const [selectedBook, setSelectedBook] = useState<BookItem | null>(null);
  const [basket, setBasket] = useState<BookItem[]>([]);
  const [requestedMemberMenu, setRequestedMemberMenu] = useState<{
    menu: 'beranda' | 'katalog' | 'peminjaman' | 'pengembalian' | 'notifikasi' | 'riwayat' | 'profil';
    nonce: number;
  } | null>(null);

  const fetchBootstrap = useCallback(async () => {
    const data = getPublicBootstrap();
    setBootstrap(data);
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const currentUser = getCurrentSessionUser();
      if (currentUser) {
        setUser(currentUser);
        setViewMode('dashboard');
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    Promise.all([fetchBootstrap(), checkSession()]).finally(() => setInitializing(false));
  }, [fetchBootstrap, checkSession]);

  function handleOpenAuth(tab: AuthModalTab) {
    setAuthTab(tab);
    setAuthModalOpen(true);
  }

  function handleAuthSuccess(loggedInUser: UserProfile) {
    setUser(loggedInUser);
    setAuthModalOpen(false);
    setViewMode('dashboard');
    fetchBootstrap();
  }

  async function handleLogout() {
    logoutUser();
    setUser(null);
    setBasket([]);
    setRequestedMemberMenu(null);
    setViewMode('public');
  }

  function handleAddToBasket(book: BookItem) {
    setBasket((prev) => {
      if (prev.some((b) => b.id === book.id)) return prev;
      const limit = bootstrap?.settings.max_books_per_user || 3;
      if (prev.length >= limit) return prev;
      return [...prev, book];
    });
    setSelectedBook(null);
    if (user && (user.role === 'mahasiswa' || user.role === 'dosen')) {
      setViewMode('dashboard');
      setRequestedMemberMenu({ menu: 'katalog', nonce: Date.now() });
    }
  }

  function handleRemoveFromBasket(bookId: number) {
    setBasket((prev) => prev.filter((b) => b.id !== bookId));
  }

  function handleToggleSimulationOpen() {
    const next = !bootstrap?.operationalStatus.isSimulationOpen;
    setSimulationOpenMode(next);
    fetchBootstrap();
  }

  if (initializing || !bootstrap) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] text-[#082E1F]">
        <div className="text-center">
          <p className="font-display text-2xl font-semibold text-[#0D5C3B]">PUSTAKARA UINSSC</p>
          <p className="mt-1 text-xs text-[#57685F]">
            Memuat Sistem Informasi Perpustakaan UIN Siber Syekh Nurjati Cirebon...
          </p>
        </div>
      </div>
    );
  }

  const showDashboard = user !== null && viewMode === 'dashboard';
  const isSimOpen = Boolean(bootstrap.operationalStatus.isSimulationOpen);

  return (
    <>
      {!showDashboard && (
        <PublicPortal
          books={bootstrap.books}
          categories={bootstrap.categories}
          studyPrograms={bootstrap.studyPrograms}
          settings={bootstrap.settings}
          operationalStatus={bootstrap.operationalStatus}
          totals={bootstrap.totals}
          user={user}
          onOpenAuth={handleOpenAuth}
          onGoToDashboard={() => setViewMode('dashboard')}
          onSelectBook={setSelectedBook}
        />
      )}

      {showDashboard && user?.role === 'admin' && (
        <AdminDashboard
          user={user}
          books={bootstrap.books}
          categories={bootstrap.categories}
          studyPrograms={bootstrap.studyPrograms}
          settings={bootstrap.settings}
          operationalStatus={bootstrap.operationalStatus}
          onRefreshGlobal={fetchBootstrap}
          onGoPublicPortal={() => setViewMode('public')}
          onLogout={handleLogout}
        />
      )}

      {showDashboard && (user?.role === 'mahasiswa' || user?.role === 'dosen') && (
        <MemberDashboard
          user={user}
          books={bootstrap.books}
          categories={bootstrap.categories}
          studyPrograms={bootstrap.studyPrograms}
          settings={bootstrap.settings}
          operationalStatus={bootstrap.operationalStatus}
          onRefreshGlobal={fetchBootstrap}
          onSelectBook={setSelectedBook}
          onGoPublicCatalog={() => setViewMode('public')}
          onUserUpdated={setUser}
          onLogout={handleLogout}
          basket={basket}
          onAddToBasket={handleAddToBasket}
          onRemoveFromBasket={handleRemoveFromBasket}
          onClearBasket={() => setBasket([])}
          requestedMenu={requestedMemberMenu}
        />
      )}

      <AuthModal
        open={authModalOpen}
        initialTab={authTab}
        logoUrl={bootstrap.settings.official_logo_data_url}
        studyPrograms={bootstrap.studyPrograms}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      <BookDetailModal
        book={selectedBook}
        user={user}
        isOpenNow={bootstrap.operationalStatus.isOpenNow}
        inBasket={selectedBook ? basket.some((b) => b.id === selectedBook.id) : false}
        onClose={() => setSelectedBook(null)}
        onAddToBasket={handleAddToBasket}
        onRequireLogin={() => handleOpenAuth('login')}
      />

      {/* Mode Simulasi Jam Buka Floating Corner Toggle */}
      <div className="fixed bottom-4 right-4 z-40">
        <button
          type="button"
          onClick={handleToggleSimulationOpen}
          aria-pressed={isSimOpen}
          title="Aktifkan/nonaktifkan Mode Simulasi Jam Buka untuk uji coba peminjaman di luar jam 08.00-16.00 WIB atau akhir pekan"
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold shadow-lg transition-colors ${
            isSimOpen
              ? 'border-[#0D5C3B] bg-[#0D5C3B] text-white hover:bg-[#082E1F]'
              : 'border-[#C59B27]/60 bg-[#FFFFFF]/95 text-[#082E1F] hover:bg-[#F9F3E1]'
          }`}
        >
          <Clock className={`h-3.5 w-3.5 ${isSimOpen ? 'text-[#F9F3E1]' : 'text-[#C59B27]'}`} />
          <span>Mode Simulasi Jam Buka: {isSimOpen ? 'Aktif' : 'Nonaktif'}</span>
        </button>
      </div>
    </>
  );
}
