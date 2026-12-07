import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Crosshair, MapPin, Navigation, Radio, RefreshCw, Users } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
import { gpsService } from '../services/municipalServices.js';

const MAPS_API_KEY =
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY ||
  import.meta.env.VITE_MAP_API_KEY ||
  '';

const DEFAULT_CENTER = { lat: 13.0827, lng: 80.2707 };

function formatRelativeTime(isoString) {
  if (!isoString) return '--';
  const diffSec = Math.max(
    0,
    Math.round((Date.now() - Date.parse(isoString)) / 1000)
  );
  if (Number.isNaN(diffSec)) return '--';
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return new Date(isoString).toLocaleTimeString();
}

function MapsStatusBanner() {
  const status = useApiLoadingStatus();
  if (
    status === APILoadingStatus.FAILED ||
    status === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="alert alert-warning small py-2 mb-3" role="alert">
        Google Maps tiles could not be loaded right now. Live sweeper
        coordinates and telemetry remain active in the details panel.
      </div>
    );
  }
  return null;
}

function SweeperAdvancedMarker({
  location,
  isSelected,
  onSelect,
  onMarkerReady,
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  useEffect(() => {
    if (isSelected && marker) {
      onMarkerReady(location.sweeperId, marker);
    }
  }, [isSelected, marker, location.sweeperId, onMarkerReady]);

  let pinBg = '#64748b';
  let pinBorder = '#334155';
  if (location.isLive) {
    pinBg = '#16a34a';
    pinBorder = '#14532d';
  } else if (location.status !== 'Offline') {
    pinBg = '#d97706';
    pinBorder = '#92400e';
  }

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{
        lat: Number(location.latitude),
        lng: Number(location.longitude),
      }}
      zIndex={isSelected ? 1000 : location.isLive ? 200 : 100}
      title={`${location.sweeperName} (${location.sweeperId})`}
      onClick={() => onSelect(location.sweeperId, marker)}
    >
      <Pin
        background={pinBg}
        borderColor={pinBorder}
        glyphColor="#ffffff"
        scale={isSelected ? 1.25 : 1}
      />
    </AdvancedMarker>
  );
}

function SweeperTrailOverlay({ trailPoints }) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const polylineRef = useRef(null);
  const trailKey = useMemo(
    () =>
      Array.isArray(trailPoints)
        ? trailPoints.map((pt) => `${pt.lat},${pt.lng}`).join('|')
        : '',
    [trailPoints]
  );

  useEffect(() => {
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (!map || !mapsLib || !trailKey) return undefined;

    const path = trailKey.split('|').map((pair) => {
      const [latStr, lngStr] = pair.split(',');
      return { lat: Number(latStr), lng: Number(lngStr) };
    });

    if (path.length < 2) return undefined;

    const polyline = new mapsLib.Polyline({
      path,
      geodesic: true,
      strokeColor: '#0ea5e9',
      strokeOpacity: 0.85,
      strokeWeight: 4,
      map,
    });
    polylineRef.current = polyline;

    return () => {
      polyline.setMap(null);
      if (polylineRef.current === polyline) {
        polylineRef.current = null;
      }
    };
  }, [map, mapsLib, trailKey]);

  return null;
}

