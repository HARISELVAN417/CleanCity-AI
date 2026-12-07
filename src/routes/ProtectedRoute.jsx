import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../firebase/AuthContext.jsx';
import { USER_ROLES } from '../firebase/authService.js';
import { getDefaultRouteForUser } from './navigationConfig.js';

export default function ProtectedRoute({ children, allowedRoles }) {
  const { currentUser, authLoading, activeRole } = useAuth();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="cc-loading-screen d-flex flex-column align-items-center justify-content-center">
        <div className="spinner-border text-primary mb-3" role="status">
          <span className="visually-hidden">Checking authentication...</span>
        </div>
        <p className="text-secondary small mb-0">Verifying session...</p>
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const fallbackRoute = getDefaultRouteForUser(currentUser);

  if (allowedRoles && !allowedRoles.includes(activeRole)) {
    return <Navigate to={fallbackRoute} replace />;
  }

  if (activeRole === USER_ROLES.SUPERVISOR && allowedRoles) {
    const allowedPages = currentUser?.supervisorProfile?.allowedPages;
    if (Array.isArray(allowedPages) && allowedPages.length > 0) {
      if (!allowedPages.includes(location.pathname)) {
        return <Navigate to={fallbackRoute} replace />;
      }
    } else if (location.pathname === '/cleaning-forecast') {
      return <Navigate to={fallbackRoute} replace />;
    }
  }

  return children;
}
