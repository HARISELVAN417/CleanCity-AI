import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'cleancity.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA wal_checkpoint(TRUNCATE);
  PRAGMA journal_mode = DELETE;
  PRAGMA synchronous = FULL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS counters (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );

  INSERT OR IGNORE INTO counters (key, value) VALUES ('next_sweeper_id', 2001);
  INSERT OR IGNORE INTO counters (key, value) VALUES ('next_supervisor_id', 3001);
  INSERT OR IGNORE INTO counters (key, value) VALUES ('next_task_seq', 1001);

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fullName TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    passwordHash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('Admin', 'Supervisor', 'Sweeper')),
    managementId TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS managements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL UNIQUE,
    managementName TEXT NOT NULL UNIQUE,
    adminUserId INTEGER NOT NULL,
    adminName TEXT NOT NULL,
    adminEmail TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    FOREIGN KEY (adminUserId) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sweeper_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sweeperUserId INTEGER NOT NULL,
    sweeperName TEXT NOT NULL,
    sweeperEmail TEXT NOT NULL,
    managementId TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Added')),
    createdAt TEXT NOT NULL,
    UNIQUE(sweeperUserId, managementId),
    FOREIGN KEY (sweeperUserId) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sweepers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sweeperId INTEGER NOT NULL UNIQUE,
    managementId TEXT NOT NULL,
    userId INTEGER,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    assignedArea TEXT NOT NULL,
    employmentStatus TEXT NOT NULL DEFAULT 'Active',
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS supervisor_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supervisorUserId INTEGER NOT NULL,
    supervisorName TEXT NOT NULL,
    supervisorEmail TEXT NOT NULL,
    managementId TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Added')),
    createdAt TEXT NOT NULL,
    UNIQUE(supervisorUserId, managementId),
    FOREIGN KEY (supervisorUserId) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS supervisors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supervisorId INTEGER NOT NULL UNIQUE,
    managementId TEXT NOT NULL,
    userId INTEGER,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    supervisorRole TEXT NOT NULL DEFAULT 'Supervisor',
    allowedPagesJson TEXT NOT NULL DEFAULT '[]',
    assignedSweeperIdsJson TEXT NOT NULL DEFAULT '[]',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    UNIQUE(managementId, email)
  );

  CREATE TABLE IF NOT EXISTS areas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL,
    areaId TEXT NOT NULL,
    areaName TEXT NOT NULL,
    description TEXT NOT NULL,
    assignedSupervisor TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    UNIQUE(managementId, areaId)
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    taskId TEXT NOT NULL UNIQUE,
    managementId TEXT NOT NULL,
    sweeperId INTEGER NOT NULL,
    sweeperEmail TEXT NOT NULL,
    assignedSweeper TEXT NOT NULL,
    cleaningArea TEXT NOT NULL,
    taskDate TEXT NOT NULL,
    fromDate TEXT,
    toDate TEXT,
    description TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Normal', 'Urgent')),
    status TEXT NOT NULL DEFAULT 'Assigned' CHECK(status IN ('Pending', 'Assigned', 'In Progress', 'Completed', 'Verified')),
    takenAt TEXT,
    completedAt TEXT,
    verifiedAt TEXT,
    verifiedBy TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL,
    sweeperId INTEGER NOT NULL,
    sweeperName TEXT NOT NULL,
    sweeperEmail TEXT NOT NULL,
    taskId TEXT,
    date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Present' CHECK(status IN ('Scheduled', 'Present', 'Absent')),
    checkIn TEXT,
    checkOut TEXT,
    inApprovalStatus TEXT NOT NULL DEFAULT 'Not Marked' CHECK(inApprovalStatus IN ('Not Marked', 'Approved')),
    outApprovalStatus TEXT NOT NULL DEFAULT 'Not Marked' CHECK(outApprovalStatus IN ('Not Marked', 'Pending Approval', 'Approved', 'Rejected')),
    approvedBy TEXT,
    approvedAt TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS evidence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL,
    taskReference TEXT NOT NULL,
    sweeperId INTEGER,
    associatedSweeper TEXT NOT NULL,
    sweeperEmail TEXT NOT NULL,
    assignedArea TEXT NOT NULL,
    submissionDateTime TEXT NOT NULL,
    beforePhotoPath TEXT NOT NULL,
    duringPhotoPath TEXT NOT NULL,
    afterPhotoPath TEXT NOT NULL,
    verificationStatus TEXT NOT NULL DEFAULT 'Pending' CHECK(verificationStatus IN ('Pending', 'Verified', 'Rejected')),
    verifiedBy TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gps_locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL,
    sweeperId INTEGER NOT NULL UNIQUE,
    sweeperName TEXT NOT NULL,
    assignedArea TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    accuracy REAL,
    speed REAL,
    trailJson TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'Active',
    lastUpdated TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT,
    recipientUserId INTEGER,
    recipientRole TEXT,
    type TEXT NOT NULL CHECK(type IN ('task_assignment', 'urgent_cleaning', 'verification_update')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    timestamp TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL,
    description TEXT NOT NULL,
    area TEXT NOT NULL,
    timestamp TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS autopilot_settings (
    managementId TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    updatedAt TEXT NOT NULL,
    updatedBy TEXT
  );

  CREATE TABLE IF NOT EXISTS cctv_cameras (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL,
    cameraId TEXT NOT NULL,
    name TEXT NOT NULL,
    location TEXT NOT NULL,
    cameraType TEXT NOT NULL DEFAULT 'External Mobile',
    streamUrl TEXT,
    cameraToken TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Standby',
    lastScanAt TEXT,
    lastDetectionAt TEXT,
    lastDetectionSummary TEXT,
    lastFramePath TEXT,
    createdAt TEXT NOT NULL,
    UNIQUE(managementId, cameraId)
  );

  CREATE TABLE IF NOT EXISTS cctv_detections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    managementId TEXT NOT NULL,
    cameraId TEXT NOT NULL,
    cameraName TEXT NOT NULL,
    location TEXT NOT NULL,
    garbageDetected INTEGER NOT NULL DEFAULT 0,
    confidence TEXT,
    summary TEXT NOT NULL,
    snapshotPath TEXT,
    assignedTaskId TEXT,
    assignedSweeperId INTEGER,
    assignedSweeperName TEXT,
    detectedAt TEXT NOT NULL
  );
