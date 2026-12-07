import { useCallback, useEffect, useState } from 'react';
import { Camera, Eye } from 'lucide-react';
import AppModal from '../../components/AppModal.jsx';
import EmptyState from '../../components/EmptyState.jsx';
import EvidenceUploadSection from '../../components/EvidenceUploadSection.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import { useAuth } from '../../firebase/AuthContext.jsx';
import {
  evidenceService,
  taskService,
} from '../../services/municipalServices.js';

export default function MyEvidencePage() {
  const { currentUser, displayName } = useAuth();
  const [submissions, setSubmissions] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [selectedEvidence, setSelectedEvidence] = useState(null);
  const [loadError, setLoadError] = useState('');

  const loadMyEvidence = useCallback(async () => {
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
    loadMyEvidence();
  }, [loadMyEvidence]);

  return (
    <div>
      <PageHeader
        title="My Cleaning Evidence"
        subtitle="Capture before, during, and after cleaning photos with your mobile camera"
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      <div className="cc-card mb-4">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Capture Three-Photo Evidence</h2>
          <span className="text-secondary small">
            Before · During · After Cleaning
          </span>
        </div>
        <div className="cc-card-body">
          <EvidenceUploadSection
            defaultSweeper={
              currentUser?.sweeperProfile?.name ||
              displayName ||
              currentUser?.email ||
              ''
            }
            defaultArea={currentUser?.sweeperProfile?.assignedArea || ''}
            sweeperReadOnly
            taskOptions={tasks}
            onSubmitEvidence={(formData) =>
              evidenceService.submitEvidence(formData)
            }
            onSuccess={loadMyEvidence}
          />
        </div>
      </div>

      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">My Submitted Evidence</h2>
          <span className="text-secondary small cc-tabular">
            {submissions.length} records
          </span>
        </div>
        <div className="cc-card-body p-0">
          {submissions.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Task Reference</th>
                    <th>Assigned Area</th>
                    <th>Submission Date &amp; Time</th>
                    <th>Verification Status</th>
                    <th className="text-end">Photos</th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((item) => (
                    <tr key={item.id}>
                      <td className="cc-mono fw-semibold">{item.taskReference}</td>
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
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                          onClick={() => setSelectedEvidence(item)}
                        >
                          <Eye size={14} />
                          <span>View</span>
                        </button>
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
              description="Your captured before, during, and after cleaning photos will appear here."
            />
          )}
        </div>
      </div>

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
