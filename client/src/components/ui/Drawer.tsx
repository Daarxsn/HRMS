'use client';

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { PHONE, closeOnBack } from '@/lib/phone';
import styles from './Drawer.module.css';

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
  closeLabel?: string;
}

export function Drawer({
  isOpen,
  onClose,
  title,
  subtitle,
  badge,
  children,
  footer,
  width = 'min(100vw, 560px)',
  closeLabel = 'Close inspector drawer',
}: DrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  // The latest onClose, so a parent that redraws while someone types does not move their cursor.
  const closeNow = useRef(onClose);
  useEffect(() => {
    closeNow.current = onClose;
  });
  const previousActiveElement = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    previousActiveElement.current = document.activeElement as HTMLElement;

    const handleKeyDown = (e: KeyboardEvent) => {
      // A confirm dialog opened from inside the drawer owns Escape and Tab until it closes.
      if (document.querySelector('.modal-overlay')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeNow.current();
        return;
      }

      if (e.key === 'Tab' && drawerRef.current) {
        const focusableElements = drawerRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey && document.activeElement === firstElement) {
          e.preventDefault();
          lastElement.focus();
        } else if (!e.shiftKey && document.activeElement === lastElement) {
          e.preventDefault();
          firstElement.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    const forgetBack = closeOnBack(() => closeNow.current());
    document.body.style.overflow = 'hidden';

    setTimeout(() => {
      if (drawerRef.current) {
        const firstFocusable = drawerRef.current.querySelector<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        firstFocusable?.focus();
      }
    }, 50);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      forgetBack();
      document.body.style.overflow = '';
      previousActiveElement.current?.focus();
    };
  }, [isOpen]);

  // On a phone this is a sheet, and pulling its top edge down puts it away.
  const pullFrom = useRef<number | null>(null);
  const pull = {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button') || !window.matchMedia(PHONE).matches) return;
      pullFrom.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (pullFrom.current === null) return;
      drawerRef.current!.style.transform = `translateY(${Math.max(0, e.clientY - pullFrom.current)}px)`;
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (pullFrom.current === null) return;
      const far = e.clientY - pullFrom.current > 90;
      pullFrom.current = null;
      if (far) closeNow.current();
      else drawerRef.current!.style.transform = '';
    },
    onPointerCancel: () => {
      pullFrom.current = null;
      if (drawerRef.current) drawerRef.current.style.transform = '';
    },
  };

  if (!isOpen) return null;

  return (
    <div
      className={`${styles.overlay} drawer-overlay`}
      onClick={onClose}
      aria-modal="true"
      role="dialog"
      aria-label={title}
    >
      <div
        className={`${styles.panel} drawer-panel`}
        ref={drawerRef}
        style={{ width }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header" {...pull}>
          <div className="drawer-header-copy">
            <div className="drawer-title-row">
              <h2>{title}</h2>
              {badge && <span className="drawer-badge">{badge}</span>}
            </div>
            {subtitle && (
              <p className="drawer-subtitle" aria-live="polite">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            className="drawer-close-button icon-button"
            onClick={onClose}
            aria-label={closeLabel}
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">{children}</div>

        {footer && <div className="drawer-footer">{footer}</div>}
      </div>
    </div>
  );
}
