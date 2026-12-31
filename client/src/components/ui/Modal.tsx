'use client';

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { closeOnBack } from '@/lib/phone';
import styles from './Modal.module.css';

export function Modal({
  title,
  subtitle,
  close,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  close: () => void;
  children: React.ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  // The latest close, so a parent that redraws while someone types does not move their cursor.
  const closeNow = useRef(close);
  useEffect(() => {
    closeNow.current = close;
  });

  useEffect(() => {
    const previous = document.activeElement;
    const scrollY = window.scrollY;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      const focusable = modalRef.current?.querySelectorAll<HTMLElement>(
        'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable && focusable.length > 1) {
        focusable[1].focus();
      } else {
        closeRef.current?.focus();
      }
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeNow.current();
        return;
      }
      if (event.key === 'Tab' && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const forgetBack = closeOnBack(() => closeNow.current());
    return () => {
      document.removeEventListener('keydown', onKey);
      forgetBack();
      document.body.style.overflow = '';
      if (previous instanceof HTMLElement) previous.focus();
      window.scrollTo(0, scrollY);
    };
  }, []);

  return (
    <div
      className={`${styles.overlay} modal-overlay`}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        ref={modalRef}
        className={`${styles.card} modal-card`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div className="modal-heading">
          <div>
            <h2 id="modal-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button ref={closeRef} className="icon-button" onClick={close} aria-label="Close dialog">
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
