import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium transition-colors disabled:pointer-events-none disabled:cursor-not-allowed min-h-[36px] text-[13px] cursor-pointer',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--primary)] text-white hover:bg-[var(--primary-hover)] disabled:bg-[var(--disabled)] disabled:text-white',
        outline:
          'border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--gray)] disabled:bg-[var(--gray)] disabled:text-[var(--text-mute)]',
        primaryOutline:
          'border border-[var(--primary)] bg-[var(--surface)] text-[var(--primary)] hover:bg-[var(--primary-bg)] disabled:border-[var(--disabled)] disabled:text-[var(--disabled)]',
        subtle:
          'bg-[var(--gray)] text-[var(--text-sub)] hover:bg-[#E5E8EE] disabled:text-[var(--text-mute)]',
        ghost:
          'bg-transparent text-[var(--text-sub)] hover:bg-[var(--gray)]',
      },
      size: {
        default: 'px-3.5 py-2',
        sm: 'px-3 py-1.5 min-h-[36px]',
        lg: 'px-5 py-2.5 text-[15px] min-h-[44px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
