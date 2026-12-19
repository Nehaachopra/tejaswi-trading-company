// a godown: its roof over the walls, the shutter open with stacked packs inside; beside a bar of packs going into it or
// leaving it
export function Godown({ className, label }: { className?: string; label: string }) {
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label={label} className={className}>
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={3}>
        <path d="M10 25.68h44V61H10z" />
        <path d="M16.33 32h31.33v29H16.33z" />
        <path d="M16.33 52.74h8.92V61h-8.92z" />
        <path d="M16.33 44.49h8.92v8.26h-8.92zM61 25.68H3v-9.91L32 3l29 12.77z" />
      </g>
    </svg>
  );
}
