// the treasury's door, standing open: our cash and bank, beside a bar of money going out of it or coming into it
export function TreasuryDoor({ className, label }: { className?: string; label: string }) {
  return (
    <svg viewBox="0 0 512 512" role="img" aria-label={label} className={className}>
      <g transform="matrix(-1,0,0,1,512,0)">
        <path
          d="M460.19 438.857V36.571L167.619 0v512l292.571-36.571h24.381v-36.571zM259.048 292.571h-36.571v-73.143h36.571zM131.048 73.143V36.571H51.809v402.286h-24.38v36.572h103.619v-36.572H88.381V73.143z"
          fill="currentColor"
        />
      </g>
    </svg>
  );
}
