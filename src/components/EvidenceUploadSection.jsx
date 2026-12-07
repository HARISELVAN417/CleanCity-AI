import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ImagePlus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import AppModal from './AppModal.jsx';

const PHOTO_STAGES = [
  { key: 'beforePhoto', label: 'Before Cleaning Photo' },
  { key: 'duringPhoto', label: 'During Cleaning Photo' },
  { key: 'afterPhoto', label: 'After Cleaning Photo' },
];

function getCurrentLocalDateTime() {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

export default function EvidenceUploadSection({
  defaultSweeper = '',
  defaultArea = '',
  sweeperReadOnly = false,
  taskOptions = [],
  onSubmitEvidence,
  onSuccess,
}) {
  const [taskReference, setTaskReference] = useState('');
  const [associatedSweeper, setAssociatedSweeper] = useState(defaultSweeper);
  const [assignedArea, setAssignedArea] = useState(defaultArea);
  const [submissionDateTime, setSubmissionDateTime] = useState(
    getCurrentLocalDateTime
  );
  const [photos, setPhotos] = useState({
    beforePhoto: null,
    duringPhoto: null,
    afterPhoto: null,
  });
  const [previews, setPreviews] = useState({
    beforePhoto: '',
    duringPhoto: '',
    afterPhoto: '',
  });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Live mobile camera capture state
  const [activeCameraStage, setActiveCameraStage] = useState(null);
  const [cameraFacing, setCameraFacing] = useState('environment');
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [capturingFrame, setCapturingFrame] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const nativeCameraRefs = useRef({});
  const galleryInputRefs = useRef({});

  useEffect(() => {
    if (defaultSweeper) {
      setAssociatedSweeper(defaultSweeper);
    }
  }, [defaultSweeper]);

  useEffect(() => {
    if (defaultArea && !assignedArea) {
      setAssignedArea(defaultArea);
    }
  }, [defaultArea, assignedArea]);

  useEffect(() => {
    return () => {
      Object.values(previews).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [previews]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startCameraStream = useCallback(
    async (facingMode) => {
      stopCameraStream();
      setCameraError('');
      setCameraReady(false);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'Live camera preview is unavailable in this browser. Use the button below to open your mobile camera directly.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      } catch (err) {
        if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
          setCameraError(
            'Camera permission was denied. Allow camera access or use the direct mobile camera option below.'
          );
        } else {
          setCameraError(
            'Unable to start live camera preview on this device. Use the direct mobile camera option below.'
          );
        }
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (!activeCameraStage) {
      stopCameraStream();
      return undefined;
    }
    startCameraStream(cameraFacing);
    return () => {
      stopCameraStream();
    };
  }, [activeCameraStage, cameraFacing, startCameraStream, stopCameraStream]);

  function applySelectedFile(stageKey, file) {
    if (!file) return;
    if (previews[stageKey]) {
      URL.revokeObjectURL(previews[stageKey]);
    }
    const previewUrl = URL.createObjectURL(file);
    setPhotos((prev) => ({ ...prev, [stageKey]: file }));
    setPreviews((prev) => ({ ...prev, [stageKey]: previewUrl }));
    setErrors((prev) => ({ ...prev, [stageKey]: '' }));
    setSubmitError('');
  }

  function handleFileChange(stageKey, event) {
    const file = event.target.files?.[0];
    if (file) {
      applySelectedFile(stageKey, file);
    }
    event.target.value = '';
  }

  function handleClearPhoto(stageKey) {
    if (previews[stageKey]) {
      URL.revokeObjectURL(previews[stageKey]);
    }
    setPhotos((prev) => ({ ...prev, [stageKey]: null }));
    setPreviews((prev) => ({ ...prev, [stageKey]: '' }));
  }

  function openCameraForStage(stageKey) {
    setCameraError('');
    setActiveCameraStage(stageKey);
  }

  function closeCameraModal() {
    stopCameraStream();
    setActiveCameraStage(null);
    setCameraError('');
  }

  function handleSwitchCamera() {
    setCameraFacing((prev) =>
      prev === 'environment' ? 'user' : 'environment'
    );
  }

  function handleCaptureFromVideo() {
    const video = videoRef.current;
    if (!video || !activeCameraStage || capturingFrame) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    if (!width || !height) {
      setCameraError('Camera stream is still initializing. Try again.');
      return;
    }

    setCapturingFrame(true);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, width, height);

    canvas.toBlob(
      (blob) => {
        setCapturingFrame(false);
        if (!blob) {
          setCameraError('Failed to capture photo. Please try again.');
          return;
        }
        const capturedFile = new File(
          [blob],
          `${activeCameraStage}_${Date.now()}.jpg`,
          { type: 'image/jpeg' }
        );
        applySelectedFile(activeCameraStage, capturedFile);
        closeCameraModal();
      },
      'image/jpeg',
      0.88
    );
  }

  function handleTaskSelectChange(event) {
    const selectedId = event.target.value;
    setTaskReference(selectedId);
    setErrors((prev) => ({ ...prev, taskReference: '' }));
    const matched = taskOptions.find((t) => t.taskId === selectedId);
    if (matched) {
      if (matched.cleaningArea) {
        setAssignedArea(matched.cleaningArea);
        setErrors((prev) => ({ ...prev, assignedArea: '' }));
      }
      if (!sweeperReadOnly && matched.assignedSweeper) {
        setAssociatedSweeper(matched.assignedSweeper);
        setErrors((prev) => ({ ...prev, associatedSweeper: '' }));
      }
    }
  }

  function validate() {
    const nextErrors = {};
    if (!taskReference.trim()) {
      nextErrors.taskReference = 'Task reference is required.';
    }
    if (!associatedSweeper.trim()) {
      nextErrors.associatedSweeper = 'Associated sweeper is required.';
    }
    if (!assignedArea.trim()) {
      nextErrors.assignedArea = 'Assigned area is required.';
    }
    if (!submissionDateTime) {
      nextErrors.submissionDateTime = 'Submission date and time is required.';
    }
    if (!photos.beforePhoto) {
      nextErrors.beforePhoto = 'Before-cleaning photo is required.';
    }
    if (!photos.duringPhoto) {
      nextErrors.duringPhoto = 'During-cleaning photo is required.';
    }
    if (!photos.afterPhoto) {
      nextErrors.afterPhoto = 'After-cleaning photo is required.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitError('');
    setSubmitSuccess('');
    if (!validate()) return;

    const formData = new FormData();
    formData.append('taskReference', taskReference.trim());
    formData.append('associatedSweeper', associatedSweeper.trim());
    formData.append('assignedArea', assignedArea.trim());
    formData.append('submissionDateTime', submissionDateTime);
    formData.append('beforePhoto', photos.beforePhoto);
    formData.append('duringPhoto', photos.duringPhoto);
    formData.append('afterPhoto', photos.afterPhoto);

    setSubmitting(true);
    const result = await onSubmitEvidence(formData);
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    setTaskReference('');
    setAssignedArea(defaultArea || '');
    setSubmissionDateTime(getCurrentLocalDateTime());
    Object.values(previews).forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
    setPhotos({ beforePhoto: null, duringPhoto: null, afterPhoto: null });
    setPreviews({ beforePhoto: '', duringPhoto: '', afterPhoto: '' });
    setSubmitSuccess('Cleaning evidence uploaded successfully.');
    window.dispatchEvent(new Event('cc:refresh-notifications'));
    if (onSuccess) onSuccess();
  }

  const activeStageInfo = PHOTO_STAGES.find(
    (item) => item.key === activeCameraStage
  );

  return (
    <>
      <form onSubmit={handleSubmit} noValidate>
        {submitError && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {submitError}
          </div>
        )}
        {submitSuccess && (
          <div className="alert alert-success small py-2 mb-3" role="status">
            {submitSuccess}
          </div>
        )}

        <div className="row g-3 mb-4">
          <div className="col-12 col-md-6 col-xl-3">
            <label htmlFor="ev-task-ref" className="form-label small fw-medium">
              Task Reference
            </label>
            {taskOptions.length > 0 ? (
              <>
                <select
                  id="ev-task-select"
                  className="form-select mb-2"
                  value={
                    taskOptions.some((t) => t.taskId === taskReference)
                      ? taskReference
                      : ''
                  }
                  onChange={handleTaskSelectChange}
                >
                  <option value="">Select assigned task...</option>
                  {taskOptions.map((task) => (
                    <option key={task.taskId} value={task.taskId}>
                      {task.taskId} — {task.cleaningArea}
                    </option>
                  ))}
                </select>
                <input
                  id="ev-task-ref"
                  type="text"
                  className={`form-control form-control-sm cc-mono ${errors.taskReference ? 'is-invalid' : ''}`}
                  placeholder="Or type task ID"
                  value={taskReference}
                  onChange={(event) => setTaskReference(event.target.value)}
                />
              </>
            ) : (
              <input
                id="ev-task-ref"
                type="text"
                className={`form-control cc-mono ${errors.taskReference ? 'is-invalid' : ''}`}
                placeholder="Enter task ID"
                value={taskReference}
                onChange={(event) => setTaskReference(event.target.value)}
              />
            )}
            {errors.taskReference && (
              <div className="invalid-feedback d-block">{errors.taskReference}</div>
            )}
          </div>

          <div className="col-12 col-md-6 col-xl-3">
            <label htmlFor="ev-sweeper" className="form-label small fw-medium">
              Associated Sweeper
            </label>
            <input
              id="ev-sweeper"
              type="text"
              className={`form-control ${errors.associatedSweeper ? 'is-invalid' : ''}`}
              placeholder="Enter sweeper name or ID"
              value={associatedSweeper}
              readOnly={sweeperReadOnly}
              onChange={(event) => setAssociatedSweeper(event.target.value)}
            />
            {errors.associatedSweeper && (
              <div className="invalid-feedback">{errors.associatedSweeper}</div>
            )}
          </div>

          <div className="col-12 col-md-6 col-xl-3">
            <label htmlFor="ev-area" className="form-label small fw-medium">
              Assigned Area
            </label>
            <input
              id="ev-area"
              type="text"
              className={`form-control ${errors.assignedArea ? 'is-invalid' : ''}`}
              placeholder="Enter assigned area"
              value={assignedArea}
              onChange={(event) => setAssignedArea(event.target.value)}
            />
            {errors.assignedArea && (
              <div className="invalid-feedback">{errors.assignedArea}</div>
            )}
          </div>

          <div className="col-12 col-md-6 col-xl-3">
            <label htmlFor="ev-datetime" className="form-label small fw-medium">
              Submission Date &amp; Time
            </label>
            <input
              id="ev-datetime"
              type="datetime-local"
              className={`form-control ${errors.submissionDateTime ? 'is-invalid' : ''}`}
              value={submissionDateTime}
              onChange={(event) => setSubmissionDateTime(event.target.value)}
            />
            {errors.submissionDateTime && (
              <div className="invalid-feedback">{errors.submissionDateTime}</div>
            )}
          </div>
        </div>

        {/* Three-Photo Mobile Camera & Upload Grid */}
        <div className="row g-3 mb-4">
          {PHOTO_STAGES.map((stage) => {
            const previewUrl = previews[stage.key];
            const errorMsg = errors[stage.key];
            return (
              <div key={stage.key} className="col-12 col-md-4">
                <div className="cc-photo-slot">
                  <div>
                    <div className="d-flex align-items-center justify-content-between mb-2">
                      <span className="small fw-semibold">{stage.label}</span>
                      {previewUrl && (
                        <button
                          type="button"
                          className="btn btn-link btn-sm text-danger p-0 text-decoration-none d-inline-flex align-items-center gap-1"
                          onClick={() => handleClearPhoto(stage.key)}
                        >
                          <Trash2 size={13} />
                          <span>Retake</span>
                        </button>
                      )}
                    </div>

                    {previewUrl ? (
                      <img
                        src={previewUrl}
                        alt={stage.label}
                        className="cc-photo-preview mb-3"
                      />
                    ) : (
                      <div
                        className="d-flex flex-column align-items-center justify-content-center text-secondary py-3"
                        style={{ minHeight: '132px' }}
                      >
                        <ImagePlus size={24} strokeWidth={1.6} className="mb-2" />
                        <span className="small text-center">
                          Tap Camera to capture live photo
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    {/* Hidden native mobile camera input & gallery file input */}
                    <input
                      ref={(el) => {
                        nativeCameraRefs.current[stage.key] = el;
                      }}
                      id={`camera-${stage.key}`}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="d-none"
                      onChange={(event) => handleFileChange(stage.key, event)}
                    />
                    <input
                      ref={(el) => {
                        galleryInputRefs.current[stage.key] = el;
                      }}
                      id={`upload-${stage.key}`}
                      type="file"
                      accept="image/*"
                      className="d-none"
                      onChange={(event) => handleFileChange(stage.key, event)}
                    />

                    <div className="d-grid gap-2">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm cc-touch-btn d-inline-flex align-items-center justify-content-center gap-2"
                        onClick={() => openCameraForStage(stage.key)}
                      >
                        <Camera size={16} />
                        <span>
                          {previewUrl ? 'Retake with Camera' : 'Take Photo (Camera)'}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm cc-touch-btn d-inline-flex align-items-center justify-content-center gap-2"
                        onClick={() => galleryInputRefs.current[stage.key]?.click()}
                      >
                        <Upload size={15} />
                        <span>Choose from Device</span>
                      </button>
                    </div>

                    {errorMsg && (
                      <div className="invalid-feedback d-block mt-2">
                        {errorMsg}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 pt-3 border-top">
          <span className="text-secondary small">
            Verification Status: Pending Supervisor/Admin Verification
          </span>
          <button
            type="submit"
            className="btn btn-primary cc-touch-btn"
            disabled={submitting}
          >
            {submitting ? 'Submitting...' : 'Submit Evidence'}
          </button>
        </div>
      </form>

      {/* Live Mobile Camera Capture Modal */}
      <AppModal
        show={Boolean(activeCameraStage)}
        size="lg"
        title={
          activeStageInfo
            ? `Capture ${activeStageInfo.label}`
            : 'Capture Evidence Photo'
        }
        onClose={closeCameraModal}
        footer={
          <div className="d-flex flex-wrap w-100 justify-content-between align-items-center gap-2">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
              onClick={handleSwitchCamera}
            >
              <RefreshCw size={14} />
              <span>
                {cameraFacing === 'environment'
                  ? 'Switch to Front Camera'
                  : 'Switch to Back Camera'}
              </span>
            </button>

            <div className="d-flex gap-2 ms-auto">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={closeCameraModal}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
                disabled={!cameraReady || capturingFrame}
                onClick={handleCaptureFromVideo}
              >
                <Check size={15} />
                <span>{capturingFrame ? 'Capturing...' : 'Capture Photo'}</span>
              </button>
            </div>
          </div>
        }
      >
        {cameraError ? (
          <div className="text-center py-3">
            <div className="alert alert-warning small text-start mb-3" role="alert">
              {cameraError}
            </div>
            <button
              type="button"
              className="btn btn-primary cc-touch-btn d-inline-flex align-items-center gap-2"
              onClick={() => {
                const targetStage = activeCameraStage;
                closeCameraModal();
                if (targetStage) {
                  nativeCameraRefs.current[targetStage]?.click();
                }
              }}
            >
              <Camera size={16} />
              <span>Open Mobile Camera</span>
            </button>
          </div>
        ) : (
          <div>
            <div className="cc-camera-stage mb-2">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="cc-camera-video"
              />
            </div>
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <span className="text-secondary small">
                {cameraReady
                  ? `Active camera: ${cameraFacing === 'environment' ? 'Rear Camera' : 'Front Camera'}`
                  : 'Starting camera...'}
              </span>
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none"
                onClick={() => {
                  const targetStage = activeCameraStage;
                  closeCameraModal();
                  if (targetStage) {
                    nativeCameraRefs.current[targetStage]?.click();
                  }
                }}
              >
                Use native phone camera instead
              </button>
            </div>
          </div>
        )}
      </AppModal>
    </>
  );
}
