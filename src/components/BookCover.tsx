import React from 'react';
import type { BookItem } from '../types.ts';

interface CategoryTheme {
  gradientFrom: string;
  gradientTo: string;
  spine: string;
  accent: string;
  tagBg: string;
  tagText: string;
  shortLabel: string;
}

const CATEGORY_THEMES: Record<number, CategoryTheme> = {
  1: {
    gradientFrom: '#0D5C3B',
    gradientTo: '#063622',
    spine: '#042416',
    accent: '#E4BE58',
    tagBg: 'rgba(228, 190, 88, 0.16)',
    tagText: '#F6DE97',
    shortLabel: 'Pendidikan & Keguruan',
  },
  2: {
    gradientFrom: '#0F5257',
    gradientTo: '#072E31',
    spine: '#041E20',
    accent: '#E3C066',
    tagBg: 'rgba(227, 192, 102, 0.16)',
    tagText: '#F6E1A4',
    shortLabel: 'Studi Keislaman',
  },
  3: {
    gradientFrom: '#6D1E31',
    gradientTo: '#42101C',
    spine: '#290911',
    accent: '#EAD084',
    tagBg: 'rgba(234, 208, 132, 0.18)',
    tagText: '#F9E8B2',
    shortLabel: 'Syariah & Hukum',
  },
  4: {
    gradientFrom: '#17365D',
    gradientTo: '#0C1E36',
    spine: '#071222',
    accent: '#E2B95B',
    tagBg: 'rgba(226, 185, 91, 0.18)',
    tagText: '#F7DF9C',
    shortLabel: 'Ekonomi & Bisnis',
  },
  5: {
    gradientFrom: '#3B5230',
    gradientTo: '#21301B',
    spine: '#141E10',
    accent: '#E5CFA0',
    tagBg: 'rgba(229, 207, 160, 0.18)',
    tagText: '#F5E7C6',
    shortLabel: 'Ushuluddin, Adab & Dakwah',
  },
  6: {
    gradientFrom: '#1E293B',
    gradientTo: '#0F172A',
    spine: '#080D1A',
    accent: '#5EEAD4',
    tagBg: 'rgba(94, 234, 212, 0.15)',
    tagText: '#A7F3D0',
    shortLabel: 'Teknologi Informasi',
  },
  7: {
    gradientFrom: '#643E22',
    gradientTo: '#3D2412',
    spine: '#27160A',
    accent: '#EAD29C',
    tagBg: 'rgba(234, 210, 156, 0.18)',
    tagText: '#F8E8C4',
    shortLabel: 'Pengetahuan Umum',
  },
  8: {
    gradientFrom: '#262D29',
    gradientTo: '#131715',
    spine: '#0A0D0B',
    accent: '#D4AF37',
    tagBg: 'rgba(212, 175, 55, 0.18)',
    tagText: '#F3DF93',
    shortLabel: 'Koleksi Karya Ilmiah',
  },
};

function resolveTheme(book: Pick<BookItem, 'category_id' | 'cover_image'>): CategoryTheme {
  const match = /^svg:cat-(\d+)$/.exec(book.cover_image || '');
  const themeId = match ? Number(match[1]) : book.category_id;
  return CATEGORY_THEMES[themeId] || CATEGORY_THEMES[1];
}

function isExternalImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:image/');
}

