import React from 'react';

export default function Modal({ title, icon, onClose, children, size = 'max-w-xl', hideHeader = false }) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/40 p-3 sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Dialog'}
        className={`relative my-auto flex max-h-[92vh] w-full ${size} flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg`}
      >
        {hideHeader && (
          <button type="button" onClick={onClose} aria-label="Close dialog" className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        )}
        {!hideHeader && (
          <header className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <i className={`fa-solid ${icon} text-gray-400`} aria-hidden="true"></i>
              <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
            </div>
            <button type="button" onClick={onClose} aria-label="Close dialog" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
              <i className="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
          </header>
        )}
        <div className="overflow-y-auto p-5">{children}</div>
      </section>
    </div>
  );
}
