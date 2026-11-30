import { forwardRef, type ComponentProps } from 'react';
import { Button } from '../ui/button';

type ToolbarProps = ComponentProps<'div'> & { visible?: boolean };

export const Toolbar = forwardRef<HTMLDivElement, ToolbarProps>(function Toolbar(
  { visible = true, className = '', children, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      role="toolbar"
      data-jr-toolbar=""
      data-visible={visible}
      className={`inline-flex items-center gap-0.5 transition-opacity duration-150 ease-out data-[visible=false]:pointer-events-none data-[visible=false]:opacity-0 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
});

type ToolbarButtonProps = ComponentProps<typeof Button> & { iconOnly?: boolean };

export function ToolbarButton({
  iconOnly = false,
  className = '',
  children,
  ...props
}: ToolbarButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size={iconOnly ? 'icon-xs' : 'xs'}
      className={`h-[25px] min-h-[25px] rounded-sm border-0 bg-[#202326] px-2 text-[10px] font-semibold text-white shadow-[0_3px_10px_#0004] hover:bg-[#34383b] hover:text-white focus-visible:ring-white/40 [&_svg]:size-[13px] ${iconOnly ? 'w-[25px] p-0' : ''} ${className}`}
      {...props}
    >
      {children}
    </Button>
  );
}
