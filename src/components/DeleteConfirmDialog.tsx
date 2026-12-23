"use client";

import { Trash2, X } from "lucide-react";

interface DeleteConfirmDialogProps {
  title: string;
  description: string;
  keepLabel?: string;
  deleting: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmDialog({
  title,
  description,
  keepLabel = "Keep files",
  deleting,
  error,
  onCancel,
  onConfirm,
}: DeleteConfirmDialogProps) {
  return (
    <div
      className="confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) {
          onCancel();
        }
      }}
    >
      <section
        className="confirm-dialog paper-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-title"
        aria-describedby="delete-description"
      >
        <button
          type="button"
          className="confirm-close"
          aria-label="Close confirmation"
          disabled={deleting}
          onClick={onCancel}
        >
          <X />
        </button>
        <div className="confirm-icon">
          <Trash2 />
        </div>
        <span className="eyebrow">CONFIRM DELETE</span>
        <h2 id="delete-title">{title}</h2>
        <p id="delete-description">{description}</p>
        {error && <div className="confirm-error">{error}</div>}
        <div className="confirm-actions">
          <button type="button" className="clay-button" disabled={deleting} onClick={onCancel}>
            {keepLabel}
          </button>
          <button type="button" className="clay-button danger" disabled={deleting} onClick={onConfirm}>
            {deleting ? <span className="mini-spinner" /> : <Trash2 />}
            {deleting ? "Deleting..." : "Delete"}
          </button>
        </div>
      </section>
    </div>
  );
}
