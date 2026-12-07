import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Maximize2,
  Plus,
  Radio,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import AppModal from '../components/AppModal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { API_BASE_URL, getAuthToken } from '../services/apiClient.js';
import {
  areaService,
  cctvService,
} from '../services/municipalServices.js';

const INITIAL_CAMERA_FORM = {
  name: '',
  location: '',
  cameraId: '',
  cameraType: 'External Mobile',
  streamUrl: '',
};

function buildExternalCameraUrl(camera) {
  if (typeof window === 'undefined' || !camera) return '';
  const params = new URLSearchParams({
    m: camera.managementId || '',
    token: camera.cameraToken || '',
  });
  return `${window.location.origin}/cctv-cam/${encodeURIComponent(camera.cameraId)}?${params.toString()}`;
}

function LiveCameraFeed({ camera, autopilotEnabled, height = '210px' }) {
  const [frameUrl, setFrameUrl] = useState('');
  const [frameTimestamp, setFrameTimestamp] = useState('');
  const objectUrlRef = useRef('');
  const inFlightRef = useRef(false);

  const cameraId = camera?.cameraId || '';
  const isActivelyStreaming = Boolean(
    camera?.liveScanning || camera?.livePreviewActive
  );
  const pollMs =
    isActivelyStreaming || camera?.hasLiveFrame || autopilotEnabled
      ? 1500
      : 4000;

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = '';
      }
    };
  }, []);

  useEffect(() => {
    if (!cameraId) return undefined;
    let cancelled = false;

    async function fetchLiveFrame() {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const token = getAuthToken();
        const isCrossOrigin = /^https?:\/\//i.test(API_BASE_URL);
        const res = await fetch(
          `${API_BASE_URL}/cctv/cameras/${encodeURIComponent(cameraId)}/live-frame?t=${Date.now()}`,
          {
            credentials: isCrossOrigin ? 'include' : 'same-origin',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );

        if (!res.ok || cancelled) return;
        const blob = await res.blob();
        if (!blob || blob.size === 0 || cancelled) return;

        const nextUrl = URL.createObjectURL(blob);
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
        }
        objectUrlRef.current = nextUrl;
        setFrameUrl(nextUrl);
        setFrameTimestamp(
          res.headers.get('X-Live-Updated-At') || new Date().toISOString()
        );
      } catch {
        // Ignore transient polling failures
      } finally {
        inFlightRef.current = false;
      }
    }

    fetchLiveFrame();
    const timer = setInterval(fetchLiveFrame, pollMs);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [cameraId, pollMs, camera?.hasLiveFrame]);

  let badgeText = 'STANDBY';
  let badgeClass = 'text-bg-secondary';
  if (camera?.liveScanning) {
    badgeText = 'LIVE SCAN';
    badgeClass = 'text-bg-danger';
  } else if (camera?.livePreviewActive) {
    badgeText = 'LIVE';
    badgeClass = 'text-bg-success';
  } else if (frameUrl) {
    badgeText = 'LAST FRAME';
    badgeClass = 'text-bg-secondary';
  }

  return (
    <div
      className="bg-dark rounded-2 overflow-hidden position-relative border d-flex align-items-center justify-content-center"
      style={{ height }}
    >
      {frameUrl ? (
        <img
          src={frameUrl}
          alt={`Live CCTV feed for ${camera?.name || cameraId}`}
          className="w-100 h-100"
          style={{ objectFit: 'cover' }}
        />
      ) : (
        <div className="text-center text-light opacity-75 px-3">
          <Video size={28} className="mb-2 opacity-75" />
          <div className="small fw-semibold">Waiting for Mobile Camera Feed</div>
          <div style={{ fontSize: '0.72rem' }}>
            Open the Mobile Cam link and turn ON Autopilot or Start Live Preview.
          </div>
        </div>
      )}

      <span
        className={`badge ${badgeClass} position-absolute top-0 start-0 m-2 d-inline-flex align-items-center gap-1`}
        style={{ letterSpacing: '0.04em' }}
      >
        <Radio size={11} />
        <span>{badgeText}</span>
      </span>

      <span className="badge text-bg-dark bg-opacity-75 position-absolute top-0 end-0 m-2 cc-mono">
        {cameraId}
      </span>

      {(frameTimestamp || camera?.liveFrameUpdatedAt) && (
        <span
          className="badge text-bg-dark bg-opacity-75 position-absolute bottom-0 end-0 m-2 cc-mono"
          style={{ fontSize: '0.68rem' }}
        >
          {new Date(
            frameTimestamp || camera.liveFrameUpdatedAt
          ).toLocaleTimeString()}
        </span>
      )}
    </div>
  );
}

