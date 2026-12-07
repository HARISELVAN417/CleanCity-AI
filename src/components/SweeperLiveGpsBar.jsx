import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, MapPin, Navigation, Radio, RefreshCw } from 'lucide-react';
import { gpsService } from '../services/municipalServices.js';

async function getGeolocationPermissionState() {
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return status?.state || 'unknown';
  } catch {
    return 'unknown';
  }
}

function requestCurrentPosition(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

export default function SweeperLiveGpsBar() {
  const [sharing, setSharing] = useState(false);
  const [statusText, setStatusText] = useState('Live GPS is off');
  const [coords, setCoords] = useState(null);
  const [lastPingTime, setLastPingTime] = useState('');
  const [gpsError, setGpsError] = useState('');
  const [iframeBlocked, setIframeBlocked] = useState(false);
  const [activeTask, setActiveTask] = useState(null);

  const watchIdRef = useRef(null);
  const lastSentAtRef = useRef(0);
  const inFlightRef = useRef(false);
  const activeSessionRef = useRef(false);

  const clearGeoWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const stopSharing = useCallback(
    async (notifyServer = true, customStatus = 'Live GPS is off') => {
      activeSessionRef.current = false;
      clearGeoWatch();
      setSharing(false);
      setStatusText(customStatus);
      if (notifyServer) {
        await gpsService.pingLocation({ status: 'Offline' });
      }
    },
    [clearGeoWatch]
  );

  const sendPositionPing = useCallback(async (position, force = false) => {
    const now = Date.now();
    if (!force && (inFlightRef.current || now - lastSentAtRef.current < 3500)) {
      return;
    }

    const { latitude, longitude, accuracy, speed } = position.coords;
    inFlightRef.current = true;
    lastSentAtRef.current = now;

    const result = await gpsService.pingLocation({
      latitude,
      longitude,
      accuracy,
      speed,
      status: 'Active',
    });

    inFlightRef.current = false;
    if (result.ok) {
      setGpsError('');
      setIframeBlocked(false);
      setCoords({ latitude, longitude, accuracy });
      setLastPingTime(new Date().toLocaleTimeString());
      setStatusText('Sharing live location with Management');
    } else {
      setGpsError(result.error || 'Unable to update GPS location.');
    }
  }, []);

  const handlePermissionError = useCallback(
    async (err) => {
      const rawMsg = String(err?.message || '').toLowerCase();
      const inIframe =
        typeof window !== 'undefined' && window.self !== window.top;
      const permState = await getGeolocationPermissionState();
      const blockedByFramePolicy =
        rawMsg.includes('policy') ||
        rawMsg.includes('iframe') ||
        rawMsg.includes('feature') ||
        (inIframe && (permState === 'granted' || permState === 'prompt'));

      if (blockedByFramePolicy) {
        setIframeBlocked(true);
        setGpsError(
          'Location is enabled in your browser, but this embedded preview frame blocks GPS access. Open CleanCity AI in a full browser tab (or directly in your mobile browser) for live GPS.'
        );
      } else {
        setIframeBlocked(false);
        setGpsError(
          'Location permission is blocked for this site. Enable Location in your browser site settings and tap Retry GPS.'
        );
      }
      await stopSharing(false, 'Live GPS waiting for permission');
    },
    [stopSharing]
  );

  const startSharing = useCallback(
    async ({ autoTriggered = false, task = null } = {}) => {
      if (task) {
        setActiveTask(task);
      }
      setGpsError('');
      setIframeBlocked(false);

      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsError('Geolocation is not supported on this device/browser.');
        return;
      }

      if (activeSessionRef.current && watchIdRef.current !== null) {
        return;
      }

      activeSessionRef.current = true;
      setSharing(true);
      setStatusText(
        autoTriggered
          ? 'Task active — starting automatic live GPS...'
          : 'Acquiring mobile GPS fix...'
      );
      lastSentAtRef.current = 0;

      try {
        let initialPosition;
        try {
          initialPosition = await requestCurrentPosition({
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 5000,
          });
        } catch (primaryErr) {
          if (primaryErr?.code === 1) {
            throw primaryErr;
          }
          // Fallback to standard network/Wi-Fi accuracy when high-accuracy GPS times out indoors
          initialPosition = await requestCurrentPosition({
            enableHighAccuracy: false,
            timeout: 15000,
            maximumAge: 60000,
          });
        }

        if (!activeSessionRef.current) {
          return;
        }

        await sendPositionPing(initialPosition, true);

        if (!activeSessionRef.current) {
          return;
        }

        clearGeoWatch();
        watchIdRef.current = navigator.geolocation.watchPosition(
          (position) => {
            if (activeSessionRef.current) {
              sendPositionPing(position);
            }
          },
          (watchErr) => {
            if (!activeSessionRef.current) return;
            if (watchErr?.code === 1) {
              handlePermissionError(watchErr);
            }
          },
          {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 5000,
          }
        );
      } catch (err) {
        if (!activeSessionRef.current) return;
        if (err?.code === 1) {
          await handlePermissionError(err);
        } else if (err?.code === 3) {
          setGpsError('GPS fix timed out. Move to an open area and tap Retry GPS.');
          await stopSharing(false, 'GPS signal timed out');
        } else {
          setGpsError(
            err?.message || 'Unable to read device GPS position right now.'
          );
          await stopSharing(false, 'GPS position unavailable');
        }
      }
    },
    [clearGeoWatch, handlePermissionError, sendPositionPing, stopSharing]
  );

  const syncWithServerStatus = useCallback(
    async ({ onTaskTaken = false, onTaskCompleted = false } = {}) => {
      try {
        const res = await gpsService.getMyStatus();
        if (res?.location) {
          setCoords({
            latitude: res.location.latitude,
            longitude: res.location.longitude,
            accuracy: res.location.accuracy,
          });
          if (res.location.lastUpdated) {
            setLastPingTime(
              new Date(res.location.lastUpdated).toLocaleTimeString()
            );
          }
        }

        const currentTask = res?.activeTask || null;
        setActiveTask(currentTask);

        if (res?.shouldAutoTrack || onTaskTaken) {
          await startSharing({ autoTriggered: true, task: currentTask });
        } else if (onTaskCompleted) {
          await stopSharing(
            true,
            'Live GPS closed automatically (task completed)'
          );
        }
      } catch {
        // Ignore transient status sync error
      }
    },
    [startSharing, stopSharing]
  );

  useEffect(() => {
    syncWithServerStatus();

    function handleTaskTaken(event) {
      const taskId = event?.detail?.taskId;
      syncWithServerStatus({
        onTaskTaken: true,
        ...(taskId ? { taskId } : {}),
      });
    }

    function handleTaskCompleted() {
      syncWithServerStatus({ onTaskCompleted: true });
    }

    window.addEventListener('cc:task-taken', handleTaskTaken);
    window.addEventListener('cc:task-completed', handleTaskCompleted);

    return () => {
      window.removeEventListener('cc:task-taken', handleTaskTaken);
      window.removeEventListener('cc:task-completed', handleTaskCompleted);
      activeSessionRef.current = false;
      clearGeoWatch();
    };
  }, [clearGeoWatch, syncWithServerStatus]);

  const fullTabUrl =
    typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <div className="cc-card mb-3">
      <div className="cc-card-body py-2 px-3">
        <div className="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2">
          <div className="d-flex align-items-center gap-2 min-w-0">
            <span
              className={`d-inline-flex align-items-center justify-content-center rounded-circle p-2 flex-shrink-0 ${
                sharing
                  ? 'bg-success bg-opacity-10 text-success'
                  : 'bg-secondary bg-opacity-10 text-secondary'
              }`}
            >
              {sharing ? <Radio size={16} /> : <MapPin size={16} />}
            </span>
            <div className="min-w-0">
              <div className="small fw-semibold d-flex flex-wrap align-items-center gap-2">
                <span>Mobile Live GPS</span>
                <span
                  className={`badge ${
                    sharing ? 'text-bg-success' : 'text-bg-secondary'
                  }`}
                >
                  {sharing ? 'LIVE' : 'OFF'}
                </span>
                {activeTask && (
                  <span className="badge text-bg-primary">
                    Task {activeTask.taskId} Active
                  </span>
                )}
              </div>
              <div
                className="text-secondary text-truncate"
                style={{ fontSize: '0.76rem' }}
              >
                {statusText}
                {coords
                  ? ` · ${Number(coords.latitude).toFixed(5)}, ${Number(coords.longitude).toFixed(5)}`
                  : ''}
                {coords?.accuracy ? ` (±${Math.round(coords.accuracy)}m)` : ''}
                {lastPingTime ? ` · ${lastPingTime}` : ''}
              </div>
            </div>
          </div>

          <div className="flex-shrink-0 d-flex align-items-center gap-2">
            {sharing ? (
              <button
                type="button"
                className="btn btn-sm btn-outline-danger cc-touch-btn d-inline-flex align-items-center gap-1"
                onClick={() => stopSharing(true)}
              >
                <Navigation size={14} />
                <span>Stop Live GPS</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-primary cc-touch-btn d-inline-flex align-items-center gap-1"
                onClick={() => startSharing()}
              >
                <Navigation size={14} />
                <span>Start Live GPS</span>
              </button>
            )}
          </div>
        </div>

        {gpsError && (
          <div className="mt-2 pt-2 border-top d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2">
            <div className="text-danger small">{gpsError}</div>
            <div className="d-flex flex-wrap align-items-center gap-2 flex-shrink-0">
              {iframeBlocked && (
                <a
                  href={fullTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm btn-warning cc-touch-btn d-inline-flex align-items-center gap-1"
                >
                  <ExternalLink size={14} />
                  <span>Open in Full Browser Tab</span>
                </a>
              )}
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary cc-touch-btn d-inline-flex align-items-center gap-1"
                onClick={() => startSharing()}
              >
                <RefreshCw size={14} />
                <span>Retry GPS</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
