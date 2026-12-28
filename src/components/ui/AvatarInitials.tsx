const AVATAR_TONES = [
  'bg-[#e4efe8] text-[#173c2d]',
  'bg-[#eaeef5] text-[#284266]',
  'bg-[#f4ece3] text-[#6d4521]',
  'bg-[#efe8f2] text-[#543263]',
  'bg-[#e5f0ee] text-[#194f49]',
  'bg-[#f2eae8] text-[#6e332a]',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function pickTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_TONES.length;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

interface AvatarInitialsProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  muted?: boolean;
}

export function AvatarInitials({
  name,
  size = 'md',
  muted = false,
}: AvatarInitialsProps) {
  const sizeClass =
    size === 'sm'
      ? 'h-9 w-9 text-xs'
      : size === 'lg'
        ? 'h-12 w-12 text-base'
        : 'h-10 w-10 text-[13px]';

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full font-bold tracking-tight ${sizeClass} ${
        muted ? 'bg-[#eceee9] text-[#7c8780]' : pickTone(name)
      }`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}
