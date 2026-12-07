import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './components/ThemeContext.jsx';
import { AuthProvider, useAuth } from './firebase/AuthContext.jsx';
import { USER_ROLES } from './firebase/authService.js';
import DashboardLayout from './layouts/DashboardLayout.jsx';
import AdminProfilePage from './pages/AdminProfilePage.jsx';
import AreaManagementPage from './pages/AreaManagementPage.jsx';
import AttendancePage from './pages/AttendancePage.jsx';
import CctvCamerasPage from './pages/CctvCamerasPage.jsx';
import CleaningEvidencePage from './pages/CleaningEvidencePage.jsx';
import CleaningForecastPage from './pages/CleaningForecastPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ExternalCctvCameraPage from './pages/ExternalCctvCameraPage.jsx';
import GpsTrackingPage from './pages/GpsTrackingPage.jsx';
import SupervisorManagementPage from './pages/SupervisorManagementPage.jsx';
import SweeperManagementPage from './pages/SweeperManagementPage.jsx';
import TaskManagementPage from './pages/TaskManagementPage.jsx';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage.jsx';
import LoginPage from './pages/auth/LoginPage.jsx';
import RegisterPage from './pages/auth/RegisterPage.jsx';
import MyAttendancePage from './pages/sweeper/MyAttendancePage.jsx';
import MyEvidencePage from './pages/sweeper/MyEvidencePage.jsx';
import MyProfilePage from './pages/sweeper/MyProfilePage.jsx';
import MyTasksPage from './pages/sweeper/MyTasksPage.jsx';
import ProtectedRoute from './routes/ProtectedRoute.jsx';
import { getDefaultRouteForUser } from './routes/navigationConfig.js';

function RootRedirect() {
  const { currentUser, authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="cc-loading-screen d-flex align-items-center justify-content-center">
        <div className="spinner-border text-primary" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getDefaultRouteForUser(currentUser)} replace />;
}

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    function handleQuotaExceeded() {
      setMapsQuotaExceeded(true);
    }
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        {mapsQuotaExceeded && (
          <div
            className="alert alert-warning rounded-0 border-0 border-bottom mb-0 py-2 px-3 text-center small sticky-top"
            role="alert"
            style={{ zIndex: 1080 }}
          >
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="fw-semibold text-decoration-underline alert-link"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <BrowserRouter>
        <Routes>
          {/* Public Authentication & External Mobile CCTV Routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/cctv-cam/:cameraId" element={<ExternalCctvCameraPage />} />

          {/* Protected Application Routes */}
          <Route
            element={
              <ProtectedRoute>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            {/* Admin & Supervisor Routes */}
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin-profile"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                  <AdminProfilePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/supervisors"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                  <SupervisorManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/sweepers"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}>
                  <SweeperManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/areas"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}>
                  <AreaManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/attendance"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}>
                  <AttendancePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/tasks"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}>
                  <TaskManagementPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/gps-tracking"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}>
                  <GpsTrackingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cleaning-evidence"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}>
                  <CleaningEvidencePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cctv-cameras"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                  <CctvCamerasPage />
                </ProtectedRoute>
              }
            />

            {/* Admin & Authorized Supervisor Route */}
            <Route
              path="/cleaning-forecast"
              element={
                <ProtectedRoute
                  allowedRoles={[USER_ROLES.ADMIN, USER_ROLES.SUPERVISOR]}
                >
                  <CleaningForecastPage />
                </ProtectedRoute>
              }
            />

            {/* Sweeper-Only Routes */}
            <Route
              path="/my-profile"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.SWEEPER]}>
                  <MyProfilePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-attendance"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.SWEEPER]}>
                  <MyAttendancePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-tasks"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.SWEEPER]}>
                  <MyTasksPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-evidence"
              element={
                <ProtectedRoute allowedRoles={[USER_ROLES.SWEEPER]}>
                  <MyEvidencePage />
                </ProtectedRoute>
              }
            />
          </Route>

          {/* Root & Fallback */}
          <Route path="/" element={<RootRedirect />} />
          <Route path="*" element={<RootRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
    </ThemeProvider>
  );
}
