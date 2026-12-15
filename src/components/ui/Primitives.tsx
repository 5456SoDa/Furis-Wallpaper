import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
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
  sm: "h-7 px-3 text-xs gap-1.5",
  md: "h-[34px] px-4 text-sm gap-2",
  lg: "h-10 px-5 text-sm gap-2",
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
      className={`inline-flex shrink-0 items-center justify-center rounded-[var(--radius-md)] font-medium transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    />
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: "ghost" | "secondary";
  size?: "sm" | "md";
}

const iconButtonVariantClasses: Record<"ghost" | "secondary", string> = {
  ghost:
    "bg-transparent text-muted-foreground border border-transparent hover:bg-surface-2 hover:text-foreground",
  secondary:
    "bg-secondary text-foreground border border-border hover:bg-surface-3",
};

const iconButtonSizeClasses: Record<"sm" | "md", string> = {
  sm: "size-8",
  md: "size-9",
};

export function IconButton({
  label,
  variant = "ghost",
  size = "md",
  className = "",
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center rounded-[var(--radius-md)] transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 ${iconButtonVariantClasses[variant]} ${iconButtonSizeClasses[size]} ${className}`}
      {...props}
      aria-label={label}
      title={label}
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
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-[1.3] ${badgeClasses[tone]} ${className}`}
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
      className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-[var(--radius-md)] border border-border bg-surface-2 p-0.5"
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
            className={`inline-flex items-center gap-1.5 rounded-[calc(var(--radius-md)-2px)] border font-medium transition-[background-color,color,border-color] duration-[var(--dur-fast)] ease-[var(--ease-out)] ${heightCls} ${
              active
                ? "border-border-strong bg-surface-1 text-foreground dark:shadow-[var(--shadow-pop)]"
                : "border-transparent text-muted-foreground hover:text-foreground"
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
        className={`relative inline-flex h-5 w-[38px] shrink-0 items-center rounded-full transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
          checked ? "bg-primary" : "bg-surface-4"
        }`}
      >
        <span
          className={`inline-block size-[14px] rounded-full bg-white transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
            checked ? "translate-x-[21px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-3 px-1.5 font-mono text-[11.5px] leading-none text-foreground">
      {children}
    </kbd>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  disabled = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-xs text-muted-foreground">
          {label}
        </label>
        <span className="font-mono text-xs tabular-nums text-foreground">
          {format ? format(value) : String(value)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-1.5 w-full accent-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-45"
      />
    </div>
  );
}

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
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
      <div className="flex size-10 items-center justify-center rounded-full border border-border bg-surface-2 text-muted-foreground">
        {icon}
      </div>
      <h2 className="mt-3 text-[15px] font-semibold text-foreground">{title}</h2>
      <p className="mt-1 max-w-md text-[13px] text-muted-foreground">{description}</p>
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
          {title ? <p className="font-medium text-destructive">{title}</p> : null}
          <p className="text-xs leading-relaxed text-muted-foreground">{message}</p>
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