`);

// Safe non-destructive migrations for existing SQLite databases
const taskColumns = db
  .prepare('PRAGMA table_info(tasks)')
  .all() as Array<{ name: string }>;
if (!taskColumns.some((col) => col.name === 'fromDate')) {
  db.exec('ALTER TABLE tasks ADD COLUMN fromDate TEXT');
  db.exec('UPDATE tasks SET fromDate = taskDate WHERE fromDate IS NULL');
}
if (!taskColumns.some((col) => col.name === 'toDate')) {
  db.exec('ALTER TABLE tasks ADD COLUMN toDate TEXT');
  db.exec('UPDATE tasks SET toDate = taskDate WHERE toDate IS NULL');
}

const gpsColumns = db
  .prepare('PRAGMA table_info(gps_locations)')
  .all() as Array<{ name: string }>;
if (!gpsColumns.some((col) => col.name === 'accuracy')) {
  db.exec('ALTER TABLE gps_locations ADD COLUMN accuracy REAL');
}
if (!gpsColumns.some((col) => col.name === 'speed')) {
  db.exec('ALTER TABLE gps_locations ADD COLUMN speed REAL');
}
if (!gpsColumns.some((col) => col.name === 'trailJson')) {
  db.exec("ALTER TABLE gps_locations ADD COLUMN trailJson TEXT NOT NULL DEFAULT '[]'");
}

const attendanceSchemaRow = db
  .prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'attendance'"
  )
  .get() as { sql?: string } | undefined;
if (attendanceSchemaRow?.sql && !attendanceSchemaRow.sql.includes("'Scheduled'")) {
  db.exec(`
    BEGIN TRANSACTION;
    CREATE TABLE attendance_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      managementId TEXT NOT NULL,
      sweeperId INTEGER NOT NULL,
      sweeperName TEXT NOT NULL,
      sweeperEmail TEXT NOT NULL,
      taskId TEXT,
      date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Present' CHECK(status IN ('Scheduled', 'Present', 'Absent')),
      checkIn TEXT,
      checkOut TEXT,
      outApprovalStatus TEXT NOT NULL DEFAULT 'Not Marked' CHECK(outApprovalStatus IN ('Not Marked', 'Pending Approval', 'Approved', 'Rejected')),
      approvedBy TEXT,
      approvedAt TEXT,
      createdAt TEXT NOT NULL
    );
    INSERT INTO attendance_new (id, managementId, sweeperId, sweeperName, sweeperEmail, taskId, date, status, checkIn, checkOut, outApprovalStatus, approvedBy, approvedAt, createdAt)
    SELECT id, managementId, sweeperId, sweeperName, sweeperEmail, taskId, date, status, checkIn, checkOut, outApprovalStatus, approvedBy, approvedAt, createdAt FROM attendance;
    DROP TABLE attendance;
    ALTER TABLE attendance_new RENAME TO attendance;
    COMMIT;
  `);
}

const attendanceColumns = db
  .prepare('PRAGMA table_info(attendance)')
  .all() as Array<{ name: string }>;
if (!attendanceColumns.some((col) => col.name === 'inApprovalStatus')) {
  db.exec(
    "ALTER TABLE attendance ADD COLUMN inApprovalStatus TEXT NOT NULL DEFAULT 'Not Marked'"
  );
  db.exec(
    "UPDATE attendance SET inApprovalStatus = 'Approved' WHERE checkIn IS NOT NULL AND checkIn != ''"
  );
}

export function getNextCounter(key: string): number {
  const row = db.prepare('SELECT value FROM counters WHERE key = ?').get(key) as
    | { value: number }
    | undefined;
  const current = row ? Number(row.value) : 1;
  db.prepare('UPDATE counters SET value = ? WHERE key = ?').run(current + 1, key);
  return current;
}

export function logActivity(managementId: string, description: string, area = '-') {
  db.prepare(
    'INSERT INTO activity_logs (managementId, description, area, timestamp) VALUES (?, ?, ?, ?)'
  ).run(managementId, description, area, new Date().toISOString());
}

export function createNotification(params: {
  managementId?: string | null;
  recipientUserId?: number | null;
  recipientRole?: string | null;
  type: 'task_assignment' | 'urgent_cleaning' | 'verification_update';
  title: string;
  message: string;
}) {
  db.prepare(
    `INSERT INTO notifications (managementId, recipientUserId, recipientRole, type, title, message, read, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    params.managementId || null,
    params.recipientUserId || null,
    params.recipientRole || null,
    params.type,
    params.title,
    params.message,
    new Date().toISOString()
  );
}
