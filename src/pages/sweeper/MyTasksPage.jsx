import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardList, Play } from 'lucide-react';
import EmptyState from '../../components/EmptyState.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import { taskService } from '../../services/municipalServices.js';
import { TASK_STATUSES } from '../TaskManagementPage.jsx';

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function MyTasksPage() {
  const [tasks, setTasks] = useState([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyTaskId, setBusyTaskId] = useState('');

  const loadMyTasks = useCallback(async () => {
    setActionError('');
    try {
      const result = await taskService.listTasks();
      setTasks(result.data || []);
    } catch (error) {
      setActionError(error?.message || 'Unable to load assigned tasks.');
    }
  }, []);

  useEffect(() => {
    loadMyTasks();
  }, [loadMyTasks]);

  async function handleTakeTask(taskId) {
    setBusyTaskId(taskId);
    setActionError('');
    setActionMessage('');
    const result = await taskService.takeTask(taskId);
    setBusyTaskId('');

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    setActionMessage(
      `Task ${taskId} started for today. Your IN attendance is approved and Live GPS tracking is now ON.`
    );
    await loadMyTasks();
    window.dispatchEvent(
      new CustomEvent('cc:task-taken', { detail: { taskId } })
    );
    window.dispatchEvent(new Event('cc:refresh-notifications'));
  }

  async function handleCompleteTask(taskId) {
    setBusyTaskId(taskId);
    setActionError('');
    setActionMessage('');
    const result = await taskService.completeTask(taskId);
    setBusyTaskId('');

    if (!result.ok) {
      setActionError(result.error);
      return;
    }

    setActionMessage(
      result.gpsAutoStop === false
        ? `Task ${taskId} completed for today. Your OUT attendance is marked (awaiting Supervisor/Admin approval). Live GPS stays active for your remaining in-progress task.`
        : `Task ${taskId} completed for today. Your OUT attendance is marked (awaiting Supervisor/Admin approval) and Live GPS tracking is now closed.`
    );
    await loadMyTasks();
    window.dispatchEvent(
      new CustomEvent('cc:task-completed', { detail: { taskId } })
    );
    window.dispatchEvent(new Event('cc:refresh-notifications'));
  }

  function resolveDailyState(task) {
    const today = task.todayDate || getTodayIso();
    const startDate = task.fromDate || task.taskDate;
    const endDate = task.toDate || task.taskDate;
    const isRange = task.priority === 'Normal' && endDate > startDate;
    const targetDate = dateFilter || today;

    const dayAttendance =
      Array.isArray(task.dailyAttendance)
        ? task.dailyAttendance.find((d) => d.date === targetDate)
        : targetDate === today
          ? task.todayAttendance
          : null;

    if (task.priority !== 'Normal') {
      return {
        startDate,
        endDate,
        isRange: false,
        today,
        effectiveStatus: task.status,
        canTake: task.status === 'Assigned' || task.status === 'Pending',
        canComplete: task.status === 'In Progress',
        scheduleLabel: null,
        dayAttendance,
      };
    }

    if (today < startDate) {
      return {
        startDate,
        endDate,
        isRange,
        today,
        effectiveStatus: 'Pending',
        canTake: false,
        canComplete: false,
        scheduleLabel: `Starts ${startDate}`,
        dayAttendance,
      };
    }

    if (today > endDate) {
      return {
        startDate,
        endDate,
        isRange,
        today,
        effectiveStatus: task.status,
        canTake: false,
        canComplete: false,
        scheduleLabel: `Ended ${endDate}`,
        dayAttendance,
      };
    }

    const todayRec = task.todayAttendance;
    if (todayRec?.checkOut) {
      return {
        startDate,
        endDate,
        isRange,
        today,
        effectiveStatus:
          task.status === 'Verified' ? 'Verified' : 'Completed',
        canTake: false,
        canComplete: false,
        scheduleLabel: `Today (${today}) Out: ${todayRec.outApprovalStatus}`,
        dayAttendance,
      };
    }

    if (todayRec?.checkIn) {
      return {
        startDate,
        endDate,
        isRange,
        today,
        effectiveStatus: 'In Progress',
        canTake: false,
        canComplete: true,
        scheduleLabel: `Today (${today}) In: ${todayRec.checkIn}`,
        dayAttendance,
      };
    }

    return {
      startDate,
      endDate,
      isRange,
      today,
      effectiveStatus: 'Assigned',
      canTake: true,
      canComplete: false,
      scheduleLabel: isRange ? `Daily duty (${today})` : null,
      dayAttendance,
    };
  }

  const filteredTasks = tasks.filter((task) => {
    const startDate = task.fromDate || task.taskDate;
    const endDate = task.toDate || task.taskDate;
    const state = resolveDailyState(task);
    const matchesStatus =
      statusFilter === 'All' || state.effectiveStatus === statusFilter;
    const matchesDate =
      !dateFilter || (dateFilter >= startDate && dateFilter <= endDate);
    return matchesStatus && matchesDate;
  });

  return (
    <div>
      <PageHeader
        title="My Assigned Tasks"
        subtitle="Take assigned tasks daily to mark IN attendance, and complete them to mark OUT attendance"
      />

      {actionError && (
        <div className="alert alert-danger small py-2 mb-3" role="alert">
          {actionError}
        </div>
      )}

      {actionMessage && (
        <div className="alert alert-success small py-2 mb-3" role="status">
          {actionMessage}
        </div>
      )}

      <div className="cc-card mb-4">
        <div className="cc-card-body">
          <div className="mb-3">
            <div className="cc-filter-tabs" role="tablist">
              {['All', ...TASK_STATUSES].map((status) => (
                <button
                  key={status}
                  type="button"
                  className={`cc-filter-tab${statusFilter === status ? ' active' : ''}`}
                  onClick={() => setStatusFilter(status)}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="row g-3 align-items-end">
            <div className="col-12 col-sm-6 col-md-4">
              <label htmlFor="my-task-date" className="form-label small fw-medium">
                Filter by Task Date
              </label>
              <input
                id="my-task-date"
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
                  setDateFilter('');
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
          <h2 className="h6 fw-semibold mb-0">Assigned Cleaning Tasks</h2>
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
                    <th>Cleaning Area</th>
                    <th>Schedule Date</th>
                    <th>Priority</th>
                    <th>Description</th>
                    <th>Today&apos;s Status</th>
                    <th className="text-end">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTasks.map((task) => {
                    const isBusy = busyTaskId === task.taskId;
                    const state = resolveDailyState(task);
                    return (
                      <tr key={task.taskId}>
                        <td className="cc-mono fw-semibold">{task.taskId}</td>
                        <td>{task.cleaningArea}</td>
                        <td className="cc-mono">
                          {state.isRange ? (
                            <div>
                              <div>
                                {state.startDate} → {state.endDate}
                              </div>
                              <div
                                className="text-secondary"
                                style={{ fontSize: '0.72rem' }}
                              >
                                Daily recurring
                              </div>
                            </div>
                          ) : (
                            state.startDate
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
                          <div className="fw-medium">{state.effectiveStatus}</div>
                          {state.scheduleLabel && (
                            <div
                              className="text-secondary"
                              style={{ fontSize: '0.72rem' }}
                            >
                              {state.scheduleLabel}
                            </div>
                          )}
                          {dateFilter && state.dayAttendance && (
                            <div
                              className="text-secondary"
                              style={{ fontSize: '0.72rem' }}
                            >
                              {dateFilter}: {state.dayAttendance.status}
                            </div>
                          )}
                        </td>
                        <td className="text-end">
                          {state.canTake && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary cc-touch-btn text-nowrap d-inline-flex align-items-center gap-1"
                              disabled={isBusy}
                              onClick={() => handleTakeTask(task.taskId)}
                            >
                              <Play size={14} />
                              <span>{isBusy ? 'Starting...' : 'Take Task'}</span>
                            </button>
                          )}
                          {state.canComplete && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary cc-touch-btn text-nowrap d-inline-flex align-items-center gap-1"
                              disabled={isBusy}
                              onClick={() => handleCompleteTask(task.taskId)}
                            >
                              <CheckCircle2 size={14} />
                              <span>
                                {isBusy ? 'Completing...' : 'Complete Task'}
                              </span>
                            </button>
                          )}
                          {!state.canTake && !state.canComplete && (
                            <span className="text-secondary small">
                              {state.today < state.startDate
                                ? `Starts ${state.startDate}`
                                : '--'}
                            </span>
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
              title="No assigned tasks available"
              description="Tasks assigned to you by your Supervisor or Admin will appear here."
            />
          )}
        </div>
      </div>
    </div>
  );
}