function MapViewportController({
  locations,
  focusRequest,
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const hasAutoFittedRef = useRef(false);

  const locationsKey = useMemo(
    () =>
      locations
        .map((loc) => `${loc.sweeperId}:${loc.latitude},${loc.longitude}`)
        .join(';'),
    [locations]
  );

  const fitAllSweepers = useCallback(() => {
    if (!map || !coreLib || !locationsKey) return;
    const coords = locationsKey.split(';').map((entry) => {
      const [, coordPart] = entry.split(':');
      const [latStr, lngStr] = (coordPart || '').split(',');
      return { lat: Number(latStr), lng: Number(lngStr) };
    });

    if (coords.length === 1) {
      map.panTo(coords[0]);
      map.setZoom(16);
      return;
    }

    const bounds = new coreLib.LatLngBounds();
    coords.forEach((pt) => bounds.extend(pt));
    map.fitBounds(bounds, 60);
  }, [map, coreLib, locationsKey]);

  useEffect(() => {
    if (!hasAutoFittedRef.current && map && coreLib && locationsKey) {
      hasAutoFittedRef.current = true;
      fitAllSweepers();
    }
  }, [map, coreLib, locationsKey, fitAllSweepers]);

  useEffect(() => {
    if (!map || !focusRequest || !focusRequest.tick) return;
    if (focusRequest.mode === 'fit') {
      fitAllSweepers();
      return;
    }
    if (
      Number.isFinite(focusRequest.lat) &&
      Number.isFinite(focusRequest.lng)
    ) {
      map.panTo({ lat: focusRequest.lat, lng: focusRequest.lng });
      if (focusRequest.zoom) {
        map.setZoom(focusRequest.zoom);
      }
    }
  }, [
    map,
    focusRequest?.tick,
    focusRequest?.mode,
    focusRequest?.lat,
    focusRequest?.lng,
    focusRequest?.zoom,
    fitAllSweepers,
  ]);

  return null;
}

export default function GpsTrackingPage() {
  const [trackingState, setTrackingState] = useState({
    connected: false,
    mapConfigured: Boolean(MAPS_API_KEY),
    totalSweepers: 0,
    locations: [],
    message: 'Loading live GPS telemetry...',
  });
  const [selectedSweeperId, setSelectedSweeperId] = useState(null);
  const [markerInstances, setMarkerInstances] = useState({});
  const [infoWindowOpen, setInfoWindowOpen] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [geoNotice, setGeoNotice] = useState('');
  const [myPosition, setMyPosition] = useState(null);
  const [focusRequest, setFocusRequest] = useState({
    tick: 0,
    mode: 'fit',
    lat: null,
    lng: null,
    zoom: null,
  });

  const loadGps = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setRefreshing(true);
    try {
      const result = await gpsService.getTrackedSweepers();
      setTrackingState(result);
      setLoadError('');
    } catch (error) {
      if (!silent) {
        setLoadError(error?.message || 'Unable to load GPS tracking telemetry.');
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadGps();
  }, [loadGps]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => {
      loadGps({ silent: true });
    }, 4000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadGps]);

  const handleMarkerReady = useCallback((sweeperId, marker) => {
    setMarkerInstances((prev) => {
      if (prev[sweeperId] === marker) return prev;
      return { ...prev, [sweeperId]: marker };
    });
  }, []);

  const handleSelectSweeper = useCallback(
    (sweeperId, markerObj = null) => {
      const numId = Number(sweeperId);
      if (!numId) {
        setSelectedSweeperId(null);
        setInfoWindowOpen(false);
        return;
      }
      setSelectedSweeperId(numId);
      setInfoWindowOpen(true);
      if (markerObj) {
        setMarkerInstances((prev) => ({ ...prev, [numId]: markerObj }));
      }
      const match = trackingState.locations.find((l) => l.sweeperId === numId);
      if (match) {
        setFocusRequest({
          tick: Date.now(),
          mode: 'point',
          lat: Number(match.latitude),
          lng: Number(match.longitude),
          zoom: 16,
        });
      }
    },
    [trackingState.locations]
  );

  function handleFitAll() {
    setFocusRequest({
      tick: Date.now(),
      mode: 'fit',
      lat: null,
      lng: null,
      zoom: null,
    });
  }

  function handleCenterOnMyLocation() {
    setGeoNotice('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoNotice('Browser geolocation is unavailable.');
      return;
    }

    const onSuccess = (pos) => {
      const nextPos = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      };
      setMyPosition(nextPos);
      setFocusRequest({
        tick: Date.now(),
        mode: 'point',
        lat: nextPos.lat,
        lng: nextPos.lng,
        zoom: 15,
      });
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err?.code === 1) {
          const msg = String(err?.message || '').toLowerCase();
          const inIframe =
            typeof window !== 'undefined' && window.self !== window.top;
          if (inIframe || msg.includes('policy')) {
            setGeoNotice(
              'Embedded preview blocks GPS access even when browser location is allowed. Open CleanCity AI in a full browser tab to use My Location.'
            );
          } else {
            setGeoNotice(
              'Allow browser location access in Site Settings to center on your position.'
            );
          }
          return;
        }
        navigator.geolocation.getCurrentPosition(
          onSuccess,
          () => {
            setGeoNotice('Unable to determine your location right now.');
          },
          { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 }
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
  }

  const locations = trackingState.locations || [];
  const liveCount = locations.filter((l) => l.isLive).length;
  const selectedLocation =
    locations.find((loc) => loc.sweeperId === selectedSweeperId) || null;
  const selectedMarkerAnchor = selectedLocation
    ? markerInstances[selectedLocation.sweeperId] || null
    : null;

  return (
    <div>
      <PageHeader
        title="Live GPS Tracking"
        subtitle="Track live sweeper field locations, accuracy, and movement trails on Google Maps"
        action={
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className={`btn btn-sm ${
                autoRefresh ? 'btn-success' : 'btn-outline-secondary'
              } d-inline-flex align-items-center gap-1`}
              onClick={() => setAutoRefresh((prev) => !prev)}
            >
              <Radio size={14} />
              <span>{autoRefresh ? 'Auto-Sync ON (4s)' : 'Auto-Sync Paused'}</span>
            </button>

            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              onClick={handleCenterOnMyLocation}
            >
              <Crosshair size={14} />
              <span>My Location</span>
            </button>

            {locations.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                onClick={handleFitAll}
              >
                <Users size={14} />
                <span>Fit All</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
              disabled={refreshing}
              onClick={() => loadGps()}
            >
              <RefreshCw size={14} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        }
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      {geoNotice && (
        <div
          className="alert alert-info small py-2 mb-3 d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2"
          role="status"
        >
          <span>{geoNotice}</span>
          {geoNotice.includes('full browser tab') &&
            typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-outline-primary flex-shrink-0"
              >
                Open in Full Tab
              </a>
            )}
        </div>
      )}

      <div className="row g-4">
        {/* Live Interactive Google Map */}
        <div className="col-12 col-lg-8">
          <div className="cc-card h-100">
            <div className="cc-card-header">
              <div className="d-flex align-items-center gap-2">
                <Navigation size={16} className="text-primary" />
                <h2 className="h6 fw-semibold mb-0">Live Sanitation Field Map</h2>
              </div>
              <div className="d-flex align-items-center gap-2 small">
                <span className="badge text-bg-success cc-tabular">
                  {liveCount} Live
                </span>
                <span className="text-secondary cc-tabular">
                  {locations.length} tracked / {trackingState.totalSweepers || 0}{' '}
                  sweepers
                </span>
              </div>
            </div>

            <div className="cc-card-body">
              {MAPS_API_KEY ? (
                <APIProvider apiKey={MAPS_API_KEY} libraries={['marker', 'maps']}>
                  <MapsStatusBanner />
                  <div
                    className="rounded-3 overflow-hidden border"
                    style={{ width: '100%', height: '480px' }}
                  >
                    <GoogleMap
                      mapId="DEMO_MAP_ID"
                      defaultCenter={DEFAULT_CENTER}
                      defaultZoom={12}
                      gestureHandling="greedy"
                      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                      style={{ width: '100%', height: '100%' }}
                    >
                      <MapViewportController
                        locations={locations}
                        focusRequest={focusRequest}
                      />

                      {selectedLocation?.trail?.length > 1 && (
                        <SweeperTrailOverlay
                          trailPoints={selectedLocation.trail}
                        />
                      )}

                      {myPosition && (
                        <AdvancedMarker
                          position={myPosition}
                          title="Your Current Location"
                          zIndex={50}
                        >
                          <Pin
                            background="#2563eb"
                            borderColor="#1e3a8a"
                            glyphColor="#ffffff"
                            scale={0.85}
                          />
                        </AdvancedMarker>
                      )}

                      {locations.map((loc) => (
                        <SweeperAdvancedMarker
                          key={loc.sweeperId}
                          location={loc}
                          isSelected={selectedSweeperId === loc.sweeperId}
                          onSelect={handleSelectSweeper}
                          onMarkerReady={handleMarkerReady}
                        />
                      ))}

                      {infoWindowOpen &&
                        selectedLocation &&
                        selectedMarkerAnchor && (
                          <InfoWindow
                            anchor={selectedMarkerAnchor}
                            onCloseClick={() => setInfoWindowOpen(false)}
                          >
                            <div style={{ minWidth: '190px' }}>
                              <div className="fw-bold small">
                                {selectedLocation.sweeperName} (
                                {selectedLocation.sweeperId})
                              </div>
                              <div className="text-secondary small">
                                Area: {selectedLocation.assignedArea}
                              </div>
                              <div className="small mt-1">
                                Status:{' '}
                                <strong
                                  className={
                                    selectedLocation.isLive
                                      ? 'text-success'
                                      : 'text-secondary'
                                  }
                                >
                                  {selectedLocation.isLive
                                    ? 'LIVE'
                                    : selectedLocation.status}
                                </strong>
                              </div>
                              <div
                                className="cc-mono text-secondary mt-1"
                                style={{ fontSize: '0.72rem' }}
                              >
                                {Number(selectedLocation.latitude).toFixed(5)},{' '}
                                {Number(selectedLocation.longitude).toFixed(5)}
                                {selectedLocation.accuracy
                                  ? ` (±${selectedLocation.accuracy}m)`
                                  : ''}
                              </div>
                              <div
                                className="text-secondary mt-1"
                                style={{ fontSize: '0.72rem' }}
                              >
                                Updated:{' '}
                                {formatRelativeTime(
                                  selectedLocation.lastUpdated
                                )}
                              </div>
                            </div>
                          </InfoWindow>
                        )}
                    </GoogleMap>
                  </div>
                </APIProvider>
              ) : (
                <div className="cc-map-viewport">
                  <div className="cc-empty-icon mb-3">
                    <MapPin size={24} strokeWidth={1.8} />
                  </div>
                  <h3 className="h6 fw-semibold mb-2">
                    Google Maps Key Needed
                  </h3>
                  <p
                    className="text-secondary small mb-0"
                    style={{ maxWidth: '460px' }}
                  >
                    Configure your Google Maps API key to display the interactive
                    live sweeper map.
                  </p>
                </div>
              )}

              {locations.length === 0 && (
                <div className="alert alert-light border small py-2 mt-3 mb-0">
                  <strong>Waiting for field GPS pings:</strong> Ask any linked
                  Sweeper to open CleanCity AI on their mobile phone and tap{' '}
                  <strong>Start Live GPS</strong> at the top of their screen.
                  Their pin will appear here immediately.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sweeper Selection & Telemetry Info */}
        <div className="col-12 col-lg-4">
          <div className="cc-card h-100 d-flex flex-column">
            <div className="cc-card-header">
              <h2 className="h6 fw-semibold mb-0">Sweeper Location Details</h2>
            </div>
            <div className="cc-card-body d-flex flex-column gap-3">
              <div>
                <label
                  htmlFor="gps-sweeper-select"
                  className="form-label small fw-medium"
                >
                  Select Sweeper
                </label>
                <select
                  id="gps-sweeper-select"
                  className="form-select"
                  value={selectedSweeperId || ''}
                  onChange={(event) => handleSelectSweeper(event.target.value)}
                >
                  <option value="">
                    {locations.length > 0
                      ? 'Choose a sweeper...'
                      : 'No live sweepers yet'}
                  </option>
                  {locations.map((loc) => (
                    <option key={loc.sweeperId} value={loc.sweeperId}>
                      {loc.sweeperName} ({loc.sweeperId}) ·{' '}
                      {loc.isLive ? 'LIVE' : loc.status}
                    </option>
                  ))}
                </select>
              </div>

              <dl className="row mb-0 g-2 border-top pt-3">
                <dt className="col-5 text-secondary small fw-medium">
                  Location Status
                </dt>
                <dd className="col-7 text-end small fw-semibold mb-2">
                  {selectedLocation ? (
                    <span
                      className={`badge ${
                        selectedLocation.isLive
                          ? 'text-bg-success'
                          : selectedLocation.status === 'Offline'
                            ? 'text-bg-secondary'
                            : 'text-bg-warning'
                      }`}
                    >
                      {selectedLocation.isLive
                        ? 'LIVE NOW'
                        : selectedLocation.status}
                    </span>
                  ) : (
                    'Select a sweeper'
                  )}
                </dd>

                <dt className="col-5 text-secondary small fw-medium">
                  Coordinates
                </dt>
                <dd className="col-7 text-end small cc-mono mb-2">
                  {selectedLocation
                    ? `${Number(selectedLocation.latitude).toFixed(5)}, ${Number(selectedLocation.longitude).toFixed(5)}`
                    : '--'}
                </dd>

                <dt className="col-5 text-secondary small fw-medium">
                  GPS Accuracy
                </dt>
                <dd className="col-7 text-end small cc-tabular mb-2">
                  {selectedLocation?.accuracy
                    ? `±${selectedLocation.accuracy} m`
                    : '--'}
                </dd>

                <dt className="col-5 text-secondary small fw-medium">
                  Last Updated
                </dt>
                <dd className="col-7 text-end small cc-mono mb-2">
                  {selectedLocation
                    ? formatRelativeTime(selectedLocation.lastUpdated)
                    : '--'}
                </dd>

                <dt className="col-5 text-secondary small fw-medium">
                  Assigned Area
                </dt>
                <dd className="col-7 text-end small mb-2">
                  {selectedLocation ? selectedLocation.assignedArea : '--'}
                </dd>

                <dt className="col-5 text-secondary small fw-medium">
                  Path Points
                </dt>
                <dd className="col-7 text-end small cc-tabular mb-0">
                  {selectedLocation?.trail?.length || 0} points
                </dd>
              </dl>

              {/* Quick Sweeper List */}
              {locations.length > 0 && (
                <div className="border-top pt-3">
                  <div className="small fw-semibold mb-2">
                    Tracked Field Sweepers
                  </div>
                  <div
                    className="d-flex flex-column gap-2"
                    style={{ maxHeight: '220px', overflowY: 'auto' }}
                  >
                    {locations.map((loc) => {
                      const active = selectedSweeperId === loc.sweeperId;
                      return (
                        <button
                          key={loc.sweeperId}
                          type="button"
                          onClick={() => handleSelectSweeper(loc.sweeperId)}
                          className={`btn btn-sm text-start border rounded-2 p-2 ${
                            active
                              ? 'border-primary bg-primary bg-opacity-10'
                              : 'bg-body-tertiary'
                          }`}
                        >
                          <div className="d-flex align-items-center justify-content-between gap-2">
                            <span className="fw-semibold text-truncate">
                              {loc.sweeperName}
                            </span>
                            <span
                              className={`badge ${
                                loc.isLive
                                  ? 'text-bg-success'
                                  : loc.status === 'Offline'
                                    ? 'text-bg-secondary'
                                    : 'text-bg-warning'
                              }`}
                            >
                              {loc.isLive ? 'LIVE' : loc.status}
                            </span>
                          </div>
                          <div
                            className="text-secondary text-truncate"
                            style={{ fontSize: '0.74rem' }}
                          >
                            ID {loc.sweeperId} · {loc.assignedArea} ·{' '}
                            {formatRelativeTime(loc.lastUpdated)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
