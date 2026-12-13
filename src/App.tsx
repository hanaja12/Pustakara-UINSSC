import { useCallback, useEffect, useState } from 'react';
import { AuthModal, type AuthModalTab } from './components/AuthModal.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { BookDetailModal } from './components/BookDetailModal.tsx';
import { MemberDashboard } from './components/MemberDashboard.tsx';
import { PublicPortal } from './components/PublicPortal.tsx';
import { apiRequest, setAuthToken } from './lib/api.ts';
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

  const fetchBootstrap = useCallback(async () => {
    const data = await apiRequest<BootstrapPayload>('/api/public/bootstrap');
    setBootstrap(data);
  }, []);

  const checkSession = useCallback(async () => {
    try {
      const me = await apiRequest<{ user: UserProfile }>('/api/auth/me');
      setUser(me.user);
      setViewMode('dashboard');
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
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore if session already expired
    }
    setAuthToken(null);
    setUser(null);
    setBasket([]);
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
    }
  }

  function handleRemoveFromBasket(bookId: number) {
    setBasket((prev) => prev.filter((b) => b.id !== bookId));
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
    </>
  );
}
