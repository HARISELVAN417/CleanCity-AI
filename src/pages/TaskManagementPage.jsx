import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardList, Plus, Search } from 'lucide-react';
import AppModal from '../components/AppModal.jsx';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import {
  areaService,
  sweeperService,
  taskService,
} from '../services/municipalServices.js';

export const TASK_STATUSES = [
  'Pending',
  'Assigned',
  'In Progress',
  'Completed',
  'Verified',
];

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

function countInclusiveDays(fromDate, toDate) {
  if (!fromDate || !toDate || toDate < fromDate) return 0;
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const diffMs = Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd);
  return Math.floor(diffMs / 86_400_000) + 1;
}

const INITIAL_TASK_FORM = {
  sweeperId: '',
  assignedSweeper: '',
  cleaningArea: '',
  taskDate: '',
  fromDate: '',
  toDate: '',
  priority: 'Normal',
  description: '',
};

export default function TaskManagementPage() {
  const [tasks, setTasks] = useState([]);
  const [sweepers, setSweepers] = useState([]);
  const [areas, setAreas] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formValues, setFormValues] = useState(INITIAL_TASK_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoadError('');
    try {
      const [tasksRes, sweepersRes, areasRes] = await Promise.all([
        taskService.listTasks(),
        sweeperService.listSweepers(),
        areaService.listAreas(),
      ]);
      setTasks(tasksRes.data || []);
      setSweepers(sweepersRes.data || []);
      setAreas(areasRes.data || []);
    } catch (error) {
      setLoadError(error?.message || 'Unable to load tasks.');
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openCreateModal() {
    const today = getTodayIso();
    setFormValues({
      ...INITIAL_TASK_FORM,
      taskDate: today,
      fromDate: today,
      toDate: today,
    });
    setFormErrors({});
    setSubmitError('');
    setShowCreateModal(true);
  }

  function validateForm() {
    const errors = {};
    if (!formValues.sweeperId && !formValues.assignedSweeper.trim()) {
      errors.sweeperId = 'Please select a sweeper.';
    }
    if (!formValues.cleaningArea.trim()) {
      errors.cleaningArea = 'Please select or enter a cleaning area.';
    }

    if (formValues.priority === 'Normal') {
      if (!formValues.fromDate) {
        errors.fromDate = 'From date is required.';
      }
      if (!formValues.toDate) {
        errors.toDate = 'To date is required.';
      } else if (formValues.fromDate && formValues.toDate < formValues.fromDate) {
        errors.toDate = 'To date must be on or after From date.';
      } else if (
        formValues.fromDate &&
        countInclusiveDays(formValues.fromDate, formValues.toDate) > 366
      ) {
        errors.toDate = 'Date range cannot exceed 366 days.';
      }
    } else if (!formValues.taskDate) {
      errors.taskDate = 'Task date is required.';
    }

    if (!formValues.description.trim()) {
      errors.description = 'Task description is required.';
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleCreateTask(event) {
    event.preventDefault();
    setSubmitError('');
    if (!validateForm()) return;

    setSubmitting(true);
    const payload =
      formValues.priority === 'Normal'
        ? {
            sweeperId: formValues.sweeperId ? Number(formValues.sweeperId) : undefined,
            assignedSweeper: formValues.assignedSweeper,
            cleaningArea: formValues.cleaningArea,
            taskDate: formValues.fromDate,
            fromDate: formValues.fromDate,
            toDate: formValues.toDate,
            priority: 'Normal',
            description: formValues.description,
          }
        : {
            sweeperId: formValues.sweeperId ? Number(formValues.sweeperId) : undefined,
            assignedSweeper: formValues.assignedSweeper,
            cleaningArea: formValues.cleaningArea,
            taskDate: formValues.taskDate,
            priority: 'Urgent',
            description: formValues.description,
          };

    const result = await taskService.createTask(payload);
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    setShowCreateModal(false);
    await loadData();
    window.dispatchEvent(new Event('cc:refresh-notifications'));
  }

  async function handleVerifyTask(taskId) {
    const result = await taskService.verifyTask(taskId);
    if (!result.ok) {
      setLoadError(result.error);
      return;
    }
    await loadData();
    window.dispatchEvent(new Event('cc:refresh-notifications'));
  }

  function getDateStatusLabel(task) {
    if (!dateFilter || !Array.isArray(task.dailyAttendance)) {
      return null;
    }
    const dayEntry = task.dailyAttendance.find((d) => d.date === dateFilter);
    if (!dayEntry) return null;
    if (dayEntry.checkOut) {
      return `Done (${dayEntry.outApprovalStatus})`;
    }
    if (dayEntry.checkIn) {
      return `In Progress (${dayEntry.checkIn})`;
    }
    return dayEntry.status;
  }

  const filteredTasks = tasks.filter((task) => {
    const startDate = task.fromDate || task.taskDate;
    const endDate = task.toDate || task.taskDate;
    const matchesStatus =
      statusFilter === 'All' || task.status === statusFilter;
    const matchesDate =
      !dateFilter || (dateFilter >= startDate && dateFilter <= endDate);
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      task.taskId?.toLowerCase().includes(query) ||
      task.assignedSweeper?.toLowerCase().includes(query) ||
      String(task.sweeperId || '').includes(query) ||
      task.cleaningArea?.toLowerCase().includes(query) ||
      task.description?.toLowerCase().includes(query);

    return matchesStatus && matchesDate && matchesSearch;
  });

  const normalDayCount =
    formValues.priority === 'Normal'
      ? countInclusiveDays(formValues.fromDate, formValues.toDate)
      : 0;

  return (
    <div>
      <PageHeader
        title="Task Management"
        subtitle="Assign daily date-range tasks or urgent cleaning requests, and verify completion"
        action={
          <button
            type="button"
            className="btn btn-primary d-inline-flex align-items-center gap-2"
            onClick={openCreateModal}
          >
            <Plus size={16} />
            <span>Create Task</span>
          </button>
        }
      />

      {loadError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {loadError}
        </div>
      )}

      {/* Filters */}
      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="mb-3">
            <div className="cc-filter-tabs" role="tablist" aria-label="Task status filter">
              {['All', ...TASK_STATUSES].map((status) => (
                <button
                  key={status}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === status}
                  className={`cc-filter-tab${statusFilter === status ? ' active' : ''}`}
                  onClick={() => setStatusFilter(status)}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="row g-3 align-items-end">
            <div className="col-12 col-md-6">
              <label htmlFor="task-search" className="form-label small fw-medium">
                Search Tasks
              </label>
              <div className="input-group">
                <span className="input-group-text">
                  <Search size={15} className="text-secondary" />
                </span>
                <input
                  id="task-search"
                  type="text"
                  className="form-control"
                  placeholder="Search by task ID, sweeper, area, or description..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <label htmlFor="task-date-filter" className="form-label small fw-medium">
                Filter by Date
              </label>
              <input
                id="task-date-filter"
                type="date"
                className="form-control"
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
              />
            </div>

            <div className="col-12 col-sm-6 col-md-3">
              <button
                type="button"
                className="btn btn-outline-secondary w-100"
                onClick={() => {
                  setStatusFilter('All');
                  setSearchQuery('');
                  setDateFilter('');
                }}
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Tasks Table */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Cleaning Tasks</h2>
          <span className="text-secondary small cc-tabular">
            {filteredTasks.length} tasks
          </span>
        </div>
        <div className="cc-card-body p-0">
          {filteredTasks.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Task ID</th>
                    <th>Assigned Sweeper</th>
                    <th>Cleaning Area</th>
                    <th>Schedule Date</th>
                    <th>Priority</th>
                    <th>Description</th>
                    <th>Status</th>
                    <th className="text-end">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTasks.map((task) => {
                    const startDate = task.fromDate || task.taskDate;
                    const endDate = task.toDate || task.taskDate;
                    const isRange =
                      task.priority === 'Normal' && endDate > startDate;
                    const totalDays = isRange
                      ? countInclusiveDays(startDate, endDate)
                      : 1;
                    const dateStatus = getDateStatusLabel(task);

                    return (
                      <tr key={task.taskId}>
                        <td className="cc-mono fw-semibold">{task.taskId}</td>
                        <td>
                          {task.assignedSweeper}{' '}
                          <span className="text-secondary cc-mono small">
                            ({task.sweeperId})
                          </span>
                        </td>
                        <td>{task.cleaningArea}</td>
                        <td className="cc-mono">
                          {isRange ? (
                            <div>
                              <div>
                                {startDate} → {endDate}
                              </div>
                              <div
                                className="text-secondary"
                                style={{ fontSize: '0.72rem' }}
                              >
                                Daily ({totalDays} days)
                              </div>
                            </div>
                          ) : (
                            startDate
                          )}
                        </td>
                        <td>
                          <span
                            className={
                              task.priority === 'Urgent'
                                ? 'text-danger fw-semibold'
                                : 'text-secondary'
                            }
                          >
                            {task.priority || 'Normal'}
                          </span>
                        </td>
                        <td>{task.description}</td>
                        <td>
                          <div className="fw-medium">{task.status}</div>
                          {dateStatus && (
                            <div
                              className="text-secondary"
                              style={{ fontSize: '0.72rem' }}
                            >
                              {dateFilter}: {dateStatus}
                            </div>
                          )}
                        </td>
                        <td className="text-end">
                          {task.status === 'Completed' ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1"
                              onClick={() => handleVerifyTask(task.taskId)}
                            >
                              <CheckCircle2 size={14} />
                              <span>Verify</span>
                            </button>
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
              icon={ClipboardList}
              title="No cleaning tasks available"
              description="Create a cleaning task and assign it to a sweeper in your management."
              action={
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm"
                  onClick={openCreateModal}
                >
                  Open Create Task Form
                </button>
              }
            />
          )}
        </div>
      </div>

      {/* Create Task Modal */}
      <AppModal
        show={showCreateModal}
        title="Create Cleaning Task"
        onClose={() => setShowCreateModal(false)}
      >
        {submitError && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            {submitError}
          </div>
        )}
        <form onSubmit={handleCreateTask} noValidate>
          <div className="mb-3">
            <label htmlFor="task-sweeper" className="form-label small fw-medium">
              Assign to Sweeper
            </label>
            {sweepers.length > 0 ? (
              <select
                id="task-sweeper"
                className={`form-select ${formErrors.sweeperId ? 'is-invalid' : ''}`}
                value={formValues.sweeperId}
                onChange={(event) => {
                  const chosen = sweepers.find(
                    (s) => String(s.sweeperId) === event.target.value
                  );
                  setFormValues({
                    ...formValues,
                    sweeperId: event.target.value,
                    assignedSweeper: chosen ? chosen.name : '',
                    cleaningArea:
                      formValues.cleaningArea || chosen?.assignedArea || '',
                  });
                }}
              >
                <option value="">Select a sweeper...</option>
                {sweepers.map((s) => (
                  <option key={s.sweeperId} value={s.sweeperId}>
                    {s.name} — ID {s.sweeperId} ({s.assignedArea})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="task-sweeper"
                type="text"
                className={`form-control ${formErrors.sweeperId ? 'is-invalid' : ''}`}
                placeholder="No sweepers added yet — add sweepers first"
                value={formValues.assignedSweeper}
                onChange={(event) =>
                  setFormValues({
                    ...formValues,
                    assignedSweeper: event.target.value,
                  })
                }
              />
            )}
            {formErrors.sweeperId && (
              <div className="invalid-feedback">{formErrors.sweeperId}</div>
            )}
          </div>

          <div className="mb-3">
            <label htmlFor="task-area" className="form-label small fw-medium">
              Select Cleaning Area
            </label>
            {areas.length > 0 ? (
              <select
                id="task-area"
                className={`form-select ${formErrors.cleaningArea ? 'is-invalid' : ''}`}
                value={formValues.cleaningArea}
                onChange={(event) =>
                  setFormValues({
                    ...formValues,
                    cleaningArea: event.target.value,
                  })
                }
              >
                <option value="">Select cleaning area...</option>
                {areas.map((area) => (
                  <option key={area.areaId} value={area.areaName}>
                    {area.areaName} ({area.areaId})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="task-area"
                type="text"
                className={`form-control ${formErrors.cleaningArea ? 'is-invalid' : ''}`}
                placeholder="Enter cleaning area name or ID"
                value={formValues.cleaningArea}
                onChange={(event) =>
                  setFormValues({
                    ...formValues,
                    cleaningArea: event.target.value,
                  })
                }
              />
            )}
            {formErrors.cleaningArea && (
              <div className="invalid-feedback">{formErrors.cleaningArea}</div>
            )}
          </div>

          <div className="mb-3">
            <label
              htmlFor="task-priority"
              className="form-label small fw-medium"
            >
              Alert Priority
            </label>
            <select
              id="task-priority"
              className="form-select"
              value={formValues.priority}
              onChange={(event) => {
                const nextPriority = event.target.value;
                setFormValues((prev) => ({
                  ...prev,
                  priority: nextPriority,
                  fromDate: prev.fromDate || prev.taskDate || getTodayIso(),
                  toDate:
                    prev.toDate ||
                    prev.fromDate ||
                    prev.taskDate ||
                    getTodayIso(),
                  taskDate: prev.taskDate || prev.fromDate || getTodayIso(),
                }));
              }}
            >
              <option value="Normal">Normal Task Assignment (From – To Date)</option>
              <option value="Urgent">Urgent Cleaning Request (Single Date)</option>
            </select>
          </div>

          {formValues.priority === 'Normal' ? (
            <div className="mb-3">
              <div className="row g-3">
                <div className="col-12 col-sm-6">
                  <label
                    htmlFor="task-from-date"
                    className="form-label small fw-medium"
                  >
                    From Date
                  </label>
                  <input
                    id="task-from-date"
                    type="date"
                    className={`form-control ${formErrors.fromDate ? 'is-invalid' : ''}`}
                    value={formValues.fromDate}
                    onChange={(event) => {
                      const nextFrom = event.target.value;
                      setFormValues((prev) => ({
                        ...prev,
                        fromDate: nextFrom,
                        toDate:
                          !prev.toDate || prev.toDate < nextFrom
                            ? nextFrom
                            : prev.toDate,
                      }));
                    }}
                  />
                  {formErrors.fromDate && (
                    <div className="invalid-feedback">{formErrors.fromDate}</div>
                  )}
                </div>

                <div className="col-12 col-sm-6">
                  <label
                    htmlFor="task-to-date"
                    className="form-label small fw-medium"
                  >
                    To Date
                  </label>
                  <input
                    id="task-to-date"
                    type="date"
                    min={formValues.fromDate || undefined}
                    className={`form-control ${formErrors.toDate ? 'is-invalid' : ''}`}
                    value={formValues.toDate}
                    onChange={(event) =>
                      setFormValues({ ...formValues, toDate: event.target.value })
                    }
                  />
                  {formErrors.toDate && (
                    <div className="invalid-feedback">{formErrors.toDate}</div>
                  )}
                </div>
              </div>
              {normalDayCount > 0 && (
                <div className="form-text mt-2">
                  Daily schedule: <strong className="cc-tabular">{normalDayCount}</strong>{' '}
                  {normalDayCount === 1 ? 'day' : 'days'} ({formValues.fromDate} to{' '}
                  {formValues.toDate}). Displays daily in Assigned Tasks and Daily Attendance.
                </div>
              )}
            </div>
          ) : (
            <div className="mb-3">
              <label htmlFor="task-date" className="form-label small fw-medium">
                Task Date
              </label>
              <input
                id="task-date"
                type="date"
                className={`form-control ${formErrors.taskDate ? 'is-invalid' : ''}`}
                value={formValues.taskDate}
                onChange={(event) =>
                  setFormValues({ ...formValues, taskDate: event.target.value })
                }
              />
              {formErrors.taskDate && (
                <div className="invalid-feedback">{formErrors.taskDate}</div>
              )}
            </div>
          )}

          <div className="mb-3">
            <label htmlFor="task-desc" className="form-label small fw-medium">
              Task Description
            </label>
            <textarea
              id="task-desc"
              rows={3}
              className={`form-control ${formErrors.description ? 'is-invalid' : ''}`}
              placeholder="Describe the cleaning instructions and target streets"
              value={formValues.description}
              onChange={(event) =>
                setFormValues({ ...formValues, description: event.target.value })
              }
            />
            {formErrors.description && (
              <div className="invalid-feedback">{formErrors.description}</div>
            )}
          </div>

          <div className="d-flex justify-content-end gap-2 pt-2 border-top">
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => setShowCreateModal(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Creating...' : 'Create Task'}
            </button>
          </div>
        </form>
      </AppModal>
    </div>
  );
}
