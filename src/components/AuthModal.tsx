import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, KeyRound, Lock, ShieldCheck, UserPlus, X } from 'lucide-react';
import {
  claimAdmin,
  getAdminStatus,
  loginUser,
  registerMember,
  resetPasswordWithPin,
} from '../lib/localStore.ts';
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
  const [resetMode, setResetMode] = useState(false);
  const [adminStatus, setAdminStatus] = useState<{
    adminClaimed: boolean;
    envPasscodeConfigured: boolean;
  }>({ adminClaimed: true, envPasscodeConfigured: false });
  const [loadingAdminStatus, setLoadingAdminStatus] = useState(false);

  // Login fields
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');

  // Registration & Admin claim fields
  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [faculty, setFaculty] = useState('');
  const [studyProgram, setStudyProgram] = useState('');
  const [recoveryPin, setRecoveryPin] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Reset password fields
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetPin, setResetPin] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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
    setResetMode(false);
    setError(null);
    setSuccessMsg(null);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadingAdminStatus(true);
    getAdminStatus()
      .then((status) => {
        if (active) setAdminStatus(status);
      })
      .catch(() => {
        if (active) setAdminStatus({ adminClaimed: true, envPasscodeConfigured: false });
      })
      .finally(() => {
        if (active) setLoadingAdminStatus(false);
      });
    return () => {
      active = false;
    };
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
    !resetMode &&
    !loadingAdminStatus &&
    !adminStatus.adminClaimed &&
    !adminStatus.envPasscodeConfigured;

  function sanitizePinInput(raw: string): string {
    return raw.replace(/\D/g, '').slice(0, 6);
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const loggedInUser = await loginUser({
        account,
        password,
        expected_portal: loginPortal,
      });
      onSuccess(loggedInUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk.');
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminClaimSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const adminUser = await claimAdmin({
        full_name: fullName,
        identifier,
        recovery_pin: recoveryPin,
        password: regPassword,
        confirm_password: confirmPassword,
      });
      onSuccess(adminUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktivasi akun admin.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    const role = tab === 'register_mahasiswa' ? 'mahasiswa' : 'dosen';
    try {
      const memberUser = await registerMember({
        role,
        full_name: fullName,
        identifier,
        faculty,
        study_program: studyProgram,
        recovery_pin: recoveryPin,
        password: regPassword,
        confirm_password: confirmPassword,
      });
      onSuccess(memberUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftar.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      await resetPasswordWithPin({
        identifier: resetIdentifier,
        recovery_pin: resetPin,
        new_password: resetNewPassword,
        confirm_password: resetConfirmPassword,
        expected_portal: loginPortal,
      });
      setAccount(resetIdentifier.trim());
      setPassword('');
      setResetPin('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setResetMode(false);
      setSuccessMsg(
        'Kata sandi berhasil diperbarui. Silakan masuk menggunakan kata sandi baru Anda.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengatur ulang kata sandi.');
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
                setResetMode(false);
                setError(null);
                setSuccessMsg(null);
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
                setResetMode(false);
                setError(null);
                setSuccessMsg(null);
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
                setResetMode(false);
                setError(null);
                setSuccessMsg(null);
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
          {successMsg && (
            <div className="mb-4 rounded-lg border border-[#0D5C3B]/30 bg-[#EBF4EF] px-4 py-3 text-xs font-medium text-[#082E1F]">
              {successMsg}
            </div>
          )}

          {tab === 'login' && (
            <div>
              <div className="mb-5 flex rounded-lg bg-[#F4F0E6] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setLoginPortal('member');
                    setResetMode(false);
                    setError(null);
                    setSuccessMsg(null);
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
                    setResetMode(false);
                    setError(null);
                    setSuccessMsg(null);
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

              {resetMode ? (
                <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                  <div className="rounded-lg border border-[#0D5C3B]/20 bg-[#F4F8F5] p-3.5 text-xs text-[#2D4A3A]">
                    <div className="flex items-center gap-2 font-semibold text-[#082E1F]">
                      <KeyRound className="h-4 w-4 text-[#0D5C3B]" />
                      <span>
                        Atur Ulang Kata Sandi{' '}
                        {loginPortal === 'admin' ? 'Admin / Pustakawan' : 'Mahasiswa / Dosen'}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed">
                      Masukkan {loginPortal === 'admin' ? 'NIP / NIM' : 'NIM atau NIP/NIDN'} dan
                      Kode PIN Pemulihan (6 digit) yang Anda buat saat pendaftaran/aktivasi akun.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        {loginPortal === 'admin' ? 'NIP / NIM' : 'NIM atau NIP/NIDN'}
                      </label>
                      <input
                        type="text"
                        required
                        value={resetIdentifier}
                        onChange={(e) => setResetIdentifier(e.target.value)}
                        placeholder={
                          loginPortal === 'admin'
                            ? 'Contoh: 197804122005011002 atau 2308104001'
                            : 'Contoh: 2308104001 atau 198506152015032001'
                        }
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Kode PIN Pemulihan (6 digit)
                      </label>
                      <input
                        type="password"
                        required
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        value={resetPin}
                        onChange={(e) => setResetPin(sanitizePinInput(e.target.value))}
                        placeholder="6 digit angka"
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono tracking-[0.25em] text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Kata Sandi Baru (min. {loginPortal === 'admin' ? '8' : '6'} karakter)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={loginPortal === 'admin' ? 8 : 6}
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Konfirmasi Kata Sandi Baru
                      </label>
                      <input
                        type="password"
                        required
                        minLength={loginPortal === 'admin' ? 8 : 6}
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => {
                        setResetMode(false);
                        setError(null);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D8D0C0] bg-white px-4 py-2.5 text-xs font-semibold text-[#082E1F] hover:bg-[#FAF8F3]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Kembali</span>
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#0D5C3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#082E1F] disabled:opacity-60"
                    >
                      <KeyRound className="h-4 w-4" />
                      <span>{loading ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}</span>
                    </button>
                  </div>
                </form>
              ) : showAdminFirstRunClaim ? (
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
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        NIP / NIM
                      </label>
                      <input
                        type="text"
                        required
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="Contoh: 197804122005011002 atau 2308104001"
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[#082E1F]">
                        Kode PIN Pemulihan (6 digit)
                      </label>
                      <input
                        type="password"
                        required
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        value={recoveryPin}
                        onChange={(e) => setRecoveryPin(sanitizePinInput(e.target.value))}
                        placeholder="Contoh: 123456 (simpan untuk reset kata sandi)"
                        className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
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
                      {loginPortal === 'admin' ? 'NIP / NIM' : 'NIM atau NIP/NIDN'}
                    </label>
                    <input
                      type="text"
                      required
                      value={account}
                      onChange={(e) => setAccount(e.target.value)}
                      placeholder={
                        loginPortal === 'admin'
                          ? 'Contoh: 197804122005011002 atau 2308104001'
                          : 'Contoh: 2308104001 atau 198506152015032001'
                      }
                      className="w-full rounded-lg border border-[#D8D0C0] px-3.5 py-2.5 text-sm font-mono text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="block text-xs font-medium text-[#082E1F]">Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetIdentifier(account);
                          setResetPin('');
                          setResetNewPassword('');
                          setResetConfirmPassword('');
                          setError(null);
                          setSuccessMsg(null);
                          setResetMode(true);
                        }}
                        className="text-xs font-semibold text-[#0D5C3B] hover:text-[#082E1F] hover:underline"
                      >
                        Lupa Kata Sandi?
                      </button>
                    </div>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password Anda"
                      className="w-full rounded-lg border border-[#D8D0C0] px-3.5 py-2.5 text-sm text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                    />
                  </div>

                  {loginPortal === 'admin' ? (
                    <p className="text-xs text-[#57685F]">
                      Gunakan NIP / NIM dan kata sandi Admin/Pustakawan. Akun admin dikelola khusus
                      oleh pengelola utama dan tidak dapat didaftarkan melalui formulir umum.
                    </p>
                  ) : (
                    <p className="text-xs text-[#57685F]">
                      Gunakan NIM (untuk Mahasiswa) atau NIP/NIDN (untuk Dosen) dan Password yang
                      telah didaftarkan.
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

                <div className="sm:col-span-2">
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
                    Kode PIN Pemulihan (6 digit)
                  </label>
                  <input
                    type="password"
                    required
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    value={recoveryPin}
                    onChange={(e) => setRecoveryPin(sanitizePinInput(e.target.value))}
                    placeholder="Contoh: 123456"
                    className="w-full rounded-lg border border-[#D8D0C0] px-3 py-2 text-sm font-mono text-[#082E1F] focus:border-[#0D5C3B] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#57685F]">
                    Simpan 6 digit PIN ini untuk mengatur ulang kata sandi jika lupa.
                  </p>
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
