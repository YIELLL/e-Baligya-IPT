import React, { useEffect, useRef, useState } from 'react';

export default function ConversationActionsMenu({
  isPinned,
  onTogglePin,
  onMarkRead,
  onToggleResolved,
  isResolved
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const runAction = (action) => {
    setOpen(false);
    action();
  };

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="Conversation actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((isOpen) => !isOpen)}
        className="rounded-md border border-gray-200 p-2 text-gray-600 hover:bg-gray-50"
      >
        <i className="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1 min-w-48 rounded-md border border-gray-200 bg-white p-1 shadow-lg">
          <button
            type="button"
            role="menuitem"
            onClick={() => runAction(onTogglePin)}
            className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50"
          >
            <i className={`fa-solid ${isPinned ? 'fa-thumbtack' : 'fa-thumbtack rotate-45'}`} aria-hidden="true"></i>
            {isPinned ? 'Unpin conversation' : 'Pin conversation'}
          </button>
          {onMarkRead && (
            <button
              type="button"
              role="menuitem"
              onClick={() => runAction(onMarkRead)}
              className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50"
            >
              <i className="fa-solid fa-envelope-open" aria-hidden="true"></i>
              Mark as read
            </button>
          )}
          {onToggleResolved && (
            <button
              type="button"
              role="menuitem"
              onClick={() => runAction(onToggleResolved)}
              className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50"
            >
              <i className={`fa-solid ${isResolved ? 'fa-rotate-left' : 'fa-check'}`} aria-hidden="true"></i>
              {isResolved ? 'Reopen ticket' : 'Mark resolved'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
