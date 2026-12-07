import { useCallback, useEffect, useState } from 'react';
import { Camera, Check, Eye, Search, X } from 'lucide-react';
import AppModal from '../components/AppModal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import EvidenceUploadSection from '../components/EvidenceUploadSection.jsx';
import PageHeader from '../components/PageHeader.jsx';
import {
  evidenceService,
  taskService,
} from '../services/municipalServices.js';

export default function CleaningEvidencePage() {
  const [submissions, setSubmissions] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('All');
  const [selectedEvidence, setSelectedEvidence] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const loadEvidence = useCallback(async () => {
    setLoadError('');
    try {
      const [evidenceRes, tasksRes] = await Promise.all([
        evidenceService.listEvidence(),
        taskService.listTasks().catch(() => ({ data: [] })),
      ]);
      setSubmissions(evidenceRes.data || []);
      setTasks(tasksRes.data || []);
    } catch (error) {
      setLoadError(error?.message || 'Unable to load cleaning evidence.');
    }
  }, []);

  useEffect(() => {
    loadEvidence();
  }, [loadEvidence]);

  async function handleVerify(id, status) {
    setBusyId(id);
    setLoadError('');
    const result = await evidenceService.verifyEvidence(id, status);
    setBusyId(null);

    if (!result.ok) {
      setLoadError(result.error);
      return;
    }

    await loadEvidence();
    window.dispatchEvent(new Event('cc:refresh-notifications'));
  }

  const filteredSubmissions = submissions.filter((item) => {
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      item.taskReference?.toLowerCase().includes(query) ||
      item.associatedSweeper?.toLowerCase().includes(query) ||
      item.assignedArea?.toLowerCase().includes(query);

    const matchesStatus =
      verificationFilter === 'All' ||
      item.verificationStatus === verificationFilter;

    return matchesSearch && matchesStatus;
  });

  return (
    <div>
      <PageHeader
        title="Cleaning Evidence"
        subtitle="Review three-photo cleaning submissions, inspect photos, and verify completion"
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      {/* Three-Photo Upload Form */}
      <div className="cc-card mb-4">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">
            Three-Photo Evidence Submission
          </h2>
          <span className="text-secondary small">
            Before · During · After Cleaning
          </span>
        </div>
        <div className="cc-card-body">
          <EvidenceUploadSection
            taskOptions={tasks}
            onSubmitEvidence={(formData) =>
              evidenceService.submitEvidence(formData)
            }
            onSuccess={loadEvidence}
          />
        </div>
      </div>

      {/* Filters */}
      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="row g-3 align-items-end">
            <div className="col-12 col-md-6">
              <label htmlFor="ev-search" className="form-label small fw-medium">
                Search Evidence Records
              </label>
              <div className="input-group">
                <span className="input-group-text">
                  <Search size={15} className="text-secondary" />
                </span>
                <input
                  id="ev-search"
                  type="text"
                  className="form-control"
                  placeholder="Search by task reference, sweeper, or area..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <label htmlFor="ev-status-filter" className="form-label small fw-medium">
                Verification Status
              </label>
              <select
                id="ev-status-filter"
                className="form-select"
                value={verificationFilter}
                onChange={(event) => setVerificationFilter(event.target.value)}
              >
                <option value="All">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Verified">Verified</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <button
                type="button"
                className="btn btn-outline-secondary w-100"
                onClick={() => {
                  setSearchQuery('');
                  setVerificationFilter('All');
                }}
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Evidence Records Table */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Submitted Cleaning Evidence</h2>
          <span className="text-secondary small cc-tabular">
            {filteredSubmissions.length} records
          </span>
        </div>
        <div className="cc-card-body p-0">
          {filteredSubmissions.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Task Reference</th>
                    <th>Associated Sweeper</th>
                    <th>Assigned Area</th>
                    <th>Submission Date & Time</th>
                    <th>Verification Status</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSubmissions.map((item) => (
                    <tr key={item.id}>
                      <td className="cc-mono fw-semibold">{item.taskReference}</td>
                      <td>{item.associatedSweeper}</td>
                      <td>{item.assignedArea}</td>
                      <td className="cc-mono">{item.submissionDateTime}</td>
                      <td>
                        <span
                          className={
                            item.verificationStatus === 'Verified'
                              ? 'text-primary fw-semibold'
                              : item.verificationStatus === 'Rejected'
                                ? 'text-danger fw-semibold'
                                : 'text-secondary'
                          }
                        >
                          {item.verificationStatus}
                        </span>
                      </td>
                      <td className="text-end">
                        <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                            onClick={() => setSelectedEvidence(item)}
                          >
                            <Eye size={14} />
                            <span>Photos</span>
                          </button>
                          {item.verificationStatus === 'Pending' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
                                disabled={busyId === item.id}
                                onClick={() => handleVerify(item.id, 'Verified')}
                              >
                                <Check size={14} />
                                <span>Verify</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                                disabled={busyId === item.id}
                                onClick={() => handleVerify(item.id, 'Rejected')}
                              >
                                <X size={14} />
                              </button>
                            </>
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
              icon={Camera}
              title="No cleaning evidence submitted yet"
              description="Submitted before, during, and after cleaning photos will appear here."
            />
          )}
        </div>
      </div>

      {/* Photo Inspection Modal */}
      <AppModal
        show={Boolean(selectedEvidence)}
        size="lg"
        title={
          selectedEvidence
            ? `Evidence Photos — ${selectedEvidence.taskReference}`
            : 'Evidence Photos'
        }
        onClose={() => setSelectedEvidence(null)}
        footer={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSelectedEvidence(null)}
          >
            Close
          </button>
        }
      >
        {selectedEvidence && (
          <div className="row g-3">
            {[
              { label: 'Before Cleaning', src: selectedEvidence.beforePhotoPath },
              { label: 'During Cleaning', src: selectedEvidence.duringPhotoPath },
              { label: 'After Cleaning', src: selectedEvidence.afterPhotoPath },
            ].map((photo) => (
              <div key={photo.label} className="col-12 col-md-4">
                <div className="border rounded-3 p-2">
                  <div className="small fw-semibold mb-2">{photo.label}</div>
                  <img
                    src={photo.src}
                    alt={photo.label}
                    className="w-100 rounded-2"
                    style={{ height: '180px', objectFit: 'cover' }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </AppModal>
    </div>
  );
}