export interface BookCoverProps {
  book: Pick<
    BookItem,
    'title' | 'author' | 'category_id' | 'category_name' | 'publisher' | 'publish_year' | 'cover_image'
  >;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

export const BookCover: React.FC<BookCoverProps> = ({ book, size = 'md', className = '' }) => {
  if (isExternalImageUrl(book.cover_image)) {
    return (
      <img
        src={book.cover_image}
        alt={book.title}
        referrerPolicy="no-referrer"
        className={`object-cover ${className}`}
      />
    );
  }

  const theme = resolveTheme(book);
  const categoryLabel = book.category_name || theme.shortLabel;

  const isCompact = size === 'xs' || size === 'sm';
  const spineWidthClass =
    size === 'xs' ? 'w-1.5' : size === 'sm' ? 'w-2' : size === 'md' ? 'w-2.5' : 'w-3.5';
  const paddingClass =
    size === 'xs'
      ? 'pl-2.5 pr-1.5 py-1.5'
      : size === 'sm'
      ? 'pl-3 pr-2 py-2'
      : size === 'md'
      ? 'pl-4 pr-3 py-3'
      : 'pl-6 pr-5 py-5';

  return (
    <div
      className={`relative flex flex-col justify-between overflow-hidden rounded-[4px] select-none shadow-sm ${paddingClass} ${className}`}
      style={{
        backgroundImage: `linear-gradient(155deg, ${theme.gradientFrom} 0%, ${theme.gradientTo} 100%)`,
      }}
      aria-label={`Sampul buku ${book.title} karya ${book.author}`}
    >
      {/* Book Spine */}
      <div
        className={`pointer-events-none absolute inset-y-0 left-0 ${spineWidthClass}`}
        style={{ backgroundColor: theme.spine }}
      />
      <div
        className={`pointer-events-none absolute inset-y-0 ${
          size === 'xs'
            ? 'left-1.5'
            : size === 'sm'
            ? 'left-2'
            : size === 'md'
            ? 'left-2.5'
            : 'left-3.5'
        } w-[1px] bg-white/15`}
      />

      {/* Right page edge highlight */}
      <div className="pointer-events-none absolute inset-y-0 right-0 w-[2px] bg-white/10" />

      {/* Decorative Geometric Islamic-Academic SVG Ornament */}
      <svg
        viewBox="0 0 120 120"
        className="pointer-events-none absolute -right-5 -top-5 h-24 w-24 opacity-[0.14]"
        aria-hidden="true"
      >
        <g fill="none" stroke={theme.accent} strokeWidth="1.6">
          <rect x="24" y="24" width="72" height="72" />
          <rect x="24" y="24" width="72" height="72" transform="rotate(45 60 60)" />
          <circle cx="60" cy="60" r="24" />
          <circle cx="60" cy="60" r="10" />
        </g>
      </svg>

      {/* Bottom subtle geometric frame border */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-1.5 h-[calc(100%-12px)] w-[calc(100%-12px)] opacity-25"
        aria-hidden="true"
      >
        <rect
          x="1"
          y="1"
          width="98"
          height="98"
          fill="none"
          stroke={theme.accent}
          strokeWidth={isCompact ? '0.9' : '0.6'}
          rx="1.5"
        />
      </svg>

      {/* Top Category Kicker */}
      <div className="relative z-10">
        {size === 'xs' ? (
          <div className="h-[2px] w-4 rounded-full" style={{ backgroundColor: theme.accent }} />
        ) : (
          <div className="flex items-center justify-between gap-1">
            <span
              className={`inline-block max-w-full truncate rounded-[3px] font-semibold tracking-wide uppercase ${
                size === 'sm'
                  ? 'px-1 py-0.5 text-[5.5px]'
                  : size === 'md'
                  ? 'px-1.5 py-0.5 text-[8.5px]'
                  : 'px-2 py-0.5 text-[10px]'
              }`}
              style={{ backgroundColor: theme.tagBg, color: theme.tagText }}
            >
              {categoryLabel}
            </span>
          </div>
        )}
      </div>

      {/* Center Book Title */}
      <div className="relative z-10 my-auto py-1">
        <p
          className={`font-display font-semibold text-white tracking-tight ${
            size === 'xs'
              ? 'line-clamp-3 text-[6.5px] leading-[1.15]'
              : size === 'sm'
              ? 'line-clamp-3 text-[8.5px] leading-[1.2]'
              : size === 'md'
              ? 'line-clamp-4 text-[12px] leading-[1.25]'
              : 'line-clamp-5 text-[17px] leading-[1.28]'
          }`}
        >
          {book.title}
        </p>
      </div>

      {/* Bottom Author & Publisher Footer */}
      <div className="relative z-10 border-t border-white/15 pt-1">
        <p
          className={`truncate font-medium ${
            size === 'xs'
              ? 'text-[5.5px] leading-tight'
              : size === 'sm'
              ? 'text-[7px] leading-tight'
              : size === 'md'
              ? 'text-[9.5px] leading-snug'
              : 'text-xs leading-snug'
          }`}
          style={{ color: theme.accent }}
        >
          {book.author}
        </p>
        {(size === 'md' || size === 'lg') && (
          <p
            className={`mt-0.5 truncate text-white/70 ${
              size === 'md' ? 'text-[8px]' : 'text-[10.5px]'
            }`}
          >
            {book.publisher} · {book.publish_year}
          </p>
        )}
      </div>
    </div>
  );
};