export default function CctvCamerasPage() {
  const [autopilotEnabled, setAutopilotEnabled] = useState(false);
  const [autopilotBusy, setAutopilotBusy] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [detections, setDetections] = useState([]);
  const [areas, setAreas] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [formValues, setFormValues] = useState(INITIAL_CAMERA_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [copiedId, setCopiedId] = useState('');
  const [selectedCameraLink, setSelectedCameraLink] = useState(null);
  const [selectedLiveCameraId, setSelectedLiveCameraId] = useState('');
  const [selectedSnapshot, setSelectedSnapshot] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [scanningCameraId, setScanningCameraId] = useState('');
  const snapshotInputRef = useRef(null);
  const snapshotCameraTargetRef = useRef('');
  const prevDetectionCountRef = useRef(0);

  const loadCctvData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoadError('');
    }
    try {
      const [camerasRes, detectionsRes, areasRes] = await Promise.all([
        cctvService.listCameras(),
        cctvService.listDetections(),
        areaService.listAreas().catch(() => ({ data: [] })),
      ]);

      const nextDetections = detectionsRes.data || [];
      if (
        prevDetectionCountRef.current > 0 &&
        nextDetections.length > prevDetectionCountRef.current
      ) {
        window.dispatchEvent(new Event('cc:refresh-notifications'));
      }
      prevDetectionCountRef.current = nextDetections.length;

      setAutopilotEnabled(Boolean(camerasRes.autopilotEnabled));
      setCameras(camerasRes.data || []);
      setDetections(nextDetections);
      setAreas(areasRes.data || []);
    } catch (error) {
      if (!silent) {
        setLoadError(error?.message || 'Unable to load CCTV cameras.');
      }
    }
  }, []);

  useEffect(() => {
    loadCctvData();
  }, [loadCctvData]);

  useEffect(() => {
    const interval = setInterval(() => {
      loadCctvData({ silent: true });
    }, 4000);
    return () => clearInterval(interval);
  }, [loadCctvData]);

  async function handleToggleAutopilot() {
    const nextState = !autopilotEnabled;
    setAutopilotBusy(true);
    setLoadError('');
    setStatusMessage('');
    const result = await cctvService.setAutopilot(nextState);
    setAutopilotBusy(false);

    if (!result.ok) {
      setLoadError(result.error);
      return;
    }

    setAutopilotEnabled(nextState);
    setStatusMessage(
      nextState
        ? 'Admin Autopilot is ON. Connected external mobile cameras will now scan live and auto-assign Urgent tasks if garbage is detected.'
        : 'Admin Autopilot is now OFF (Standby).'
    );
    await loadCctvData({ silent: true });
  }

  function openAddModal() {
    const nextNum = cameras.length + 101;
    setFormValues({
      ...INITIAL_CAMERA_FORM,
      cameraId: `CAM-${nextNum}`,
    });
    setFormErrors({});
    setSubmitError('');
    setShowAddModal(true);
  }

  function validateForm() {
    const errors = {};
    if (!formValues.name.trim()) {
      errors.name = 'CCTV Name is required.';
    }
    if (!formValues.location.trim()) {
      errors.location = 'Location / Cleaning Area is required.';
    }
    if (!formValues.cameraId.trim()) {
      errors.cameraId = 'CCTV ID is required.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleCreateCamera(event) {
    event.preventDefault();
    setSubmitError('');
    if (!validateForm()) return;

    setSubmitting(true);
    const result = await cctvService.createCamera(formValues);
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    setShowAddModal(false);
    setStatusMessage(
      `Camera ${result.data.name} (${result.data.cameraId}) added with an external mobile camera link.`
    );
    setSelectedCameraLink(result.data);
    await loadCctvData({ silent: true });
  }

  async function handleCopyLink(camera) {
    const url = buildExternalCameraUrl(camera);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(camera.cameraId);
      setTimeout(() => {
        setCopiedId((prev) => (prev === camera.cameraId ? '' : prev));
      }, 2200);
    } catch {
      setSelectedCameraLink(camera);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    const result = await cctvService.deleteCamera(deleteTarget.cameraId);
    setDeleting(false);

    if (!result.ok) {
      setLoadError(result.error);
      setDeleteTarget(null);
      return;
    }

    setDeleteTarget(null);
    await loadCctvData({ silent: true });
  }

  function triggerHardwareSnapshotScan(cameraId) {
    snapshotCameraTargetRef.current = cameraId;
    snapshotInputRef.current?.click();
  }

  async function handleHardwareSnapshotSelected(event) {
    const file = event.target.files?.[0];
    const targetCameraId = snapshotCameraTargetRef.current;
    event.target.value = '';
    if (!file || !targetCameraId) return;

    const formData = new FormData();
    formData.append('frame', file);

    setScanningCameraId(targetCameraId);
    setLoadError('');
    setStatusMessage('');
    const result = await cctvService.scanCameraFrame(targetCameraId, formData);
    setScanningCameraId('');

    if (!result.ok) {
      setLoadError(result.error);
      return;
    }

    if (result.garbageDetected) {
      setStatusMessage(
        result.assignedTask
          ? `Garbage detected on ${targetCameraId}! Urgent task ${result.assignedTask.taskId} assigned to ${result.assignedTask.assignedSweeper}.`
          : `Garbage detected on ${targetCameraId}: ${result.detection?.summary}`
      );
      window.dispatchEvent(new Event('cc:refresh-notifications'));
    } else {
      setStatusMessage(
        `Scanned ${targetCameraId}: ${result.detection?.summary || 'No garbage detected.'}`
      );
    }

    await loadCctvData({ silent: true });
  }

  const liveScanningCount = cameras.filter((c) => c.liveScanning).length;
  const liveFeedCount = cameras.filter(
    (c) => c.liveScanning || c.livePreviewActive
  ).length;
  const selectedLiveCamera = selectedLiveCameraId
    ? cameras.find((c) => c.cameraId === selectedLiveCameraId) || null
    : null;

  return (
    <div>
      <PageHeader
        title="CCTV Cameras & Autopilot"
        subtitle="Manage hardware or external mobile CCTV cameras and enable Autopilot live garbage detection"
        action={
          <button
            type="button"
            className="btn btn-primary cc-touch-btn d-inline-flex align-items-center gap-2"
            onClick={openAddModal}
          >
            <Plus size={16} />
            <span>Add CCTV</span>
          </button>
        }
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      {statusMessage && (
        <div className="alert alert-success small py-2 mb-3" role="status">
          {statusMessage}
        </div>
      )}

      {/* Hidden snapshot file input for Hardware CCTV / manual frame test */}
      <input
        ref={snapshotInputRef}
        type="file"
        accept="image/*"
        className="d-none"
        onChange={handleHardwareSnapshotSelected}
      />

      {/* Admin Autopilot Master Control */}
      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-3">
            <div>
              <div className="d-flex align-items-center gap-2 mb-1">
                <Radio
                  size={18}
                  className={autopilotEnabled ? 'text-primary' : 'text-secondary'}
                />
                <h2 className="h6 fw-bold mb-0">Admin Autopilot Mode</h2>
                <span
                  className={`badge ${
                    autopilotEnabled ? 'text-bg-success' : 'text-bg-secondary'
                  }`}
                >
                  {autopilotEnabled ? 'ON · Live Scanning' : 'OFF · Standby'}
                </span>
              </div>
              <p className="text-secondary small mb-0">
                When Autopilot is ON, external mobile cameras opened via their
                generated links automatically scan live and assign an Urgent
                cleaning task to a sweeper in that location whenever garbage is
                detected.
              </p>
              <div className="text-secondary small mt-2 cc-tabular">
                Cameras: <strong>{cameras.length}</strong> · Live Feeds:{' '}
                <strong>{liveFeedCount}</strong> · Actively Scanning:{' '}
                <strong>{liveScanningCount}</strong> · Alerts Logged:{' '}
                <strong>{detections.length}</strong>
              </div>
            </div>

            <div className="d-flex align-items-center gap-3 flex-shrink-0">
              <button
                type="button"
                disabled={autopilotBusy}
                onClick={handleToggleAutopilot}
                className={`btn cc-touch-btn px-4 ${
                  autopilotEnabled ? 'btn-outline-danger' : 'btn-primary'
                }`}
              >
                {autopilotBusy
                  ? 'Updating...'
                  : autopilotEnabled
                    ? 'Turn Autopilot OFF'
                    : 'Turn Autopilot ON'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile CCTV Live Camera Feeds */}
      {cameras.length > 0 && (
        <div className="cc-card mb-4">
          <div className="cc-card-header">
            <div>
              <h2 className="h6 fw-semibold mb-0">
                Mobile CCTV Live Cameras
              </h2>
              <div className="text-secondary" style={{ fontSize: '0.76rem' }}>
                Live camera feeds streamed directly from opened mobile CCTV links
              </div>
            </div>
            <span className="text-secondary small cc-tabular">
              {liveFeedCount} live now
            </span>
          </div>
          <div className="cc-card-body">
            <div className="row g-3">
              {cameras.map((cam) => {
                const cameraUrl = buildExternalCameraUrl(cam);
                const isBusyScan = scanningCameraId === cam.cameraId;

                return (
                  <div
                    key={`live-${cam.cameraId}`}
                    className="col-12 col-md-6 col-xl-4"
                  >
                    <div className="border rounded-3 p-2 h-100 d-flex flex-column">
                      <LiveCameraFeed
                        camera={cam}
                        autopilotEnabled={autopilotEnabled}
                        height="205px"
                      />

                      <div className="pt-2 px-1 flex-grow-1">
                        <div className="d-flex align-items-center justify-content-between gap-2">
                          <div className="fw-semibold text-truncate">
                            {cam.name}
                          </div>
                          <span
                            className="text-secondary small flex-shrink-0"
                            style={{ fontSize: '0.72rem' }}
                          >
                            {cam.cameraType}
                          </span>
                        </div>
                        <div className="small text-secondary text-truncate">
                          {cam.location}
                        </div>
                        <div
                          className="text-secondary text-truncate mt-1"
                          style={{ fontSize: '0.75rem' }}
                        >
                          {cam.lastDetectionSummary || 'No garbage detected yet'}
                        </div>
                      </div>

                      <div className="d-flex flex-wrap gap-1 pt-2 mt-2 border-top px-1">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                          onClick={() => setSelectedLiveCameraId(cam.cameraId)}
                        >
                          <Maximize2 size={13} />
                          <span>Watch Live</span>
                        </button>

                        <a
                          href={cameraUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
                        >
                          <ExternalLink size={13} />
                          <span>Open Mobile Cam</span>
                        </a>

                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1 ms-auto"
                          disabled={isBusyScan}
                          onClick={() =>
                            triggerHardwareSnapshotScan(cam.cameraId)
                          }
                        >
                          <Upload size={13} />
                          <span>{isBusyScan ? 'Testing...' : 'Test'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Registered CCTV Cameras */}
      <div className="cc-card mb-4">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Configured CCTV Cameras</h2>
          <span className="text-secondary small cc-tabular">
            {cameras.length} cameras
          </span>
        </div>
        <div className="cc-card-body p-0">
          {cameras.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>CCTV ID</th>
                    <th>Camera Name</th>
                    <th>Location</th>
                    <th>Type</th>
                    <th>Live Status</th>
                    <th>Last Observation</th>
                    <th className="text-end">External Mobile Link &amp; Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {cameras.map((cam) => {
                    const cameraUrl = buildExternalCameraUrl(cam);
                    const isCopied = copiedId === cam.cameraId;
                    const isBusyScan = scanningCameraId === cam.cameraId;

                    return (
                      <tr key={cam.cameraId}>
                        <td className="cc-mono fw-semibold">{cam.cameraId}</td>
                        <td className="fw-medium">{cam.name}</td>
                        <td>{cam.location}</td>
                        <td>
                          <span className="text-secondary small">
                            {cam.cameraType}
                          </span>
                        </td>
                        <td>
                          {cam.liveScanning ? (
                            <span className="text-primary fw-semibold">
                              Scanning Live
                            </span>
                          ) : autopilotEnabled ? (
                            <span className="text-secondary fw-medium">
                              Autopilot Ready
                            </span>
                          ) : (
                            <span className="text-secondary">Standby</span>
                          )}
                          {cam.lastScanAt && (
                            <div
                              className="text-secondary cc-mono"
                              style={{ fontSize: '0.72rem' }}
                            >
                              {new Date(cam.lastScanAt).toLocaleTimeString()}
                            </div>
                          )}
                        </td>
                        <td style={{ maxWidth: '240px' }}>
                          <div className="small text-truncate">
                            {cam.lastDetectionSummary || 'Waiting for live scan'}
                          </div>
                        </td>
                        <td className="text-end">
                          <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                              onClick={() => handleCopyLink(cam)}
                            >
                              {isCopied ? (
                                <>
                                  <Check size={14} className="text-primary" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={14} />
                                  <span>Copy Link</span>
                                </>
                              )}
                            </button>

                            <a
                              href={cameraUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
                            >
                              <ExternalLink size={14} />
                              <span>Open Mobile Cam</span>
                            </a>

                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
                              disabled={isBusyScan}
                              title="Upload an image to test garbage detection"
                              onClick={() =>
                                triggerHardwareSnapshotScan(cam.cameraId)
                              }
                            >
                              <Upload size={14} />
                              <span>
                                {isBusyScan ? 'Testing...' : 'Test Image'}
                              </span>
                            </button>

                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger d-inline-flex align-items-center"
                              aria-label={`Remove camera ${cam.cameraId}`}
                              onClick={() => setDeleteTarget(cam)}
                            >
                              <Trash2 size={14} />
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
              icon={Video}
              title="No CCTV cameras added yet"
              description="Click Add CCTV to enter a camera name, location, and ID. An external mobile camera link is generated automatically."
              action={
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm"
                  onClick={openAddModal}
                >
                  Add First CCTV Camera
                </button>
              }
            />
          )}
        </div>
      </div>

      {/* Live Garbage Detection & Auto-Dispatch Log */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">
            Autopilot Garbage Detections &amp; Urgent Assignments
          </h2>
          <span className="text-secondary small cc-tabular">
            {detections.length} detections
          </span>
        </div>
        <div className="cc-card-body p-0">
          {detections.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Camera</th>
                    <th>Location</th>
                    <th>Detection Summary</th>
                    <th>Urgent Task</th>
                    <th>Assigned Sweeper</th>
                    <th>Detected At</th>
                    <th className="text-end">Snapshot</th>
                  </tr>
                </thead>
                <tbody>
                  {detections.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="fw-medium">{item.cameraName}</div>
                        <div
                          className="cc-mono text-secondary"
                          style={{ fontSize: '0.74rem' }}
                        >
                          {item.cameraId}
                        </div>
                      </td>
                      <td>{item.location}</td>
                      <td>
                        <div className="small">{item.summary}</div>
                        {item.confidence && (
                          <div
                            className="text-secondary"
                            style={{ fontSize: '0.72rem' }}
                          >
                            Confidence: {item.confidence}
                          </div>
                        )}
                      </td>
                      <td className="cc-mono fw-semibold text-danger">
                        {item.assignedTaskId || 'No sweeper available'}
                      </td>
                      <td>
                        {item.assignedSweeperName ? (
                          <span>
                            {item.assignedSweeperName}{' '}
                            <span className="cc-mono text-secondary small">
                              ({item.assignedSweeperId})
                            </span>
                          </span>
                        ) : (
                          '--'
                        )}
                      </td>
                      <td className="cc-mono small">
                        {new Date(item.detectedAt).toLocaleString()}
                      </td>
                      <td className="text-end">
                        {item.snapshotPath ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                            onClick={() => setSelectedSnapshot(item)}
                          >
                            <Eye size={14} />
                            <span>View</span>
                          </button>
                        ) : (
                          '--'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={Camera}
              title="No garbage detections recorded yet"
              description="When Autopilot is ON and a connected camera detects garbage, the captured frame and auto-assigned Urgent task appear here."
            />
          )}
        </div>
      </div>

      {/* Add CCTV Modal */}
      <AppModal
        show={showAddModal}
        title="Add CCTV Camera"
        onClose={() => setShowAddModal(false)}
      >
        {submitError && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {submitError}
          </div>
        )}
        <form onSubmit={handleCreateCamera} noValidate>
          <div className="mb-3">
            <label htmlFor="cctv-name" className="form-label small fw-medium">
              CCTV Name
            </label>
            <input
              id="cctv-name"
              type="text"
              className={`form-control ${formErrors.name ? 'is-invalid' : ''}`}
              placeholder="e.g., Main Gate Street Camera"
              value={formValues.name}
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
              htmlFor="cctv-location"
              className="form-label small fw-medium"
            >
              Location / Cleaning Area
            </label>
            <input
              id="cctv-location"
              type="text"
              list="cctv-area-options"
              className={`form-control ${formErrors.location ? 'is-invalid' : ''}`}
              placeholder="e.g., Ward 1 Market Road"
              value={formValues.location}
              onChange={(event) =>
                setFormValues({ ...formValues, location: event.target.value })
              }
            />
            {areas.length > 0 && (
              <datalist id="cctv-area-options">
                {areas.map((area) => (
                  <option key={area.areaId} value={area.areaName} />
                ))}
              </datalist>
            )}
            <div className="form-text">
              Matches sweepers assigned to this area when Autopilot dispatches an
              Urgent task.
            </div>
            {formErrors.location && (
              <div className="invalid-feedback d-block">
                {formErrors.location}
              </div>
            )}
          </div>

          <div className="mb-3">
            <label htmlFor="cctv-id" className="form-label small fw-medium">
              CCTV ID
            </label>
            <input
              id="cctv-id"
              type="text"
              className={`form-control cc-mono ${formErrors.cameraId ? 'is-invalid' : ''}`}
              placeholder="e.g., CAM-101"
              value={formValues.cameraId}
              onChange={(event) =>
                setFormValues({
                  ...formValues,
                  cameraId: event.target.value.toUpperCase(),
                })
              }
            />
            {formErrors.cameraId && (
              <div className="invalid-feedback">{formErrors.cameraId}</div>
            )}
          </div>

          <div className="mb-3">
            <label htmlFor="cctv-type" className="form-label small fw-medium">
              Camera Mode
            </label>
            <select
              id="cctv-type"
              className="form-select"
              value={formValues.cameraType}
              onChange={(event) =>
                setFormValues({ ...formValues, cameraType: event.target.value })
              }
            >
              <option value="External Mobile">
                External Mobile Camera (No Hardware CCTV Needed)
              </option>
              <option value="Hardware CCTV">Hardware CCTV</option>
            </select>
            <div className="form-text">
              A shareable external mobile camera link is automatically generated
              when you save.
            </div>
          </div>

          {formValues.cameraType === 'Hardware CCTV' && (
            <div className="mb-3">
              <label
                htmlFor="cctv-stream"
                className="form-label small fw-medium"
              >
                Hardware Stream / Snapshot URL (Optional)
              </label>
              <input
                id="cctv-stream"
                type="url"
                className="form-control cc-mono"
                placeholder="https://... or rtsp://..."
                value={formValues.streamUrl}
                onChange={(event) =>
                  setFormValues({ ...formValues, streamUrl: event.target.value })
                }
              />
            </div>
          )}

          <div className="d-flex justify-content-end gap-2 pt-2 border-top">
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => setShowAddModal(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Generating Link...' : 'Add CCTV & Generate Link'}
            </button>
          </div>
        </form>
      </AppModal>

      {/* Generated External Mobile Camera Link Modal */}
      <AppModal
        show={Boolean(selectedCameraLink)}
        title={
          selectedCameraLink
            ? `External Mobile Camera Link — ${selectedCameraLink.cameraId}`
            : 'External Mobile Camera Link'
        }
        onClose={() => setSelectedCameraLink(null)}
        footer={
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setSelectedCameraLink(null)}
          >
            Done
          </button>
        }
      >
        {selectedCameraLink && (
          <div>
            <p className="small text-secondary mb-2">
              Open this link on any external mobile phone to use it as a live
              CCTV scanner for <strong>{selectedCameraLink.name}</strong> (
              {selectedCameraLink.location}). When you turn ON{' '}
              <strong>Autopilot</strong>, it will start scanning live
              automatically.
            </p>
            <div className="p-2 rounded border mb-3 cc-mono small text-break">
              {buildExternalCameraUrl(selectedCameraLink)}
            </div>
            <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                onClick={() => handleCopyLink(selectedCameraLink)}
              >
                {copiedId === selectedCameraLink.cameraId ? (
                  <>
                    <Check size={14} className="text-primary" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} />
                    <span>Copy Mobile Link</span>
                  </>
                )}
              </button>
              <a
                href={buildExternalCameraUrl(selectedCameraLink)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
              >
                <ExternalLink size={14} />
                <span>Open Camera Now</span>
              </a>
            </div>
          </div>
        )}
      </AppModal>

      {/* Detection Snapshot Modal */}
      <AppModal
        show={Boolean(selectedSnapshot)}
        title={
          selectedSnapshot
            ? `Detected Garbage — ${selectedSnapshot.cameraName} (${selectedSnapshot.cameraId})`
            : 'Detection Snapshot'
        }
        onClose={() => setSelectedSnapshot(null)}
        footer={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSelectedSnapshot(null)}
          >
            Close
          </button>
        }
      >
        {selectedSnapshot && (
          <div>
            <img
              src={selectedSnapshot.snapshotPath}
              alt={selectedSnapshot.summary}
              className="w-100 rounded-3 mb-3 border"
              style={{ maxHeight: '380px', objectFit: 'cover' }}
            />
            <div className="small">
              <div className="fw-semibold mb-1">{selectedSnapshot.summary}</div>
              <div className="text-secondary">
                Location: <strong>{selectedSnapshot.location}</strong> · Urgent
                Task:{' '}
                <strong className="cc-mono">
                  {selectedSnapshot.assignedTaskId || 'Pending'}
                </strong>
                {selectedSnapshot.assignedSweeperName
                  ? ` (${selectedSnapshot.assignedSweeperName})`
                  : ''}
              </div>
            </div>
          </div>
        )}
      </AppModal>

      {/* Enlarged Watch Live CCTV Modal */}
      <AppModal
        show={Boolean(selectedLiveCamera)}
        title={
          selectedLiveCamera
            ? `Live Monitor — ${selectedLiveCamera.name} (${selectedLiveCamera.cameraId})`
            : 'Live Monitor'
        }
        onClose={() => setSelectedLiveCameraId('')}
        footer={
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              disabled={autopilotBusy}
              className={`btn btn-sm ${
                autopilotEnabled ? 'btn-outline-danger' : 'btn-primary'
              }`}
              onClick={handleToggleAutopilot}
            >
              {autopilotBusy
                ? 'Updating...'
                : autopilotEnabled
                  ? 'Turn Autopilot OFF'
                  : 'Turn Autopilot ON'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSelectedLiveCameraId('')}
            >
              Close
            </button>
          </div>
        }
      >
        {selectedLiveCamera && (
          <div>
            <LiveCameraFeed
              camera={selectedLiveCamera}
              autopilotEnabled={autopilotEnabled}
              height="360px"
            />
            <div className="small mt-3">
              <div className="fw-semibold">
                {selectedLiveCamera.name} · {selectedLiveCamera.location}
              </div>
              <div className="text-secondary mt-1">
                {selectedLiveCamera.lastDetectionSummary ||
                  'Waiting for live garbage detection observation.'}
              </div>
            </div>
          </div>
        )}
      </AppModal>

      {/* Delete Camera Confirmation Modal */}
      <AppModal
        show={Boolean(deleteTarget)}
        title="Remove CCTV Camera"
        onClose={() => setDeleteTarget(null)}
        footer={
          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={deleting}
              onClick={handleConfirmDelete}
            >
              {deleting ? 'Removing...' : 'Remove Camera'}
            </button>
          </div>
        }
      >
        {deleteTarget && (
          <p className="small mb-0">
            Are you sure you want to remove CCTV camera{' '}
            <strong>
              {deleteTarget.name} ({deleteTarget.cameraId})
            </strong>
            ? Its external mobile link will immediately stop working.
          </p>
        )}
      </AppModal>
    </div>
  );
}
