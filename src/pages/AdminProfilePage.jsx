import { useEffect, useRef, useState } from 'react';
import { Building2, CheckCircle2, Database, Download, Upload } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import { useAuth } from '../firebase/AuthContext.jsx';
import { managementService } from '../services/municipalServices.js';

export default function AdminProfilePage() {
  const { currentUser, refreshUser } = useAuth();
  const [managementName, setManagementName] = useState(
    currentUser?.management?.managementName || ''
  );
  const [managementId, setManagementId] = useState(
    currentUser?.management?.managementId || ''
  );
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');
  const restoreInputRef = useRef(null);

  useEffect(() => {
    if (currentUser?.management) {
      setManagementName(currentUser.management.managementName || '');
      setManagementId(currentUser.management.managementId || '');
    }
  }, [currentUser]);

  function validate() {
    const nextErrors = {};
    if (!managementName.trim()) {
      nextErrors.managementName = 'Unique management name is required.';
    }
    if (!managementId.trim()) {
      nextErrors.managementId = 'Unique management ID is required.';
    } else if (!/^[A-Za-z0-9_-]{3,32}$/.test(managementId.trim())) {
      nextErrors.managementId =
        'Use 3–32 characters (letters, numbers, hyphens, or underscores).';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    setSuccessMessage('');
    if (!validate()) return;

    setSaving(true);
    const result = await managementService.saveManagement({
      managementName: managementName.trim(),
      managementId: managementId.trim().toUpperCase(),
    });
    setSaving(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    await refreshUser();
    setSuccessMessage(
      'Management profile saved. Sweepers can now search and join using this Management Name or ID.'
    );
  }

  async function handleExportBackup() {
    setBackupError('');
    setBackupMessage('');
    setBackupBusy(true);
    const result = await managementService.exportBackup();
    setBackupBusy(false);

    if (!result.ok || !result.backup) {
      setBackupError(result.error || 'Unable to export ward backup.');
      return;
    }

    const blob = new Blob([JSON.stringify(result.backup, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const code = currentUser?.management?.managementId || 'ward';
    link.href = url;
    link.download = `cleancity-${code}-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setBackupMessage('Ward data backup downloaded successfully.');
  }

  async function handleRestoreFileSelected(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBackupError('');
    setBackupMessage('');
    setBackupBusy(true);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const result = await managementService.restoreBackup(parsed);
      if (!result.ok) {
        setBackupError(result.error || 'Unable to restore backup file.');
      } else {
        await refreshUser();
        const c = result.restoredCounts || {};
        setBackupMessage(
          `Backup restored: ${c.sweepers || 0} sweepers, ${c.supervisors || 0} supervisors, ${c.areas || 0} areas, ${c.tasks || 0} tasks, ${c.cctvCameras || 0} cameras.`
        );
      }
    } catch {
      setBackupError('Selected file is not a valid CleanCity AI JSON backup.');
    } finally {
      setBackupBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Management Profile"
        subtitle="Configure your unique municipal management name and ID for sweeper onboarding"
      />

      <div className="row g-4">
        <div className="col-12 col-lg-7">
          <div className="cc-card">
            <div className="cc-card-header">
              <h2 className="h6 fw-semibold mb-0 d-inline-flex align-items-center gap-2">
                <Building2 size={18} className="text-primary" />
                <span>Management Registration Details</span>
              </h2>
            </div>
            <div className="cc-card-body">
              {submitError && (
                <div className="alert alert-danger small py-2 mb-3" role="alert">
                  {submitError}
                </div>
              )}

              {successMessage && (
                <div
                  className="alert alert-success small py-2 mb-3 d-flex align-items-center gap-2"
                  role="alert"
                >
                  <CheckCircle2 size={16} />
                  <span>{successMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate>
                <div className="mb-3">
                  <label
                    htmlFor="mgt-name"
                    className="form-label small fw-medium"
                  >
                    Unique Management Name
                  </label>
                  <input
                    id="mgt-name"
                    type="text"
                    className={`form-control ${errors.managementName ? 'is-invalid' : ''}`}
                    placeholder="e.g., Central Municipal Sanitation Division"
                    value={managementName}
                    onChange={(event) => setManagementName(event.target.value)}
                  />
                  {errors.managementName && (
                    <div className="invalid-feedback">
                      {errors.managementName}
                    </div>
                  )}
                </div>

                <div className="mb-3">
                  <label
                    htmlFor="mgt-id"
                    className="form-label small fw-medium"
                  >
                    Unique Management ID
                  </label>
                  <input
                    id="mgt-id"
                    type="text"
                    className={`form-control cc-mono ${errors.managementId ? 'is-invalid' : ''}`}
                    placeholder="e.g., MGT-101"
                    value={managementId}
                    onChange={(event) =>
                      setManagementId(event.target.value.toUpperCase())
                    }
                  />
                  {errors.managementId && (
                    <div className="invalid-feedback">{errors.managementId}</div>
                  )}
                  <div className="form-text">
                    Sweepers and supervisors will search for this Management Name
                    or ID to connect with your unit.
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Save Management Profile'}
                </button>
              </form>
            </div>
          </div>
        </div>

        <div className="col-12 col-lg-5">
          <div className="cc-card h-100">
            <div className="cc-card-header">
              <h2 className="h6 fw-semibold mb-0">Administrator Account</h2>
            </div>
            <div className="cc-card-body">
              <dl className="row mb-0 g-3">
                <dt className="col-sm-5 text-secondary small fw-medium">
                  Admin Name
                </dt>
                <dd className="col-sm-7 fw-semibold mb-0">
                  {currentUser?.fullName || '--'}
                </dd>

                <dt className="col-sm-5 text-secondary small fw-medium">
                  Email Address
                </dt>
                <dd className="col-sm-7 mb-0">{currentUser?.email || '--'}</dd>

                <dt className="col-sm-5 text-secondary small fw-medium">
                  Active Management
                </dt>
                <dd className="col-sm-7 mb-0">
                  {currentUser?.management
                    ? `${currentUser.management.managementName} (${currentUser.management.managementId})`
                    : 'Not registered yet'}
                </dd>
              </dl>
            </div>
          </div>
        </div>
      </div>

      {/* Ward Backup & Restore */}
      <div className="cc-card mt-4">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0 d-inline-flex align-items-center gap-2">
            <Database size={18} className="text-primary" />
            <span>Ward Data Backup &amp; Restore</span>
          </h2>
        </div>
        <div className="cc-card-body">
          <p className="small text-secondary mb-3">
            Download a backup file of your management profile, sweepers,
            supervisors, areas, tasks, attendance, and CCTV cameras, or restore a
            previously saved backup anytime.
          </p>

          {backupError && (
            <div className="alert alert-danger small py-2 mb-3" role="alert">
              {backupError}
            </div>
          )}

          {backupMessage && (
            <div className="alert alert-success small py-2 mb-3" role="status">
              {backupMessage}
            </div>
          )}

          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            className="d-none"
            onChange={handleRestoreFileSelected}
          />

          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-outline-primary d-inline-flex align-items-center gap-2"
              disabled={backupBusy || !currentUser?.management}
              onClick={handleExportBackup}
            >
              <Download size={16} />
              <span>Export Ward Backup (.json)</span>
            </button>

            <button
              type="button"
              className="btn btn-outline-secondary d-inline-flex align-items-center gap-2"
              disabled={backupBusy}
              onClick={() => restoreInputRef.current?.click()}
            >
              <Upload size={16} />
              <span>Restore from Backup</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
