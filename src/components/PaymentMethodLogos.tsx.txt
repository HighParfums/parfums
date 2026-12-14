import { ShieldCheck } from 'lucide-react';

interface PaymentMethodLogosProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export function PaymentMethodLogos({
  variant = 'light',
  compact = false,
}: PaymentMethodLogosProps) {
  const isDark = variant === 'dark';

  const cardClass = isDark
    ? 'bg-white/95 border border-white/15 rounded-lg px-2.5 py-1.5 flex items-center justify-center shadow-xs'
    : 'bg-white border border-[#e4e0d8] rounded-xl px-3 py-2 flex items-center justify-center shadow-[0_1px_2px_rgba(24,21,20,0.04)]';

  const logos = [
    {
      id: 'dana',
      label: 'DANA',
      render: (
        <svg viewBox="0 0 88 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <circle cx="11" cy="12" r="9" fill="#118EEA" />
          <path
            d="M6.5 11.8c2.2-1.4 4.2-1.4 6.2-.2 1.2.7 2 .6 2.8.1v2.1c-1 .6-2 .7-3.2 0-1.9-1.1-3.7-1.1-5.8.2v-2.2z"
            fill="#FFFFFF"
          />
          <text
            x="25"
            y="16.5"
            fill="#118EEA"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="13"
            fontWeight="800"
            letterSpacing="0.03em"
          >
            DANA
          </text>
        </svg>
      ),
    },
    {
      id: 'bca',
      label: 'BCA',
      render: (
        <svg viewBox="0 0 72 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <rect x="2" y="4" width="16" height="16" rx="4" fill="#005BAA" />
          <path d="M6 12c2.2-3 5.8-3 8 0-2.2 3-5.8 3-8 0z" fill="#FFFFFF" />
          <circle cx="10" cy="12" r="1.8" fill="#005BAA" />
          <text
            x="23"
            y="16.8"
            fill="#005BAA"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="14"
            fontWeight="800"
            letterSpacing="0.04em"
          >
            BCA
          </text>
        </svg>
      ),
    },
    {
      id: 'qris',
      label: 'QRIS',
      render: (
        <svg viewBox="0 0 78 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <rect x="2" y="4" width="6.5" height="6.5" rx="1" fill="#181514" />
          <rect x="4" y="6" width="2.5" height="2.5" fill="#FFFFFF" />
          <rect x="11.5" y="4" width="6.5" height="6.5" rx="1" fill="#181514" />
          <rect x="13.5" y="6" width="2.5" height="2.5" fill="#FFFFFF" />
          <rect x="2" y="13.5" width="6.5" height="6.5" rx="1" fill="#181514" />
          <rect x="4" y="15.5" width="2.5" height="2.5" fill="#FFFFFF" />
          <rect x="11.5" y="13.5" width="3" height="3" fill="#D92D20" />
          <rect x="15" y="17" width="3" height="3" fill="#181514" />
          <text
            x="23"
            y="16.5"
            fill="#181514"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="13.5"
            fontWeight="800"
            letterSpacing="0.05em"
          >
            QRIS
          </text>
        </svg>
      ),
    },
    {
      id: 'mandiri',
      label: 'Mandiri',
      render: (
        <svg viewBox="0 0 92 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <path d="M2 15c4-4 10-4 15-1-4-1-10-1-15 1z" fill="#FFB81C" />
          <path d="M4 18c4-3 9-3 13-1-4-1-8 0-13 1z" fill="#003D79" />
          <text
            x="21"
            y="16.5"
            fill="#003D79"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="13"
            fontWeight="800"
          >
            mandiri
          </text>
        </svg>
      ),
    },
    {
      id: 'bri',
      label: 'BRI',
      render: (
        <svg viewBox="0 0 64 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <rect x="2" y="4" width="16" height="16" rx="3.5" fill="#00529C" />
          <path d="M6 16V8h4.5c1.8 0 2.8.8 2.8 2.1 0 .9-.5 1.5-1.3 1.8 1 .2 1.6 1 1.6 2 0 1.4-1.1 2.1-3 2.1H6z" fill="#FFFFFF" />
          <text
            x="23"
            y="16.8"
            fill="#00529C"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="14"
            fontWeight="800"
            letterSpacing="0.04em"
          >
            BRI
          </text>
        </svg>
      ),
    },
    {
      id: 'bni',
      label: 'BNI',
      render: (
        <svg viewBox="0 0 66 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <rect x="2" y="4" width="16" height="16" rx="3.5" fill="#F15A23" />
          <path d="M6 16l4-8 4 8h-2.4l-1.6-3.3L8.4 16H6z" fill="#FFFFFF" />
          <text
            x="23"
            y="16.8"
            fill="#006677"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="14"
            fontWeight="800"
            letterSpacing="0.04em"
          >
            BNI
          </text>
        </svg>
      ),
    },
    {
      id: 'gopay',
      label: 'GoPay',
      render: (
        <svg viewBox="0 0 84 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <circle cx="10" cy="12" r="8" fill="#00AED6" />
          <circle cx="10" cy="12" r="3.5" fill="#FFFFFF" />
          <text
            x="22"
            y="16.2"
            fill="#008BB0"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="13"
            fontWeight="800"
          >
            gopay
          </text>
        </svg>
      ),
    },
    {
      id: 'ovo',
      label: 'OVO',
      render: (
        <svg viewBox="0 0 68 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <circle cx="10" cy="12" r="7.5" fill="none" stroke="#4C3494" strokeWidth="3.2" />
          <text
            x="22"
            y="16.8"
            fill="#4C3494"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="14"
            fontWeight="800"
            letterSpacing="0.04em"
          >
            OVO
          </text>
        </svg>
      ),
    },
    {
      id: 'shopeepay',
      label: 'ShopeePay',
      render: (
        <svg viewBox="0 0 112 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <rect x="2" y="5" width="15" height="15" rx="3.5" fill="#EE4D2D" />
          <path d="M6.5 5.5a3 3 0 0 1 6 0" fill="none" stroke="#EE4D2D" strokeWidth="1.8" />
          <text
            x="9.5"
            y="15.8"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="10"
            fontWeight="800"
          >
            S
          </text>
          <text
            x="22"
            y="16.2"
            fill="#EE4D2D"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="12.5"
            fontWeight="800"
          >
            ShopeePay
          </text>
        </svg>
      ),
    },
    {
      id: 'cards',
      label: 'Visa & Mastercard',
      render: (
        <svg viewBox="0 0 94 24" className={compact ? 'h-3.5 w-auto' : 'h-4 w-auto'} aria-hidden="true">
          <circle cx="10" cy="12" r="6.5" fill="#EB001B" />
          <circle cx="17" cy="12" r="6.5" fill="#F79E1B" fillOpacity="0.88" />
          <text
            x="29"
            y="16.2"
            fill="#1A1F71"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="12.5"
            fontWeight="900"
            fontStyle="italic"
            letterSpacing="0.04em"
          >
            VISA
          </text>
        </svg>
      ),
    },
  ];

  const displayedLogos = compact ? logos.slice(0, 5) : logos;

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {!compact && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5b554f]">
          <ShieldCheck className="w-4 h-4 text-[#8f6c43]" />
          <span className="font-semibold text-[#181514]">Metode Pembayaran Midtrans & DANA</span>
          <span className="text-[#8f6c43]">·</span>
          <span>QRIS, Virtual Account, E-Wallet & Kartu</span>
        </div>
      )}

      <div
        className="flex flex-wrap items-center gap-2"
        role="list"
        aria-label="Logo metode pembayaran Midtrans"
      >
        {displayedLogos.map((logo) => (
          <div
            key={logo.id}
            role="listitem"
            title={logo.label}
            aria-label={logo.label}
            className={cardClass}
          >
            {logo.render}
          </div>
        ))}
        {compact && (
          <span className="text-[11px] text-[#c9ab81] font-medium pl-0.5">
            + lainnya
          </span>
        )}
      </div>
    </div>
  );
}
