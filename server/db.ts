import Database from 'better-sqlite3';
import crypto from 'crypto';
import path from 'path';
import { DEFAULT_OPERATIONAL_HOURS } from './timeUtils.ts';

const DB_PATH = path.resolve(process.cwd(), 'pustakara.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL CHECK(role IN ('admin', 'mahasiswa', 'dosen')),
      full_name TEXT NOT NULL,
      identifier TEXT NOT NULL UNIQUE,
      faculty TEXT NOT NULL,
      study_program TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      subfields_json TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS study_programs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      faculty TEXT NOT NULL,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_code TEXT NOT NULL UNIQUE,
      isbn TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      publisher TEXT NOT NULL,
      publish_year INTEGER NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      subfield TEXT NOT NULL,
      study_program TEXT NOT NULL,
      classification_no TEXT NOT NULL,
      shelf_location TEXT NOT NULL,
      total_stock INTEGER NOT NULL CHECK(total_stock >= 0),
      available_stock INTEGER NOT NULL CHECK(available_stock >= 0 AND available_stock <= total_stock),
      cover_image TEXT NOT NULL,
      description TEXT NOT NULL,
      borrow_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      status TEXT NOT NULL CHECK(status IN (
        'Menunggu', 'Disetujui', 'Ditolak', 'Siap Diambil',
        'Sedang Dipinjam', 'Dikembalikan', 'Terlambat', 'Dibatalkan'
      )),
      requested_at TEXT NOT NULL,
      approved_at TEXT,
      ready_at TEXT,
      borrowed_at TEXT,
      due_at TEXT,
      returned_at TEXT,
      fine_amount INTEGER NOT NULL DEFAULT 0,
      fine_status TEXT NOT NULL DEFAULT 'Tidak ada denda' CHECK(fine_status IN (
        'Tidak ada denda', 'Belum dibayar', 'Sudah dibayar'
      )),
      fine_paid_at TEXT,
      notes TEXT,
      rejection_reason TEXT,
      processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS loan_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity = 1),
      stock_deducted INTEGER NOT NULL DEFAULT 0 CHECK(stock_deducted IN (0, 1)),
      status TEXT NOT NULL CHECK(status IN (
        'Menunggu', 'Disetujui', 'Ditolak', 'Siap Diambil',
        'Sedang Dipinjam', 'Dikembalikan', 'Terlambat', 'Dibatalkan'
      )),
      returned_at TEXT,
      fine_amount INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS borrower_change_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
      from_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      to_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      initiated_by_admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      status TEXT NOT NULL CHECK(status IN (
        'Menunggu Konfirmasi', 'Dikonfirmasi', 'Ditolak', 'Dibatalkan'
      )),
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      loan_id INTEGER REFERENCES loans(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN (
        'H-2', 'H-1', 'Hari H', 'Terlambat', 'Status', 'Ganti Peminjam'
      )),
      dedup_key TEXT UNIQUE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      borrower_name TEXT NOT NULL,
      book_title TEXT NOT NULL,
      due_date_str TEXT NOT NULL,
      due_time_str TEXT NOT NULL,
      remaining_info TEXT NOT NULL,
      fine_info TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS loan_history_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS library_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      hours_json TEXT NOT NULL,
      max_books_per_user INTEGER NOT NULL DEFAULT 3,
      loan_duration_days INTEGER NOT NULL DEFAULT 7,
      fine_per_book_per_day INTEGER NOT NULL DEFAULT 1000,
      return_cutoff_time TEXT NOT NULL DEFAULT '16:00',
      official_logo_data_url TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_books_category ON books(category_id);
    CREATE INDEX IF NOT EXISTS idx_loans_user ON loans(user_id);
    CREATE INDEX IF NOT EXISTS idx_loans_status ON loans(status);
    CREATE INDEX IF NOT EXISTS idx_loan_items_loan ON loan_items(loan_id);
    CREATE INDEX IF NOT EXISTS idx_loan_items_book ON loan_items(book_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
  `);

  seedInitialData();
}

function seedInitialData(): void {
  const now = new Date().toISOString();

  // 1. Settings
  const existingSettings = db.prepare('SELECT id FROM library_settings WHERE id = 1').get();
  if (!existingSettings) {
    db.prepare(`
      INSERT INTO library_settings (
        id, hours_json, max_books_per_user, loan_duration_days,
        fine_per_book_per_day, return_cutoff_time, official_logo_data_url, updated_at
      ) VALUES (1, ?, 3, 7, 1000, '16:00', NULL, ?)
    `).run(JSON.stringify(DEFAULT_OPERATIONAL_HOURS), now);
  }

  // 2. Study Programs (UIN Siber Syekh Nurjati Cirebon)
  const studyProgramsCount = (db.prepare('SELECT COUNT(*) as c FROM study_programs').get() as { c: number }).c;
  if (studyProgramsCount === 0) {
    const programs: Array<[string, string, string]> = [
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Manajemen Pendidikan Islam', 'MPI'],
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Pendidikan Agama Islam', 'PAI'],
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Pendidikan Guru Madrasah Ibtidaiyah', 'PGMI'],
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Pendidikan Islam Anak Usia Dini', 'PIAUD'],
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Bimbingan dan Konseling Pendidikan Islam', 'BKPI'],
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Pendidikan Bahasa Arab', 'PBA'],
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Tadris Bahasa Inggris', 'TBI'],
      ['Fakultas Ilmu Tarbiyah dan Keguruan (FITK)', 'Tadris Matematika', 'TMTK'],
      ['Fakultas Syariah', 'Hukum Keluarga Islam', 'HKI'],
      ['Fakultas Syariah', 'Hukum Ekonomi Syariah', 'HES'],
      ['Fakultas Syariah', 'Hukum Tata Negara Islam', 'HTNI'],
      ['Fakultas Ekonomi dan Bisnis Islam (FEBI)', 'Ekonomi Syariah', 'ESY'],
      ['Fakultas Ekonomi dan Bisnis Islam (FEBI)', 'Perbankan Syariah', 'PBS'],
      ['Fakultas Ekonomi dan Bisnis Islam (FEBI)', 'Akuntansi Syariah', 'AKS'],
      ['Fakultas Ekonomi dan Bisnis Islam (FEBI)', 'Manajemen Bisnis Syariah', 'MBS'],
      ['Fakultas Ushuluddin dan Adab (FUA)', 'Ilmu Al-Qur\'an dan Tafsir', 'IAT'],
      ['Fakultas Ushuluddin dan Adab (FUA)', 'Ilmu Hadis', 'ILHA'],
      ['Fakultas Ushuluddin dan Adab (FUA)', 'Aqidah dan Filsafat Islam', 'AFI'],
      ['Fakultas Ushuluddin dan Adab (FUA)', 'Sejarah Peradaban Islam', 'SPI'],
      ['Fakultas Dakwah dan Komunikasi Islam (FDKI)', 'Komunikasi dan Penyiaran Islam', 'KPI'],
      ['Fakultas Dakwah dan Komunikasi Islam (FDKI)', 'Bimbingan Konseling Islam', 'BKI'],
      ['Fakultas Sains dan Teknologi / Siber', 'Informatika', 'INF'],
      ['Fakultas Sains dan Teknologi / Siber', 'Sistem Informasi', 'SIF'],
      ['Fakultas Sains dan Teknologi / Siber', 'Teknologi Informasi', 'TI'],
      ['Pascasarjana', 'Magister Pendidikan Agama Islam', 'MPAI'],
      ['Lintas Program Studi', 'Umum / Lintas Prodi', 'UMUM'],
    ];

    const insertProgram = db.prepare(
      'INSERT INTO study_programs (faculty, name, code, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const [faculty, name, code] of programs) {
      insertProgram.run(faculty, name, code, now);
    }
  }

  // 3. Categories (All 8 major academic fields and exact subfields from Section D)
  const categoriesCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (categoriesCount === 0) {
    const categoriesData: Array<{ name: string; subfields: string[]; description: string }> = [
      {
        name: 'Pendidikan dan Keguruan',
        subfields: [
          'Manajemen Pendidikan Islam',
          'Administrasi Pendidikan',
          'Psikologi Pendidikan',
          'Kepemimpinan Pendidikan',
          'Kurikulum dan Pembelajaran',
          'Evaluasi Pendidikan',
          'Teknologi Pendidikan',
          'Pendidikan Guru Madrasah Ibtidaiyah',
          'Pendidikan Islam Anak Usia Dini',
          'Bimbingan dan Konseling Pendidikan',
        ],
        description:
          'Koleksi literatur kependidikan, manajemen madrasah, psikologi belajar, evaluasi, dan pedagogi siber.',
      },
      {
        name: 'Studi Keislaman',
        subfields: [
          "Al-Qur'an dan Tafsir",
          'Hadis',
          'Fikih dan Ushul Fikih',
          'Akidah dan Akhlak',
          'Sejarah Peradaban Islam',
          'Pemikiran Islam',
          'Tasawuf',
          'Bahasa Arab',
        ],
        description:
          'Khazanah keilmuan Islam klasik dan kontemporer meliputi tafsir, hadis, ushul fikih, tasawuf, dan bahasa Arab.',
      },
      {
        name: 'Syariah dan Hukum',
        subfields: [
          'Hukum Islam',
          'Hukum Keluarga Islam',
          'Hukum Ekonomi Syariah',
          'Hukum Perdata dan Pidana',
          'Peradilan Agama',
        ],
        description:
          'Referensi ilmu hukum syariah, fiqh muamalah, perundang-undangan nasional, dan praktik peradilan agama.',
      },
      {
        name: 'Ekonomi dan Bisnis',
        subfields: [
          'Manajemen',
          'Akuntansi',
          'Ekonomi Syariah',
          'Perbankan Syariah',
          'Kewirausahaan',
          'Pemasaran',
          'Manajemen Sumber Daya Manusia',
        ],
        description:
          'Kajian ekonomi Islam, perbankan syariah, akuntansi, manajemen strategis, dan kewirausahaan.',
      },
      {
        name: 'Ushuluddin, Adab, dan Dakwah',
        subfields: [
          'Filsafat Islam',
          'Sosiologi Agama',
          'Ilmu Komunikasi',
          'Jurnalistik',
          'Sejarah Islam',
          'Bahasa dan Sastra',
        ],
        description:
          'Literatur filsafat Islam, sosiologi masyarakat beragama, komunikasi penyiaran Islam, serta bahasa dan sastra.',
      },
      {
        name: 'Teknologi Informasi',
        subfields: [
          'Sistem Informasi',
          'Teknologi Informasi',
          'Pemrograman',
          'Basis Data',
          'Kecerdasan Buatan',
          'Literasi Digital',
        ],
        description:
          'Referensi rekayasa perangkat lunak, arsitektur basis data, kecerdasan buatan, dan literasi digital kampus siber.',
      },
      {
        name: 'Pengetahuan Umum',
        subfields: [
          'Bahasa Indonesia dan Inggris',
          'Kamus dan Ensiklopedia',
          'Metodologi Penelitian',
          'Statistik',
          'Psikologi Umum',
          'Filsafat',
          'Sejarah Dunia',
        ],
        description:
          'Karya rujukan umum, metodologi riset kualitatif dan kuantitatif, statistika terapan, serta ensiklopedia ilmiah.',
      },
      {
        name: 'Koleksi Karya Ilmiah',
        subfields: [
          'Skripsi',
          'Tesis',
          'Disertasi',
          'Jurnal Ilmiah',
          'Prosiding',
          'Laporan Penelitian',
        ],
        description:
          'Repositori cetak karya ilmiah sivitas akademika berupa skripsi, tesis, disertasi, prosiding, dan laporan riset.',
      },
    ];

    const insertCat = db.prepare(
      'INSERT INTO categories (name, subfields_json, description, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const c of categoriesData) {
      insertCat.run(c.name, JSON.stringify(c.subfields), c.description, now);
    }
  }

  // 4. Books (24 comprehensive scholarly books across all 8 categories)
  const booksCount = (db.prepare('SELECT COUNT(*) as c FROM books').get() as { c: number }).c;
  if (booksCount === 0) {
    const catRows = db.prepare('SELECT id, name FROM categories').all() as Array<{ id: number; name: string }>;
    const catId = (name: string) => catRows.find((r) => r.name === name)?.id ?? 1;

    const COVERS = {
      pendidikan: '/src/assets/images/cover_pendidikan_islam_1797129585034.jpg',
      keislaman: '/src/assets/images/cover_studi_keislaman_1797129584588.jpg',
      syariah: '/src/assets/images/cover_syariah_ekonomi_1797129584981.jpg',
      ti: '/src/assets/images/cover_teknologi_informasi_1797129586453.jpg',
      ilmiah: '/src/assets/images/cover_karya_ilmiah_1797129585781.jpg',
    };

    const sampleBooks: Array<{
      book_code: string;
      isbn: string;
      title: string;
      author: string;
      publisher: string;
      publish_year: number;
      category: string;
      subfield: string;
      study_program: string;
      classification_no: string;
      shelf_location: string;
      total_stock: number;
      cover_image: string;
      description: string;
      borrow_count: number;
    }> = [
      {
        book_code: 'BK-PK-001',
        isbn: '978-602-425-812-4',
        title: 'Manajemen Pendidikan Islam di Era Transformasi Digital',
        author: 'Prof. Dr. H. Muhaimin, M.A.',
        publisher: 'Rajawali Pers',
        publish_year: 2024,
        category: 'Pendidikan dan Keguruan',
        subfield: 'Manajemen Pendidikan Islam',
        study_program: 'Manajemen Pendidikan Islam',
        classification_no: '371.2 MUH m',
        shelf_location: 'Rak A-01',
        total_stock: 6,
        cover_image: COVERS.pendidikan,
        description:
          'Membahas tata kelola lembaga pendidikan Islam berbasis sistem informasi, kepemimpinan mutu madrasah, dan strategi pembelajaran jarak jauh.',
        borrow_count: 42,
      },
      {
        book_code: 'BK-PK-002',
        isbn: '978-623-231-409-2',
        title: 'Psikologi Pendidikan dan Dinamika Belajar Mahasiswa',
        author: 'Dr. Hj. Siti Khadijah, M.Pd.',
        publisher: 'Pustaka Cendekia Cirebon',
        publish_year: 2025,
        category: 'Pendidikan dan Keguruan',
        subfield: 'Psikologi Pendidikan',
        study_program: 'Bimbingan dan Konseling Pendidikan Islam',
        classification_no: '370.15 SIT p',
        shelf_location: 'Rak A-02',
        total_stock: 5,
        cover_image: COVERS.pendidikan,
        description:
          'Kajian komprehensif teori kognitif, motivasi intrinsik, dan pendampingan konseling akademik pada lingkungan perguruan tinggi siber.',
        borrow_count: 31,
      },
      {
        book_code: 'BK-PK-003',
        isbn: '978-602-798-311-5',
        title: 'Desain Kurikulum dan Evaluasi Pembelajaran Berbasis Outcome',
        author: 'Dr. Rahmat Hidayat, M.Ag.',
        publisher: 'Alfabeta',
        publish_year: 2023,
        category: 'Pendidikan dan Keguruan',
        subfield: 'Kurikulum dan Pembelajaran',
        study_program: 'Pendidikan Agama Islam',
        classification_no: '375.001 RAH d',
        shelf_location: 'Rak A-03',
        total_stock: 4,
        cover_image: COVERS.pendidikan,
        description:
          'Panduan penyusunan perangkat ajar berbasis Capaian Pembelajaran Lulusan, asesmen otentik, serta rubrik evaluasi pembelajaran.',
        borrow_count: 25,
      },
      {
        book_code: 'BK-PK-004',
        isbn: '978-623-544-112-8',
        title: 'Pedagogi Kreatif untuk Pendidikan Guru Madrasah Ibtidaiyah',
        author: 'Dra. Nurhayati Kusuma, M.Pd.I.',
        publisher: 'Kencana Prenada',
        publish_year: 2024,
        category: 'Pendidikan dan Keguruan',
        subfield: 'Pendidikan Guru Madrasah Ibtidaiyah',
        study_program: 'Pendidikan Guru Madrasah Ibtidaiyah',
        classification_no: '372.1 NUR p',
        shelf_location: 'Rak A-04',
        total_stock: 5,
        cover_image: COVERS.pendidikan,
        description:
          'Strategi pengajaran tematik integratif, literasi dasar anak madrasah, dan pengembangan media ajar interaktif.',
        borrow_count: 19,
      },
      {
        book_code: 'BK-SK-001',
        isbn: '978-602-890-541-1',
        title: "Metodologi Tafsir Al-Qur'an Kontemporer dan Maqashidi",
        author: 'Prof. Dr. H. Abdul Mustaqim, M.Ag.',
        publisher: 'LKiS Yogyakarta',
        publish_year: 2024,
        category: 'Studi Keislaman',
        subfield: "Al-Qur'an dan Tafsir",
        study_program: "Ilmu Al-Qur'an dan Tafsir",
        classification_no: '297.122 ABD m',
        shelf_location: 'Rak B-01',
        total_stock: 6,
        cover_image: COVERS.keislaman,
        description:
          'Menelaah pendekatan tafsir tematik, kontekstual, dan maqashid syariah dalam menjawab isu kemasyarakatan modern.',
        borrow_count: 48,
      },
      {
        book_code: 'BK-SK-002',
        isbn: '978-979-421-889-3',
        title: 'Ulumul Hadis: Kritik Sanad, Matan, dan Pemahaman Kontekstual',
        author: 'Dr. H. Ahmad Lutfi Fathullah',
        publisher: 'Gema Insani Akademik',
        publish_year: 2023,
        category: 'Studi Keislaman',
        subfield: 'Hadis',
        study_program: 'Ilmu Hadis',
        classification_no: '297.124 AHM u',
        shelf_location: 'Rak B-02',
        total_stock: 4,
        cover_image: COVERS.keislaman,
        description:
          'Membahas kaidah kesahihan sanad dan matan hadis serta metode takhrij digital untuk peneliti studi keislaman.',
        borrow_count: 28,
      },
      {
        book_code: 'BK-SK-003',
        isbn: '978-623-712-304-9',
        title: 'Sejarah Peradaban Islam Nusantara dan Jejak Kesultanan Cirebon',
        author: 'Dr. H. Dudung Abdurrahman, M.Hum.',
        publisher: 'UINSSC Press',
        publish_year: 2025,
        category: 'Studi Keislaman',
        subfield: 'Sejarah Peradaban Islam',
        study_program: 'Sejarah Peradaban Islam',
        classification_no: '297.09 DUD s',
        shelf_location: 'Rak B-03',
        total_stock: 7,
        cover_image: COVERS.keislaman,
        description:
          'Rekonstruksi historis dakwah Syekh Syarif Hidayatullah, naskah klasik pesisir utara Jawa, dan tradisi intelektual Cirebon.',
        borrow_count: 56,
      },
      {
        book_code: 'BK-SK-004',
        isbn: '978-602-118-902-7',
        title: 'Qawaid Fiqhiyyah dan Ushul Fikih Terapan',
        author: 'Dr. K.H. Jamaluddin Malik, M.A.',
        publisher: 'Pustaka Setia',
        publish_year: 2022,
        category: 'Studi Keislaman',
        subfield: 'Fikih dan Ushul Fikih',
        study_program: 'Pendidikan Agama Islam',
        classification_no: '297.14 JAM q',
        shelf_location: 'Rak B-04',
        total_stock: 5,
        cover_image: COVERS.keislaman,
        description:
          'Pengantar kaidah-kaidah fikih induk dan aplikasinya dalam penetapan hukum kontemporer.',
        borrow_count: 34,
      },
      {
        book_code: 'BK-SH-001',
        isbn: '978-602-318-774-2',
        title: 'Hukum Ekonomi Syariah dalam Transaksi Keuangan Digital',
        author: 'Prof. Dr. H. Fathurrahman Djamil, M.A.',
        publisher: 'Sinar Grafika',
        publish_year: 2025,
        category: 'Syariah dan Hukum',
        subfield: 'Hukum Ekonomi Syariah',
        study_program: 'Hukum Ekonomi Syariah',
        classification_no: '340.59 FAT h',
        shelf_location: 'Rak C-01',
        total_stock: 5,
        cover_image: COVERS.syariah,
        description:
          'Analisis akad muamalah pada layanan fintech syariah, e-commerce halal, dan fatwa Dewan Syariah Nasional.',
        borrow_count: 39,
      },
      {
        book_code: 'BK-SH-002',
        isbn: '978-623-102-665-1',
        title: 'Hukum Keluarga Islam dan Dinamika Peradilan Agama di Indonesia',
        author: 'Dr. Hj. Amalia Zuhra, S.H., M.H.',
        publisher: 'Kencana',
        publish_year: 2024,
        category: 'Syariah dan Hukum',
        subfield: 'Hukum Keluarga Islam',
        study_program: 'Hukum Keluarga Islam',
        classification_no: '346.015 AMA h',
        shelf_location: 'Rak C-02',
        total_stock: 4,
        cover_image: COVERS.syariah,
        description:
          'Pembahasan Kompilasi Hukum Islam, hukum perkawinan, waris Islam, dan mediasi perkara di Peradilan Agama.',
        borrow_count: 22,
      },
      {
        book_code: 'BK-SH-003',
        isbn: '978-602-984-219-6',
        title: 'Pengantar Hukum Perdata dan Pidana Indonesia',
        author: 'Dr. Bambang Sutiyoso, S.H., M.Hum.',
        publisher: 'UII Press',
        publish_year: 2023,
        category: 'Syariah dan Hukum',
        subfield: 'Hukum Perdata dan Pidana',
        study_program: 'Hukum Tata Negara Islam',
        classification_no: '345.598 BAM p',
        shelf_location: 'Rak C-03',
        total_stock: 3,
        cover_image: COVERS.syariah,
        description:
          'Buku ajar dasar sistem hukum perdata, perikatan, serta asas-asas hukum pidana positif di Indonesia.',
        borrow_count: 17,
      },
      {
        book_code: 'BK-EB-001',
        isbn: '978-602-455-908-0',
        title: 'Manajemen Perbankan Syariah dan Manajemen Risiko Pembiayaan',
        author: 'Dr. Veithzal Rivai, M.B.A.',
        publisher: 'RajaGrafindo Persada',
        publish_year: 2024,
        category: 'Ekonomi dan Bisnis',
        subfield: 'Perbankan Syariah',
        study_program: 'Perbankan Syariah',
        classification_no: '332.1 VEI m',
        shelf_location: 'Rak D-01',
        total_stock: 6,
        cover_image: COVERS.syariah,
        description:
          'Membahas penghimpunan dana syariah, pembiayaan murabahah-musyarakah, serta mitigasi risiko pembiayaan perbankan.',
        borrow_count: 45,
      },
      {
        book_code: 'BK-EB-002',
        isbn: '978-623-391-120-5',
        title: 'Akuntansi Syariah: Standar PSAK dan Pelaporan Entitas Halal',
        author: 'Prof. Dr. Sri Nurhayati, M.Si., Ak.',
        publisher: 'Salemba Empat',
        publish_year: 2025,
        category: 'Ekonomi dan Bisnis',
        subfield: 'Akuntansi',
        study_program: 'Akuntansi Syariah',
        classification_no: '657.09 SRI a',
        shelf_location: 'Rak D-02',
        total_stock: 5,
        cover_image: COVERS.syariah,
        description:
          'Implementasi akuntansi zakat, wakaf, dan transaksi syariah sesuai standar akuntansi keuangan terkini.',
        borrow_count: 29,
      },
      {
        book_code: 'BK-EB-003',
        isbn: '978-602-671-334-8',
        title: 'Kewirausahaan Sosial dan Pemasaran Digital Berbasis Etika Bisnis',
        author: 'Dr. Hendra Gunawan, S.E., M.M.',
        publisher: 'Andi Offset',
        publish_year: 2024,
        category: 'Ekonomi dan Bisnis',
        subfield: 'Kewirausahaan',
        study_program: 'Manajemen Bisnis Syariah',
        classification_no: '658.42 HEN k',
        shelf_location: 'Rak D-03',
        total_stock: 4,
        cover_image: COVERS.syariah,
        description:
          'Strategi membangun usaha rintisan sosial, riset pasar digital, dan pengelolaan sumber daya manusia yang berkelanjutan.',
        borrow_count: 21,
      },
      {
        book_code: 'BK-UA-001',
        isbn: '978-602-529-114-2',
        title: 'Filsafat Islam: Dari Al-Kindi hingga Pemikiran Nusantara',
        author: 'Prof. Dr. H. Hasyimsyah Nasution, M.A.',
        publisher: 'Mizan Pustaka',
        publish_year: 2023,
        category: 'Ushuluddin, Adab, dan Dakwah',
        subfield: 'Filsafat Islam',
        study_program: 'Aqidah dan Filsafat Islam',
        classification_no: '181.07 HAS f',
        shelf_location: 'Rak E-01',
        total_stock: 4,
        cover_image: COVERS.keislaman,
        description:
          'Menelusuri pemikiran rasional filosof Muslim klasik, metafisika hikmah mutaaliyah, dan dialektika filsafat modern.',
        borrow_count: 26,
      },
      {
        book_code: 'BK-UA-002',
        isbn: '978-623-412-093-6',
        title: 'Ilmu Komunikasi Profetik dan Jurnalisme Warga di Ruang Siber',
        author: 'Dr. Asep Saeful Muhtadi, M.A.',
        publisher: 'Simbiosa Rekatama',
        publish_year: 2025,
        category: 'Ushuluddin, Adab, dan Dakwah',
        subfield: 'Ilmu Komunikasi',
        study_program: 'Komunikasi dan Penyiaran Islam',
        classification_no: '302.2 ASE i',
        shelf_location: 'Rak E-02',
        total_stock: 5,
        cover_image: COVERS.keislaman,
        description:
          'Konsep etika komunikasi dakwah di media sosial, verifikasi fakta jurnalistik, dan strategi penyiaran publik.',
        borrow_count: 33,
      },
      {
        book_code: 'BK-TI-001',
        isbn: '978-623-013-882-9',
        title: 'Arsitektur Sistem Informasi dan Perancangan Basis Data Relasional',
        author: 'Dr. Ir. Rina Kurniawati, M.Kom.',
        publisher: 'Informatika Bandung',
        publish_year: 2025,
        category: 'Teknologi Informasi',
        subfield: 'Basis Data',
        study_program: 'Sistem Informasi',
        classification_no: '005.74 RIN a',
        shelf_location: 'Rak F-01',
        total_stock: 6,
        cover_image: COVERS.ti,
        description:
          'Pembahasan mendalam normalisasi skema relasional, integritas referensial foreign key, optimasi indeks, dan transaksi ACID.',
        borrow_count: 51,
      },
      {
        book_code: 'BK-TI-002',
        isbn: '978-623-801-447-3',
        title: 'Kecerdasan Buatan dan Pemelajaran Mesin untuk Riset Akademik',
        author: 'Dr. Fajar Nugroho, S.Kom., M.T.',
        publisher: 'Andi Publisher',
        publish_year: 2026,
        category: 'Teknologi Informasi',
        subfield: 'Kecerdasan Buatan',
        study_program: 'Informatika',
        classification_no: '006.3 FAJ k',
        shelf_location: 'Rak F-02',
        total_stock: 5,
        cover_image: COVERS.ti,
        description:
          'Konsep machine learning, pemrosesan bahasa alami untuk teks keislaman, dan etika pemanfaatan AI di perguruan tinggi.',
        borrow_count: 64,
      },
      {
        book_code: 'BK-TI-003',
        isbn: '978-602-623-518-0',
        title: 'Rekayasa Pemrograman Web Modern dengan TypeScript',
        author: 'Budi Santoso, M.Cs.',
        publisher: 'Elex Media Komputindo',
        publish_year: 2025,
        category: 'Teknologi Informasi',
        subfield: 'Pemrograman',
        study_program: 'Teknologi Informasi',
        classification_no: '005.13 BUD r',
        shelf_location: 'Rak F-03',
        total_stock: 4,
        cover_image: COVERS.ti,
        description:
          'Membangun aplikasi web terstruktur dengan TypeScript, arsitektur REST API aman, dan pengujian otomatis.',
        borrow_count: 37,
      },
      {
        book_code: 'BK-PU-001',
        isbn: '978-979-769-812-0',
        title: 'Metodologi Penelitian Kuantitatif, Kualitatif, dan R&D',
        author: 'Prof. Dr. Sugiyono',
        publisher: 'Alfabeta',
        publish_year: 2024,
        category: 'Pengetahuan Umum',
        subfield: 'Metodologi Penelitian',
        study_program: 'Umum / Lintas Prodi',
        classification_no: '001.42 SUG m',
        shelf_location: 'Rak G-01',
        total_stock: 8,
        cover_image: COVERS.pendidikan,
        description:
          'Rujukan utama penyusunan proposal skripsi, tesis, dan disertasi dengan rancangan instrumen dan teknik analisis data.',
        borrow_count: 72,
      },
      {
        book_code: 'BK-PU-002',
        isbn: '978-602-217-445-1',
        title: 'Statistika Terapan untuk Ilmu Sosial dan Pendidikan',
        author: 'Dr. Ridwan Abdullah, M.Si.',
        publisher: 'Bumi Aksara',
        publish_year: 2023,
        category: 'Pengetahuan Umum',
        subfield: 'Statistik',
        study_program: 'Tadris Matematika',
        classification_no: '519.5 RID s',
        shelf_location: 'Rak G-02',
        total_stock: 5,
        cover_image: COVERS.ti,
        description:
          'Panduan uji hipotesis parametrik dan non-parametrik, regresi linear berganda, dan interpretasi hasil riset.',
        borrow_count: 35,
      },
      {
        book_code: 'BK-KI-001',
        isbn: 'ISSN-2721-9045',
        title: 'Jurnal Pendidikan Siber & Transformasi Keislaman Vol. 8',
        author: 'Tim Redaksi LP2M UINSSC',
        publisher: 'LP2M UIN Siber Syekh Nurjati Cirebon',
        publish_year: 2026,
        category: 'Koleksi Karya Ilmiah',
        subfield: 'Jurnal Ilmiah',
        study_program: 'Magister Pendidikan Agama Islam',
        classification_no: '050.959 UIN j',
        shelf_location: 'Rak H-01',
        total_stock: 3,
        cover_image: COVERS.ilmiah,
        description:
          'Kumpulan artikel riset terakreditasi mengenai inovasi pembelajaran jarak jauh, moderasi beragama, dan literasi digital.',
        borrow_count: 18,
      },
      {
        book_code: 'BK-KI-002',
        isbn: '978-623-990-101-4',
        title: 'Prosiding Konferensi Nasional Integrasi Sains dan Studi Islam',
        author: 'Senat Akademik UINSSC',
        publisher: 'UINSSC Press',
        publish_year: 2025,
        category: 'Koleksi Karya Ilmiah',
        subfield: 'Prosiding',
        study_program: 'Umum / Lintas Prodi',
        classification_no: '001.2 UIN p',
        shelf_location: 'Rak H-02',
        total_stock: 4,
        cover_image: COVERS.ilmiah,
        description:
          'Himpunan makalah ilmiah lintas fakultas dalam forum tahunan integrasi keilmuan dan teknologi informasi.',
        borrow_count: 14,
      },
      {
        book_code: 'BK-KI-003',
        isbn: 'REPO-THESIS-2025',
        title: 'Tesis: Model Layanan Perpustakaan Siber Terpadu di Perguruan Tinggi',
        author: 'Nadia Kartika Putri, M.Pd.',
        publisher: 'Repositori Pascasarjana UINSSC',
        publish_year: 2025,
        category: 'Koleksi Karya Ilmiah',
        subfield: 'Tesis',
        study_program: 'Magister Pendidikan Agama Islam',
        classification_no: '378.242 NAD m',
        shelf_location: 'Rak H-03',
        total_stock: 2,
        cover_image: COVERS.ilmiah,
        description:
          'Laporan penelitian tesis mengenai efektivitas otomasi sirkulasi pustaka digital dan kepuasan pemustaka jarak jauh.',
        borrow_count: 16,
      },
    ];

    const insertBook = db.prepare(`
      INSERT INTO books (
        book_code, isbn, title, author, publisher, publish_year,
        category_id, subfield, study_program, classification_no, shelf_location,
        total_stock, available_stock, cover_image, description, borrow_count,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const b of sampleBooks) {
      insertBook.run(
        b.book_code,
        b.isbn,
        b.title,
        b.author,
        b.publisher,
        b.publish_year,
        catId(b.category),
        b.subfield,
        b.study_program,
        b.classification_no,
        b.shelf_location,
        b.total_stock,
        b.total_stock,
        b.cover_image,
        b.description,
        b.borrow_count,
        now,
        now
      );
    }
  }
}
