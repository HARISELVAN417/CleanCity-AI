import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react';
import {
  NOTIFICATION_TYPES,
  notificationService,
} from '../services/municipalServices.js';

const ALERT_TYPE_META = {
  [NOTIFICATION_TYPES.TASK_ASSIGNMENT]: {
    label: 'Task Assignment',
    shortLabel: 'Tasks',
    icon: ClipboardList,
    iconClass: 'cc-alert-task',
  },
  [NOTIFICATION_TYPES.URGENT_CLEANING]: {
    label: 'Urgent Cleaning Request',
    shortLabel: 'Urgent',
    icon: AlertTriangle,
    iconClass: 'cc-alert-urgent',
  },
  [NOTIFICATION_TYPES.VERIFICATION_UPDATE]: {
    label: 'Verification Update',
    shortLabel: 'Verification',
    icon: CheckCircle2,
    iconClass: 'cc-alert-verification',
  },
};

export default function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [connected, setConnected] = useState(false);
  const [emptyMessage, setEmptyMessage] = useState(
    'Notifications will appear once connected to the backend.'
  );
  const [activeFilter, setActiveFilter] = useState('all');
  const [actionError, setActionError] = useState('');
  const [updating, setUpdating] = useState(false);

  const containerRef = useRef(null);

  useEffect(() => {
    let active = true;
    async function loadNotifications() {
      try {
        const result = await notificationService.listNotifications();
        if (active) {
          setConnected(Boolean(result.connected));
          setNotifications(Array.isArray(result.data) ? result.data : []);
          if (result.message) {
            setEmptyMessage(result.message);
          }
        }
      } catch {
        // Keep existing notification state on transient error
      }
    }

    loadNotifications();
    const handleRefresh = () => {
      loadNotifications();
    };
    window.addEventListener('cc:refresh-notifications', handleRefresh);
    const interval = setInterval(loadNotifications, 15000);

    return () => {
      active = false;
      window.removeEventListener('cc:refresh-notifications', handleRefresh);
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    function handleClickOutside(event) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    function handleEscape(event) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const unreadCount = notifications.filter((item) => !item.read).length;

  const filteredNotifications =
    activeFilter === 'all'
      ? notifications
      : notifications.filter((item) => item.type === activeFilter);

  async function handleMarkAllAsRead() {
    if (unreadCount === 0 || updating) return;
    setActionError('');
    setUpdating(true);
    const result = await notificationService.markAllAsRead();
    setUpdating(false);

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
  }

  async function handleMarkSingleAsRead(notification) {
    if (notification.read || updating) return;
    setActionError('');
    const result = await notificationService.markAsRead(notification.id);
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setNotifications((prev) =>
      prev.map((item) =>
        item.id === notification.id ? { ...item, read: true } : item
      )
    );
  }

  return (
    <div className="cc-popover-anchor" ref={containerRef}>
      <button
        type="button"
        className="cc-icon-btn"
        aria-label="Open notification center"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((prev) => !prev)}
      >
        <Bell size={18} strokeWidth={1.8} />
        {unreadCount > 0 && (
          <span
            className="cc-notif-badge cc-tabular"
            aria-label={`${unreadCount} unread notifications`}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="cc-popover-panel cc-notification-panel"
          role="dialog"
          aria-label="Notification Center"
        >
          {/* Header */}
          <div className="px-3 py-3 border-bottom d-flex align-items-center justify-content-between gap-2">
            <div>
              <h2 className="h6 fw-semibold mb-0">Notification Center</h2>
              <span className="text-secondary" style={{ fontSize: '0.75rem' }}>
                {unreadCount > 0
                  ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`
                  : connected
                    ? 'All caught up'
                    : 'Awaiting backend connection'}
              </span>
            </div>

            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              onClick={handleMarkAllAsRead}
              disabled={unreadCount === 0 || updating}
            >
              <CheckCheck size={14} />
              <span>Mark all as read</span>
            </button>
          </div>

          {/* Alert Type Filters */}
          <div className="px-3 py-2 border-bottom">
            <div className="cc-filter-tabs w-100 justify-content-between" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'all'}
                className={`cc-filter-tab flex-fill${activeFilter === 'all' ? ' active' : ''}`}
                onClick={() => setActiveFilter('all')}
              >
                All
              </button>
              {Object.entries(ALERT_TYPE_META).map(([typeKey, meta]) => (
                <button
                  key={typeKey}
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === typeKey}
                  className={`cc-filter-tab flex-fill${activeFilter === typeKey ? ' active' : ''}`}
                  onClick={() => setActiveFilter(typeKey)}
                >
                  {meta.shortLabel}
                </button>
              ))}
            </div>
          </div>

          {actionError && (
            <div className="alert alert-warning small m-2 py-2 mb-0" role="alert">
              {actionError}
            </div>
          )}

          {/* Notification Items or Empty State */}
          <div className="cc-notification-list">
            {filteredNotifications.length > 0 ? (
              filteredNotifications.map((item) => {
                const meta =
                  ALERT_TYPE_META[item.type] ||
                  ALERT_TYPE_META[NOTIFICATION_TYPES.TASK_ASSIGNMENT];
                const TypeIcon = meta.icon;

                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`cc-notification-item${!item.read ? ' unread' : ''}`}
                    onClick={() => handleMarkSingleAsRead(item)}
                  >
                    <span className={`cc-alert-icon-box ${meta.iconClass}`}>
                      <TypeIcon size={16} strokeWidth={1.9} />
                    </span>
                    <div className="flex-grow-1 min-w-0">
                      <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                        <span
                          className="text-secondary fw-medium"
                          style={{ fontSize: '0.72rem' }}
                        >
                          {meta.label}
                        </span>
                        <span
                          className="text-secondary cc-mono"
                          style={{ fontSize: '0.7rem' }}
                        >
                          {item.timestamp}
                        </span>
                      </div>
                      <div
                        className={`small ${!item.read ? 'fw-semibold' : 'fw-medium'}`}
                        style={{ color: 'var(--cc-text-primary)' }}
                      >
                        {item.title}
                      </div>
                      {item.message && (
                        <div
                          className="text-secondary mt-1"
                          style={{ fontSize: '0.8rem' }}
                        >
                          {item.message}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="p-4 text-center">
                <div className="cc-empty-icon mx-auto mb-2" style={{ width: '40px', height: '40px' }}>
                  <Bell size={18} strokeWidth={1.8} />
                </div>
                <p className="small fw-semibold mb-1">No notifications yet</p>
                <p
                  className="text-secondary mb-3"
                  style={{ fontSize: '0.8rem' }}
                >
                  {emptyMessage}
                </p>
                <div
                  className="text-start border-top pt-2"
                  style={{ fontSize: '0.76rem', color: 'var(--cc-text-secondary)' }}
                >
                  <div className="fw-medium mb-1">Supported alert types:</div>
                  <div className="d-flex flex-column gap-1">
                    {Object.entries(ALERT_TYPE_META).map(([typeKey, meta]) => {
                      const TypeIcon = meta.icon;
                      return (
                        <div
                          key={typeKey}
                          className="d-flex align-items-center gap-2"
                        >
                          <TypeIcon size={13} />
                          <span>{meta.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
