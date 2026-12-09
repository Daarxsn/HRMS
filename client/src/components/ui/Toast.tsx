'use client';

import React, { useEffect } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import styles from './Toast.module.css';

export function Toast({
  toast,
  onClose,
}: {
  toast: { message: string; type?: string } | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(onClose, 4300);
      return () => clearTimeout(timer);
    }
  }, [toast, onClose]);

  if (!toast) return null;
  return (
    <div
      className={`${styles.toast} toast toast-${toast.type || 'success'}`}
      role="status"
      aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
    >
      <span className="toast-icon">
        {toast.type === 'error' ? <CircleAlert size={17} /> : <CircleCheck size={17} />}
      </span>
      <span>{toast.message}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss">
        <X size={15} />
      </button>
    </div>
  );
}
