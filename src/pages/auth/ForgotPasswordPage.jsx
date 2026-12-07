import { useState } from 'react';
import { Link } from 'react-router-dom';
import BrandMark from '../../assets/BrandMark.jsx';
import { useAuth } from '../../firebase/AuthContext.jsx';

export default function ForgotPasswordPage() {
  const { isFirebaseConfigured, resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [sentMessage, setSentMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage('');
    setSentMessage('');

    if (!email.trim()) {
      setErrorMessage('Please enter the email address associated with your account.');
      return;
    }

    setSubmitting(true);
    const result = await resetPassword(email);
    setSubmitting(false);

    if (result.ok) {
      setSentMessage(
        'If an account exists for that email in Firebase, a password reset link has been sent.'
      );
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

        <h2 className="h5 fw-semibold mb-1">Reset your password</h2>
        <p className="text-secondary small mb-3">
          Enter your registered email address to request password reset instructions.
        </p>

        {errorMessage && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {errorMessage}
          </div>
        )}

        {sentMessage && (
          <div className="alert alert-success small py-2 mb-3" role="alert">
            {sentMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-3">
            <label htmlFor="reset-email" className="form-label small fw-medium">
              Email Address
            </label>
            <input
              id="reset-email"
              type="email"
              className="form-control"
              placeholder="name@municipality.gov"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary w-100"
            disabled={submitting}
          >
            {submitting ? 'Sending Reset Link...' : 'Send Reset Link'}
          </button>
        </form>

        <div className="text-center mt-4 pt-3 border-top">
          <Link
            to="/login"
            className="small fw-medium text-decoration-none text-primary"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
