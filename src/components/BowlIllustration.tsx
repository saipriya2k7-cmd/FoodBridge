import React from 'react';
import { FoodCategory } from '../types';
import { resolveFallbackFoodImage } from '../data/realisticPresets';

export function BowlIllustration({
  className = 'w-44 h-44',
  variant = 'classic',
}: {
  className?: string;
  variant?: 'classic' | 'blue';
}) {
  const isBlue = variant === 'blue';
  const bowlFill = isBlue ? '#56C2DF' : '#1A1A1A';
  const highlightStroke = isBlue ? '#7ED7EE' : '#3F3B37';

  return (
    <svg
      viewBox="0 0 220 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Coral-Red Chopsticks */}
      <rect
        x="130"
        y="10"
        width="10"
        height="112"
        rx="5"
        transform="rotate(27 130 10)"
        fill="#F65D5D"
      />
      <rect
        x="160"
        y="16"
        width="10"
        height="112"
        rx="5"
        transform="rotate(27 160 16)"
        fill="#E94E4E"
      />

      {/* Fresh Food Mounds */}
      <circle cx="55" cy="84" r="21" fill="#F59F47" />
      <circle cx="88" cy="72" r="24" fill="#FDE05B" />
      <circle cx="122" cy="70" r="25" fill={isBlue ? '#F59F47' : '#6BBF59'} />
      <circle cx="154" cy="78" r="21" fill="#FDE05B" />
      <circle cx="176" cy="88" r="17" fill="#F59F47" />
      <circle cx="105" cy="88" r="22" fill="#F89D3D" />
      <circle cx="140" cy="90" r="20" fill={isBlue ? '#FDE05B' : '#F65D5D'} />

      {/* Bowl Body */}
      <path
        d="M24 94C24 90.6863 26.6863 88 30 88H190C193.314 88 196 90.6863 196 94V97C196 138.974 162.421 173 121 173H99C57.5786 173 24 138.974 24 97V94Z"
        fill={bowlFill}
      />
      {/* Subtle Bowl Highlight */}
      <path
        d="M38 104C41 132 62 153 88 158"
        stroke={highlightStroke}
        strokeWidth="6"
        strokeLinecap="round"
      />
      {/* Bowl Base */}
      <rect x="76" y="168" width="68" height="16" rx="4" fill={bowlFill} />
    </svg>
  );
}

