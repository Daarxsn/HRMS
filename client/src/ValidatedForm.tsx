import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert } from 'lucide-react';

// Themed inline validation (audit F-11). Drop-in for <form>: turns off the browser's "Please fill out this field"
// bubble and, on a failed submit, shows an error under each invalid field, sets aria-invalid / aria-describedby,
// announces a summary, and moves focus to the first invalid field. Validity itself still comes from the native
// constraints (required, type, min, max, pattern, maxLength), so existing fields need no changes.
type Bad = { el: HTMLInputElement; id: string; message: string };

const labelOf = (el: HTMLInputElement) =>
  (el.getAttribute('aria-label') || el.labels?.[0]?.querySelector('span')?.textContent || el.name || 'This field')
    .replace(/\s*\(.*?\)\s*$/, '')
    .trim();

function messageFor(el: HTMLInputElement) {
  const v = el.validity;
  const label = labelOf(el);
  if (v.valueMissing) {
    if (el.type === 'checkbox') return `Tick “${label}” to continue.`;
    if (el.tagName === 'SELECT') return `Choose an option for ${label.toLowerCase()}.`;
    return `${label} is required.`;
  }
  if (v.typeMismatch) return el.type === 'email' ? 'Enter a valid email address.' : `Enter a valid ${el.type}.`;
  return el.validationMessage;
}

export default function ValidatedForm({ onSubmit, children, ...props }: any) {
  const ref = useRef<HTMLFormElement>(null);
  const uid = useId();
  const [errors, setErrors] = useState<Bad[]>([]);

  const handle = (e: React.FormEvent<HTMLFormElement>) => {
    const bad = [...(ref.current!.elements as any as HTMLInputElement[])].filter((el) => el.willValidate && !el.validity.valid);
    if (!bad.length) {
      setErrors([]);
      return onSubmit?.(e);
    }
    e.preventDefault();
    setErrors(bad.map((el, i) => ({ el, id: `${uid}-err-${i}`, message: messageFor(el) })));
    bad[0].focus();
  };

  useEffect(() => {
    const undo = errors.map(({ el, id }) => {
      const prev = el.getAttribute('aria-describedby');
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-describedby', prev ? `${prev} ${id}` : id);
      const recheck = () => {
        if (el.validity.valid) setErrors((cur) => cur.filter((x) => x.el !== el));
      };
      el.addEventListener('input', recheck);
      el.addEventListener('change', recheck);
      return () => {
        el.removeAttribute('aria-invalid');
        if (prev) el.setAttribute('aria-describedby', prev);
        else el.removeAttribute('aria-describedby');
        el.removeEventListener('input', recheck);
        el.removeEventListener('change', recheck);
      };
    });
    return () => undo.forEach((fn) => fn());
  }, [errors]);

  return (
    <form {...props} ref={ref} noValidate onSubmit={handle}>
      {errors.length > 0 && (
        <div className="form-error-summary" role="alert">
          <CircleAlert size={16} />
          {errors.length === 1 ? '1 field needs your attention.' : `${errors.length} fields need your attention.`}
        </div>
      )}
      {children}
      {errors.map(({ el, id, message }) =>
        createPortal(
          <span id={id} className="field-error">
            {message}
          </span>,
          el.closest('label') || el.parentElement!,
          id
        )
      )}
    </form>
  );
}
