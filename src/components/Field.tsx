import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';

const base = 'w-full rounded-xl border border-line bg-bg px-4 py-3 text-[17px] text-fg placeholder:text-muted/70 focus:border-accent';

export function Field({ label, hint, error, multiline, ...rest }:
  { label: string; hint?: ReactNode; error?: string; multiline?: boolean } &
  InputHTMLAttributes<HTMLInputElement> & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  const describedBy = [hint ? `${id}-h` : '', error ? `${id}-e` : ''].filter(Boolean).join(' ') || undefined;
  const common = { id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, className: base };
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[15px] font-medium">{label}</label>
      {multiline ? <textarea rows={3} {...common} {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)} /> : <input {...common} {...(rest as InputHTMLAttributes<HTMLInputElement>)} />}
      {hint && <p id={`${id}-h`} className="text-[14px] text-muted">{hint}</p>}
      {error && <p id={`${id}-e`} role="alert" className="text-[14px] text-danger">{error}</p>}
    </div>
  );
}
