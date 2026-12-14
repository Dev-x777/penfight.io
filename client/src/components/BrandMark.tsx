export function BrandMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="48" height="48" rx="12" fill="var(--brand-primary)" />
      <rect x="2" y="2" width="44" height="44" rx="10" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
      {/* Crossed Fountain Nib & Pencil Silhouette */}
      <g transform="translate(24 24) rotate(-38)">
        <rect x="-15" y="-3.2" width="21" height="6.4" rx="2.2" fill="#FCFBF7" />
        <polygon points="6,-3.2 15,0 6,3.2" fill="#FDE047" />
        <circle cx="15" cy="0" r="1.4" fill="#1B1A17" />
      </g>
      <g transform="translate(24 24) rotate(38)">
        <rect x="-15" y="-3.2" width="21" height="6.4" rx="2.2" fill="#1B1A17" />
        <polygon points="6,-3.2 15,0 6,3.2" fill="#FDE047" />
        <circle cx="15" cy="0" r="1.4" fill="#FCFBF7" />
      </g>
    </svg>
  );
}
