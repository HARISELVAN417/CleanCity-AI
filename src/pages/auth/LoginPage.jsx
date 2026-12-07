import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import BrandMark from '../../assets/BrandMark.jsx';
import { useAuth } from '../../firebase/AuthContext.jsx';
import { getDefaultRouteForUser } from '../../routes/navigationConfig.js';

export default function LoginPage() {
  const { currentUser, isFirebaseConfigured, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();

  if (currentUser) {
    const redirectTo =
      location.state?.from?.pathname || getDefaultRouteForUser(currentUser);
    return <Navigate to={redirectTo} replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage('');

    if (!email.trim() || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    const result = await login(email, password);
    setSubmitting(false);

    if (result.ok) {
      const target =
        location.state?.from?.pathname ||
        getDefaultRouteForUser(result.user || currentUser);
      navigate(target, { replace: true });
    } else {
      setErrorMessage(result.error);
    }
  }

  return (
    <div className="cc-auth-page">
      <div className="cc-auth-card">
        <div className="d-flex align-items-center gap-2 mb-3">
          <BrandMark size={32} />
          <div>
            <h1 className="h5 fw-bold mb-0">CleanCity AI</h1>
            <p className="text-secondary small mb-0">
              Smart Sweeper Management System
            </p>
          </div>
        </div>

        <hr className="my-3" />

        <h2 className="h5 fw-semibold mb-1">Sign in to your account</h2>
        <p className="text-secondary small mb-3">
          Enter your municipal email and password to continue.
        </p>

        {errorMessage && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-3">
            <label htmlFor="login-email" className="form-label small fw-medium">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              className="form-control"
              placeholder="name@municipality.gov"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>

          <div className="mb-2">
            <div className="d-flex justify-content-between align-items-center mb-1">
              <label
                htmlFor="login-password"
                className="form-label small fw-medium mb-0"
              >
                Password
              </label>
              <Link
                to="/forgot-password"
                className="small text-decoration-none text-primary"
              >
                Forgot password?
              </Link>
            </div>
            <input
              id="login-password"
              type="password"
              className="form-control"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary w-100 mt-3"
            disabled={submitting}
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="text-center mt-4 pt-3 border-top">
          <span className="text-secondary small">Need an account? </span>
          <Link
            to="/register"
            className="small fw-medium text-decoration-none text-primary"
          >
            Register
          </Link>
        </div>
      </div>
    </div>
  );
}
