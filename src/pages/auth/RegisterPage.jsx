import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import BrandMark from '../../assets/BrandMark.jsx';
import { useAuth } from '../../firebase/AuthContext.jsx';
import { ALL_ROLES, USER_ROLES } from '../../firebase/authService.js';
import {
  getDefaultRouteForRole,
  getDefaultRouteForUser,
} from '../../routes/navigationConfig.js';

export default function RegisterPage() {
  const { currentUser, isFirebaseConfigured, register } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState(USER_ROLES.SWEEPER);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const navigate = useNavigate();

  if (currentUser) {
    return <Navigate to={getDefaultRouteForUser(currentUser)} replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage('');

    if (!fullName.trim() || !email.trim() || !password || !confirmPassword) {
      setErrorMessage('All fields are required to register.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const result = await register({ fullName, email, password, role });
    setSubmitting(false);

    if (result.ok) {
      const target = result.user
        ? getDefaultRouteForUser(result.user)
        : getDefaultRouteForRole(role);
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

        <h2 className="h5 fw-semibold mb-1">Create an account</h2>
        <p className="text-secondary small mb-3">
          Register with your name, email, role, and password.
        </p>

        {errorMessage && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-3">
            <label htmlFor="reg-name" className="form-label small fw-medium">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              className="form-control"
              placeholder="Enter full name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              required
            />
          </div>

          <div className="mb-3">
            <label htmlFor="reg-email" className="form-label small fw-medium">
              Email Address
            </label>
            <input
              id="reg-email"
              type="email"
              className="form-control"
              placeholder="name@municipality.gov"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>

          <div className="mb-3">
            <label htmlFor="reg-role" className="form-label small fw-medium">
              Account Role
            </label>
            <select
              id="reg-role"
              className="form-select"
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              {ALL_ROLES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <div className="form-text">
              If an Admin already added your email ID, registering or logging in
              with that email connects you to your management automatically.
            </div>
          </div>

          <div className="mb-3">
            <label htmlFor="reg-password" className="form-label small fw-medium">
              Password
            </label>
            <input
              id="reg-password"
              type="password"
              className="form-control"
              placeholder="Minimum 6 characters"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
          </div>

          <div className="mb-3">
            <label
              htmlFor="reg-confirm-password"
              className="form-label small fw-medium"
            >
              Confirm Password
            </label>
            <input
              id="reg-confirm-password"
              type="password"
              className="form-control"
              placeholder="Re-enter password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary w-100"
            disabled={submitting}
          >
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <div className="text-center mt-4 pt-3 border-top">
          <span className="text-secondary small">Already registered? </span>
          <Link
            to="/login"
            className="small fw-medium text-decoration-none text-primary"
          >
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
