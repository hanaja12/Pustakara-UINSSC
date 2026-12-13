import React from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpen,
  CheckCircle2,
  Clock,
  PackageCheck,
  XCircle,
} from 'lucide-react';
import type { FineStatus, LoanStatus } from '../types.ts';

export const LoanStatusIndicator: React.FC<{ status: LoanStatus }> = ({ status }) => {
  const map: Record<LoanStatus, { color: string; Icon: React.FC<{ className?: string }> }> = {
    Menunggu: { color: 'text-[#9B7716]', Icon: Clock },
    Disetujui: { color: 'text-[#0D5C3B]', Icon: CheckCircle2 },
    'Siap Diambil': { color: 'text-[#0D5C3B]', Icon: PackageCheck },
    'Sedang Dipinjam': { color: 'text-[#082E1F]', Icon: BookOpen },
    Dikembalikan: { color: 'text-[#0D5C3B]', Icon: CheckCircle2 },
    Terlambat: { color: 'text-[#B91C1C]', Icon: AlertTriangle },
    Ditolak: { color: 'text-[#B91C1C]', Icon: XCircle },
    Dibatalkan: { color: 'text-[#57685F]', Icon: Ban },
  };

  const entry = map[status] || { color: 'text-[#4A5D53]', Icon: Clock };
  const Icon = entry.Icon;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${entry.color}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{status}</span>
    </span>
  );
};

export const FineStatusIndicator: React.FC<{ status: FineStatus }> = ({ status }) => {
  if (status === 'Belum dibayar') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>Belum dibayar</span>
      </span>
    );
  }
  if (status === 'Sudah dibayar') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D5C3B] whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>Sudah dibayar</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57685F] whitespace-nowrap">
      <span>Tidak ada denda</span>
    </span>
  );
};
