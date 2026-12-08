import React from 'react';
import { deleteDoc, doc, writeBatch } from 'firebase/firestore';
import { Bell, CheckCheck, Trash2, X } from 'lucide-react';
import { AppNotification, UserRole } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatTimestamp12h } from '../utils/timeFormat';

interface NotificationsDrawerProps {
  open: boolean;
  role: UserRole;
  notifications: AppNotification[];
  onClose: () => void;
  onMutated: () => Promise<void>;
}

export function NotificationsDrawer({
  open,
  role,
  notifications,
  onClose,
  onMutated,
}: NotificationsDrawerProps) {
  if (!open) return null;

  const unread = notifications.filter((n) => !n.isRead);
  const drawerTitle =
    role === 'donor'
      ? 'Donor Notifications'
      : role === 'ngo'
        ? 'NGO Notifications'
        : 'Admin Notifications';

  async function markAllRead() {
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { isRead: true });
      });
      await batch.commit();
      await onMutated();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'notifications');
    }
  }

  async function markOneRead(n: AppNotification) {
    if (n.isRead) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'notifications', n.id), { isRead: true });
      await batch.commit();
      await onMutated();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${n.id}`);
    }
  }

  async function removeNotification(id: string) {
    try {
      await deleteDoc(doc(db, 'notifications', id));
      await onMutated();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `notifications/${id}`);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#1F1D1A]/35 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-md glass-card-strong h-full border-y-0 border-r-0 flex flex-col">
        <div className="px-5 py-4 bg-white/60 border-b border-white/75 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#FBEAD9] border border-white/80 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4 text-[#EB8B3E]" />
            </span>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#1F1D1A]">
              {drawerTitle} ({unread.length} unread)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {unread.length > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="p-1.5 rounded-xl text-[#1F1D1A] hover:bg-white/70 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/60">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5D554A]">
              {role === 'donor'
                ? 'No donor notifications yet. Incoming NGO food requests will appear here.'
                : role === 'ngo'
                  ? 'No NGO notifications yet. Pickup approvals, declines, and verification updates will appear here.'
                  : 'No admin notifications yet. System moderation alerts will appear here.'}
            </div>
          ) : (
            notifications.map((n) => {
              const timeText = formatTimestamp12h(n.createdAt);
              return (
                <div
                  key={n.id}
                  onClick={() => markOneRead(n)}
                  className={`p-4 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                    n.isRead ? 'bg-white/35 hover:bg-white/55' : 'bg-[#FCF69E]/45 hover:bg-[#FCF69E]/60'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5D554A]">
                      <span className="font-semibold uppercase tracking-wide text-[#EB8B3E]">
                        {n.type}
                      </span>
                      {timeText && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px]">{timeText}</span>
                        </>
                      )}
                      {!n.isRead && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#1F1D1A]">Unread</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#1F1D1A]">{n.title}</h3>
                    <p className="text-xs text-[#3D372F] leading-relaxed">{n.message}</p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeNotification(n.id);
                    }}
                    aria-label="Delete notification"
                    className="p-1.5 text-[#5D554A] hover:text-[#EB8B3E] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
