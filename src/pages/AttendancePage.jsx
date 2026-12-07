import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Check, Search, X } from 'lucide-react';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { attendanceService } from '../services/municipalServices.js';

export default function AttendancePage() {
  const [records, setRecords] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [sweeperFilter, setSweeperFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [busyId, setBusyId] = useState(null);

  const loadAttendance = useCallback(async () => {
    setLoadError('');
    try {
      const result = await attendanceService.listAttendance();
      setRecords(result.data || []);
    } catch (error) {
      setLoadError(error?.message || 'Unable to load attendance records.');
    }
  }, []);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  async function handleOutApproval(id, decision) {
    setBusyId(id);
    setLoadError('');
    const result = await attendanceService.approveOutAttendance(id, decision);
    setBusyId(null);

    if (!result.ok) {
      setLoadError(result.error);
      return;
    }

    await loadAttendance();
    window.dispatchEvent(new Event('cc:refresh-notifications'));
  }

  const filteredRecords = records.filter((row) => {
    const matchesDate = !selectedDate || row.date === selectedDate;
    const matchesSweeper =
      !sweeperFilter.trim() ||
      row.sweeperName?.toLowerCase().includes(sweeperFilter.trim().toLowerCase()) ||
      String(row.sweeperId).includes(sweeperFilter.trim());
    const matchesStatus =
      statusFilter === 'All' || row.status === statusFilter;

    return matchesDate && matchesSweeper && matchesStatus;
  });

  return (
    <div>
      <PageHeader
        title="Attendance Management"
        subtitle="IN attendance is automatically approved when sweepers take today's task; manually approve sweeper check-outs below"
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      {/* Filter Controls */}
      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="row g-3 align-items-end">
            <div className="col-12 col-sm-6 col-md-3">
              <label htmlFor="att-date-filter" className="form-label small fw-medium">
                Filter by Date
              </label>
              <input
                id="att-date-filter"
                type="date"
                className="form-control"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
              />
            </div>

            <div className="col-12 col-sm-6 col-md-4">
              <label htmlFor="att-sweeper-filter" className="form-label small fw-medium">
                Filter by Sweeper
              </label>
              <div className="input-group">
                <span className="input-group-text">
                  <Search size={15} className="text-secondary" />
                </span>
                <input
                  id="att-sweeper-filter"
                  type="text"
                  className="form-control"
                  placeholder="Enter sweeper name or ID..."
                  value={sweeperFilter}
                  onChange={(event) => setSweeperFilter(event.target.value)}
                />
              </div>
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <label htmlFor="att-status-filter" className="form-label small fw-medium">
                Attendance Status
              </label>
              <select
                id="att-status-filter"
                className="form-select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="All">All Statuses</option>
                <option value="Present">Present</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Absent">Absent</option>
              </select>
            </div>

            <div className="col-12 col-sm-6 col-md-2">
              <button
                type="button"
                className="btn btn-outline-secondary w-100"
                onClick={() => {
                  setSelectedDate('');
                  setSweeperFilter('');
                  setStatusFilter('All');
                }}
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Attendance Table */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Attendance Records</h2>
          <span className="text-secondary small cc-tabular">
            {filteredRecords.length} records
          </span>
        </div>
        <div className="cc-card-body p-0">
          {filteredRecords.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Sweeper ID</th>
                    <th>Sweeper Name</th>
                    <th>Task &amp; Area</th>
                    <th>Date</th>
                    <th>Status</th>
                    <th>In Time</th>
                    <th>Out Time</th>
                    <th>Out Approval</th>
                    <th className="text-end">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((row) => {
                    const isPendingApproval =
                      row.checkOut && row.outApprovalStatus === 'Pending Approval';
                    return (
                      <tr key={row.id}>
                        <td className="cc-mono fw-semibold">{row.sweeperId}</td>
                        <td className="fw-medium">{row.sweeperName}</td>
                        <td>
                          <div className="cc-mono">{row.taskId || '--'}</div>
                          {row.cleaningArea && (
                            <div
                              className="text-secondary"
                              style={{ fontSize: '0.72rem' }}
                            >
                              {row.cleaningArea}
                              {row.priority ? ` · ${row.priority}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="cc-mono">{row.date}</td>
                        <td>
                          <span
                            className={
                              row.status === 'Present'
                                ? 'text-primary fw-medium'
                                : row.status === 'Absent'
                                  ? 'text-danger fw-medium'
                                  : 'text-secondary'
                            }
                          >
                            {row.status}
                          </span>
                        </td>
                        <td className="cc-mono">
                          <div>{row.checkIn || '--'}</div>
                          {(row.inApprovalStatus === 'Approved' || row.checkIn) && (
                            <span className="badge text-bg-success mt-1">
                              IN Approved
                            </span>
                          )}
                        </td>
                        <td className="cc-mono">{row.checkOut || '--'}</td>
                        <td>
                          <span
                            className={
                              row.outApprovalStatus === 'Approved'
                                ? 'text-primary fw-semibold'
                                : row.outApprovalStatus === 'Rejected'
                                  ? 'text-danger fw-semibold'
                                  : 'text-secondary'
                            }
                          >
                            {row.outApprovalStatus}
                          </span>
                          {row.approvedBy && (
                            <div className="text-secondary" style={{ fontSize: '0.72rem' }}>
                              by {row.approvedBy}
                            </div>
                          )}
                        </td>
                        <td className="text-end">
                          {isPendingApproval ? (
                            <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                              <button
                                type="button"
                                className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
                                disabled={busyId === row.id}
                                onClick={() =>
                                  handleOutApproval(row.id, 'Approved')
                                }
                              >
                                <Check size={14} />
                                <span>Approve Out</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                                disabled={busyId === row.id}
                                onClick={() =>
                                  handleOutApproval(row.id, 'Rejected')
                                }
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-secondary small">--</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={CalendarCheck}
              title="No attendance records available"
              description="Attendance records are marked automatically when sweepers take and complete assigned tasks."
            />
          )}
        </div>
      </div>
    </div>
  );
}
