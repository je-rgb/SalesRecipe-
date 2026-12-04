import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = 'text', ...props }, ref) => {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-[15px] text-[var(--text)] placeholder:text-[var(--text-mute)] disabled:bg-[var(--gray)] disabled:text-[var(--text-mute)] disabled:cursor-not-allowed',
        className
      )}
      {...props}
    />
  );
});
Input.displayName = 'Input';
