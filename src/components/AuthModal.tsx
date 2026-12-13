import React, { useEffect, useMemo, useState } from 'react';
import { Lock, ShieldCheck, UserPlus, X } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { StudyProgramItem, UserProfile } from '../types.ts';
import { UniversityLogo } from './UniversityLogo.tsx';

export type AuthModalTab = 'login' | 'register_mahasiswa' | 'register_dosen';

interface AuthModalProps {
  open: boolean;
  initialTab?: AuthModalTab;
  logoUrl?: string | null;
  studyPrograms: StudyProgramItem[];
  onClose: () => void;
  onSuccess: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialTab = 'login',
  logoUrl,
  studyPrograms,
  onClose,
  onSuccess,
}) => {
  const [tab, setTab] = useState<AuthModalTab>(initialTab);
  const [loginPortal, setLoginPortal] = useState<'member' | 'admin'>('member');
  const [adminStatus, setAdminStatus] = useState<{
    adminClaimed: boolean;
    envPasscodeConfigured: boolean;
  }>({ adminClaimed: true, envPasscodeConfigured: false });

  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');

  // Registration & Admin claim fields
  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [faculty, setFaculty] = useState('');
  const [studyProgram, setStudyProgram] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const faculties = useMemo(
    () => Array.from(new Set(studyPrograms.map((sp) => sp.faculty))),
    [studyPrograms]
  );

  const filteredPrograms = useMemo(() => {
    if (!faculty) return studyPrograms;
    return studyPrograms.filter((sp) => sp.faculty === faculty);
  }, [studyPrograms, faculty]);

  useEffect(() => {
    setTab(initialTab);
    setError(null);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    apiRequest<{ adminClaimed: boolean; envPasscodeConfigured: boolean }>(
      '/api/auth/admin-status'
    )
      .then((res) => setAdminStatus(res))
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (faculties.length > 0 && !faculty) {
      setFaculty(faculties[0]);
    }
  }, [faculties, faculty]);

  useEffect(() => {
    if (filteredPrograms.length > 0 && !filteredPrograms.some((p) => p.name === studyProgram)) {
      setStudyProgram(filteredPrograms[0].name);
    }
  }, [filteredPrograms, studyProgram]);

  if (!open) return null;

  const showAdminFirstRunClaim =
    tab === 'login' &&
    loginPortal === 'admin' &&
    !adminStatus.adminClaimed &&
    !adminStatus.envPasscodeConfigured;

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          account,
          password,
          expected_portal: loginPortal,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminClaimSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; token: string }>(
        '/api/auth/admin-claim',
        {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName,
            identifier,
            email,
            phone,
            password: regPassword,
            confirm_password: confirmPassword,
          }),
        }
      );
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktivasi akun admin.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const role = tab === 'register_mahasiswa' ? 'mahasiswa' : 'dosen';
    try {
      const res = await apiRequest<{ user: UserProfile; token: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          role,
          full_name: fullName,
          identifier,
          faculty,
          study_program: studyProgram,
          email,
          phone,
          password: regPassword,
          confirm_password: confirmPassword,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#082E1F]/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#0D5C3B]/20 bg-[#FFFFFF] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EDE8DC] px-6 py-4">
          <div className="flex items-center gap-3">
            <UniversityLogo logoUrl={logoUrl} size="sm" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#082E1F]">
                Akses PUSTAKARA UINSSC
              </h2>
              <p className="text-xs text-[#57685F]">
                Sistem Informasi Perpustakaan UIN Siber Syekh Nurjati Cirebon
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#57685F] hover:bg-[#FAF8F3] hover:text-[#082E1F]"
            aria-label="Tutup jendela akses"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented Auth Tabs */}
        <div className="border-b border-[#EDE8DC] bg-[#FAF8F3] px-6 pt-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`border-b-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === 'login'
                  ? 'border-[#0D5C3B] text-[#0D5C3B]'
                  : 'border-transparent text-[#57685F] hover:text-[#082E1F]'
              }`}
            >
              Masuk Akun
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register_mahasiswa');
                setError(null);
              }}
              className={`border-b-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === 'register_mahasiswa'
                  ? 'border-[#0D5C3B] text-[#0D5C3B]'
                  : 'border-transparent text-[#57685F] hover:text-[#082E1F]'
              }`}
            >
              Daftar Mahasiswa
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register_dosen');
                setError(null);
              }}
              className={`border-b-2 px-3 py-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === 'register_dosen'
                  ? 'border-[#0D5C3B] text-[#0D5C3B]'
                  : 'border-transparent text-[#57685F] hover:text-[#082E1F]'
              }`}
            >
              Daftar Dosen
            </button>
          </div>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
              {error}
            </div>
          )}

          {tab === 'login' && (
            <div>
              <div className="mb-5 flex rounded-lg bg-[#F4F0E6] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setLoginPortal('member');
                    setError(null);
                  }}
                  className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                    loginPortal === 'member'
                      ? 'bg-[#FFFFFF] text-[#082E1F] shadow-sm'
                      : 'text-[#57685F] hover:text-[#082E1F]'
                  }`}
                >
                  Mahasiswa / Dosen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginPortal('admin');
                    setError(null);
                  }}
                  className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                    loginPortal === 'admin'
                      ? 'bg-[#FFFFFF] text-[#082E1F] shadow-sm'
                      : 'text-[#57685F] hover:text-[#082E1F]'
                  }`}
                >
                  Admin / Pustakawan
                </button>
              </div>

              {showAdminFirstRunClaim ? (
                <form onSubmit={handleAdminClaimSubmit} className="space-y-4">
                  <div className="rounded-lg border border-[#C59B27]/40 bg-[#F9F3E1] p-3.5 text-xs text-[#6B500B]">
                    <div className="flex items-center gap-2 font-semibold text-[#082E1F]">
                      <ShieldCheck className="h-4 w-4 text-[#9B7716]" />
                      <span>Aktivasi Pengelola Utama (Pertama Kali)</span>
                    </div>
                    <p className="mt-1 leading-relaxed">
                      Akun Admin/Pustakawan tidak tersedia pada pendaftaran umum. Tetapkan kredensial
                      pengelola utama perpustakaan untuk mengunci akses admin.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Nama Lengkap Pustakawan Utama
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Dr. H. Ahmad Syafi'i, M.Hum."
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        NIP / ID Pegawai
                      </label>
                      <input
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="197804122005011002"
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Nomor HP
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="081234567890"
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Email Resmi Pustakawan
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="pustakawan@uinssc.ac.id"
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Password (min. 8 karakter)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Konfirmasi Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D5C3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#082E1F] disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>{loading ? 'Menyimpan...' : 'Aktifkan & Masuk sebagai Admin'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                      {loginPortal === 'admin'
                        ? 'Email Resmi atau NIP Admin'
                        : 'Email Aktif, NIM, atau NIP/NIDN'}
                    </label>
                    <input
                      type="text"
                      required
                      value={account}
                      onChange={(e) => setAccount(e.target.value)}
                      placeholder={
                        loginPortal === 'admin'
                          ? 'pustakawan@uinssc.ac.id'
                          : 'mahasiswa@uinssc.ac.id / 23081001'
                      }
                      className="w-full rounded-lg border border-[#D8D0C0] px-3.5 py-2.5 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password Anda"
                      className="w-full rounded-lg border border-[#D8D0C0] px-3.5 py-2.5 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    />
                  </div>

                  {loginPortal === 'admin' && (
                    <p className="text-xs text-[#57685F]">
                      Akun Admin/Pustakawan dikelola khusus oleh pengelola utama dan tidak dapat
                      didaftarkan melalui formulir umum.
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D5C3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#082E1F] disabled:opacity-60"
                  >
                    <Lock className="h-4 w-4" />
                    <span>{loading ? 'Memverifikasi...' : 'Masuk ke Dashboard'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {(tab === 'register_mahasiswa' || tab === 'register_dosen') && (
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={
                      tab === 'register_mahasiswa'
                        ? 'Contoh: Muhammad Irfan Hakim'
                        : 'Contoh: Dr. Hj. Rahmawati, M.Ag.'
                    }
                    className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                    {tab === 'register_mahasiswa' ? 'NIM' : 'NIP atau NIDN'}
                  </label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      tab === 'register_mahasiswa' ? '2308104001' : '198506152015032001'
                    }
                    className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                    Nomor HP
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                    Fakultas
                  </label>
                  <select
                    required
                    value={faculty}
                    onChange={(e) => setFaculty(e.target.value)}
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
                    required
                    value={studyProgram}
                    onChange={(e) => setStudyProgram(e.target.value)}
                    className="w-full rounded-lg border border-[#D8D0C0] bg-white px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  >
                    {filteredPrograms.map((sp) => (
                      <option key={sp.id} value={sp.name}>
                        {sp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                    Email Aktif
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@uinssc.ac.id"
                    className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                    Password (min. 6 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                    Konfirmasi Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D5C3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#082E1F] disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" />
                <span>
                  {loading
                    ? 'Mendaftarkan...'
                    : tab === 'register_mahasiswa'
                    ? 'Daftar sebagai Mahasiswa'
                    : 'Daftar sebagai Dosen'}
                </span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
