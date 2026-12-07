import { apiRequest } from './apiClient.js';

export const NOTIFICATION_TYPES = {
  TASK_ASSIGNMENT: 'task_assignment',
  URGENT_CLEANING: 'urgent_cleaning',
  VERIFICATION_UPDATE: 'verification_update',
};

function wrapMutation(promise) {
  return promise.catch((error) => ({
    ok: false,
    error: error?.message || 'Operation failed.',
  }));
}

export const managementService = {
  async listManagements(query = '') {
    const params = query.trim()
      ? `?q=${encodeURIComponent(query.trim())}`
      : '';
    return apiRequest(`/managements${params}`);
  },

  async getMyManagement() {
    return apiRequest('/managements/mine');
  },

  async saveManagement(payload) {
    return wrapMutation(
      apiRequest('/managements', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  },

  async enterManagement(managementId) {
    return wrapMutation(
      apiRequest(`/managements/${encodeURIComponent(managementId)}/enter`, {
        method: 'POST',
      })
    );
  },

  async listConnectedSweepers() {
    return apiRequest('/managements/connected-sweepers');
  },

  async listConnectedSupervisors() {
    return apiRequest('/managements/connected-supervisors');
  },

  async exportBackup() {
    return wrapMutation(apiRequest('/managements/backup'));
  },

  async restoreBackup(backup) {
    return wrapMutation(
      apiRequest('/managements/restore', {
        method: 'POST',
        body: JSON.stringify({ backup }),
      })
    );
  },
};

export const dashboardService = {
  async getOverview() {
    return apiRequest('/dashboard/overview');
  },
};

export const sweeperService = {
  async listSweepers() {
    return apiRequest('/sweepers');
  },

  async createSweeper(payload) {
    return wrapMutation(
      apiRequest('/sweepers', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  },

  async updateSweeper(sweeperId, payload) {
    return wrapMutation(
      apiRequest(`/sweepers/${encodeURIComponent(sweeperId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
    );
  },

  async deleteSweeper(sweeperId) {
    return wrapMutation(
      apiRequest(`/sweepers/${encodeURIComponent(sweeperId)}`, {
        method: 'DELETE',
      })
    );
  },
};

export const supervisorService = {
  async listSupervisors() {
    return apiRequest('/supervisors');
  },

  async createSupervisor(payload) {
    return wrapMutation(
      apiRequest('/supervisors', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  },

  async updateSupervisor(supervisorId, payload) {
    return wrapMutation(
      apiRequest(`/supervisors/${encodeURIComponent(supervisorId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
    );
  },

  async deleteSupervisor(supervisorId) {
    return wrapMutation(
      apiRequest(`/supervisors/${encodeURIComponent(supervisorId)}`, {
        method: 'DELETE',
      })
    );
  },
};

export const areaService = {
  async listAreas() {
    return apiRequest('/areas');
  },

  async createArea(payload) {
    return wrapMutation(
      apiRequest('/areas', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  },

  async updateArea(areaId, payload) {
    return wrapMutation(
      apiRequest(`/areas/${encodeURIComponent(areaId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
    );
  },
};

export const attendanceService = {
  async listAttendance() {
    return apiRequest('/attendance');
  },

  async approveOutAttendance(attendanceId, decision = 'Approved') {
    return wrapMutation(
      apiRequest(`/attendance/${encodeURIComponent(attendanceId)}/approve-out`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      })
    );
  },
};

export const taskService = {
  async listTasks() {
    return apiRequest('/tasks');
  },

  async createTask(payload) {
    return wrapMutation(
      apiRequest('/tasks', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  },

  async takeTask(taskId) {
    return wrapMutation(
      apiRequest(`/tasks/${encodeURIComponent(taskId)}/take`, {
        method: 'POST',
      })
    );
  },

  async completeTask(taskId) {
    return wrapMutation(
      apiRequest(`/tasks/${encodeURIComponent(taskId)}/complete`, {
        method: 'POST',
      })
    );
  },

  async verifyTask(taskId) {
    return wrapMutation(
      apiRequest(`/tasks/${encodeURIComponent(taskId)}/verify`, {
        method: 'PATCH',
      })
    );
  },
};

export const gpsService = {
  async getTrackedSweepers() {
    return apiRequest('/gps/sweepers');
  },

  async getMyStatus() {
    return apiRequest('/gps/my-status');
  },

  async pingLocation(payload) {
    return wrapMutation(
      apiRequest('/gps/ping', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  },
};

export const evidenceService = {
  async listEvidence() {
    return apiRequest('/evidence');
  },

  async submitEvidence(formData) {
    return wrapMutation(
      apiRequest('/evidence', {
        method: 'POST',
        body: formData,
      })
    );
  },

  async verifyEvidence(evidenceId, status) {
    return wrapMutation(
      apiRequest(`/evidence/${encodeURIComponent(evidenceId)}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
    );
  },
};

export const forecastService = {
  async getSevenDayForecast() {
    return apiRequest('/forecast');
  },
};

export const notificationService = {
  async listNotifications() {
    return apiRequest('/notifications');
  },

  async markAsRead(notificationId) {
    return wrapMutation(
      apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'PATCH',
      })
    );
  },

  async markAllAsRead() {
    return wrapMutation(
      apiRequest('/notifications/read-all', {
        method: 'PATCH',
      })
    );
  },
};

export const cctvService = {
  async getAutopilotStatus() {
    return apiRequest('/cctv/autopilot');
  },

  async setAutopilot(enabled) {
    return wrapMutation(
      apiRequest('/cctv/autopilot', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: Boolean(enabled) }),
      })
    );
  },

  async listCameras() {
    return apiRequest('/cctv/cameras');
  },

  async createCamera(payload) {
    return wrapMutation(
      apiRequest('/cctv/cameras', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  },

  async deleteCamera(cameraId) {
    return wrapMutation(
      apiRequest(`/cctv/cameras/${encodeURIComponent(cameraId)}`, {
        method: 'DELETE',
      })
    );
  },

  async listDetections() {
    return apiRequest('/cctv/detections');
  },

  async scanCameraFrame(cameraId, formData) {
    return wrapMutation(
      apiRequest(`/cctv/cameras/${encodeURIComponent(cameraId)}/scan-frame`, {
        method: 'POST',
        body: formData,
      })
    );
  },
};

