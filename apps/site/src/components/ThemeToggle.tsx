import { MoonIcon, SunIcon } from '@phosphor-icons/react';
import { Button } from '@joy-ride/ui/controls';

type Props = { theme: 'light' | 'dark'; onClick: () => void; variant?: 'outline' | 'ghost' };

export function ThemeToggle({ theme, onClick, variant = 'outline' }: Props) {
  const next = theme === 'light' ? 'dark' : 'light';
  return (
    <Button
      type="button"
      variant={variant}
      size="icon-sm"
      onClick={onClick}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
    >
      {theme === 'light' ? (
        <MoonIcon size={18} aria-hidden="true" />
      ) : (
        <SunIcon size={18} aria-hidden="true" />
      )}
    </Button>
  );
}
