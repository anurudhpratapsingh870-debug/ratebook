import { deriveInitialsAvatarData } from '../lib/processTimeline';

export interface InitialsAvatarProps {
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  decorative?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<InitialsAvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-7 h-7 text-[11px]',
  md: 'w-8 h-8 text-xs',
  lg: 'w-10 h-10 text-xs',
};

export function InitialsAvatar({
  name,
  size = 'sm',
  decorative = true,
  className = '',
}: InitialsAvatarProps) {
  const spec = deriveInitialsAvatarData(name);

  return (
    <span
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : name}
      title={name}
      style={{
        backgroundColor: spec.bgHex,
        color: spec.textHex,
        borderColor: spec.ringHex,
      }}
      className={`inline-flex items-center justify-center rounded-full border font-editorial-sans font-semibold tracking-tight select-none shrink-0 ${SIZE_CLASSES[size]} ${className}`}
    >
      {spec.initials}
    </span>
  );
}

export default InitialsAvatar;
