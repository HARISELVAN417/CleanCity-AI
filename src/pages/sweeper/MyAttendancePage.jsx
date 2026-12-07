import { useEffect, useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import EmptyState from '../../components/EmptyState.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import { attendanceService } from '../../services/municipalServices.js';

export default function MyAttendancePage() {
  const [records, setRecords] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  useEffect(() => {
    let active = true;
    async function loadMyAttendance() {
      try {
        const result = await attendanceService.listAttendance();
        if (active) {
          setRecords(result.data || []);
        }
      } catch (error) {
        if (active) {
          setLoadError(error?.message || 'Unable to load attendance records.');
        }
      }
    }
    loadMyAttendance();
    return () => {
      active = false;
    };
  }, []);

  const filteredRecords = records.filter((item) => {
    const matchesDate = !selectedDate || item.date === selectedDate;
    const matchesStatus =
      statusFilter === 'All' || item.status === statusFilter;
    return matchesDate && matchesStatus;
  });

  return (
    <div>
      <PageHeader
        title="My Attendance"
        subtitle="IN attendance is approved automatically when you take today's task (with Live GPS ON); OUT attendance is finalized after Supervisor/Admin approval"
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="row g-3 align-items-end">
            <div className="col-12 col-sm-6 col-md-4">
              <label htmlFor="my-att-date" className="form-label small fw-medium">
                Filter by Date
              </label>
              <input
                id="my-att-date"
                type="date"
                className="form-control"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
              />
            </div>

            <div className="col-12 col-sm-6 col-md-4">
              <label htmlFor="my-att-status" className="form-label small fw-medium">
                Attendance Status
              </label>
              <select
                id="my-att-status"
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

            <div className="col-12 col-md-4">
              <button
                type="button"
                className="btn btn-outline-secondary w-100"
                onClick={() => {
                  setSelectedDate('');
                  setStatusFilter('All');
                }}
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Personal Attendance Log</h2>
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
                    <th>Task &amp; Area</th>
                    <th>Date</th>
                    <th>Status</th>
                    <th>In Time</th>
                    <th>Out Time</th>
                    <th>Out Approval Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="cc-mono">{item.taskId || '--'}</div>
                        {item.cleaningArea && (
                          <div
                            className="text-secondary"
                            style={{ fontSize: '0.72rem' }}
                          >
                            {item.cleaningArea}
                            {item.priority ? ` · ${item.priority}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="cc-mono">{item.date}</td>
                      <td>
                        <span
                          className={
                            item.status === 'Present'
                              ? 'text-primary fw-medium'
                              : item.status === 'Absent'
                                ? 'text-danger fw-medium'
                                : 'text-secondary'
                          }
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="cc-mono">
                        <div>{item.checkIn || '--'}</div>
                        {(item.inApprovalStatus === 'Approved' || item.checkIn) && (
                          <span className="badge text-bg-success mt-1">
                            IN Approved
                          </span>
                        )}
                      </td>
                      <td className="cc-mono">{item.checkOut || '--'}</td>
                      <td>
                        <span
                          className={
                            item.outApprovalStatus === 'Approved'
                              ? 'text-primary fw-semibold'
                              : item.outApprovalStatus === 'Rejected'
                                ? 'text-danger fw-semibold'
                                : 'text-secondary'
                          }
                        >
                          {item.outApprovalStatus}
                        </span>
                        {item.approvedBy && (
                          <span className="text-secondary small ms-1">
                            ({item.approvedBy})
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={CalendarCheck}
              title="No attendance records available"
              description="Take an assigned task on My Assigned Tasks to automatically mark IN attendance."
            />
          )}
        </div>
      </div>
    </div>
  );
}
