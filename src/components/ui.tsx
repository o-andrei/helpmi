import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef } from "react";

export const fieldClass =
  "w-full rounded-md border border-line bg-canvas px-3 py-2 text-[15px] leading-5 text-ink placeholder:text-muted focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-accent/30";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="mb-5 flex items-center justify-between gap-6">
      <div>
        <h1 className="text-2xl leading-8 font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
      </div>
      <div className="flex shrink-0 gap-3">{children}</div>
    </header>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-lg border border-line bg-surface ${className}`}>{children}</div>;
}

/** A titled group. It is a named region, so it can be reached by assistive tech and tests. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id={id} className="text-[17px] leading-6 font-semibold">
          {title}
        </h2>
        {aside && <span className="text-sm text-muted">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

const BUTTONS = {
  primary: "border-accent bg-accent text-on-accent hover:opacity-90",
  secondary: "border-line bg-surface text-accent hover:bg-accent-soft",
  danger: "border-line bg-surface text-danger hover:bg-canvas",
};

export function Button({
  kind = "secondary",
  small,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof BUTTONS; small?: boolean }) {
  return (
    <button
      type="button"
      className={`rounded-md border ${small ? "px-3 py-1 text-sm" : "px-4 py-2 text-[15px]"} leading-5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${BUTTONS[kind]} ${className}`}
      {...props}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium text-muted">
      {label}
      {children}
    </label>
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  ) : null;
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-0.5 rounded-md border border-line bg-surface p-1">
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className="rounded px-3 py-1.5 text-sm leading-5 font-medium text-muted focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-accent-soft aria-pressed:font-semibold aria-pressed:text-accent"
        >
          {text}
        </button>
      ))}
    </div>
  );
}

type CheckboxProps = { label: string; checked: boolean; onChange: (on: boolean) => void; size?: number; color?: string };

export function Checkbox({ label, checked, onChange, size = 18, color }: CheckboxProps) {
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={checked ? undefined : { borderColor: color }}
        className="size-full cursor-pointer appearance-none rounded-[28%] border-[1.5px] border-line-strong bg-surface checked:border-accent checked:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      />
      {checked && (
        <svg aria-hidden="true" viewBox="0 0 18 18" className="pointer-events-none absolute size-full text-on-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 9.2l3 3 6-6.4" />
        </svg>
      )}
    </span>
  );
}

export function Dot({ color, size = 8 }: { color?: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full bg-muted"
      style={{ width: size, height: size, backgroundColor: color }}
    />
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <Card className="px-5 py-8 text-center text-[15px] text-muted">{children}</Card>;
}

export function Dialog({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-auto max-h-[85vh] ${wide ? "w-[760px]" : "w-[520px]"} overflow-y-auto rounded-lg border border-line bg-surface p-6 text-ink backdrop:bg-black/40`}
    >
      <h2 id={id} className="mb-4 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

export function SettingsCard({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="text-[17px] leading-[21px] font-semibold">{title}</h2>
      <p className="mt-1.5 mb-3 text-sm text-muted">{about}</p>
      {children}
    </Card>
  );
}
