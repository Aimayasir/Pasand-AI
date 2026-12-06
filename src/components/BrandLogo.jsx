import React from 'react';

export function BrandMark({ className = 'w-9 h-9' }) {
  return (
    <img
      src="/favicon.svg"
      alt="Pasand AI logo"
      className={`${className} rounded-xl border border-line bg-white object-contain shrink-0`}
    />
  );
}

export function BrandLogo({ size = 'md', showTagline = false }) {
  const iconSize = size === 'lg' ? 'w-11 h-11' : size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';
  const textSize = size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-lg';

  return (
    <div className="flex items-center gap-2.5">
      <BrandMark className={iconSize} />
      <div className="flex flex-col">
        <span className={`font-bold text-ink tracking-tight leading-tight ${textSize}`}>
          Pasand{' '}
          <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-ink text-xs font-extrabold">
            AI
          </span>
        </span>
        {showTagline && (
          <span className="text-[10px] font-medium text-mute truncate max-w-[145px]">
            Aap ki pasand, AI ki samajh.
          </span>
        )}
      </div>
    </div>
  );
}
