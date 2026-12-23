import { Upload } from 'lucide-react';
import { InteractiveLogo } from './InteractiveLogo';

interface HeaderProps {
  hasImage: boolean;
  onTriggerUpload: () => void;
  onGoHome: () => void;
}

export function Header({ hasImage, onTriggerUpload, onGoHome }: HeaderProps) {
  return (
    <header className="w-full border-b border-white/[0.08] bg-[#080808]">
      <div
        className={`mx-auto flex h-14 items-center justify-between gap-6 px-4 sm:px-6 lg:px-8 ${
          hasImage ? 'w-full' : 'max-w-[1440px]'
        }`}
      >
        {/* Brand */}
        <InteractiveLogo onClick={onGoHome} />

        {/* Navigation (only shown on landing view where sections exist) */}
        {!hasImage && (
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-[14px] font-medium text-zinc-400"
          >
            <a
              href="#studio"
              className="hover:text-[#f4f4f5] transition-colors whitespace-nowrap shrink-0"
            >
              Studio
            </a>
            <a
              href="#how-it-works"
              className="hover:text-[#f4f4f5] transition-colors whitespace-nowrap shrink-0"
            >
              How it works
            </a>
          </nav>
        )}

        {/* Primary CTA */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onTriggerUpload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#f4f4f5] px-3 py-1.5 sm:px-3.5 text-[12px] sm:text-[13px] font-semibold tracking-[0.02em] text-[#080808] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" strokeWidth={2} />
            <span>{hasImage ? 'Replace Image' : 'Upload Image'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
