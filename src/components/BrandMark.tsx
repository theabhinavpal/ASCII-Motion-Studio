interface BrandMarkProps {
  className?: string;
}

/**
 * Exact 11×11 monochrome pixel aperture emblem with a centered pixel "A"
 * and assembling particles entering from the top-right corner.
 */
export function BrandMark({ className = 'h-7 w-7' }: BrandMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center rounded-md border border-white/[0.14] bg-[#111112] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors duration-200 group-hover:border-white/[0.28] group-hover:bg-[#161619] ${className}`}
    >
      <svg
        viewBox="0 0 11 11"
        fill="none"
        shapeRendering="crispEdges"
        className="h-full w-full overflow-visible"
      >
        {/* Outer canvas frame (open top-right corner) */}
        <g fill="#f4f4f5">
          <rect x="1" y="1" width="5" height="1" />
          <rect x="1" y="2" width="1" height="7" />
          <rect x="1" y="9" width="9" height="1" />
          <rect x="9" y="5" width="1" height="4" />
        </g>

        {/* Centered bold pixel "A" glyph */}
        <g fill="#f4f4f5">
          <rect x="4" y="3" width="3" height="1" />
          <rect x="3" y="4" width="1" height="4" />
          <rect x="7" y="4" width="1" height="4" />
          <rect x="4" y="5" width="3" height="1" />
        </g>

        {/* Assembling motion pixels entering from top-right */}
        <rect x="7" y="2" width="1" height="1" fill="#f4f4f5" />
        <rect x="9" y="3" width="1" height="1" fill="#f4f4f5" fillOpacity="0.88" />
        <rect x="8" y="1" width="1" height="1" fill="#f4f4f5" fillOpacity="0.62" />
        <rect x="10" y="0" width="1" height="1" fill="#f4f4f5" fillOpacity="0.34" />
      </svg>
    </span>
  );
}
