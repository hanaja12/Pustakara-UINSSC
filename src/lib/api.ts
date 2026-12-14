export function formatRupiah(amount: number): string {
  return `Rp${Number(amount || 0).toLocaleString('id-ID')}`;
}

export function formatDateId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTimeWib(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const datePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(':', '.');
  return `${datePart}, ${timePart} WIB`;
}

export const COVER_OPTIONS = [
  { label: 'Otomatis Sesuai Kategori (SVG)', value: 'svg:auto' },
  { label: 'Sampul Pendidikan & Keguruan (SVG)', value: 'svg:cat-1' },
  { label: 'Sampul Studi Keislaman (SVG)', value: 'svg:cat-2' },
  { label: 'Sampul Syariah & Hukum (SVG)', value: 'svg:cat-3' },
  { label: 'Sampul Ekonomi & Bisnis (SVG)', value: 'svg:cat-4' },
  { label: 'Sampul Ushuluddin, Adab & Dakwah (SVG)', value: 'svg:cat-5' },
  { label: 'Sampul Teknologi Informasi (SVG)', value: 'svg:cat-6' },
  { label: 'Sampul Pengetahuan Umum (SVG)', value: 'svg:cat-7' },
  { label: 'Sampul Koleksi Karya Ilmiah (SVG)', value: 'svg:cat-8' },
];
