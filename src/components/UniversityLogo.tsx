import React from 'react';

interface UniversityLogoProps {
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'light' | 'dark';
}

export const UniversityLogo: React.FC<UniversityLogoProps> = ({
  logoUrl,
  size = 'md',
  variant = 'light',
}) => {
  const sizeClass =
    size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-14 w-14' : 'h-11 w-11';

  if (logoUrl) {
    return (
      <div
        className={`${sizeClass} shrink-0 flex items-center justify-center overflow-hidden rounded-md`}
      >
        <img
          src={logoUrl}
          alt="Logo Resmi UIN Siber Syekh Nurjati Cirebon"
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  const strokeColor = variant === 'dark' ? '#E2B94B' : '#0D5C3B';
  const accentColor = '#C59B27';
  const bgClass =
    variant === 'dark'
      ? 'bg-[#0D5C3B]/40 border-[#C59B27]/40 text-[#F9F3E1]'
      : 'bg-[#EBF4EF] border-[#0D5C3B]/20 text-[#082E1F]';

  return (
    <div
      className={`${sizeClass} shrink-0 flex items-center justify-center rounded-md border ${bgClass}`}
      title="Identitas Resmi UIN Siber Syekh Nurjati Cirebon (Unggah logo resmi di Pengaturan Admin)"
    >
      <svg
        viewBox="0 0 40 40"
        className="h-7 w-7"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M20 3L34 10V21C34 29.2 28 35.1 20 37C12 35.1 6 29.2 6 21V10L20 3Z"
          stroke={strokeColor}
          strokeWidth="1.75"
        />
        <path
          d="M12.5 14.5C15 13.5 17.8 14 20 15.8C22.2 14 25 13.5 27.5 14.5V25.5C25 24.5 22.2 25 20 26.8C17.8 25 15 24.5 12.5 25.5V14.5Z"
          stroke={accentColor}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M20 15.8V26.8" stroke={accentColor} strokeWidth="1.4" />
      </svg>
    </div>
  );
};
