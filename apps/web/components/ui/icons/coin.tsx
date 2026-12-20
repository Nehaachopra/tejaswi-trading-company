// a round yellow coin with the rupee sign: beside a bar of money coming in or going out
export function Coin({ className, label }: { className?: string; label: string }) {
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={label} className={className}>
      {/* the rim, then the face inside it */}
      <circle cx="32" cy="32" r="30" fill="#D99A1E" />
      <circle cx="32" cy="32" r="25" fill="#F5C542" stroke="#E8AE2C" strokeWidth={2} />
      {/* a soft shine on the top left of the face */}
      <path d="M14.5 26a19 19 0 0 1 11.5-12.5" fill="none" stroke="#FFF1B8" strokeLinecap="round" strokeWidth={3} />
      {/* the rupee sign: two bars, the bowl, then the leg */}
      <g fill="none" stroke="#9A5F0A" strokeLinecap="round" strokeLinejoin="round" strokeWidth={4}>
        <path d="M22 19h20M22 27h20" />
        <path d="M28 19a8 8 0 0 1 0 16h-6l15 12" />
      </g>
    </svg>
  );
}