export function FoodCategoryVisual({
  category,
  imageUrl,
  foodName,
  className = 'w-full h-44',
}: {
  category: FoodCategory;
  imageUrl?: string;
  foodName: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = React.useState(false);

  const validExplicitUrl =
    imageUrl &&
    (imageUrl.startsWith('https://') ||
      imageUrl.startsWith('http://') ||
      imageUrl.startsWith('data:image/') ||
      imageUrl.startsWith('/src/assets/images/'))
      ? imageUrl
      : '';

  const resolvedUrl = validExplicitUrl || resolveFallbackFoodImage(foodName, category);

  React.useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (resolvedUrl && !imgFailed) {
    return (
      <div className={`relative overflow-hidden bg-[#FBEAD9]/40 ${className}`}>
        <img
          src={resolvedUrl}
          alt={foodName}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const palette: Record<FoodCategory, { bg: string; accent: string; secondary: string }> = {
    'Cooked Meals': { bg: '#FBEAD9', accent: '#EB8B3E', secondary: '#1F1D1A' },
    'Bakery & Bread': { bg: '#F7E7D2', accent: '#D9782D', secondary: '#1F1D1A' },
    'Fresh Produce': { bg: '#E9F2E2', accent: '#4D9F5D', secondary: '#EB8B3E' },
    'Dairy & Refrigerated': { bg: '#EAEFF2', accent: '#5B9AB5', secondary: '#1F1D1A' },
    'Packaged & Dry Goods': { bg: '#F2E7D8', accent: '#C66D28', secondary: '#1F1D1A' },
    Beverages: { bg: '#FBEAD9', accent: '#EB8B3E', secondary: '#6E6659' },
  };

  const colors = palette[category] || palette['Cooked Meals'];

  return (
    <div
      className={`relative overflow-hidden flex items-center justify-center ${className}`}
      style={{ backgroundColor: colors.bg }}
    >
      <svg
        viewBox="0 0 240 160"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-40 h-28"
        aria-hidden="true"
      >
        {category === 'Cooked Meals' && (
          <>
            <rect x="148" y="14" width="8" height="84" rx="4" transform="rotate(24 148 14)" fill="#F65D5D" />
            <rect x="170" y="18" width="8" height="84" rx="4" transform="rotate(24 170 18)" fill="#F65D5D" />
            <circle cx="86" cy="64" r="18" fill={colors.accent} />
            <circle cx="116" cy="56" r="21" fill="#FFD15C" />
            <circle cx="146" cy="64" r="19" fill={colors.accent} />
            <path d="M52 72H188V76C188 110 161 136 127 136H113C79 136 52 110 52 76V72Z" fill={colors.secondary} />
            <rect x="92" y="132" width="56" height="12" rx="4" fill={colors.secondary} />
          </>
        )}
        {category === 'Bakery & Bread' && (
          <>
            <ellipse cx="120" cy="92" rx="68" ry="34" fill={colors.accent} />
            <path d="M84 72C92 84 96 96 96 108" stroke="#FFF4E0" strokeWidth="5" strokeLinecap="round" />
            <path d="M118 68C124 80 128 94 128 106" stroke="#FFF4E0" strokeWidth="5" strokeLinecap="round" />
            <path d="M150 74C156 84 158 96 158 106" stroke="#FFF4E0" strokeWidth="5" strokeLinecap="round" />
            <rect x="52" y="122" width="136" height="10" rx="5" fill={colors.secondary} opacity="0.25" />
          </>
        )}
        {category === 'Fresh Produce' && (
          <>
            <circle cx="96" cy="88" r="28" fill="#F65D5D" />
            <path d="M96 60C96 48 108 42 118 46C112 56 104 60 96 60Z" fill={colors.accent} />
            <circle cx="146" cy="92" r="24" fill="#F89D3D" />
            <circle cx="122" cy="108" r="20" fill="#6BBF59" />
            <path d="M60 124H180" stroke={colors.accent} strokeWidth="6" strokeLinecap="round" opacity="0.3" />
          </>
        )}
        {category === 'Dairy & Refrigerated' && (
          <>
            <rect x="74" y="42" width="48" height="84" rx="6" fill="#FFFFFF" stroke={colors.secondary} strokeWidth="4" />
            <path d="M74 62L98 42L122 62" fill={colors.accent} />
            <rect x="84" y="78" width="28" height="22" rx="4" fill={colors.accent} opacity="0.35" />
            <rect x="134" y="64" width="38" height="62" rx="6" fill={colors.accent} />
            <rect x="142" y="52" width="22" height="12" rx="3" fill={colors.secondary} />
          </>
        )}
        {category === 'Packaged & Dry Goods' && (
          <>
            <rect x="64" y="48" width="112" height="80" rx="8" fill={colors.accent} />
            <rect x="64" y="48" width="112" height="22" rx="4" fill="#F89D3D" />
            <rect x="92" y="84" width="56" height="24" rx="4" fill="#FFFFFF" />
            <path d="M104 96H136" stroke={colors.accent} strokeWidth="4" strokeLinecap="round" />
          </>
        )}
        {category === 'Beverages' && (
          <>
            <rect x="80" y="46" width="36" height="80" rx="8" fill={colors.accent} />
            <rect x="90" y="34" width="16" height="12" rx="3" fill={colors.secondary} />
            <rect x="130" y="58" width="32" height="68" rx="6" fill={colors.secondary} />
            <rect x="138" y="46" width="16" height="12" rx="3" fill={colors.accent} />
            <circle cx="98" cy="86" r="10" fill="#FFFFFF" opacity="0.5" />
          </>
        )}
      </svg>
    </div>
  );
}
