import { useEffect, useState } from 'react';
import { Eye, MapPinned, Pencil, Plus, Search } from 'lucide-react';
import AppModal from '../components/AppModal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useAuth } from '../firebase/AuthContext.jsx';
import { USER_ROLES } from '../firebase/authService.js';
import { areaService } from '../services/municipalServices.js';

const INITIAL_FORM = {
  areaName: '',
  areaId: '',
  description: '',
  assignedSupervisor: '',
};

export default function AreaManagementPage() {
  const { activeRole } = useAuth();
  const isSupervisor = activeRole === USER_ROLES.SUPERVISOR;

  const [areas, setAreas] = useState([]);
  const [serviceMessage, setServiceMessage] = useState(
    'Data will appear once connected to the backend.'
  );
  const [searchQuery, setSearchQuery] = useState('');

  const [showFormModal, setShowFormModal] = useState(false);
  const [editingArea, setEditingArea] = useState(null);
  const [selectedArea, setSelectedArea] = useState(null);
  const [formValues, setFormValues] = useState(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadAreas() {
    try {
      const result = await areaService.listAreas();
      setAreas(result.data || []);
      if (result.message) {
        setServiceMessage(result.message);
      }
    } catch (error) {
      setServiceMessage(error?.message || 'Unable to load cleaning areas.');
    }
  }

  useEffect(() => {
    loadAreas();
  }, []);

  function openAddModal() {
    setEditingArea(null);
    setFormValues(INITIAL_FORM);
    setFormErrors({});
    setSubmitError('');
    setShowFormModal(true);
  }

  function openEditModal(area) {
    setEditingArea(area);
    setFormValues({
      areaName: area.areaName || '',
      areaId: area.areaId || '',
      description: area.description || '',
      assignedSupervisor: area.assignedSupervisor || '',
    });
    setFormErrors({});
    setSubmitError('');
    setShowFormModal(true);
  }

  function validateForm() {
    const errors = {};
    if (!formValues.areaName.trim()) {
      errors.areaName = 'Area name is required.';
    }
    if (!formValues.areaId.trim()) {
      errors.areaId = 'Area ID is required.';
    }
    if (!formValues.description.trim()) {
      errors.description = 'Description is required.';
    }
    if (!formValues.assignedSupervisor.trim()) {
      errors.assignedSupervisor = 'Assigned supervisor is required.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    if (!validateForm()) return;

    setSubmitting(true);
    const result = editingArea
      ? await areaService.updateArea(editingArea.areaId, formValues)
      : await areaService.createArea(formValues);
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    setShowFormModal(false);
    await loadAreas();
  }

  const filteredAreas = areas.filter((area) => {
    const query = searchQuery.trim().toLowerCase();
    return (
      !query ||
      area.areaName?.toLowerCase().includes(query) ||
      area.areaId?.toLowerCase().includes(query) ||
      area.assignedSupervisor?.toLowerCase().includes(query)
    );
  });

  return (
    <div>
      <PageHeader
        title={isSupervisor ? 'Assigned Areas' : 'Area Management'}
        subtitle={
          isSupervisor
            ? 'Review cleaning zones assigned under your supervision'
            : 'Define municipal cleaning zones, descriptions, and supervisor assignments'
        }
        action={
          !isSupervisor && (
            <button
              type="button"
              className="btn btn-primary d-inline-flex align-items-center gap-2"
              onClick={openAddModal}
            >
              <Plus size={16} />
              <span>Add Area</span>
            </button>
          )
        }
      />

      {/* Search Bar */}
      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="row g-3 align-items-end">
            <div className="col-12 col-md-9">
              <label htmlFor="area-search" className="form-label small fw-medium">
                Search Cleaning Areas
              </label>
              <div className="input-group">
                <span className="input-group-text">
                  <Search size={15} className="text-secondary" />
                </span>
                <input
                  id="area-search"
                  type="text"
                  className="form-control"
                  placeholder="Search by area name, area ID, or assigned supervisor..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
            </div>
            <div className="col-12 col-md-3">
              <button
                type="button"
                className="btn btn-outline-secondary w-100"
                onClick={() => setSearchQuery('')}
              >
                Clear Search
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Areas Table */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">
            {isSupervisor ? 'Assigned Cleaning Zones' : 'Cleaning Areas'}
          </h2>
          <span className="text-secondary small cc-tabular">
            {filteredAreas.length} records
          </span>
        </div>
        <div className="cc-card-body p-0">
          {filteredAreas.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Area ID</th>
                    <th>Area Name</th>
                    <th>Description</th>
                    <th>Assigned Supervisor</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAreas.map((area) => (
                    <tr key={area.areaId}>
                      <td className="cc-mono">{area.areaId}</td>
                      <td className="fw-medium">{area.areaName}</td>
                      <td className="text-secondary">{area.description}</td>
                      <td>{area.assignedSupervisor}</td>
                      <td className="text-end">
                        <div className="d-inline-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                            onClick={() => setSelectedArea(area)}
                          >
                            <Eye size={14} />
                            <span>Details</span>
                          </button>
                          {!isSupervisor && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
                              onClick={() => openEditModal(area)}
                            >
                              <Pencil size={14} />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={MapPinned}
              title="No cleaning areas available"
              description={serviceMessage}
              action={
                !isSupervisor && (
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm"
                    onClick={openAddModal}
                  >
                    Open Add Area Form
                  </button>
                )
              }
            />
          )}
        </div>
      </div>

      {/* Add / Edit Area Modal */}
      <AppModal
        show={showFormModal}
        title={editingArea ? 'Edit Cleaning Area' : 'Add Cleaning Area'}
        onClose={() => setShowFormModal(false)}
      >
        {submitError && (
          <div className="alert alert-warning small py-2 mb-3" role="alert">
            {submitError}
          </div>
        )}
        <form onSubmit={handleFormSubmit} noValidate>
          <div className="mb-3">
            <label htmlFor="form-area-name" className="form-label small fw-medium">
              Area Name
            </label>
            <input
              id="form-area-name"
              type="text"
              className={`form-control ${formErrors.areaName ? 'is-invalid' : ''}`}
              placeholder="Enter cleaning area name"
              value={formValues.areaName}
              onChange={(event) =>
                setFormValues({ ...formValues, areaName: event.target.value })
              }
            />
            {formErrors.areaName && (
              <div className="invalid-feedback">{formErrors.areaName}</div>
            )}
          </div>

          <div className="mb-3">
            <label htmlFor="form-area-id" className="form-label small fw-medium">
              Area ID
            </label>
            <input
              id="form-area-id"
              type="text"
              className={`form-control cc-mono ${formErrors.areaId ? 'is-invalid' : ''}`}
              placeholder="Enter municipal area ID"
              value={formValues.areaId}
              disabled={Boolean(editingArea)}
              onChange={(event) =>
                setFormValues({ ...formValues, areaId: event.target.value })
              }
            />
            {formErrors.areaId && (
              <div className="invalid-feedback">{formErrors.areaId}</div>
            )}
          </div>

          <div className="mb-3">
            <label htmlFor="form-area-desc" className="form-label small fw-medium">
              Description
            </label>
            <textarea
              id="form-area-desc"
              rows={3}
              className={`form-control ${formErrors.description ? 'is-invalid' : ''}`}
              placeholder="Describe street coverage, landmarks, or sanitation scope"
              value={formValues.description}
              onChange={(event) =>
                setFormValues({ ...formValues, description: event.target.value })
              }
            />
            {formErrors.description && (
              <div className="invalid-feedback">{formErrors.description}</div>
            )}
          </div>

          <div className="mb-3">
            <label htmlFor="form-area-supervisor" className="form-label small fw-medium">
              Assigned Supervisor
            </label>
            <input
              id="form-area-supervisor"
              type="text"
              className={`form-control ${formErrors.assignedSupervisor ? 'is-invalid' : ''}`}
              placeholder="Enter assigned supervisor name or ID"
              value={formValues.assignedSupervisor}
              onChange={(event) =>
                setFormValues({
                  ...formValues,
                  assignedSupervisor: event.target.value,
                })
              }
            />
            {formErrors.assignedSupervisor && (
              <div className="invalid-feedback">
                {formErrors.assignedSupervisor}
              </div>
            )}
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
                ? 'Saving...'
                : editingArea
                  ? 'Save Changes'
                  : 'Save Area'}
            </button>
          </div>
        </form>
      </AppModal>

      {/* Area Details Modal */}
      <AppModal
        show={Boolean(selectedArea)}
        title="Cleaning Area Details"
        onClose={() => setSelectedArea(null)}
        footer={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSelectedArea(null)}
          >
            Close
          </button>
        }
      >
        {selectedArea && (
          <dl className="row mb-0">
            <dt className="col-sm-5 text-secondary small fw-medium">Area Name</dt>
            <dd className="col-sm-7 fw-semibold">{selectedArea.areaName}</dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Area ID</dt>
            <dd className="col-sm-7 cc-mono">{selectedArea.areaId}</dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Assigned Supervisor</dt>
            <dd className="col-sm-7">{selectedArea.assignedSupervisor}</dd>

            <dt className="col-sm-5 text-secondary small fw-medium">Description</dt>
            <dd className="col-sm-7 mb-0">{selectedArea.description}</dd>
          </dl>
        )}
      </AppModal>
    </div>
  );
}
