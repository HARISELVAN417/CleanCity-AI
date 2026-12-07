import { useCallback, useState } from 'react';
import { Building2, CheckCircle2, Search } from 'lucide-react';
import EmptyState from '../components/EmptyState.jsx';
import { useAuth } from '../firebase/AuthContext.jsx';
import { managementService } from '../services/municipalServices.js';

export default function ChooseManagementPage() {
  const { currentUser, activeRole, refreshUser } = useAuth();
  const [showDirectory, setShowDirectory] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [managements, setManagements] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const loadManagements = useCallback(async (query = '') => {
    setLoading(true);
    setErrorMessage('');
    try {
      const result = await managementService.listManagements(query);
      setManagements(result.data || []);
    } catch (error) {
      setErrorMessage(error?.message || 'Unable to load managements.');
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleOpenDirectory() {
    setShowDirectory(true);
    await loadManagements(searchQuery);
  }

  async function handleSearchSubmit(event) {
    event.preventDefault();
    await loadManagements(searchQuery);
  }

  async function handleEnterManagement() {
    if (!selectedId) {
      setErrorMessage('Please select a management from the list first.');
      return;
    }

    setSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');
    const result = await managementService.enterManagement(selectedId);
    setSubmitting(false);

    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }

    await refreshUser();
    window.dispatchEvent(new Event('cc:refresh-notifications'));
    setSuccessMessage(
      activeRole === 'Sweeper'
        ? 'Your management selection was submitted and the Admin has been notified.'
        : 'Connected to the selected management.'
    );
  }

  const pendingConnection = currentUser?.connectionRequest;

  return (
    <div className="mx-auto" style={{ maxWidth: '860px' }}>
      {!showDirectory ? (
        <div className="cc-card">
          <div className="cc-card-body text-center py-5 px-4">
            <div className="cc-empty-icon mx-auto mb-3">
              <Building2 size={24} strokeWidth={1.8} />
            </div>
            <h1 className="h4 fw-bold mb-2">Welcome, {currentUser?.fullName}</h1>
            <p
              className="text-secondary mx-auto mb-4"
              style={{ maxWidth: '520px', fontSize: '0.94rem' }}
            >
              {activeRole === 'Sweeper'
                ? 'Choose your municipal management to notify the administrator and activate your sweeper workspace.'
                : 'Choose the municipal management you supervise to access assigned areas, sweepers, and attendance.'}
            </p>

            {pendingConnection && (
              <div
                className="alert alert-success text-start mx-auto mb-4"
                style={{ maxWidth: '520px' }}
                role="status"
              >
                <div className="d-flex align-items-center gap-2 fw-semibold mb-1">
                  <CheckCircle2 size={16} />
                  <span>Management Connection Submitted</span>
                </div>
                <div className="small">
                  You entered{' '}
                  <strong>
                    {pendingConnection.managementName} (
                    <span className="cc-mono">
                      {pendingConnection.managementId}
                    </span>
                    )
                  </strong>
                  . Waiting for the Admin to add your email (
                  <span className="cc-mono">{currentUser?.email}</span>) in
                  Sweeper Management.
                </div>
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary px-4 py-2"
              onClick={handleOpenDirectory}
            >
              Choose Management
            </button>
          </div>
        </div>
      ) : (
        <div className="cc-card">
          <div className="cc-card-header">
            <div>
              <h1 className="h5 fw-bold mb-0">Choose Management</h1>
              <p className="text-secondary small mb-0">
                Search registered managements, select yours, and click Enter
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setShowDirectory(false)}
            >
              Back
            </button>
          </div>

          <div className="cc-card-body">
            {errorMessage && (
              <div className="alert alert-danger small py-2 mb-3" role="alert">
                {errorMessage}
              </div>
            )}

            {successMessage && (
              <div className="alert alert-success small py-2 mb-3" role="alert">
                {successMessage}
              </div>
            )}

            {/* Search Input + Search Button */}
            <form onSubmit={handleSearchSubmit} className="row g-2 mb-4">
              <div className="col-12 col-sm-8">
                <div className="input-group">
                  <span className="input-group-text">
                    <Search size={15} className="text-secondary" />
                  </span>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Search by management name, management ID, or admin..."
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    aria-label="Search registered managements"
                  />
                </div>
              </div>
              <div className="col-6 col-sm-2">
                <button
                  type="submit"
                  className="btn btn-primary w-100"
                  disabled={loading}
                >
                  Search
                </button>
              </div>
              <div className="col-6 col-sm-2">
                <button
                  type="button"
                  className="btn btn-outline-secondary w-100"
                  onClick={() => {
                    setSearchQuery('');
                    loadManagements('');
                  }}
                >
                  Show All
                </button>
              </div>
            </form>

            {loading ? (
              <div className="text-center py-4 text-secondary small">
                Loading registered managements...
              </div>
            ) : managements.length > 0 ? (
              <>
                <div className="table-responsive border rounded-3 mb-3">
                  <table className="table cc-table table-hover mb-0">
                    <thead>
                      <tr>
                        <th style={{ width: '44px' }}>Select</th>
                        <th>Management ID</th>
                        <th>Management Name</th>
                        <th>Administrator</th>
                      </tr>
                    </thead>
                    <tbody>
                      {managements.map((mgt) => {
                        const isSelected = selectedId === mgt.managementId;
                        return (
                          <tr
                            key={mgt.managementId}
                            onClick={() => setSelectedId(mgt.managementId)}
                            style={{ cursor: 'pointer' }}
                          >
                            <td>
                              <input
                                type="radio"
                                name="selectedManagement"
                                className="form-check-input"
                                checked={isSelected}
                                onChange={() => setSelectedId(mgt.managementId)}
                                aria-label={`Select ${mgt.managementName}`}
                              />
                            </td>
                            <td className="cc-mono fw-semibold">
                              {mgt.managementId}
                            </td>
                            <td className="fw-medium">{mgt.managementName}</td>
                            <td className="text-secondary">{mgt.adminName}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="d-flex justify-content-end">
                  <button
                    type="button"
                    className="btn btn-primary px-4"
                    disabled={!selectedId || submitting}
                    onClick={handleEnterManagement}
                  >
                    {submitting ? 'Submitting...' : 'Enter'}
                  </button>
                </div>
              </>
            ) : (
              <EmptyState
                icon={Building2}
                title="No registered managements found"
                description="Ask your municipal Admin to register their Management Name and ID on their Management Profile page."
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
