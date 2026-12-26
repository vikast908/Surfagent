import { forwardRef } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

const PATHS = {
  bolt: "M13 10V3L4 14h7v7l9-11h-7z",
  user: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z",
  lock: "M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z",
  warning: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z",
  check: "M5 13l4 4L19 7",
  close: "M6 18L18 6M6 6l12 12",
  minus: "M5 12h14",
  copy: "M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z",
  trash: "M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16",
  edit: "M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z",
  play: "M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664zM21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  download: "M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4",
  send: "M4.5 10.5L12 3m0 0l7.5 7.5M12 3v18",
  search: "M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z",
  refresh: "M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15",
  globe: "M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9",
  history: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
  settings: "M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4",
  macro: "M4 6h16M4 12h10M4 18h7m5-3l5 3-5 3v-6z",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "w-4 h-4" }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" className={`flex-shrink-0 ${className}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d={PATHS[name]} />
    </svg>
  );
}

export function Spinner() {
  return <span role="img" aria-label="In progress" className="inline-block w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin-slow flex-shrink-0" />;
}

const TONES = {
  primary: "bg-accent text-on-accent border-transparent hover:bg-accent-hover",
  danger: "bg-danger text-on-accent border-transparent hover:bg-danger-hover",
  neutral: "bg-bg-elevated text-text-secondary border-border-strong hover:text-text-primary hover:border-text-muted",
  warning: "bg-warning/10 text-warning border-warning/40 hover:bg-warning/20",
  success: "bg-success/10 text-success border-success/40 hover:bg-success/20",
  stop: "bg-error/10 text-error border-error/40 hover:bg-error/20",
} as const;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONES; busy?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { tone = "neutral", busy, className = "", children, disabled, type = "button", ...rest }, ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || busy} aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center gap-1.5 min-h-control px-3 text-xs font-semibold rounded-btn border transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${TONES[tone]} ${className}`} {...rest}>
      {busy && <Spinner />}
      {children}
    </button>
  );
});

export function IconButton({ icon, label, active, danger, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName; label: string; active?: boolean; danger?: boolean;
}) {
  return (
    <button type="button" aria-label={label} title={label}
      className={`inline-flex items-center justify-center min-h-control min-w-control rounded-btn border transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${
        active ? "bg-accent/10 text-accent-text border-accent/40" : "text-text-muted border-transparent hover:bg-bg-elevated"
      } ${danger ? "hover:text-error" : "hover:text-text-primary"} ${className}`} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

export const inputClass =
  "w-full bg-bg-elevated text-text-primary text-sm rounded-btn px-3 py-2 border border-border-strong placeholder:text-text-muted transition-colors duration-150 focus:border-accent disabled:opacity-50 aria-[invalid=true]:border-error";

export function Field({ id, label, error, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & {
  id: string; label: string; error?: string; hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-text-secondary mb-1">{label}</label>
      <input id={id} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-note` : undefined} className={inputClass} {...input} />
      {(error || hint) && <p id={`${id}-note`} role={error ? "alert" : undefined} className={`mt-1 text-xs ${error ? "text-error" : "text-text-muted"}`}>{error || hint}</p>}
    </div>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-xs text-error break-words">{children}</p> : null;
}
