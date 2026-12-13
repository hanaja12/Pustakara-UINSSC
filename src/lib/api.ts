let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'PUSTAKARA');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Terjadi kesalahan (${res.status}).`);
  }
  return data as T;
}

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
  {
    label: 'Sampul Pendidikan & Keguruan',
    value: '/src/assets/images/cover_pendidikan_islam_1797129585034.jpg',
  },
  {
    label: 'Sampul Studi Keislaman',
    value: '/src/assets/images/cover_studi_keislaman_1797129584588.jpg',
  },
  {
    label: 'Sampul Syariah & Ekonomi',
    value: '/src/assets/images/cover_syariah_ekonomi_1797129584981.jpg',
  },
  {
    label: 'Sampul Teknologi Informasi',
    value: '/src/assets/images/cover_teknologi_informasi_1797129586453.jpg',
  },
  {
    label: 'Sampul Karya Ilmiah',
    value: '/src/assets/images/cover_karya_ilmiah_1797129585781.jpg',
  },
];
