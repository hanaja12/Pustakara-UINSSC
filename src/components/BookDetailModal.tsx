import React from 'react';
import { MapPin, Plus, X } from 'lucide-react';
import type { BookItem, UserProfile } from '../types.ts';
import { BookCover } from './BookCover.tsx';

interface BookDetailModalProps {
  book: BookItem | null;
  user: UserProfile | null;
  isOpenNow: boolean;
  inBasket: boolean;
  onClose: () => void;
  onAddToBasket: (book: BookItem) => void;
  onRequireLogin: () => void;
}

export const BookDetailModal: React.FC<BookDetailModalProps> = ({
  book,
  user,
  isOpenNow,
  inBasket,
  onClose,
  onAddToBasket,
  onRequireLogin,
}) => {
  if (!book) return null;

  const isAdmin = user?.role === 'admin';
  const isMember = user && (user.role === 'mahasiswa' || user.role === 'dosen');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#082E1F]/55 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="book-detail-title"
        className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#0D5C3B]/15 bg-[#FFFFFF] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EDE8DC] px-6 py-4">
          <div className="text-xs font-medium text-[#4A5D53]">
            <span>{book.category_name}</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>{book.subfield}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#4A5D53] hover:bg-[#F4F0E6] hover:text-[#082E1F]"
            aria-label="Tutup detail buku"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-[220px_1fr]">
          <div className="mx-auto aspect-[3/4] w-52 overflow-hidden rounded-lg border border-[#EDE8DC] bg-[#F4F0E6] md:w-full">
            <BookCover book={book} size="lg" className="h-full w-full" />
          </div>

          <div className="flex flex-col justify-between">
            <div>
              <h2
                id="book-detail-title"
                className="font-display text-2xl font-semibold leading-snug text-[#082E1F]"
              >
                {book.title}
              </h2>
              <p className="mt-1 text-sm font-medium text-[#0D5C3B]">{book.author}</p>

              <div className="mt-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#57685F]">
                  Sinopsis Singkat
                </p>
                <p className="mt-1 text-sm leading-relaxed text-[#2D4438]">
                  {book.description || 'Sinopsis singkat pustaka belum ditambahkan.'}
                </p>
              </div>

              <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[#EDE8DC] pt-4 text-xs">
                <div>
                  <dt className="text-[#57685F]">ISBN-13</dt>
                  <dd className="mt-0.5 font-mono font-medium text-[#082E1F] tabular-nums">
                    {book.isbn}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#57685F]">Kode Buku</dt>
                  <dd className="mt-0.5 font-mono font-medium text-[#082E1F] tabular-nums">
                    {book.book_code}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#57685F]">Penerbit</dt>
                  <dd className="mt-0.5 font-medium text-[#082E1F]">{book.publisher}</dd>
                </div>
                <div>
                  <dt className="text-[#57685F]">Tahun Terbit</dt>
                  <dd className="mt-0.5 font-medium text-[#082E1F] tabular-nums">
                    {book.publish_year}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#57685F]">Lokasi Rak</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1 font-medium text-[#082E1F]">
                    <MapPin className="h-3.5 w-3.5 text-[#C59B27]" />
                    <span>{book.shelf_location}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[#57685F]">Jumlah Stok Tersedia</dt>
                  <dd
                    className={`mt-0.5 font-semibold tabular-nums ${
                      book.available_stock > 0 ? 'text-[#0D5C3B]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {book.available_stock} tersedia dari {book.total_stock} eksemplar
                  </dd>
                </div>
                <div>
                  <dt className="text-[#57685F]">Program Studi Terkait</dt>
                  <dd className="mt-0.5 font-medium text-[#082E1F]">{book.study_program}</dd>
                </div>
                <div>
                  <dt className="text-[#57685F]">Nomor Klasifikasi</dt>
                  <dd className="mt-0.5 font-mono font-medium text-[#082E1F]">
                    {book.classification_no}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#EDE8DC] pt-4">
              {!user ? (
                <p className="text-xs text-[#57685F]">
                  Masuk sebagai Mahasiswa atau Dosen untuk mengajukan peminjaman.
                </p>
              ) : (
                <span />
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#D8D0C0] px-4 py-2 text-sm font-medium text-[#082E1F] hover:bg-[#FAF8F3]"
                >
                  Tutup
                </button>

                {!user ? (
                  <button
                    type="button"
                    disabled={book.available_stock <= 0}
                    onClick={() => {
                      onClose();
                      onRequireLogin();
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0D5C3B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#082E1F] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{book.available_stock <= 0 ? 'Stok Habis' : 'Ajukan Peminjaman'}</span>
                  </button>
                ) : isMember ? (
                  <button
                    type="button"
                    disabled={book.available_stock <= 0 || inBasket || !isOpenNow}
                    onClick={() => onAddToBasket(book)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0D5C3B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#082E1F] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>
                      {book.available_stock <= 0
                        ? 'Stok Habis'
                        : !isOpenNow
                        ? 'Di Luar Jam Operasional'
                        : inBasket
                        ? 'Sudah di Daftar Ajuan'
                        : 'Ajukan Peminjaman'}
                    </span>
                  </button>
                ) : isAdmin ? null : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
