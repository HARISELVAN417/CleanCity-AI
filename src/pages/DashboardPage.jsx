import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Radio, Video } from 'lucide-react';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { useAuth } from '../firebase/AuthContext.jsx';
import {
  cctvService,
  dashboardService,
} from '../services/municipalServices.js';

const SUMMARY_FIELDS = [
  { key: 'totalSweepers', label: 'Total Sweepers' },
  { key: 'presentSweepers', label: 'Present Sweepers' },
  { key: 'absentSweepers', label: 'Absent Sweepers' },
  { key: 'assignedTasks', label: 'Assigned Cleaning Tasks' },
  { key: 'completedTasks', label: 'Completed Cleaning Tasks' },
];

export default function DashboardPage() {
  const { currentUser, activeRole } = useAuth();
  const [overview, setOverview] = useState({
    connected: false,
    summary: {
      totalSweepers: null,
      presentSweepers: null,
      absentSweepers: null,
      assignedTasks: null,
      completedTasks: null,
    },
    recentActivity: [],
    message: 'Data will appear once connected to the backend.',
  });
  const [loading, setLoading] = useState(true);
  const [autopilotEnabled, setAutopilotEnabled] = useState(false);
  const [cameraCount, setCameraCount] = useState(0);
  const [autopilotBusy, setAutopilotBusy] = useState(false);
  const [autopilotError, setAutopilotError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadOverview() {
      setLoading(true);
      try {
        const result = await dashboardService.getOverview();
        if (active) {
          setOverview(result);
        }
        if (activeRole === 'Admin') {
          const camRes = await cctvService.listCameras().catch(() => null);
          if (active && camRes) {
            setAutopilotEnabled(Boolean(camRes.autopilotEnabled));
            setCameraCount((camRes.data || []).length);
          }
        }
      } catch {
        // Keep default empty overview if request fails
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    loadOverview();
    return () => {
      active = false;
    };
  }, [activeRole]);

  async function handleToggleAutopilot() {
    setAutopilotBusy(true);
    setAutopilotError('');
    const nextState = !autopilotEnabled;
    const result = await cctvService.setAutopilot(nextState);
    setAutopilotBusy(false);
    if (!result.ok) {
      setAutopilotError(result.error);
      return;
    }
    setAutopilotEnabled(nextState);
  }

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle={`${activeRole} sanitation operations overview`}
      />

      {activeRole === 'Admin' && !currentUser?.management && (
        <div className="alert alert-warning d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 mb-4">
          <div className="small">
            <strong>Management setup required:</strong> Configure your unique
            Management Name and Management ID in{' '}
            <Link to="/admin-profile" className="alert-link">
              Management Profile
            </Link>{' '}
            so sweepers can search and connect to your unit.
          </div>
        </div>
      )}

      {activeRole === 'Admin' && currentUser?.management && (
        <div className="cc-card mb-4">
          <div className="cc-card-body">
            {autopilotError && (
              <div className="alert alert-danger small py-2 mb-3" role="alert">
                {autopilotError}
              </div>
            )}
            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3">
              <div>
                <div className="d-flex align-items-center gap-2 mb-1">
                  <Radio
                    size={17}
                    className={
                      autopilotEnabled ? 'text-primary' : 'text-secondary'
                    }
                  />
                  <span className="fw-semibold">Admin Autopilot (CCTV AI)</span>
                  <span
                    className={`badge ${
                      autopilotEnabled ? 'text-bg-success' : 'text-bg-secondary'
                    }`}
                  >
                    {autopilotEnabled ? 'ON · Live Scanning' : 'OFF'}
                  </span>
                </div>
                <div className="small text-secondary">
                  {cameraCount} CCTV camera{cameraCount === 1 ? '' : 's'}{' '}
                  configured. When ON, connected cameras auto-assign Urgent
                  tasks if garbage is detected.
                </div>
              </div>

              <div className="d-flex flex-wrap align-items-center gap-2">
                <Link
                  to="/cctv-cameras"
                  className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
                >
                  <Video size={14} />
                  <span>Manage CCTV Cameras</span>
                </Link>
                <button
                  type="button"
                  disabled={autopilotBusy}
                  onClick={handleToggleAutopilot}
                  className={`btn btn-sm ${
                    autopilotEnabled ? 'btn-outline-danger' : 'btn-primary'
                  }`}
                >
                  {autopilotBusy
                    ? 'Updating...'
                    : autopilotEnabled
                      ? 'Disable Autopilot'
                      : 'Enable Autopilot'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Overview Metrics Grid */}
      <div className="row g-3 mb-4">
        {SUMMARY_FIELDS.map((field) => {
          const value = overview.summary?.[field.key];
          return (
            <div key={field.key} className="col-12 col-sm-6 col-xl">
              <div className="cc-card h-100">
                <div className="cc-card-body">
                  <div className="cc-metric-label">{field.label}</div>
                  <div className="cc-metric-value cc-tabular">
                    {loading ? '...' : value !== null && value !== undefined ? value : '--'}
                  </div>
                  <div className="cc-metric-caption">
                    {overview.connected ? 'Synced from server' : 'Awaiting backend'}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Activity */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Recent Activity</h2>
          <span className="text-secondary small">
            {overview.connected ? 'Live feed' : 'Backend not connected'}
          </span>
        </div>
        <div className="cc-card-body p-0">
          {overview.recentActivity && overview.recentActivity.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Area</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentActivity.map((item) => (
                    <tr key={item.id}>
                      <td>{item.description}</td>
                      <td>{item.area}</td>
                      <td className="cc-mono">{item.timestamp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={Activity}
              title="No activity recorded yet"
              description={
                overview.message ||
                'Data will appear once connected to the backend.'
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
