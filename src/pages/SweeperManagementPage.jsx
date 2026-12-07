import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  GripVertical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import AppModal from '../components/AppModal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useAuth } from '../firebase/AuthContext.jsx';
import {
  managementService,
  sweeperService,
} from '../services/municipalServices.js';

const EMPLOYMENT_STATUSES = ['Active', 'Inactive', 'On Leave'];

const INITIAL_FORM = {
  name: '',
  email: '',
  phone: '',
  assignedArea: '',
  employmentStatus: 'Active',
};

export default function SweeperManagementPage() {
  const { currentUser } = useAuth();
  const [sweepers, setSweepers] = useState([]);
  const [nextSweeperId, setNextSweeperId] = useState(2001);
  const [connectedSweepers, setConnectedSweepers] = useState([]);
  const [loadingConnected, setLoadingConnected] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [areaFilter, setAreaFilter] = useState('');

  const [showFormModal, setShowFormModal] = useState(false);
  const [editingSweeper, setEditingSweeper] = useState(null);
  const [selectedSweeper, setSelectedSweeper] = useState(null);
  const [deletingSweeper, setDeletingSweeper] = useState(null);

  const [formValues, setFormValues] = useState(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const draggedConnRef = useRef(null);

  const loadAll = useCallback(async () => {
    setLoadError('');
    setLoadingConnected(true);
    try {
      const [sweepersRes, connectedRes] = await Promise.all([
        sweeperService.listSweepers(),
        managementService.listConnectedSweepers(),
      ]);
      setSweepers(sweepersRes.data || []);
      setNextSweeperId(sweepersRes.nextSweeperId || 2001);
      setConnectedSweepers(connectedRes.data || []);
    } catch (error) {
      setLoadError(error?.message || 'Unable to load sweeper directory.');
    } finally {
      setLoadingConnected(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, currentUser?.managementId]);

  useEffect(() => {
    if (!showFormModal || editingSweeper) return undefined;
    const interval = setInterval(loadAll, 10000);
    return () => clearInterval(interval);
  }, [showFormModal, editingSweeper, loadAll]);

  function openAddModal() {
    setEditingSweeper(null);
    setFormValues(INITIAL_FORM);
    setFormErrors({});
    setSubmitError('');
    setShowFormModal(true);
    loadAll();
  }

  function openEditModal(sweeper) {
    setEditingSweeper(sweeper);
    setFormValues({
      name: sweeper.name || '',
      email: sweeper.email || '',
      phone: sweeper.phone || '',
      assignedArea: sweeper.assignedArea || '',
      employmentStatus: sweeper.employmentStatus || 'Active',
    });
    setFormErrors({});
    setSubmitError('');
    setShowFormModal(true);
  }

  function handleSelectConnectedSweeper(conn) {
    setFormValues((prev) => ({
      ...prev,
      name: conn.sweeperName || prev.name,
      email: conn.sweeperEmail || prev.email,
    }));
    setFormErrors((prev) => ({ ...prev, name: '', email: '' }));
  }

  function handleDragStart(event, conn) {
    const payload = {
      name: conn.sweeperName,
      email: conn.sweeperEmail,
    };
    draggedConnRef.current = payload;
    try {
      event.dataTransfer.setData('application/json', JSON.stringify(payload));
      event.dataTransfer.setData('text/plain', JSON.stringify(payload));
      event.dataTransfer.effectAllowed = 'copy';
    } catch {
      // Fallback ref handles restricted dataTransfer environments
    }
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragOver(false);
    try {
      const raw =
        event.dataTransfer?.getData('application/json') ||
        event.dataTransfer?.getData('text/plain');
      const parsed = raw ? JSON.parse(raw) : draggedConnRef.current;
      if (parsed && (parsed.name || parsed.email)) {
        setFormValues((prev) => ({
          ...prev,
          name: parsed.name || prev.name,
          email: parsed.email || prev.email,
        }));
        setFormErrors((prev) => ({ ...prev, name: '', email: '' }));
      }
    } catch {
      if (draggedConnRef.current) {
        const fallback = draggedConnRef.current;
        setFormValues((prev) => ({
          ...prev,
          name: fallback.name || prev.name,
          email: fallback.email || prev.email,
        }));
        setFormErrors((prev) => ({ ...prev, name: '', email: '' }));
      }
    } finally {
      draggedConnRef.current = null;
    }
  }

  function validateForm() {
    const errors = {};
    if (!formValues.name.trim()) {
      errors.name = 'Sweeper name is required.';
    }
    if (!formValues.email.trim()) {
      errors.email = 'Sweeper email ID is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formValues.email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (!formValues.phone.trim()) {
      errors.phone = 'Phone number is required.';
    } else if (!/^[+\d\s()-]{7,20}$/.test(formValues.phone.trim())) {
      errors.phone = 'Enter a valid phone number.';
    }
    if (!formValues.assignedArea.trim()) {
      errors.assignedArea = 'Assigned area is required.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    if (!validateForm()) return;

    setSubmitting(true);
    const result = editingSweeper
      ? await sweeperService.updateSweeper(editingSweeper.sweeperId, formValues)
      : await sweeperService.createSweeper(formValues);
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    setShowFormModal(false);
    await loadAll();
    window.dispatchEvent(new Event('cc:refresh-notifications'));
  }

  async function handleConfirmDelete() {
    if (!deletingSweeper) return;
    setSubmitting(true);
    const result = await sweeperService.deleteSweeper(deletingSweeper.sweeperId);
    setSubmitting(false);
    if (!result.ok) {
      setLoadError(result.error);
    } else {
      await loadAll();
    }
    setDeletingSweeper(null);
  }

  const filteredSweepers = sweepers.filter((item) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      item.name?.toLowerCase().includes(query) ||
      String(item.sweeperId).includes(query) ||
      item.email?.toLowerCase().includes(query) ||
      item.phone?.toLowerCase().includes(query);

    const matchesStatus =
      statusFilter === 'All' || item.employmentStatus === statusFilter;

    const matchesArea =
      !areaFilter.trim() ||
      item.assignedArea?.toLowerCase().includes(areaFilter.trim().toLowerCase());

    return matchesSearch && matchesStatus && matchesArea;
  });

  const pendingConnected = connectedSweepers.filter(
    (conn) => conn.status !== 'Added' && !conn.assignedSweeperId
  );

  return (
    <div>
      <PageHeader
        title="Sweeper Management"
        subtitle="Manage sanitation personnel records, auto-assigned Sweeper IDs (starting 2001), and management connections"
        action={
          <button
            type="button"
            className="btn btn-primary d-inline-flex align-items-center gap-2"
            onClick={openAddModal}
          >
            <Plus size={16} />
            <span>Add Sweeper</span>
          </button>
        }
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      {pendingConnected.length > 0 && (
        <div
          className="alert alert-success small py-2 mb-3 d-flex align-items-center justify-content-between gap-2"
          role="status"
        >
          <span>
            <strong>{pendingConnected.length}</strong> connected sweeper
            {pendingConnected.length === 1 ? ' is' : 's are'} waiting to be added
            ({pendingConnected.map((c) => c.sweeperName).join(', ')}).
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary flex-shrink-0"
            onClick={openAddModal}
          >
            Add &amp; Drag-Drop
          </button>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="row g-3 align-items-end">
            <div className="col-12 col-md-5">
              <label htmlFor="sweeper-search" className="form-label small fw-medium">
                Search Sweepers
              </label>
              <div className="input-group">
                <span className="input-group-text">
                  <Search size={15} className="text-secondary" />
                </span>
                <input
                  id="sweeper-search"
                  type="text"
                  className="form-control"
                  placeholder="Search by name, ID, email, or phone..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <label htmlFor="sweeper-area-filter" className="form-label small fw-medium">
                Filter by Area
              </label>
              <input
                id="sweeper-area-filter"
                type="text"
                className="form-control"
                placeholder="Enter area name or ID"
                value={areaFilter}
                onChange={(event) => setAreaFilter(event.target.value)}
              />
            </div>

            <div className="col-12 col-sm-6 col-md-2">
              <label htmlFor="sweeper-status-filter" className="form-label small fw-medium">
                Employment Status
              </label>
              <select
                id="sweeper-status-filter"
                className="form-select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="All">All Statuses</option>
                {EMPLOYMENT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-12 col-md-2">
              <button
                type="button"
                className="btn btn-outline-secondary w-100"
                onClick={() => {
                  setSearchQuery('');
                  setAreaFilter('');
                  setStatusFilter('All');
                }}
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Sweeper Table */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Sweeper Directory</h2>
          <span className="text-secondary small cc-tabular">
            {filteredSweepers.length} records · Next Sweeper ID: {nextSweeperId}
          </span>
        </div>
        <div className="cc-card-body p-0">
          {filteredSweepers.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Sweeper ID</th>
                    <th>Sweeper Name</th>
                    <th>Email ID</th>
                    <th>Phone Number</th>
                    <th>Assigned Area</th>
                    <th>Employment Status</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSweepers.map((sweeper) => (
                    <tr key={sweeper.sweeperId}>
                      <td className="cc-mono fw-semibold">{sweeper.sweeperId}</td>
                      <td className="fw-medium">{sweeper.name}</td>
                      <td className="text-secondary">{sweeper.email}</td>
                      <td className="cc-tabular">{sweeper.phone}</td>
                      <td>{sweeper.assignedArea}</td>
                      <td>{sweeper.employmentStatus}</td>
                      <td className="text-end">
                        <div className="d-inline-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                            onClick={() => setSelectedSweeper(sweeper)}
                          >
                            <Eye size={14} />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
                            onClick={() => openEditModal(sweeper)}
                          >
                            <Pencil size={14} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                            onClick={() => setDeletingSweeper(sweeper)}
                          >
                            <Trash2 size={14} />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={Users}
              title="No sweeper records available"
              description="Add a sweeper using the Add Sweeper button. The first sweeper ID starts automatically at 2001."
              action={
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm"
                  onClick={openAddModal}
                >
                  Open Add Sweeper Form
                </button>
              }
            />
          )}
        </div>
      </div>

      {/* Add / Edit Sweeper Modal with Drag-and-Drop Connected Sweepers */}
      <AppModal
        show={showFormModal}
        size="lg"
        title={editingSweeper ? 'Edit Sweeper Details' : 'Add New Sweeper'}
        onClose={() => setShowFormModal(false)}
      >
        {submitError && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {submitError}
          </div>
        )}

        <div className="row g-4">
          {!editingSweeper && (
            <div className="col-12 col-md-5">
              <div className="border rounded-3 p-3 h-100">
                <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                  <h3 className="h6 fw-semibold mb-0">
                    Connected Sweepers
                  </h3>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                    onClick={loadAll}
                    disabled={loadingConnected}
                    title="Refresh connected sweepers"
                  >
                    <RefreshCw size={13} />
                    <span>Refresh</span>
                  </button>
                </div>
                <p className="text-secondary small mb-3">
                  Drag and drop a sweeper card onto the form (or click Select) to
                  auto-fill their name and email ID.
                </p>

                {loadingConnected && pendingConnected.length === 0 ? (
                  <div className="text-secondary small py-3 text-center border rounded-2">
                    Checking connected sweepers...
                  </div>
                ) : pendingConnected.length > 0 ? (
                  <div className="d-flex flex-column gap-2">
                    {pendingConnected.map((conn) => (
                      <div
                        key={conn.id}
                        draggable
                        onDragStart={(event) => handleDragStart(event, conn)}
                        onDragEnd={() => {
                          draggedConnRef.current = null;
                        }}
                        className="border rounded-2 p-2 d-flex align-items-center justify-content-between gap-2"
                        style={{ cursor: 'grab' }}
                      >
                        <div className="d-flex align-items-center gap-2 min-w-0">
                          <GripVertical
                            size={16}
                            className="text-secondary flex-shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="small fw-semibold text-truncate">
                              {conn.sweeperName}
                            </div>
                            <div
                              className="text-secondary text-truncate"
                              style={{ fontSize: '0.76rem' }}
                            >
                              {conn.sweeperEmail}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary flex-shrink-0"
                          onClick={() => handleSelectConnectedSweeper(conn)}
                        >
                          Select
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-secondary small py-3 px-2 text-center border rounded-2">
                    {connectedSweepers.length > 0
                      ? 'All connected sweepers have already been added to your directory.'
                      : 'No pending sweepers have joined your management yet.'}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className={editingSweeper ? 'col-12' : 'col-12 col-md-7'}>
            <form onSubmit={handleFormSubmit} noValidate>
              {!editingSweeper && (
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  className="rounded-3 p-3 mb-3 text-center small"
                  style={{
                    border: `1.5px dashed ${
                      dragOver ? 'var(--cc-green-accent)' : 'var(--cc-border-dashed)'
                    }`,
                    backgroundColor: dragOver
                      ? 'var(--cc-green-soft)'
                      : 'var(--cc-surface-subtle)',
                  }}
                >
                  Drop a connected sweeper card here to fill Sweeper Name and
                  Email ID
                </div>
              )}

              <div className="mb-3">
                <label className="form-label small fw-medium">Sweeper ID</label>
                <input
                  type="text"
                  className="form-control cc-mono"
                  value={
                    editingSweeper
                      ? String(editingSweeper.sweeperId)
                      : `Auto-assigned (${nextSweeperId})`
                  }
                  disabled
                  readOnly
                />
              </div>

              <div className="mb-3">
                <label
                  htmlFor="form-sweeper-name"
                  className="form-label small fw-medium"
                >
                  Sweeper Name
                </label>
                <input
                  id="form-sweeper-name"
                  type="text"
                  className={`form-control ${formErrors.name ? 'is-invalid' : ''}`}
                  placeholder="Enter full name or drag & drop"
                  value={formValues.name}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onChange={(event) =>
                    setFormValues({ ...formValues, name: event.target.value })
                  }
                />
                {formErrors.name && (
                  <div className="invalid-feedback">{formErrors.name}</div>
                )}
              </div>

              <div className="mb-3">
                <label
                  htmlFor="form-sweeper-email"
                  className="form-label small fw-medium"
                >
                  Sweeper Email ID (Drag &amp; Drop Supported)
                </label>
                <input
                  id="form-sweeper-email"
                  type="email"
                  className={`form-control ${formErrors.email ? 'is-invalid' : ''}`}
                  placeholder="sweeper@municipality.gov"
                  value={formValues.email}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onChange={(event) =>
                    setFormValues({ ...formValues, email: event.target.value })
                  }
                />
                {formErrors.email && (
                  <div className="invalid-feedback">{formErrors.email}</div>
                )}
              </div>

              <div className="mb-3">
                <label
                  htmlFor="form-sweeper-phone"
                  className="form-label small fw-medium"
                >
                  Phone Number
                </label>
                <input
                  id="form-sweeper-phone"
                  type="tel"
                  className={`form-control ${formErrors.phone ? 'is-invalid' : ''}`}
                  placeholder="Enter contact number"
                  value={formValues.phone}
                  onChange={(event) =>
                    setFormValues({ ...formValues, phone: event.target.value })
                  }
                />
                {formErrors.phone && (
                  <div className="invalid-feedback">{formErrors.phone}</div>
                )}
              </div>

              <div className="mb-3">
                <label
                  htmlFor="form-sweeper-area"
                  className="form-label small fw-medium"
                >
                  Assigned Area
                </label>
                <input
                  id="form-sweeper-area"
                  type="text"
                  className={`form-control ${formErrors.assignedArea ? 'is-invalid' : ''}`}
                  placeholder="Enter assigned area name or ID"
                  value={formValues.assignedArea}
                  onChange={(event) =>
                    setFormValues({
                      ...formValues,
                      assignedArea: event.target.value,
                    })
                  }
                />
                {formErrors.assignedArea && (
                  <div className="invalid-feedback">
                    {formErrors.assignedArea}
                  </div>
                )}
              </div>

              <div className="mb-3">
                <label
                  htmlFor="form-sweeper-status"
                  className="form-label small fw-medium"
                >
                  Employment Status
                </label>
                <select
                  id="form-sweeper-status"
                  className="form-select"
                  value={formValues.employmentStatus}
                  onChange={(event) =>
                    setFormValues({
                      ...formValues,
                      employmentStatus: event.target.value,
                    })
                  }
                >
                  {EMPLOYMENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>

              <div className="d-flex justify-content-end gap-2 pt-2 border-top">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => setShowFormModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting}
                >
                  {submitting
                    ? 'Submitting...'
                    : editingSweeper
                      ? 'Save Changes'
                      : 'Submit Sweeper'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </AppModal>

      {/* Individual Sweeper Profile Modal */}
      <AppModal
        show={Boolean(selectedSweeper)}
        title="Sweeper Profile"
        onClose={() => setSelectedSweeper(null)}
        footer={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSelectedSweeper(null)}
          >
            Close
          </button>
        }
      >
        {selectedSweeper && (
          <dl className="row mb-0 g-2">
            <dt className="col-sm-5 text-secondary small fw-medium">Sweeper ID</dt>
            <dd className="col-sm-7 cc-mono fw-semibold">
              {selectedSweeper.sweeperId}
            </dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Sweeper Name</dt>
            <dd className="col-sm-7 fw-semibold">{selectedSweeper.name}</dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Email ID</dt>
            <dd className="col-sm-7">{selectedSweeper.email}</dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Phone Number</dt>
            <dd className="col-sm-7 cc-tabular">{selectedSweeper.phone}</dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Assigned Area</dt>
            <dd className="col-sm-7">{selectedSweeper.assignedArea}</dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Employment Status</dt>
            <dd className="col-sm-7 mb-0">{selectedSweeper.employmentStatus}</dd>
          </dl>
        )}
      </AppModal>

      {/* Delete Confirmation Modal */}
      <AppModal
        show={Boolean(deletingSweeper)}
        title="Delete Sweeper"
        onClose={() => setDeletingSweeper(null)}
        footer={
          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => setDeletingSweeper(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={submitting}
              onClick={handleConfirmDelete}
            >
              {submitting ? 'Deleting...' : 'Delete Sweeper'}
            </button>
          </div>
        }
      >
        {deletingSweeper && (
          <p className="mb-0 small">
            Are you sure you want to remove{' '}
            <strong>{deletingSweeper.name}</strong> (Sweeper ID:{' '}
            <span className="cc-mono">{deletingSweeper.sweeperId}</span>) from
            your management?
          </p>
        )}
      </AppModal>
    </div>
  );
}
