import type { ButtonHTMLAttributes, ReactNode } from "react";
import { IconAlert } from "./Icons";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
    primary:
    "bg-primary text-primary-foreground border border-transparent hover:bg-primary-hover",
  secondary:
    "bg-secondary text-secondary-foreground border border-border hover:bg-surface-3",
  outline:
    "bg-surface-1 text-foreground border border-border-strong hover:bg-surface-2",
  ghost:
    "bg-transparent text-muted-foreground border border-transparent hover:bg-surface-2 hover:text-foreground",
  destructive:
    "bg-transparent text-destructive border border-destructive/35 hover:bg-destructive-tint",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-7 px-3 text-xs gap-1.5 rounded-[6px]",
  md: "h-[34px] px-4 text-sm gap-2 rounded-[6px]",
  lg: "h-10 px-5 text-sm gap-2 rounded-[6px]",
};

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center font-medium transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-out active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    />
  );
}

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const badgeClasses: Record<BadgeTone, string> = {
  neutral: "bg-muted text-muted-foreground border-border",
  accent: "bg-primary-tint text-primary-ink border-primary/25",
  success: "bg-success-tint text-success border-success/25",
  warning: "bg-warning-tint text-warning border-warning/30",
  danger: "bg-destructive-tint text-destructive border-destructive/30",
};

export function Badge({
  tone = "neutral",
  dot = false,
  children,
  className = "",
}: {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs font-medium ${badgeClasses[tone]} ${className}`}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full bg-current"
        />
      ) : null}
      {children}
    </span>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = "sm",
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
}) {
  const heightCls = size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-sm";
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-[var(--radius-md)] border border-border bg-muted/70 p-0.5"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center gap-1.5 rounded-[calc(var(--radius-md)-2px)] font-medium transition-[background-color,color] duration-[var(--dur-fast)] ${heightCls} ${
              active
                ? "bg-primary-tint text-primary-ink"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.count !== undefined ? (
              <span className="tabular-nums text-xs opacity-70">{opt.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start justify-between gap-4 py-1.5 text-left disabled:opacity-45"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>
        ) : null}
      </span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-[38px] shrink-0 items-center rounded-full transition-colors duration-[var(--dur-fast)] ${
          checked ? "bg-primary" : "bg-border-strong"
        }`}
      >
        <span
          className={`inline-block size-[14px] rounded-full bg-white transition-transform duration-[var(--dur-fast)] ${
            checked ? "translate-x-[21px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="flex size-8 items-center justify-center text-muted-foreground/60">
        {icon}
      </div>
      <h2 className="mt-2 text-sm font-semibold text-foreground">{title}</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{description}</p>
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({
  title,
  message,
  action,
}: {
  title?: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-destructive/30 bg-destructive-tint px-4 py-3 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <IconAlert size={17} className="mt-0.5 shrink-0 text-destructive" />
        <div>
          {title ? <p className="font-semibold text-destructive">{title}</p> : null}
          <p className="text-xs leading-relaxed text-foreground/90">{message}</p>
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
