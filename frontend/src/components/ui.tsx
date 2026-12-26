import { forwardRef } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

const PATHS = {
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
  pause: "M9 5v14M15 5v14",
  hand: "M7 11V6.5a1.5 1.5 0 013 0V11m0-1V4.5a1.5 1.5 0 013 0V10m0 .5v-5a1.5 1.5 0 013 0V12m0-3.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-.5a7 7 0 01-5.6-2.8L4.2 15a1.6 1.6 0 012.4-2.1L8 14",
  stop: "M6.5 6.5h11v11h-11z",
  back: "M15 5l-7 7 7 7",
  insert: "M7 7v6a3 3 0 003 3h8m0 0l-4-4m4 4l-4 4",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "w-4 h-4" }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" className={`flex-shrink-0 ${className}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d={PATHS[name]} />
    </svg>
  );
}

// The same drawing as app/icon.svg, in the colours of the theme. The name is always next to it.
export function Logo({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={`flex-shrink-0 ${className}`} viewBox="0 0 32 32">
      <rect width="32" height="32" rx="7.5" className="fill-accent" />
      <g fill="none" className="stroke-on-accent" strokeLinecap="round" strokeLinejoin="round">
        <path className="fill-on-accent" strokeWidth="2.2" d="M12 4.3v13.8l4.1-3.7h6.8z" />
        <path strokeWidth="3.2" d="M4.9 26.2c3.3-3.9 7.1-3.9 11.1-1.3s7.8 2.6 11.1-1.3" />
      </g>
    </svg>
  );
}

export function Spinner() {
  return <span role="img" aria-label="In progress" className="inline-block w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin-slow flex-shrink-0" />;
}

const TONES = {
  primary: "bg-accent text-on-accent border-transparent hover:bg-accent-hover",
  danger: "bg-danger text-on-accent border-transparent hover:bg-danger-hover",
  neutral: "bg-bg-surface text-text-primary border-border-strong hover:bg-bg-elevated",
  quiet: "bg-transparent text-text-secondary border-transparent hover:bg-bg-elevated hover:text-text-primary",
  // On the strap, controls take the strap's own colours. The solid one is the likely next step.
  strap: "bg-transparent text-on-strap border-on-strap/50 hover:bg-on-strap/10 hover:border-on-strap",
  strapSolid: "strap-solid border-transparent",
} as const;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONES; busy?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { tone = "neutral", busy, className = "", children, disabled, type = "button", ...rest }, ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || busy} aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center gap-2 min-h-control px-3.5 text-sm font-semibold rounded-btn border transition duration-150 active:translate-y-px disabled:opacity-50 disabled:cursor-not-allowed ${TONES[tone]} ${className}`} {...rest}>
      {busy && <Spinner />}
      {children}
    </button>
  );
});

export function IconButton({ icon, label, danger, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName; label: string; danger?: boolean;
}) {
  return (
    <button type="button" aria-label={label} title={label}
      className={`inline-flex items-center justify-center min-h-control min-w-control rounded-btn border border-transparent transition duration-150 active:translate-y-px disabled:opacity-50 disabled:cursor-not-allowed text-text-muted hover:bg-bg-elevated ${danger ? "hover:text-error" : "hover:text-text-primary"} ${className}`} {...rest}>
      <Icon name={icon} className="w-5 h-5" />
    </button>
  );
}

export const inputClass =
  "w-full min-h-control bg-bg-surface text-text-primary text-sm rounded-btn px-3 py-2 border border-border-strong placeholder:text-text-muted transition-colors duration-150 focus:border-accent-text disabled:opacity-60 aria-[invalid=true]:border-error";

export function Field({ id, label, error, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & {
  id: string; label: string; error?: string; hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-text-primary mb-1">{label}</label>
      <input id={id} aria-invalid={Boolean(error)} aria-describedby={error || hint ? `${id}-note` : undefined} className={inputClass} {...input} />
      {(error || hint) && <p id={`${id}-note`} role={error ? "alert" : undefined} className={`mt-1 text-xs ${error ? "text-error" : "text-text-muted"}`}>{error || hint}</p>}
    </div>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-sm text-error break-words">{children}</p> : null;
}
