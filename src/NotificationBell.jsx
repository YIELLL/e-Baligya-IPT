import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from './api.js';

function formatNotificationDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('en-PH', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(date);
}

export default function NotificationBell({ onNavigate, darkHeader = false }) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const seenIds = useRef(new Set());
  const hasLoaded = useRef(false);
  const toastTimer = useRef(null);
  const triggerClassName = darkHeader
    ? 'border-gray-700 text-gray-200 hover:border-gray-600 hover:bg-gray-900'
    : 'border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50';

  const refreshNotifications = useCallback(async (announceNew = false) => {
    try {
      const payload = await apiRequest('/notifications');
      const nextNotifications = payload.notifications || [];
      if (announceNew && hasLoaded.current) {
        const newest = nextNotifications.find((item) => !seenIds.current.has(item.id) && !item.isRead);
        if (newest) {
          setToast(newest);
          if (toastTimer.current) window.clearTimeout(toastTimer.current);
          toastTimer.current = window.setTimeout(() => setToast(null), 5000);
        }
      }
      nextNotifications.forEach((item) => seenIds.current.add(item.id));
      hasLoaded.current = true;
      setNotifications(nextNotifications);
      setUnreadCount(payload.unreadCount || 0);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => {
    refreshNotifications();
    const intervalId = window.setInterval(() => refreshNotifications(true), 20000);
    return () => {
      window.clearInterval(intervalId);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [refreshNotifications]);

  const markAllRead = async () => {
    try {
      await apiRequest('/notifications/read-all', { method: 'PATCH' });
      setNotifications((items) => items.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const openNotification = async (notification) => {
    if (!notification.isRead) {
      try {
        await apiRequest(`/notifications/${encodeURIComponent(notification.id)}/read`, { method: 'PATCH' });
        setNotifications((items) => items.map((item) =>
          item.id === notification.id ? { ...item, isRead: true } : item
        ));
        setUnreadCount((count) => Math.max(0, count - 1));
      } catch (requestError) {
        setError(requestError.message);
      }
    }
    setIsOpen(false);
    onNavigate?.(notification.target);
  };

  return (
    <>
      {toast && (
        <div className="fixed right-4 top-20 z-[80] flex max-w-sm items-start gap-3 rounded-lg border border-blue-200 bg-white p-4 text-left shadow-xl" role="status" aria-live="polite">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">
            <i className="fa-solid fa-bell" aria-hidden="true"></i>
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block text-xs text-gray-900">{toast.title}</strong>
            <span className="mt-1 block text-xs text-gray-600">{toast.message}</span>
          </span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification" className="text-gray-400 hover:text-gray-700">
            <i className="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
      )}
      <div className="relative">
        <button
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
          aria-expanded={isOpen}
          aria-controls="notification-inbox"
          className={`relative flex min-h-11 min-w-11 items-center justify-center rounded-md border px-2.5 text-sm transition ${triggerClassName}`}
        >
          <i className="fa-solid fa-bell text-gray-400" aria-hidden="true"></i>
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
        {isOpen && (
          <section id="notification-inbox" className="absolute right-0 top-full z-[80] mt-2 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-lg border border-gray-200 bg-white text-gray-900 shadow-xl" aria-label="Notification inbox">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold">Notifications</h2>
                <p className="mt-0.5 text-[11px] text-gray-500">{unreadCount ? `${unreadCount} unread` : 'Your recent updates'}</p>
              </div>
              {unreadCount > 0 && (
                <button type="button" onClick={markAllRead} className="text-[11px] font-semibold text-blue-700 hover:text-blue-800">
                  Mark all read
                </button>
              )}
            </div>
            {error && <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-2 text-[11px] text-red-700">{error}</p>}
            <div className="max-h-96 overflow-y-auto">
              {notifications.length ? notifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => openNotification(notification)}
                  className={`flex w-full items-start gap-3 border-b border-gray-100 px-4 py-3 text-left last:border-b-0 hover:bg-gray-50 ${notification.isRead ? '' : 'bg-blue-50/50'}`}
                >
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${notification.isRead ? 'bg-gray-100 text-gray-500' : 'bg-blue-100 text-blue-700'}`}>
                    <i className={`fa-solid ${notification.type.startsWith('order') ? 'fa-box' : notification.type.startsWith('seller') ? 'fa-store' : 'fa-message'}`} aria-hidden="true"></i>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-gray-900">{notification.title}</span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-gray-600">{notification.message}</span>
                    <span className="mt-1 block text-[10px] text-gray-400">{formatNotificationDate(notification.createdAt)}</span>
                  </span>
                  {!notification.isRead && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-blue-600" aria-label="Unread" />}
                </button>
              )) : !error ? (
                <p className="px-4 py-8 text-center text-xs text-gray-500">You're all caught up. New updates will appear here.</p>
              ) : null}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
