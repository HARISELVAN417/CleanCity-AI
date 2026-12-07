import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import BrandMark from '../assets/BrandMark.jsx';
import NotificationCenter from '../components/NotificationCenter.jsx';
import SweeperLiveGpsBar from '../components/SweeperLiveGpsBar.jsx';
import { useTheme } from '../components/ThemeContext.jsx';
import { useAuth } from '../firebase/AuthContext.jsx';
import { USER_ROLES } from '../firebase/authService.js';
import ChooseManagementPage from '../pages/ChooseManagementPage.jsx';
import { getNavigationForUser } from '../routes/navigationConfig.js';

export default function DashboardLayout() {
  const { currentUser, displayName, activeRole, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const profileMenuRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  const isSweeperUnlinked =
    activeRole === USER_ROLES.SWEEPER && !currentUser?.sweeperProfile;
  const isSupervisorUnlinked =
    activeRole === USER_ROLES.SUPERVISOR && !currentUser?.managementId;
  const requiresManagementSelection = isSweeperUnlinked || isSupervisorUnlinked;

  const navItems = requiresManagementSelection
    ? []
    : getNavigationForUser(currentUser);
  const currentNav = navItems.find((item) => item.path === location.pathname);
  const currentTitle = requiresManagementSelection
    ? 'Choose Management'
    : currentNav
      ? currentNav.label
      : 'CleanCity AI';

  const resolvedName =
    displayName || currentUser?.email?.split('@')[0] || 'Authenticated User';
  const initials =
    resolvedName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'U';

  useEffect(() => {
    if (!profileMenuOpen) return undefined;

    function handleOutsideClick(event) {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target)
      ) {
        setProfileMenuOpen(false);
      }
    }

    function handleEscape(event) {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [profileMenuOpen]);

  async function handleLogout() {
    setLogoutError('');
    setProfileMenuOpen(false);
    const result = await logout();
    if (result.ok) {
      navigate('/login', { replace: true });
    } else {
      setLogoutError(result.error || 'Failed to log out.');
    }
  }

  function renderSidebarContent(onLinkClick) {
    return (
      <>
        <div className="cc-sidebar-header">
          <BrandMark size={28} />
          <span className="cc-brand-title">CleanCity AI</span>
        </div>

        <nav className="cc-nav-list" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onLinkClick}
                className={({ isActive }) =>
                  `cc-nav-link${isActive ? ' active' : ''}`
                }
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="cc-sidebar-footer">
          <div className="small text-secondary fw-medium mb-1">
            Management Unit
          </div>
          {currentUser?.management ? (
            <div>
              <div className="small fw-semibold text-truncate">
                {currentUser.management.managementName}
              </div>
              <div className="cc-mono text-secondary" style={{ fontSize: '0.75rem' }}>
                {currentUser.management.managementId}
              </div>
            </div>
          ) : (
            <div className="small text-secondary">
              {activeRole === USER_ROLES.ADMIN ? (
                <NavLink
                  to="/admin-profile"
                  onClick={onLinkClick}
                  className="text-primary text-decoration-none fw-medium"
                >
                  Set Management Profile
                </NavLink>
              ) : (
                'Not assigned yet'
              )}
            </div>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="cc-shell">
      {/* Desktop Sidebar (hidden when Sweeper/Supervisor must choose management first) */}
      {!requiresManagementSelection && (
        <aside className="cc-sidebar d-none d-lg-flex">
          {renderSidebarContent(undefined)}
        </aside>
      )}

      {/* Mobile Drawer */}
      {!requiresManagementSelection && mobileMenuOpen && (
        <>
          <div
            className="cc-drawer-backdrop d-lg-none"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="cc-mobile-drawer d-lg-none">
            <div className="position-relative">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary position-absolute top-0 end-0 m-3"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {renderSidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </>
      )}

      {/* Main Content Area */}
      <div className="cc-main-wrapper">
        <header className="cc-topbar">
          <div className="d-flex align-items-center gap-3 min-w-0">
            {!requiresManagementSelection ? (
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-lg-none d-inline-flex align-items-center justify-content-center"
                aria-label="Open navigation menu"
                onClick={() => setMobileMenuOpen(true)}
              >
                <Menu size={18} />
              </button>
            ) : (
              <BrandMark size={26} />
            )}
            <span className="fw-semibold text-truncate">{currentTitle}</span>
          </div>

          <div className="d-flex align-items-center gap-3 flex-shrink-0">
            {/* Notification Center */}
            <NotificationCenter />

            {/* User Profile Menu */}
            <div className="cc-popover-anchor" ref={profileMenuRef}>
              <button
                type="button"
                className="cc-profile-trigger"
                aria-label="Open user profile menu"
                aria-expanded={profileMenuOpen}
                aria-haspopup="true"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
              >
                <span className="cc-avatar-initials">{initials}</span>
                <div className="text-start d-none d-sm-block">
                  <div className="small fw-semibold lh-sm">{resolvedName}</div>
                  <div className="text-secondary" style={{ fontSize: '0.72rem' }}>
                    {activeRole}
                  </div>
                </div>
                <ChevronDown size={15} className="text-secondary" />
              </button>

              {profileMenuOpen && (
                <div
                  className="cc-popover-panel cc-profile-panel"
                  role="menu"
                  aria-label="User profile options"
                >
                  <div className="px-3 py-3 border-bottom">
                    <div className="small fw-semibold text-truncate">
                      {resolvedName}
                    </div>
                    <div
                      className="text-secondary text-truncate"
                      style={{ fontSize: '0.78rem' }}
                    >
                      {currentUser?.email}
                    </div>
                    <div
                      className="text-secondary mt-1"
                      style={{ fontSize: '0.74rem' }}
                    >
                      Role: {activeRole}
                    </div>
                  </div>

                  {/* Dark Mode Toggle Switch */}
                  <div className="px-3 py-2 border-bottom">
                    <div className="d-flex align-items-center justify-content-between gap-2 py-1">
                      <label
                        htmlFor="dark-mode-switch"
                        className="d-flex align-items-center gap-2 small fw-medium mb-0"
                        style={{ cursor: 'pointer' }}
                      >
                        {isDark ? <Moon size={16} /> : <Sun size={16} />}
                        <span>Dark Mode</span>
                      </label>
                      <div className="form-check form-switch m-0">
                        <input
                          id="dark-mode-switch"
                          className="form-check-input"
                          type="checkbox"
                          role="switch"
                          checked={isDark}
                          onChange={toggleTheme}
                          aria-label="Toggle dark mode"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="cc-profile-item text-danger"
                  >
                    <span className="d-inline-flex align-items-center gap-2 fw-medium">
                      <LogOut size={15} />
                      <span>Logout</span>
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="cc-content">
          {logoutError && (
            <div className="alert alert-danger py-2 mb-3" role="alert">
              {logoutError}
            </div>
          )}
          {!requiresManagementSelection && activeRole === USER_ROLES.SWEEPER && (
            <SweeperLiveGpsBar />
          )}
          {requiresManagementSelection ? <ChooseManagementPage /> : <Outlet />}
        </main>
      </div>
    </div>
  );
}
