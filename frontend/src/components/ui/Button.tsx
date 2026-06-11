"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: Variant;
    size?: Size;
    loading?: boolean;
    leftIcon?: ReactNode;
    rightIcon?: ReactNode;
}

const SIZE_CLASSES: Record<Size, string> = {
    sm: "h-8 px-3 text-[13px] gap-1.5 rounded-md",
    md: "h-9 px-4 text-[13px] gap-2 rounded-md",
    lg: "h-10 px-5 text-[14px] gap-2 rounded-lg",
};

const VARIANT_CLASSES: Record<Variant, string> = {
    primary:
        "bg-[var(--accent)] text-[var(--accent-contrast)] border border-transparent " +
        "hover:bg-[var(--accent-strong)] disabled:opacity-50",
    secondary:
        "bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-default)] " +
        "hover:bg-[var(--bg-hover)] hover:border-[var(--border-emphasis)] disabled:opacity-50",
    ghost:
        "bg-transparent text-[var(--text-secondary)] border border-transparent " +
        "hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50",
    danger:
        "bg-[var(--danger)] text-[var(--accent-contrast)] border border-transparent " +
        "hover:opacity-90 disabled:opacity-50",
};

/**
 * Shared button. The single source of CTA styling — do not hand-roll button
 * classNames in pages (see /DESIGN.md). Spinner replaces the left icon while
 * loading; the button stays its size and disables itself.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
    { variant = "secondary", size = "md", loading = false, leftIcon, rightIcon, className = "", children, disabled, ...rest },
    ref,
) {
    return (
        <button
            ref={ref}
            disabled={disabled || loading}
            className={`
                inline-flex items-center justify-center font-medium select-none
                cursor-pointer transition-colors duration-150
                disabled:cursor-not-allowed
                ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}
            `}
            {...rest}
        >
            {loading ? (
                <span
                    aria-hidden
                    className="inline-block w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin"
                />
            ) : (
                leftIcon
            )}
            {children}
            {rightIcon}
        </button>
    );
});
