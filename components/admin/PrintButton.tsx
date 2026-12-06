'use client';

export default function PrintButton({ label = 'Print / Save as PDF' }: { label?: string }) {
  return (
    <button
      type="button"
      className="admin-primary-action print-hidden"
      onClick={() => window.print()}
    >
      {label}
    </button>
  );
}
