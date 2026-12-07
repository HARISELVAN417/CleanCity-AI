import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  GripVertical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import AppModal from '../components/AppModal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useAuth } from '../firebase/AuthContext.jsx';
import {
  SUPERVISOR_PAGE_OPTIONS,
  SUPERVISOR_ROLES,
} from '../routes/navigationConfig.js';
import {
  managementService,
  supervisorService,
  sweeperService,
} from '../services/municipalServices.js';

const INITIAL_FORM = {
  name: '',
  email: '',
  supervisorRole: 'Supervisor',
  allowedPages: ['/dashboard', '/sweepers', '/areas', '/attendance', '/tasks'],
  assignedSweeperIds: [],
};

export default function SupervisorManagementPage() {
  const { currentUser } = useAuth();
  const [supervisors, setSupervisors] = useState([]);
  const [nextSupervisorId, setNextSupervisorId] = useState(3001);
  const [connectedSupervisors, setConnectedSupervisors] = useState([]);
  const [connectedSweepers, setConnectedSweepers] = useState([]);
  const [sweepers, setSweepers] = useState([]);
  const [loadingData, setLoadingData] = useState(false);

  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');

  const [showFormModal, setShowFormModal] = useState(false);
  const [editingSupervisor, setEditingSupervisor] = useState(null);
  const [selectedSupervisor, setSelectedSupervisor] = useState(null);
  const [deletingSupervisor, setDeletingSupervisor] = useState(null);

  const [formValues, setFormValues] = useState(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const draggedConnRef = useRef(null);

  const loadAll = useCallback(async () => {
    setLoadError('');
    setLoadingData(true);
    try {
      const [supRes, connectedSupRes, sweepersRes, connectedSwRes] =
        await Promise.all([
          supervisorService.listSupervisors(),
          managementService.listConnectedSupervisors(),
          sweeperService.listSweepers(),
          managementService.listConnectedSweepers(),
        ]);
      setSupervisors(supRes.data || []);
      setNextSupervisorId(supRes.nextSupervisorId || 3001);
      setConnectedSupervisors(connectedSupRes.data || []);
      setSweepers(sweepersRes.data || []);
      setConnectedSweepers(connectedSwRes.data || []);
    } catch (error) {
      setLoadError(error?.message || 'Unable to load supervisor directory.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll, currentUser?.managementId]);

  useEffect(() => {
    if (!showFormModal) return undefined;
    const interval = setInterval(loadAll, 10000);
    return () => clearInterval(interval);
  }, [showFormModal, loadAll]);

  function openAddModal() {
    setEditingSupervisor(null);
    setFormValues(INITIAL_FORM);
    setFormErrors({});
    setSubmitError('');
    setShowFormModal(true);
    loadAll();
  }

  function openEditModal(supervisor) {
    setEditingSupervisor(supervisor);
    setFormValues({
      name: supervisor.name || '',
      email: supervisor.email || '',
      supervisorRole: supervisor.supervisorRole || 'Supervisor',
      allowedPages: Array.isArray(supervisor.allowedPages)
        ? [...supervisor.allowedPages]
        : [],
      assignedSweeperIds: Array.isArray(supervisor.assignedSweeperIds)
        ? [...supervisor.assignedSweeperIds]
        : [],
    });
    setFormErrors({});
    setSubmitError('');
    setShowFormModal(true);
    loadAll();
  }

  function handleSelectConnectedSupervisor(conn) {
    setFormValues((prev) => ({
      ...prev,
      name: conn.supervisorName || prev.name,
      email: conn.supervisorEmail || prev.email,
    }));
    setFormErrors((prev) => ({ ...prev, name: '', email: '' }));
  }

  function handleDragStart(event, conn) {
    const payload = {
      name: conn.supervisorName,
      email: conn.supervisorEmail,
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

  function handleTogglePage(pagePath) {
    setFormValues((prev) => {
      const exists = prev.allowedPages.includes(pagePath);
      const nextPages = exists
        ? prev.allowedPages.filter((p) => p !== pagePath)
        : [...prev.allowedPages, pagePath];
      return { ...prev, allowedPages: nextPages };
    });
    setFormErrors((prev) => ({ ...prev, allowedPages: '' }));
  }

  function handleToggleAllPages() {
    const allPaths = SUPERVISOR_PAGE_OPTIONS.map((p) => p.path);
    const allSelected =
      allPaths.length > 0 &&
      allPaths.every((p) => formValues.allowedPages.includes(p));
    setFormValues((prev) => ({
      ...prev,
      allowedPages: allSelected ? [] : allPaths,
    }));
    setFormErrors((prev) => ({ ...prev, allowedPages: '' }));
  }

  function handleToggleSweeper(sweeperId) {
    setFormValues((prev) => {
      const exists = prev.assignedSweeperIds.includes(sweeperId);
      const nextIds = exists
        ? prev.assignedSweeperIds.filter((id) => id !== sweeperId)
        : [...prev.assignedSweeperIds, sweeperId];
      return { ...prev, assignedSweeperIds: nextIds };
    });
  }

  function handleToggleAllSweepers() {
    const allIds = sweepers.map((s) => s.sweeperId);
    const allSelected =
      allIds.length > 0 &&
      allIds.every((id) => formValues.assignedSweeperIds.includes(id));
    setFormValues((prev) => ({
      ...prev,
      assignedSweeperIds: allSelected ? [] : allIds,
    }));
  }

  function validateForm() {
    const errors = {};
    if (!formValues.name.trim()) {
      errors.name = 'Supervisor name is required.';
    }
    if (!formValues.email.trim()) {
      errors.email = 'Supervisor email ID is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formValues.email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (!formValues.supervisorRole) {
      errors.supervisorRole = 'Please select a supervisor role.';
    }
    if (!formValues.allowedPages || formValues.allowedPages.length === 0) {
      errors.allowedPages = 'Select at least one page for the supervisor.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    if (!validateForm()) return;

    setSubmitting(true);
    const payload = {
      name: formValues.name.trim(),
      email: formValues.email.trim(),
      supervisorRole: formValues.supervisorRole,
      allowedPages: formValues.allowedPages,
      assignedSweeperIds: formValues.assignedSweeperIds,
    };

    const result = editingSupervisor
      ? await supervisorService.updateSupervisor(
          editingSupervisor.supervisorId,
          payload
        )
      : await supervisorService.createSupervisor(payload);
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
    if (!deletingSupervisor) return;
    setSubmitting(true);
    const result = await supervisorService.deleteSupervisor(
      deletingSupervisor.supervisorId
    );
    setSubmitting(false);
    if (!result.ok) {
      setLoadError(result.error);
    } else {
      await loadAll();
    }
    setDeletingSupervisor(null);
  }

  const pageLabelMap = Object.fromEntries(
    SUPERVISOR_PAGE_OPTIONS.map((item) => [item.path, item.label])
  );

  const filteredSupervisors = supervisors.filter((item) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      item.name?.toLowerCase().includes(query) ||
      String(item.supervisorId).includes(query) ||
      item.email?.toLowerCase().includes(query) ||
      item.supervisorRole?.toLowerCase().includes(query);

    const matchesRole =
      roleFilter === 'All' || item.supervisorRole === roleFilter;

    return matchesSearch && matchesRole;
  });

  const pendingConnected = connectedSupervisors.filter(
    (conn) => conn.status !== 'Added' && !conn.assignedSupervisorId
  );

  const pendingConnectedSweepers = connectedSweepers.filter(
    (conn) => conn.status !== 'Added' && !conn.assignedSweeperId
  );

  const allPagesSelected =
    SUPERVISOR_PAGE_OPTIONS.length > 0 &&
    SUPERVISOR_PAGE_OPTIONS.every((p) =>
      formValues.allowedPages.includes(p.path)
    );

  const allSweepersSelected =
    sweepers.length > 0 &&
    sweepers.every((sw) =>
      formValues.assignedSweeperIds.includes(sw.sweeperId)
    );

  return (
    <div>
      <PageHeader
        title="Supervisor Management"
        subtitle="Add supervisors via drag-and-drop email, assign roles, control page access, and allocate sweepers"
        action={
          <button
            type="button"
            className="btn btn-primary d-inline-flex align-items-center gap-2"
            onClick={openAddModal}
          >
            <Plus size={16} />
            <span>Add Supervisor</span>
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
            <strong>{pendingConnected.length}</strong> connected supervisor
            {pendingConnected.length === 1 ? ' is' : 's are'} waiting to be
            configured ({pendingConnected.map((c) => c.supervisorName).join(', ')}
            ).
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
            <div className="col-12 col-md-6">
              <label
                htmlFor="supervisor-search"
                className="form-label small fw-medium"
              >
                Search Supervisors
              </label>
              <div className="input-group">
                <span className="input-group-text">
                  <Search size={15} className="text-secondary" />
                </span>
                <input
                  id="supervisor-search"
                  type="text"
                  className="form-control"
                  placeholder="Search by name, supervisor ID, email, or role..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
            </div>

            <div className="col-12 col-sm-6 col-md-4">
              <label
                htmlFor="supervisor-role-filter"
                className="form-label small fw-medium"
              >
                Filter by Role
              </label>
              <select
                id="supervisor-role-filter"
                className="form-select"
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value)}
              >
                <option value="All">All Roles</option>
                {SUPERVISOR_ROLES.map((roleName) => (
                  <option key={roleName} value={roleName}>
                    {roleName}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-12 col-sm-6 col-md-2">
              <button
                type="button"
                className="btn btn-outline-secondary w-100"
                onClick={() => {
                  setSearchQuery('');
                  setRoleFilter('All');
                }}
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Supervisor Directory Table */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Supervisor Directory</h2>
          <span className="text-secondary small cc-tabular">
            {filteredSupervisors.length} records · Next Supervisor ID:{' '}
            {nextSupervisorId}
          </span>
        </div>
        <div className="cc-card-body p-0">
          {filteredSupervisors.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Supervisor ID</th>
                    <th>Name</th>
                    <th>Email ID</th>
                    <th>Role</th>
                    <th>Page Access</th>
                    <th>Assigned Sweepers</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSupervisors.map((supervisor) => {
                    const pageCount = supervisor.allowedPages?.length || 0;
                    const sweeperCount =
                      supervisor.assignedSweeperIds?.length || 0;
                    const pageSummary =
                      pageCount === SUPERVISOR_PAGE_OPTIONS.length
                        ? `All ${pageCount} pages`
                        : `${pageCount} of ${SUPERVISOR_PAGE_OPTIONS.length} pages`;
                    return (
                      <tr key={supervisor.supervisorId}>
                        <td className="cc-mono fw-semibold">
                          {supervisor.supervisorId}
                        </td>
                        <td className="fw-medium">{supervisor.name}</td>
                        <td className="text-secondary">{supervisor.email}</td>
                        <td>{supervisor.supervisorRole}</td>
                        <td className="cc-tabular">{pageSummary}</td>
                        <td className="cc-tabular">
                          {sweeperCount}{' '}
                          {sweeperCount === 1 ? 'sweeper' : 'sweepers'}
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex gap-2">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                              onClick={() => setSelectedSupervisor(supervisor)}
                            >
                              <Eye size={14} />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
                              onClick={() => openEditModal(supervisor)}
                            >
                              <Pencil size={14} />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                              onClick={() => setDeletingSupervisor(supervisor)}
                            >
                              <Trash2 size={14} />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="No supervisor records available"
              description="Add a supervisor to configure their role, choose which pages they can access, and assign sweepers."
              action={
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm"
                  onClick={openAddModal}
                >
                  Open Add Supervisor Form
                </button>
              }
            />
          )}
        </div>
      </div>

      {/* Add / Edit Supervisor Modal */}
      <AppModal
        show={showFormModal}
        size="lg"
        title={
          editingSupervisor ? 'Edit Supervisor Access' : 'Add New Supervisor'
        }
        onClose={() => setShowFormModal(false)}
      >
        {submitError && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {submitError}
          </div>
        )}

        <div className="row g-4">
          {!editingSupervisor && (
            <div className="col-12 col-lg-4">
              <div className="border rounded-3 p-3 h-100">
                <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                  <h3 className="h6 fw-semibold mb-0">Connected Supervisors</h3>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                    onClick={loadAll}
                    disabled={loadingData}
                    title="Refresh connected supervisors"
                  >
                    <RefreshCw size={13} />
                    <span>Refresh</span>
                  </button>
                </div>
                <p className="text-secondary small mb-3">
                  Drag and drop a supervisor card onto the email field or drop
                  zone (or click Select) to auto-fill Name and Email ID.
                </p>

                {loadingData && pendingConnected.length === 0 ? (
                  <div className="text-secondary small py-3 px-2 text-center border rounded-2">
                    Checking connected supervisors...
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
                              {conn.supervisorName}
                            </div>
                            <div
                              className="text-secondary text-truncate"
                              style={{ fontSize: '0.76rem' }}
                            >
                              {conn.supervisorEmail}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary flex-shrink-0"
                          onClick={() => handleSelectConnectedSupervisor(conn)}
                        >
                          Select
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-secondary small py-3 px-2 text-center border rounded-2">
                    {connectedSupervisors.length > 0
                      ? 'All connected supervisors have already been configured.'
                      : 'No pending supervisors have joined your management yet. Supervisors must sign in and enter your Management ID, or you can enter details directly.'}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className={editingSupervisor ? 'col-12' : 'col-12 col-lg-8'}>
            <form onSubmit={handleFormSubmit} noValidate>
              {!editingSupervisor && (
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
                      dragOver
                        ? 'var(--cc-green-accent)'
                        : 'var(--cc-border-dashed)'
                    }`,
                    backgroundColor: dragOver
                      ? 'var(--cc-green-soft)'
                      : 'var(--cc-surface-subtle)',
                  }}
                >
                  Drop a connected supervisor card here to fill Supervisor Name
                  and Email ID
                </div>
              )}

              <div className="row g-3 mb-3">
                <div className="col-12 col-sm-4">
                  <label className="form-label small fw-medium">
                    Supervisor ID
                  </label>
                  <input
                    type="text"
                    className="form-control cc-mono"
                    value={
                      editingSupervisor
                        ? String(editingSupervisor.supervisorId)
                        : `Auto (${nextSupervisorId})`
                    }
                    disabled
                    readOnly
                  />
                </div>

                <div className="col-12 col-sm-8">
                  <label
                    htmlFor="form-supervisor-role"
                    className="form-label small fw-medium"
                  >
                    Select Role
                  </label>
                  <select
                    id="form-supervisor-role"
                    className={`form-select ${
                      formErrors.supervisorRole ? 'is-invalid' : ''
                    }`}
                    value={formValues.supervisorRole}
                    onChange={(event) =>
                      setFormValues({
                        ...formValues,
                        supervisorRole: event.target.value,
                      })
                    }
                  >
                    {SUPERVISOR_ROLES.map((roleName) => (
                      <option key={roleName} value={roleName}>
                        {roleName}
                      </option>
                    ))}
                  </select>
                  {formErrors.supervisorRole && (
                    <div className="invalid-feedback">
                      {formErrors.supervisorRole}
                    </div>
                  )}
                </div>
              </div>

              <div className="row g-3 mb-3">
                <div className="col-12 col-sm-6">
                  <label
                    htmlFor="form-supervisor-name"
                    className="form-label small fw-medium"
                  >
                    Supervisor Name
                  </label>
                  <input
                    id="form-supervisor-name"
                    type="text"
                    className={`form-control ${
                      formErrors.name ? 'is-invalid' : ''
                    }`}
                    placeholder="Enter full name or drop card"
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

                <div className="col-12 col-sm-6">
                  <label
                    htmlFor="form-supervisor-email"
                    className="form-label small fw-medium"
                  >
                    Supervisor Email ID (Drag &amp; Drop Supported)
                  </label>
                  <input
                    id="form-supervisor-email"
                    type="email"
                    className={`form-control ${
                      formErrors.email ? 'is-invalid' : ''
                    }`}
                    placeholder="supervisor@municipality.gov"
                    value={formValues.email}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                    onChange={(event) =>
                      setFormValues({
                        ...formValues,
                        email: event.target.value,
                      })
                    }
                  />
                  {formErrors.email && (
                    <div className="invalid-feedback">{formErrors.email}</div>
                  )}
                </div>
              </div>

              {/* Page Access Checkboxes + Select All */}
              <div className="mb-3">
                <div className="d-flex align-items-center justify-content-between mb-2">
                  <div>
                    <span className="form-label small fw-semibold mb-0 d-block">
                      Page Access Permissions
                    </span>
                    <span className="text-secondary" style={{ fontSize: '0.76rem' }}>
                      Choose which pages this supervisor can access (
                      {formValues.allowedPages.length} /{' '}
                      {SUPERVISOR_PAGE_OPTIONS.length} selected)
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={handleToggleAllPages}
                  >
                    {allPagesSelected ? 'Deselect All' : 'Select All'}
                  </button>
                </div>

                <div
                  className={`border rounded-3 p-3 ${
                    formErrors.allowedPages ? 'border-danger' : ''
                  }`}
                >
                  <div className="row g-2">
                    {SUPERVISOR_PAGE_OPTIONS.map((page) => {
                      const checked = formValues.allowedPages.includes(
                        page.path
                      );
                      const checkId = `sup-page-${page.path.replace(/\//g, '')}`;
                      return (
                        <div key={page.path} className="col-12 col-sm-6">
                          <div className="form-check">
                            <input
                              id={checkId}
                              type="checkbox"
                              className="form-check-input"
                              checked={checked}
                              onChange={() => handleTogglePage(page.path)}
                            />
                            <label
                              htmlFor={checkId}
                              className="form-check-label small"
                              style={{ cursor: 'pointer' }}
                            >
                              <span className="fw-medium d-block">
                                {page.label}
                              </span>
                              <span
                                className="text-secondary d-block"
                                style={{ fontSize: '0.73rem' }}
                              >
                                {page.description}
                              </span>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                {formErrors.allowedPages && (
                  <div className="text-danger small mt-1">
                    {formErrors.allowedPages}
                  </div>
                )}
              </div>

              {/* Assign Sweepers Checkboxes + Select All */}
              <div className="mb-3">
                <div className="d-flex align-items-center justify-content-between mb-2">
                  <div>
                    <span className="form-label small fw-semibold mb-0 d-block">
                      Assign Sweepers
                    </span>
                    <span className="text-secondary" style={{ fontSize: '0.76rem' }}>
                      Choose which sweepers this supervisor manages (
                      {formValues.assignedSweeperIds.length} / {sweepers.length}{' '}
                      selected)
                    </span>
                  </div>
                  {sweepers.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      onClick={handleToggleAllSweepers}
                    >
                      {allSweepersSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  )}
                </div>

                <div
                  className="border rounded-3 p-3"
                  style={{ maxHeight: '210px', overflowY: 'auto' }}
                >
                  {sweepers.length > 0 ? (
                    <div className="row g-2">
                      {sweepers.map((sw) => {
                        const checked = formValues.assignedSweeperIds.includes(
                          sw.sweeperId
                        );
                        const checkId = `sup-sweeper-${sw.sweeperId}`;
                        return (
                          <div key={sw.sweeperId} className="col-12 col-sm-6">
                            <div className="form-check">
                              <input
                                id={checkId}
                                type="checkbox"
                                className="form-check-input"
                                checked={checked}
                                onChange={() =>
                                  handleToggleSweeper(sw.sweeperId)
                                }
                              />
                              <label
                                htmlFor={checkId}
                                className="form-check-label small"
                                style={{ cursor: 'pointer' }}
                              >
                                <span className="fw-medium d-block">
                                  {sw.name}{' '}
                                  <span className="cc-mono text-secondary">
                                    ({sw.sweeperId})
                                  </span>
                                </span>
                                <span
                                  className="text-secondary d-block text-truncate"
                                  style={{ fontSize: '0.73rem' }}
                                >
                                  {sw.assignedArea} · {sw.email}
                                </span>
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-secondary small text-center py-2">
                      {pendingConnectedSweepers.length > 0
                        ? `${pendingConnectedSweepers.length} pending sweeper(s) (${pendingConnectedSweepers
                            .map((c) => c.sweeperName)
                            .join(', ')}) joined your management. Add them in Sweeper Management first so you can assign them here.`
                        : 'No sweepers have been added to your management yet. Add sweepers first in Sweeper Management or assign them later.'}
                    </div>
                  )}
                </div>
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
                    : editingSupervisor
                      ? 'Save Changes'
                      : 'Submit Supervisor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </AppModal>

      {/* View Supervisor Details Modal */}
      <AppModal
        show={Boolean(selectedSupervisor)}
        title="Supervisor Access Profile"
        onClose={() => setSelectedSupervisor(null)}
        footer={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSelectedSupervisor(null)}
          >
            Close
          </button>
        }
      >
        {selectedSupervisor && (
          <dl className="row mb-0 g-2">
            <dt className="col-sm-4 text-secondary small fw-medium">
              Supervisor ID
            </dt>
            <dd className="col-sm-8 cc-mono fw-semibold">
              {selectedSupervisor.supervisorId}
            </dd>

            <dt className="col-sm-4 text-secondary small fw-medium">Name</dt>
            <dd className="col-sm-8 fw-semibold">{selectedSupervisor.name}</dd>

            <dt className="col-sm-4 text-secondary small fw-medium">
              Email ID
            </dt>
            <dd className="col-sm-8">{selectedSupervisor.email}</dd>

            <dt className="col-sm-4 text-secondary small fw-medium">Role</dt>
            <dd className="col-sm-8">{selectedSupervisor.supervisorRole}</dd>

            <dt className="col-sm-4 text-secondary small fw-medium">
              Accessible Pages
            </dt>
            <dd className="col-sm-8">
              {selectedSupervisor.allowedPages?.length > 0 ? (
                <ul className="list-unstyled mb-0 small">
                  {selectedSupervisor.allowedPages.map((p) => (
                    <li key={p}>{pageLabelMap[p] || p}</li>
                  ))}
                </ul>
              ) : (
                <span className="text-secondary small">None</span>
              )}
            </dd>

            <dt className="col-sm-4 text-secondary small fw-medium">
              Assigned Sweepers
            </dt>
            <dd className="col-sm-8 mb-0">
              {selectedSupervisor.assignedSweepers?.length > 0 ? (
                <ul className="list-unstyled mb-0 small">
                  {selectedSupervisor.assignedSweepers.map((sw) => (
                    <li key={sw.sweeperId}>
                      <span className="fw-medium">{sw.name}</span>{' '}
                      <span className="cc-mono text-secondary">
                        ({sw.sweeperId})
                      </span>{' '}
                      · <span className="text-secondary">{sw.assignedArea}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-secondary small">
                  No sweepers assigned yet
                </span>
              )}
            </dd>
          </dl>
        )}
      </AppModal>

      {/* Delete Confirmation Modal */}
      <AppModal
        show={Boolean(deletingSupervisor)}
        title="Delete Supervisor"
        onClose={() => setDeletingSupervisor(null)}
        footer={
          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => setDeletingSupervisor(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={submitting}
              onClick={handleConfirmDelete}
            >
              {submitting ? 'Deleting...' : 'Delete Supervisor'}
            </button>
          </div>
        }
      >
        {deletingSupervisor && (
          <p className="mb-0 small">
            Are you sure you want to remove{' '}
            <strong>{deletingSupervisor.name}</strong> (Supervisor ID:{' '}
            <span className="cc-mono">{deletingSupervisor.supervisorId}</span>)
            from your management?
          </p>
        )}
      </AppModal>
    </div>
  );
}
