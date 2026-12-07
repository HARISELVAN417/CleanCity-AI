import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Radio,
  RefreshCw,
  Upload,
  Video,
} from 'lucide-react';
import BrandMark from '../assets/BrandMark.jsx';
import { API_BASE_URL } from '../services/apiClient.js';

export default function ExternalCctvCameraPage() {
  const { cameraId } = useParams();
  const [searchParams] = useSearchParams();
  const managementId = (searchParams.get('m') || '').trim().toUpperCase();
  const token = (searchParams.get('token') || '').trim();

  const [cameraInfo, setCameraInfo] = useState(null);
  const [autopilotEnabled, setAutopilotEnabled] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [cameraFacing, setCameraFacing] = useState('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [manualPreviewOn, setManualPreviewOn] = useState(false);
  const [liveStreaming, setLiveStreaming] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [testingUpload, setTestingUpload] = useState(false);
  const [testImagePreview, setTestImagePreview] = useState('');
  const [scanError, setScanError] = useState('');
  const [lastScanResult, setLastScanResult] = useState(null);
  const [scanCount, setScanCount] = useState(0);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const testFileInputRef = useRef(null);
  const scanningLockRef = useRef(false);
  const liveFrameLockRef = useRef(false);
  const haltAutoLoopRef = useRef(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setLiveStreaming(false);
  }, []);

  const startCamera = useCallback(
    async (facingMode) => {
      stopCamera();
      setCameraError('');

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'Camera access is unavailable in this browser. Open this link in Chrome or Safari over HTTPS, or use Upload Image to Test below.'
        );
        return false;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraActive(true);
          return true;
        }
        return false;
      } catch (err) {
        if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
          setCameraError(
            'Camera permission is needed to scan live. Tap "Start Live Camera" and allow camera access, or upload a test image below.'
          );
        } else {
          setCameraError(
            'Unable to access this mobile camera. You can still test garbage detection using Upload Image below.'
          );
        }
        return false;
      }
    },
    [stopCamera]
  );

  const fetchCameraStatus = useCallback(async () => {
    if (!cameraId || !managementId || !token) {
      setStatusError(
        'Invalid CCTV camera link. Missing camera ID, management ID, or access token.'
      );
      setLoadingStatus(false);
      return;
    }

    try {
      const qs = new URLSearchParams({
        m: managementId,
        cameraId,
        token,
      });
      const res = await fetch(
        `${API_BASE_URL}/cctv/public/status?${qs.toString()}`
      );
      const data = await res.json();
      if (!res.ok) {
        setStatusError(data?.error || 'Unable to verify CCTV camera link.');
        setAutopilotEnabled(false);
      } else {
        setStatusError('');
        setCameraInfo(data.camera);
        setAutopilotEnabled(Boolean(data.autopilotEnabled));
        if (!data.autopilotEnabled) {
          haltAutoLoopRef.current = false;
        }
      }
    } catch {
      setStatusError('Unable to reach CleanCity AI server.');
    } finally {
      setLoadingStatus(false);
    }
  }, [cameraId, managementId, token]);

  useEffect(() => {
    fetchCameraStatus();
    const timer = setInterval(fetchCameraStatus, 2500);
    return () => clearInterval(timer);
  }, [fetchCameraStatus]);

  const shouldRunCamera = !statusError && (autopilotEnabled || manualPreviewOn);

  useEffect(() => {
    if (!shouldRunCamera) {
      stopCamera();
      return undefined;
    }

    startCamera(cameraFacing);
    return () => {
      stopCamera();
    };
  }, [shouldRunCamera, cameraFacing, startCamera, stopCamera]);

  useEffect(() => {
    return () => {
      if (testImagePreview) {
        URL.revokeObjectURL(testImagePreview);
      }
    };
  }, [testImagePreview]);

  const captureAndScanFrame = useCallback(async () => {
    const video = videoRef.current;
    if (
      !video ||
      !cameraActive ||
      !autopilotEnabled ||
      scanningLockRef.current
    ) {
      return;
    }

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    if (!width || !height) return;

    scanningLockRef.current = true;
    setScanning(true);
    setScanError('');

    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.85)
      );
      if (!blob) {
        throw new Error('Unable to capture video frame.');
      }

      const formData = new FormData();
      formData.append('managementId', managementId);
      formData.append('cameraId', cameraId);
      formData.append('token', token);
      formData.append('frame', blob, `${cameraId}_${Date.now()}.jpg`);

      const res = await fetch(`${API_BASE_URL}/cctv/public/scan`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        haltAutoLoopRef.current = true;
        setScanError(data?.error || 'Live scan failed.');
        return;
      }

      if (data.skipped) {
        setAutopilotEnabled(false);
        return;
      }

      setScanCount((prev) => prev + 1);
      setLastScanResult({
        ...data,
        sourceLabel: 'Live Camera Scan',
        scannedAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      setScanError(err?.message || 'Unable to send live frame to server.');
    } finally {
      scanningLockRef.current = false;
      setScanning(false);
    }
  }, [cameraActive, autopilotEnabled, managementId, cameraId, token]);

  const captureAndSendLiveFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !cameraActive || liveFrameLockRef.current) {
      return;
    }

    const srcWidth = video.videoWidth || 640;
    const srcHeight = video.videoHeight || 360;
    if (!srcWidth || !srcHeight) return;

    const maxWidth = 640;
    const scale = srcWidth > maxWidth ? maxWidth / srcWidth : 1;
    const width = Math.max(160, Math.round(srcWidth * scale));
    const height = Math.max(120, Math.round(srcHeight * scale));

    liveFrameLockRef.current = true;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.72)
      );
      if (!blob) return;

      const formData = new FormData();
      formData.append('managementId', managementId);
      formData.append('cameraId', cameraId);
      formData.append('token', token);
      formData.append('frame', blob, `${cameraId}_live.jpg`);

      const res = await fetch(`${API_BASE_URL}/cctv/public/live-frame`, {
        method: 'POST',
        body: formData,
      });
      if (res.ok) {
        setLiveStreaming(true);
      }
    } catch {
      // Transient live frame failure is ignored and retried on next tick
    } finally {
      liveFrameLockRef.current = false;
    }
  }, [cameraActive, managementId, cameraId, token]);

  useEffect(() => {
    if (!cameraActive) return undefined;

    const initialLiveTimer = setTimeout(() => {
      captureAndSendLiveFrame();
    }, 450);

    const liveInterval = setInterval(() => {
      captureAndSendLiveFrame();
    }, 1500);

    return () => {
      clearTimeout(initialLiveTimer);
      clearInterval(liveInterval);
    };
  }, [cameraActive, captureAndSendLiveFrame]);

  useEffect(() => {
    if (!autopilotEnabled || !cameraActive) return undefined;

    const initialTimer = setTimeout(() => {
      if (!haltAutoLoopRef.current) {
        captureAndScanFrame();
      }
    }, 1200);

    const scanInterval = setInterval(() => {
      if (!haltAutoLoopRef.current) {
        captureAndScanFrame();
      }
    }, 5500);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(scanInterval);
    };
  }, [autopilotEnabled, cameraActive, captureAndScanFrame]);

  async function handleTestImageSelected(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (testImagePreview) {
      URL.revokeObjectURL(testImagePreview);
    }
    setTestImagePreview(URL.createObjectURL(file));

    setTestingUpload(true);
    setScanError('');

    try {
      const formData = new FormData();
      formData.append('managementId', managementId);
      formData.append('cameraId', cameraId);
      formData.append('token', token);
      formData.append('isTestUpload', '1');
      formData.append('frame', file, file.name || `${cameraId}_test.jpg`);

      const res = await fetch(`${API_BASE_URL}/cctv/public/scan`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        setScanError(data?.error || 'Test image detection failed.');
        return;
      }

      setScanCount((prev) => prev + 1);
      setLastScanResult({
        ...data,
        sourceLabel: 'Uploaded Test Image',
        scannedAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      setScanError(err?.message || 'Unable to upload test image to server.');
    } finally {
      setTestingUpload(false);
    }
  }

  return (
    <div className="min-vh-100 d-flex flex-column bg-body">
      <header className="cc-topbar">
        <div className="d-flex align-items-center gap-2 min-w-0">
          <BrandMark size={26} />
          <div className="min-w-0">
            <div className="fw-bold small text-truncate">
              CleanCity AI · External Mobile CCTV
            </div>
            {cameraInfo && (
              <div
                className="text-secondary text-truncate"
                style={{ fontSize: '0.74rem' }}
              >
                {cameraInfo.managementName} · {cameraInfo.location}
              </div>
            )}
          </div>
        </div>

        <span
          className={`badge ${
            autopilotEnabled ? 'text-bg-success' : 'text-bg-secondary'
          }`}
        >
          {autopilotEnabled ? 'Autopilot ON' : 'Standby'}
        </span>
      </header>

      <main className="container py-3 flex-grow-1" style={{ maxWidth: '720px' }}>
        {loadingStatus ? (
          <div className="cc-card p-5 text-center">
            <div className="spinner-border text-primary mb-3" role="status" />
            <div className="small text-secondary">
              Connecting to CleanCity AI CCTV channel...
            </div>
          </div>
        ) : statusError ? (
          <div className="alert alert-danger" role="alert">
            <div className="fw-semibold mb-1">Camera Link Error</div>
            <div className="small">{statusError}</div>
          </div>
        ) : (
          <>
            {/* Hidden test-image file picker */}
            <input
              ref={testFileInputRef}
              type="file"
              accept="image/*"
              className="d-none"
              onChange={handleTestImageSelected}
            />

            {/* Camera Info Banner */}
            <div className="cc-card mb-3">
              <div className="cc-card-body">
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                  <div>
                    <h1 className="h6 fw-bold mb-0">{cameraInfo?.name}</h1>
                    <div className="small text-secondary">
                      ID: <span className="cc-mono">{cameraInfo?.cameraId}</span>{' '}
                      · Location: <strong>{cameraInfo?.location}</strong>
                    </div>
                  </div>
                  <div className="d-inline-flex align-items-center gap-1 small fw-semibold">
                    <Radio
                      size={16}
                      className={
                        autopilotEnabled ? 'text-primary' : 'text-secondary'
                      }
                    />
                    <span>
                      {autopilotEnabled
                        ? 'Scanning Live Automatically'
                        : 'Waiting for Admin Autopilot'}
                    </span>
                  </div>
                </div>

                {!autopilotEnabled && (
                  <div className="alert alert-secondary small py-2 mb-0">
                    Keep this mobile page open. As soon as the Admin turns{' '}
                    <strong>Autopilot ON</strong>, this camera will activate and
                    scan live automatically. You can also upload an image below
                    anytime to test garbage detection.
                  </div>
                )}
              </div>
            </div>

            {/* Live Video Viewport */}
            <div className="cc-card mb-3">
              <div className="cc-card-body">
                {shouldRunCamera ? (
                  <>
                    <div className="cc-camera-stage mb-3 position-relative">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        autoPlay
                        className="cc-camera-video"
                      />
                      {liveStreaming && (
                        <span
                          className="badge text-bg-danger position-absolute top-0 start-0 m-2 d-inline-flex align-items-center gap-1"
                          style={{ letterSpacing: '0.04em' }}
                        >
                          <Radio size={12} />
                          <span>LIVE TO ADMIN</span>
                        </span>
                      )}
                    </div>

                    {cameraError && (
                      <div className="alert alert-warning small py-2 mb-3">
                        {cameraError}
                      </div>
                    )}

                    <div className="d-flex flex-wrap gap-2">
                      {!cameraActive ? (
                        <button
                          type="button"
                          className="btn btn-primary cc-touch-btn flex-grow-1 d-inline-flex align-items-center justify-content-center gap-2"
                          onClick={() => startCamera(cameraFacing)}
                        >
                          <Camera size={16} />
                          <span>Start Live Camera</span>
                        </button>
                      ) : (
                        <>
                          {autopilotEnabled ? (
                            <button
                              type="button"
                              className="btn btn-primary cc-touch-btn flex-grow-1 d-inline-flex align-items-center justify-content-center gap-2"
                              disabled={scanning}
                              onClick={() => {
                                haltAutoLoopRef.current = false;
                                captureAndScanFrame();
                              }}
                            >
                              <Camera size={16} />
                              <span>
                                {scanning
                                  ? 'Analyzing Live Frame...'
                                  : 'Scan Frame Now'}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-outline-danger cc-touch-btn flex-grow-1 d-inline-flex align-items-center justify-content-center gap-2"
                              onClick={() => {
                                setManualPreviewOn(false);
                                stopCamera();
                              }}
                            >
                              <Video size={16} />
                              <span>Stop Live Preview</span>
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn btn-outline-secondary cc-touch-btn d-inline-flex align-items-center justify-content-center gap-1"
                            onClick={() =>
                              setCameraFacing((prev) =>
                                prev === 'environment' ? 'user' : 'environment'
                              )
                            }
                          >
                            <RefreshCw size={15} />
                            <span>Switch Camera</span>
                          </button>
                        </>
                      )}
                    </div>

                    <div className="small text-secondary mt-2 cc-tabular">
                      {liveStreaming
                        ? 'Streaming live to Admin CCTV page'
                        : 'Preparing live stream...'}
                      {autopilotEnabled ? (
                        <>
                          {' '}
                          · Scans: <strong>{scanCount}</strong>
                          {cameraActive ? ' · Auto-scan: 5.5s' : ''}
                        </>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <div className="text-center py-4 text-secondary">
                    <Video size={34} className="mb-2 opacity-50" />
                    <div className="fw-semibold">Live Camera on Standby</div>
                    <div className="small mb-3">
                      Live camera scanning starts automatically when Admin turns
                      ON Autopilot, or start preview now to show this feed on the
                      Admin CCTV page.
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary cc-touch-btn d-inline-flex align-items-center gap-2"
                      onClick={() => setManualPreviewOn(true)}
                    >
                      <Camera size={16} />
                      <span>Start Live Preview</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Upload Image for Testing Garbage Detection */}
            <div className="cc-card mb-3">
              <div className="cc-card-header">
                <h2 className="h6 fw-semibold mb-0">
                  Test Garbage Detection (Upload Image)
                </h2>
              </div>
              <div className="cc-card-body">
                <p className="small text-secondary mb-3">
                  Upload any photo from your phone or computer to test live
                  garbage detection and automatic Urgent sweeper assignment for{' '}
                  <strong>{cameraInfo?.location}</strong>.
                </p>

                {testImagePreview && (
                  <img
                    src={testImagePreview}
                    alt="Uploaded CCTV test frame"
                    className="w-100 rounded-2 border mb-3"
                    style={{ maxHeight: '240px', objectFit: 'cover' }}
                  />
                )}

                <button
                  type="button"
                  className="btn btn-outline-primary cc-touch-btn w-100 d-inline-flex align-items-center justify-content-center gap-2"
                  disabled={testingUpload}
                  onClick={() => testFileInputRef.current?.click()}
                >
                  <Upload size={16} />
                  <span>
                    {testingUpload
                      ? 'Analyzing Uploaded Image...'
                      : 'Upload Image to Test Detection'}
                  </span>
                </button>
              </div>
            </div>

            {scanError && (
              <div className="alert alert-danger small py-2 mb-3" role="alert">
                {scanError}
              </div>
            )}

            {/* Latest Live AI Detection Result */}
            {lastScanResult && (
              <div className="cc-card">
                <div className="cc-card-body">
                  {lastScanResult.garbageDetected ? (
                    <div className="d-flex align-items-start gap-3">
                      <AlertTriangle
                        size={22}
                        className="text-danger flex-shrink-0 mt-1"
                      />
                      <div>
                        <div className="fw-bold text-danger mb-1">
                          Garbage Detected ({lastScanResult.detection?.confidence})
                        </div>
                        <div className="text-secondary mb-1" style={{ fontSize: '0.75rem' }}>
                          {lastScanResult.sourceLabel} · {lastScanResult.scannedAt}
                        </div>
                        <div className="small mb-2">
                          {lastScanResult.detection?.wasteType} —{' '}
                          {lastScanResult.detection?.summary}
                        </div>
                        {lastScanResult.assignedTask ? (
                          <div className="alert alert-success small py-2 mb-0">
                            Urgent Task{' '}
                            <strong className="cc-mono">
                              {lastScanResult.assignedTask.taskId}
                            </strong>{' '}
                            auto-assigned to{' '}
                            <strong>
                              {lastScanResult.assignedTask.assignedSweeper}
                            </strong>{' '}
                            for <strong>{cameraInfo?.location}</strong>.
                          </div>
                        ) : (
                          <div className="alert alert-warning small py-2 mb-0">
                            Alert logged for Admin. Add a sweeper in Sweeper
                            Management to auto-assign tasks.
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="d-flex align-items-start gap-3">
                      <CheckCircle2
                        size={20}
                        className="text-primary flex-shrink-0 mt-1"
                      />
                      <div>
                        <div className="fw-semibold">
                          Area Clean · {lastScanResult.sourceLabel} ({lastScanResult.scannedAt})
                        </div>
                        <div className="small text-secondary">
                          {lastScanResult.detection?.summary}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
