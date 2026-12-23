"use client";

export function DotsLoader({ label }: { label?: string }) {
  return (
    <div className="dots-loader-wrap" role="status" aria-live="polite">
      <span className="dots-loader" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {label && <p>{label}</p>}
    </div>
  );
}
