import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  clearAuthCookie,
  hashPassword,
  requireAuth,
  requireRole,
  setAuthCookie,
  signAuthToken,
  verifyPassword,
  type AuthUser,
} from './src/server/auth.ts';
import {
  createNotification,
  db,
  getNextCounter,
  logActivity,
} from './src/server/db.ts';
import { firebaseConfig } from './src/firebase/firebaseConfig.js';
import {
  analyzeCctvFrameForGarbage,
  type GarbageDetectionResult,
} from './src/server/gemini.ts';

function resolveServerPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = Number(process.argv[portArgIndex + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (process.env.NODE_ENV === 'production') {
    return Number(process.env.PORT) || 3000;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (envPort > 0 && envPort !== nginxPort) {
    return envPort;
  }
  return Number(process.env.DEFAULT_APP_PORT) || 3000;
}

const PORT = resolveServerPort();
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_ROLES = ['Admin', 'Supervisor', 'Sweeper'] as const;
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = ALLOWED_MIME_EXT[file.mimetype] || '.jpg';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_EXT[file.mimetype]) {
      cb(new Error('Only JPEG, PNG, and WebP images are allowed.'));
      return;
    }
    cb(null, true);
  },
});

const liveFrameUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_EXT[file.mimetype]) {
      cb(new Error('Only JPEG, PNG, and WebP images are allowed.'));
      return;
    }
    cb(null, true);
  },
});

const SUPERVISOR_PAGE_PATHS = [
  '/dashboard',
  '/sweepers',
  '/areas',
  '/attendance',
  '/tasks',
  '/gps-tracking',
  '/cleaning-evidence',
  '/cleaning-forecast',
] as const;

const SUPERVISOR_ROLES = [
  'Supervisor',
  'Senior Supervisor',
  'Area Supervisor',
  'Ward Inspector',
  'Sanitation Officer',
] as const;

interface SupervisorScope {
  supervisorId: number;
  name: string;
  email: string;
  supervisorRole: string;
  allowedPages: string[];
  assignedSweeperIds: number[];
}

function parseStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((item) => String(item).trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function parseNumberArray(raw: unknown): number[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => Number(item))
      .filter((num) => Number.isFinite(num) && num > 0);
  } catch {
    return [];
  }
}

function getSupervisorScope(user: AuthUser): SupervisorScope | null {
  if (user.role !== 'Supervisor' || !user.managementId) return null;
  const row = db
    .prepare(
      `SELECT supervisorId, name, email, supervisorRole, allowedPagesJson, assignedSweeperIdsJson
       FROM supervisors
       WHERE managementId = ? AND (userId = ? OR LOWER(email) = LOWER(?))
       LIMIT 1`
    )
    .get(user.managementId, user.id, user.email) as
    | {
        supervisorId: number;
        name: string;
        email: string;
        supervisorRole: string;
        allowedPagesJson: string;
        assignedSweeperIdsJson: string;
      }
    | undefined;

  if (!row) return null;

  return {
    supervisorId: row.supervisorId,
    name: row.name,
    email: row.email,
    supervisorRole: row.supervisorRole,
    allowedPages: parseStringArray(row.allowedPagesJson),
    assignedSweeperIds: parseNumberArray(row.assignedSweeperIdsJson),
  };
}

function hasSupervisorPageAccess(
  scope: SupervisorScope | null,
  requiredPages: string[]
): boolean {
  if (!scope) return true;
  return requiredPages.some((page) => scope.allowedPages.includes(page));
}

function isSweeperInSupervisorScope(
  scope: SupervisorScope | null,
  sweeperId: number | null | undefined
): boolean {
  if (!scope) return true;
  if (!Number.isFinite(Number(sweeperId))) return false;
  return scope.assignedSweeperIds.includes(Number(sweeperId));
}

function syncPreAddedMembership(user: AuthUser): AuthUser {
  const nowIso = new Date().toISOString();

  if (user.role === 'Sweeper') {
    const preAdded = db
      .prepare(
        'SELECT id, managementId, userId FROM sweepers WHERE LOWER(email) = LOWER(?) ORDER BY id DESC LIMIT 1'
      )
      .get(user.email) as
      | { id: number; managementId: string; userId: number | null }
      | undefined;

    if (preAdded) {
      if (preAdded.userId !== user.id) {
        db.prepare('UPDATE sweepers SET userId = ? WHERE id = ?').run(
          user.id,
          preAdded.id
        );
      }

      if (!user.managementId) {
        db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
          preAdded.managementId,
          user.id
        );
        user.managementId = preAdded.managementId;
      }

      const targetMgtId = user.managementId || preAdded.managementId;
      const existingConn = db
        .prepare(
          'SELECT id, status FROM sweeper_connections WHERE sweeperUserId = ? AND managementId = ? LIMIT 1'
        )
        .get(user.id, targetMgtId) as
        | { id: number; status: string }
        | undefined;

      if (!existingConn) {
        db.prepare(
          `INSERT INTO sweeper_connections (sweeperUserId, sweeperName, sweeperEmail, managementId, status, createdAt)
           VALUES (?, ?, ?, ?, 'Added', ?)`
        ).run(user.id, user.fullName, user.email, targetMgtId, nowIso);
      } else if (existingConn.status !== 'Added') {
        db.prepare('UPDATE sweeper_connections SET status = ? WHERE id = ?').run(
          'Added',
          existingConn.id
        );
      }
    }
  } else if (user.role === 'Supervisor') {
    const preAddedSup = db
      .prepare(
        'SELECT id, managementId, userId FROM supervisors WHERE LOWER(email) = LOWER(?) ORDER BY id DESC LIMIT 1'
      )
      .get(user.email) as
      | { id: number; managementId: string; userId: number | null }
      | undefined;

    if (preAddedSup) {
      if (preAddedSup.userId !== user.id) {
        db.prepare('UPDATE supervisors SET userId = ? WHERE id = ?').run(
          user.id,
          preAddedSup.id
        );
      }

      if (!user.managementId) {
        db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
          preAddedSup.managementId,
          user.id
        );
        user.managementId = preAddedSup.managementId;
      }

      const targetMgtId = user.managementId || preAddedSup.managementId;
      const existingConn = db
        .prepare(
          'SELECT id, status FROM supervisor_connections WHERE supervisorUserId = ? AND managementId = ? LIMIT 1'
        )
        .get(user.id, targetMgtId) as
        | { id: number; status: string }
        | undefined;

      if (!existingConn) {
        db.prepare(
          `INSERT INTO supervisor_connections (supervisorUserId, supervisorName, supervisorEmail, managementId, status, createdAt)
           VALUES (?, ?, ?, ?, 'Added', ?)`
        ).run(user.id, user.fullName, user.email, targetMgtId, nowIso);
      } else if (existingConn.status !== 'Added') {
        db.prepare(
          'UPDATE supervisor_connections SET status = ? WHERE id = ?'
        ).run('Added', existingConn.id);
      }
    }
  }

  return user;
}

function hydrateUserProfile(user: AuthUser) {
  let management = null;
  if (user.managementId) {
    management =
      db
        .prepare(
          'SELECT managementId, managementName, adminName, adminEmail FROM managements WHERE managementId = ?'
        )
        .get(user.managementId) || null;
  }

  let sweeperProfile = null;
  if (user.role === 'Sweeper') {
    sweeperProfile =
      db
        .prepare(
          `SELECT s.sweeperId, s.managementId, s.name, s.email, s.phone, s.assignedArea, s.employmentStatus,
                  m.managementName
           FROM sweepers s
           LEFT JOIN managements m ON m.managementId = s.managementId
           WHERE s.userId = ? OR LOWER(s.email) = LOWER(?)
           LIMIT 1`
        )
        .get(user.id, user.email) || null;
  }

  let supervisorProfile = null;
  if (user.role === 'Supervisor') {
    const supRow = db
      .prepare(
        `SELECT s.supervisorId, s.managementId, s.name, s.email, s.supervisorRole,
                s.allowedPagesJson, s.assignedSweeperIdsJson, m.managementName
         FROM supervisors s
         LEFT JOIN managements m ON m.managementId = s.managementId
         WHERE s.userId = ? OR LOWER(s.email) = LOWER(?)
         LIMIT 1`
      )
      .get(user.id, user.email) as
      | {
          supervisorId: number;
          managementId: string;
          name: string;
          email: string;
          supervisorRole: string;
          allowedPagesJson: string;
          assignedSweeperIdsJson: string;
          managementName: string | null;
        }
      | undefined;

    if (supRow) {
      supervisorProfile = {
        supervisorId: supRow.supervisorId,
        managementId: supRow.managementId,
        name: supRow.name,
        email: supRow.email,
        supervisorRole: supRow.supervisorRole,
        allowedPages: parseStringArray(supRow.allowedPagesJson),
        assignedSweeperIds: parseNumberArray(supRow.assignedSweeperIdsJson),
        managementName: supRow.managementName,
      };
    }
  }

  let connectionRequest = null;
  if (user.role === 'Sweeper') {
    connectionRequest =
      db
        .prepare(
          `SELECT sc.id, sc.managementId, sc.status, sc.createdAt, m.managementName, m.adminName
           FROM sweeper_connections sc
           LEFT JOIN managements m ON m.managementId = sc.managementId
           WHERE sc.sweeperUserId = ?
           ORDER BY sc.id DESC
           LIMIT 1`
        )
        .get(user.id) || null;
  } else if (user.role === 'Supervisor') {
    connectionRequest =
      db
        .prepare(
          `SELECT sc.id, sc.managementId, sc.status, sc.createdAt, m.managementName, m.adminName
           FROM supervisor_connections sc
           LEFT JOIN managements m ON m.managementId = sc.managementId
           WHERE sc.supervisorUserId = ?
           ORDER BY sc.id DESC
           LIMIT 1`
        )
        .get(user.id) || null;
  }

  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    managementId: user.managementId,
    management,
    sweeperProfile,
    supervisorProfile,
    connectionRequest,
  };
}

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

function getCurrentTimeString() {
  return new Date().toISOString().slice(11, 19);
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function enumerateDateRange(fromDate: string, toDate: string): string[] {
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  const dates: string[] = [];
  for (let ms = start; ms <= end; ms += 86_400_000) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }
  return dates;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'geolocation=*, camera=*, microphone=*');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ============================================================================
  // Authentication Routes
  // ============================================================================
  app.post('/api/auth/register', (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const role = String(req.body?.role || '');

    if (!fullName || !email || !password) {
      res.status(400).json({ error: 'Full name, email, and password are required.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }
    if (!ALLOWED_ROLES.includes(role as (typeof ALLOWED_ROLES)[number])) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    let effectiveRole = role as (typeof ALLOWED_ROLES)[number];
    if (effectiveRole !== 'Admin') {
      const preSup = db
        .prepare('SELECT id FROM supervisors WHERE LOWER(email) = LOWER(?) LIMIT 1')
        .get(email);
      const preSwp = db
        .prepare('SELECT id FROM sweepers WHERE LOWER(email) = LOWER(?) LIMIT 1')
        .get(email);

      if (preSwp && !preSup) {
        effectiveRole = 'Sweeper';
      } else if (preSup && !preSwp) {
        effectiveRole = 'Supervisor';
      }
    }

    const passwordHash = hashPassword(password);
    const createdAt = new Date().toISOString();
    const insert = db
      .prepare(
        'INSERT INTO users (fullName, email, passwordHash, role, managementId, createdAt) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(fullName, email, passwordHash, effectiveRole, createdAt);

    const newUserId = Number(insert.lastInsertRowid);

    let user = db
      .prepare('SELECT id, fullName, email, role, managementId FROM users WHERE id = ?')
      .get(newUserId) as unknown as AuthUser;

    user = syncPreAddedMembership(user);

    const token = signAuthToken(user.id);
    setAuthCookie(req, res, token);
    res.status(201).json({ token, user: hydrateUserProfile(user) });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare(
        'SELECT id, fullName, email, passwordHash, role, managementId FROM users WHERE LOWER(email) = LOWER(?)'
      )
      .get(email) as (AuthUser & { passwordHash: string }) | undefined;

    if (!row || !verifyPassword(password, row.passwordHash)) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }

    const user = syncPreAddedMembership({
      id: row.id,
      fullName: row.fullName,
      email: row.email,
      role: row.role,
      managementId: row.managementId,
    });

    const token = signAuthToken(user.id);
    setAuthCookie(req, res, token);
    res.json({ token, user: hydrateUserProfile(user) });
  });

  app.post('/api/auth/firebase-sync', async (req, res) => {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }

    const firebaseApiKey =
      process.env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey;
    if (!firebaseApiKey || firebaseApiKey.startsWith('YOUR_')) {
      res.status(400).json({ error: 'Firebase API key is not configured.' });
      return;
    }

    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );

      if (!lookupRes.ok) {
        res.status(401).json({ error: 'Invalid Firebase authentication token.' });
        return;
      }

      const lookupData = (await lookupRes.json()) as {
        users?: Array<{ email?: string; displayName?: string }>;
      };
      const fbUser = lookupData.users?.[0];
      const email = String(fbUser?.email || '').trim().toLowerCase();
      if (!email) {
        res.status(401).json({ error: 'Firebase user email not found.' });
        return;
      }

      const rawDisplayName = String(
        fbUser?.displayName || req.body?.fullName || email.split('@')[0]
      ).trim();
      const [parsedName, parsedRole] = rawDisplayName.split('|');
      const requestedRole = String(req.body?.role || parsedRole || '').trim();
      const inferredPreAddedRole = db
        .prepare('SELECT id FROM supervisors WHERE LOWER(email) = LOWER(?) LIMIT 1')
        .get(email)
        ? 'Supervisor'
        : 'Sweeper';
      const safeRole = ALLOWED_ROLES.includes(
        requestedRole as (typeof ALLOWED_ROLES)[number]
      )
        ? (requestedRole as (typeof ALLOWED_ROLES)[number])
        : inferredPreAddedRole;
      const fullName = (parsedName || email.split('@')[0]).trim();

      let user = db
        .prepare(
          'SELECT id, fullName, email, role, managementId FROM users WHERE LOWER(email) = LOWER(?)'
        )
        .get(email) as unknown as AuthUser | undefined;

      if (!user) {
        const placeholderHash = hashPassword(crypto.randomBytes(24).toString('hex'));
        const insert = db
          .prepare(
            'INSERT INTO users (fullName, email, passwordHash, role, managementId, createdAt) VALUES (?, ?, ?, ?, NULL, ?)'
          )
          .run(fullName, email, placeholderHash, safeRole, new Date().toISOString());

        const newUserId = Number(insert.lastInsertRowid);
        user = db
          .prepare(
            'SELECT id, fullName, email, role, managementId FROM users WHERE id = ?'
          )
          .get(newUserId) as unknown as AuthUser;
      }

      user = syncPreAddedMembership(user);

      const token = signAuthToken(user.id);
      setAuthCookie(req, res, token);
      res.json({ token, user: hydrateUserProfile(user) });
    } catch {
      res.status(500).json({ error: 'Unable to verify Firebase session.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearAuthCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const syncedUser = syncPreAddedMembership(req.user!);
    res.json({ user: hydrateUserProfile(syncedUser) });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Please provide your email address.' });
      return;
    }
    res.json({
      ok: true,
      message:
        'If an account exists for that email, password reset instructions have been recorded. Contact your municipal administrator or use Firebase Auth if configured.',
    });
  });

  // ============================================================================
  // Management Profile & Connection Routes
  // ============================================================================
  app.get('/api/managements', requireAuth, (req, res) => {
    const query = String(req.query.q || '').trim().toLowerCase();
    const rows = query
      ? db
          .prepare(
            `SELECT managementId, managementName, adminName, adminEmail, createdAt
             FROM managements
             WHERE LOWER(managementName) LIKE ?
                OR LOWER(managementId) LIKE ?
                OR LOWER(adminName) LIKE ?
             ORDER BY managementName ASC`
          )
          .all(`%${query}%`, `%${query}%`, `%${query}%`)
      : db
          .prepare(
            `SELECT managementId, managementName, adminName, adminEmail, createdAt
             FROM managements
             ORDER BY managementName ASC`
          )
          .all();

    res.json({ connected: true, data: rows });
  });

  app.get('/api/managements/mine', requireAuth, (req, res) => {
    if (!req.user!.managementId) {
      res.json({ connected: true, management: null });
      return;
    }
    const management = db
      .prepare(
        'SELECT managementId, managementName, adminName, adminEmail, createdAt FROM managements WHERE managementId = ?'
      )
      .get(req.user!.managementId);
    res.json({ connected: true, management: management || null });
  });

  app.post('/api/managements', requireAuth, requireRole('Admin'), (req, res) => {
    const managementName = String(req.body?.managementName || '').trim();
    const managementId = String(req.body?.managementId || '')
      .trim()
      .toUpperCase();

    if (!managementName || !managementId) {
      res.status(400).json({
        error: 'Both Management Name and Management ID are required.',
      });
      return;
    }
    if (!/^[A-Z0-9_-]{3,32}$/.test(managementId)) {
      res.status(400).json({
        error:
          'Management ID must be 3–32 characters using letters, numbers, hyphens, or underscores.',
      });
      return;
    }

    const existingForAdmin = db
      .prepare('SELECT id, managementId FROM managements WHERE adminUserId = ?')
      .get(req.user!.id) as { id: number; managementId: string } | undefined;

    const duplicate = db
      .prepare(
        `SELECT id FROM managements
         WHERE (LOWER(managementName) = LOWER(?) OR LOWER(managementId) = LOWER(?))
           AND adminUserId != ?`
      )
      .get(managementName, managementId, req.user!.id);

    if (duplicate) {
      res.status(409).json({
        error:
          'That Management Name or Management ID is already registered. Please choose a unique value.',
      });
      return;
    }

    if (existingForAdmin) {
      const oldManagementId = existingForAdmin.managementId;
      db.prepare(
        'UPDATE managements SET managementId = ?, managementName = ? WHERE id = ?'
      ).run(managementId, managementName, existingForAdmin.id);

      if (oldManagementId !== managementId) {
        db.prepare('UPDATE users SET managementId = ? WHERE managementId = ?').run(
          managementId,
          oldManagementId
        );
        db.prepare(
          'UPDATE sweeper_connections SET managementId = ? WHERE managementId = ?'
        ).run(managementId, oldManagementId);
        db.prepare('UPDATE sweepers SET managementId = ? WHERE managementId = ?').run(
          managementId,
          oldManagementId
        );
        db.prepare(
          'UPDATE supervisor_connections SET managementId = ? WHERE managementId = ?'
        ).run(managementId, oldManagementId);
        db.prepare(
          'UPDATE supervisors SET managementId = ? WHERE managementId = ?'
        ).run(managementId, oldManagementId);
        db.prepare('UPDATE areas SET managementId = ? WHERE managementId = ?').run(
          managementId,
          oldManagementId
        );
        db.prepare('UPDATE tasks SET managementId = ? WHERE managementId = ?').run(
          managementId,
          oldManagementId
        );
        db.prepare(
          'UPDATE attendance SET managementId = ? WHERE managementId = ?'
        ).run(managementId, oldManagementId);
        db.prepare('UPDATE evidence SET managementId = ? WHERE managementId = ?').run(
          managementId,
          oldManagementId
        );
        db.prepare(
          'UPDATE notifications SET managementId = ? WHERE managementId = ?'
        ).run(managementId, oldManagementId);
        db.prepare(
          'UPDATE activity_logs SET managementId = ? WHERE managementId = ?'
        ).run(managementId, oldManagementId);
      }
    } else {
      db.prepare(
        `INSERT INTO managements (managementId, managementName, adminUserId, adminName, adminEmail, createdAt)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        managementId,
        managementName,
        req.user!.id,
        req.user!.fullName,
        req.user!.email,
        new Date().toISOString()
      );
      db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
        managementId,
        req.user!.id
      );
    }

    logActivity(
      managementId,
      `Management profile updated: ${managementName} (${managementId})`
    );

    const updatedUser = db
      .prepare('SELECT id, fullName, email, role, managementId FROM users WHERE id = ?')
      .get(req.user!.id) as unknown as AuthUser;

    res.json({ ok: true, user: hydrateUserProfile(updatedUser) });
  });

  app.post(
    '/api/managements/:managementId/enter',
    requireAuth,
    requireRole('Sweeper', 'Supervisor'),
    (req, res) => {
      const targetId = String(req.params.managementId || '').trim();
      const management = db
        .prepare(
          'SELECT managementId, managementName, adminUserId FROM managements WHERE managementId = ?'
        )
        .get(targetId) as
        | { managementId: string; managementName: string; adminUserId: number }
        | undefined;

      if (!management) {
        res.status(404).json({ error: 'Selected management was not found.' });
        return;
      }

      const user = req.user!;

      if (user.role === 'Supervisor') {
        const existingSupRecord = db
          .prepare(
            'SELECT id FROM supervisors WHERE managementId = ? AND (userId = ? OR LOWER(email) = LOWER(?)) LIMIT 1'
          )
          .get(management.managementId, user.id, user.email) as
          | { id: number }
          | undefined;

        if (existingSupRecord) {
          db.prepare('UPDATE supervisors SET userId = ? WHERE id = ?').run(
            user.id,
            existingSupRecord.id
          );
        }

        db.prepare(
          `INSERT INTO supervisor_connections (supervisorUserId, supervisorName, supervisorEmail, managementId, status, createdAt)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(supervisorUserId, managementId) DO UPDATE SET
             supervisorName = excluded.supervisorName,
             supervisorEmail = excluded.supervisorEmail,
             status = excluded.status`
        ).run(
          user.id,
          user.fullName,
          user.email,
          management.managementId,
          existingSupRecord ? 'Added' : 'Pending',
          new Date().toISOString()
        );

        db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
          management.managementId,
          user.id
        );
        createNotification({
          managementId: management.managementId,
          recipientUserId: management.adminUserId,
          recipientRole: 'Admin',
          type: 'verification_update',
          title: 'Supervisor Connected to Management',
          message: `Supervisor ${user.fullName} (${user.email}) joined ${management.managementName} (${management.managementId}). Open Supervisor Management to drag & drop and configure access.`,
        });
      } else {
        db.prepare(
          `INSERT INTO sweeper_connections (sweeperUserId, sweeperName, sweeperEmail, managementId, status, createdAt)
           VALUES (?, ?, ?, ?, 'Pending', ?)
           ON CONFLICT(sweeperUserId, managementId) DO UPDATE SET
             sweeperName = excluded.sweeperName,
             sweeperEmail = excluded.sweeperEmail`
        ).run(
          user.id,
          user.fullName,
          user.email,
          management.managementId,
          new Date().toISOString()
        );

        createNotification({
          managementId: management.managementId,
          recipientUserId: management.adminUserId,
          recipientRole: 'Admin',
          type: 'verification_update',
          title: 'Sweeper Joined Management',
          message: `${user.fullName} (${user.email}) selected ${management.managementName} (${management.managementId}). Open Sweeper Management to drag & drop and add them.`,
        });
      }

      logActivity(
        management.managementId,
        `${user.role} ${user.fullName} entered management ${management.managementName}`
      );

      const refreshedUser = db
        .prepare('SELECT id, fullName, email, role, managementId FROM users WHERE id = ?')
        .get(user.id) as unknown as AuthUser;

      res.json({ ok: true, user: hydrateUserProfile(refreshedUser) });
    }
  );

  app.get(
    '/api/managements/connected-sweepers',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      if (!req.user!.managementId) {
        res.json({ connected: true, data: [] });
        return;
      }

      const rows = db
        .prepare(
          `SELECT sc.id, sc.sweeperUserId, sc.sweeperName, sc.sweeperEmail, sc.managementId, sc.status, sc.createdAt,
                  s.sweeperId AS assignedSweeperId
           FROM sweeper_connections sc
           LEFT JOIN sweepers s
             ON s.managementId = sc.managementId AND LOWER(s.email) = LOWER(sc.sweeperEmail)
           WHERE sc.managementId = ?
           ORDER BY sc.id DESC`
        )
        .all(req.user!.managementId);

      res.json({ connected: true, data: rows });
    }
  );

  app.get(
    '/api/managements/connected-supervisors',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      if (!req.user!.managementId) {
        res.json({ connected: true, data: [] });
        return;
      }

      const rows = db
        .prepare(
          `SELECT sc.id, sc.supervisorUserId, sc.supervisorName, sc.supervisorEmail, sc.managementId, sc.status, sc.createdAt,
                  s.supervisorId AS assignedSupervisorId
           FROM supervisor_connections sc
           LEFT JOIN supervisors s
             ON s.managementId = sc.managementId AND LOWER(s.email) = LOWER(sc.supervisorEmail)
           WHERE sc.managementId = ?
           ORDER BY sc.id DESC`
        )
        .all(req.user!.managementId);

      res.json({ connected: true, data: rows });
    }
  );

  app.get(
    '/api/managements/backup',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const mId = req.user!.managementId;
      if (!mId) {
        res.status(400).json({
          error: 'Please configure your Management Profile before exporting a backup.',
        });
        return;
      }

      const management = db
        .prepare('SELECT managementId, managementName, adminName, adminEmail, createdAt FROM managements WHERE managementId = ?')
        .get(mId);

      const backup = {
        version: 1,
        exportedAt: new Date().toISOString(),
        management,
        sweepers: db
          .prepare('SELECT sweeperId, name, email, phone, assignedArea, employmentStatus, createdAt FROM sweepers WHERE managementId = ?')
          .all(mId),
        supervisors: db
          .prepare('SELECT supervisorId, name, email, supervisorRole, allowedPagesJson, assignedSweeperIdsJson, createdAt, updatedAt FROM supervisors WHERE managementId = ?')
          .all(mId),
        areas: db
          .prepare('SELECT areaId, areaName, description, assignedSupervisor, createdAt FROM areas WHERE managementId = ?')
          .all(mId),
        tasks: db
          .prepare('SELECT taskId, sweeperId, sweeperEmail, assignedSweeper, cleaningArea, taskDate, fromDate, toDate, description, priority, status, takenAt, completedAt, verifiedAt, verifiedBy, createdAt FROM tasks WHERE managementId = ?')
          .all(mId),
        attendance: db
          .prepare('SELECT sweeperId, sweeperName, sweeperEmail, taskId, date, status, checkIn, checkOut, inApprovalStatus, outApprovalStatus, approvedBy, approvedAt, createdAt FROM attendance WHERE managementId = ?')
          .all(mId),
        cctvCameras: db
          .prepare('SELECT cameraId, name, location, cameraType, streamUrl, cameraToken, status, createdAt FROM cctv_cameras WHERE managementId = ?')
          .all(mId),
        autopilot: db
          .prepare('SELECT enabled, updatedAt, updatedBy FROM autopilot_settings WHERE managementId = ?')
          .get(mId) || null,
        gpsLocations: db
          .prepare('SELECT sweeperId, sweeperName, assignedArea, latitude, longitude, accuracy, speed, trailJson, status, lastUpdated FROM gps_locations WHERE managementId = ?')
          .all(mId),
      };

      res.json({ ok: true, backup });
    }
  );

  app.post(
    '/api/managements/restore',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const backup = req.body?.backup;
      if (!backup || typeof backup !== 'object' || !backup.management) {
        res.status(400).json({ error: 'Valid CleanCity AI backup file is required.' });
        return;
      }

      const rawMgmtId = String(backup.management.managementId || req.user!.managementId || '')
        .trim()
        .toUpperCase();
      const rawMgmtName = String(backup.management.managementName || '').trim();
      if (!rawMgmtId || !rawMgmtName) {
        res.status(400).json({ error: 'Backup is missing management details.' });
        return;
      }

      const conflict = db
        .prepare(
          'SELECT id FROM managements WHERE (LOWER(managementId) = LOWER(?) OR LOWER(managementName) = LOWER(?)) AND adminUserId != ?'
        )
        .get(rawMgmtId, rawMgmtName, req.user!.id);
      if (conflict) {
        res.status(409).json({
          error: 'Another admin already owns that Management ID or Name.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      let restoredCounts = {
        sweepers: 0,
        supervisors: 0,
        areas: 0,
        tasks: 0,
        attendance: 0,
        cctvCameras: 0,
      };

      try {
        db.exec('BEGIN TRANSACTION');

        const existingAdminMgmt = db
          .prepare('SELECT id, managementId FROM managements WHERE adminUserId = ?')
          .get(req.user!.id) as { id: number; managementId: string } | undefined;

        if (!existingAdminMgmt) {
          db.prepare(
            `INSERT INTO managements (managementId, managementName, adminUserId, adminName, adminEmail, createdAt)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(
            rawMgmtId,
            rawMgmtName,
            req.user!.id,
            req.user!.fullName,
            req.user!.email,
            String(backup.management.createdAt || nowIso)
          );
          db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
            rawMgmtId,
            req.user!.id
          );
        }

        const targetMgmtId = existingAdminMgmt?.managementId || rawMgmtId;

        if (Array.isArray(backup.sweepers)) {
          for (const s of backup.sweepers) {
            const email = String(s.email || '').trim().toLowerCase();
            const name = String(s.name || '').trim();
            if (!email || !name) continue;
            const existing = db
              .prepare('SELECT id FROM sweepers WHERE managementId = ? AND LOWER(email) = LOWER(?)')
              .get(targetMgmtId, email);
            if (!existing) {
              const requestedId = Number(s.sweeperId);
              const idTaken = Number.isFinite(requestedId)
                ? db.prepare('SELECT id FROM sweepers WHERE sweeperId = ?').get(requestedId)
                : true;
              const sweeperId = idTaken ? getNextCounter('next_sweeper_id') : requestedId;
              const matchedUser = db
                .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND role = 'Sweeper'")
                .get(email) as { id: number } | undefined;
              db.prepare(
                `INSERT INTO sweepers (sweeperId, managementId, userId, name, email, phone, assignedArea, employmentStatus, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                sweeperId,
                targetMgmtId,
                matchedUser?.id || null,
                name,
                email,
                String(s.phone || '0000000000'),
                String(s.assignedArea || 'General Ward'),
                String(s.employmentStatus || 'Active'),
                String(s.createdAt || nowIso)
              );
              if (matchedUser) {
                db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(targetMgmtId, matchedUser.id);
              }
              restoredCounts.sweepers += 1;
            }
          }
        }

        if (Array.isArray(backup.supervisors)) {
          for (const sup of backup.supervisors) {
            const email = String(sup.email || '').trim().toLowerCase();
            const name = String(sup.name || '').trim();
            if (!email || !name) continue;
            const existing = db
              .prepare('SELECT id FROM supervisors WHERE managementId = ? AND LOWER(email) = LOWER(?)')
              .get(targetMgmtId, email);
            if (!existing) {
              const requestedId = Number(sup.supervisorId);
              const idTaken = Number.isFinite(requestedId)
                ? db.prepare('SELECT id FROM supervisors WHERE supervisorId = ?').get(requestedId)
                : true;
              const supervisorId = idTaken ? getNextCounter('next_supervisor_id') : requestedId;
              const matchedUser = db
                .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND role = 'Supervisor'")
                .get(email) as { id: number } | undefined;
              db.prepare(
                `INSERT INTO supervisors (supervisorId, managementId, userId, name, email, supervisorRole, allowedPagesJson, assignedSweeperIdsJson, createdAt, updatedAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                supervisorId,
                targetMgmtId,
                matchedUser?.id || null,
                name,
                email,
                String(sup.supervisorRole || 'Supervisor'),
                String(sup.allowedPagesJson || '[]'),
                String(sup.assignedSweeperIdsJson || '[]'),
                String(sup.createdAt || nowIso),
                String(sup.updatedAt || nowIso)
              );
              if (matchedUser) {
                db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(targetMgmtId, matchedUser.id);
              }
              restoredCounts.supervisors += 1;
            }
          }
        }

        if (Array.isArray(backup.areas)) {
          for (const a of backup.areas) {
            const areaId = String(a.areaId || '').trim();
            const areaName = String(a.areaName || '').trim();
            if (!areaId || !areaName) continue;
            const existing = db
              .prepare('SELECT id FROM areas WHERE managementId = ? AND areaId = ?')
              .get(targetMgmtId, areaId);
            if (!existing) {
              db.prepare(
                `INSERT INTO areas (managementId, areaId, areaName, description, assignedSupervisor, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?)`
              ).run(
                targetMgmtId,
                areaId,
                areaName,
                String(a.description || ''),
                String(a.assignedSupervisor || ''),
                String(a.createdAt || nowIso)
              );
              restoredCounts.areas += 1;
            }
          }
        }

        if (Array.isArray(backup.tasks)) {
          for (const t of backup.tasks) {
            const taskId = String(t.taskId || '').trim();
            if (!taskId) continue;
            const existing = db
              .prepare('SELECT id FROM tasks WHERE taskId = ?')
              .get(taskId);
            if (!existing) {
              db.prepare(
                `INSERT INTO tasks (taskId, managementId, sweeperId, sweeperEmail, assignedSweeper, cleaningArea, taskDate, fromDate, toDate, description, priority, status, takenAt, completedAt, verifiedAt, verifiedBy, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                taskId,
                targetMgmtId,
                Number(t.sweeperId || 0),
                String(t.sweeperEmail || ''),
                String(t.assignedSweeper || ''),
                String(t.cleaningArea || ''),
                String(t.taskDate || nowIso.slice(0, 10)),
                t.fromDate ? String(t.fromDate) : null,
                t.toDate ? String(t.toDate) : null,
                String(t.description || ''),
                t.priority === 'Urgent' ? 'Urgent' : 'Normal',
                String(t.status || 'Assigned'),
                t.takenAt ? String(t.takenAt) : null,
                t.completedAt ? String(t.completedAt) : null,
                t.verifiedAt ? String(t.verifiedAt) : null,
                t.verifiedBy ? String(t.verifiedBy) : null,
                String(t.createdAt || nowIso)
              );
              restoredCounts.tasks += 1;
            }
          }
        }

        if (Array.isArray(backup.attendance)) {
          for (const att of backup.attendance) {
            const date = String(att.date || '').trim();
            const sweeperId = Number(att.sweeperId || 0);
            if (!date || !sweeperId) continue;
            const existing = db
              .prepare(
                'SELECT id FROM attendance WHERE managementId = ? AND sweeperId = ? AND date = ? AND COALESCE(taskId, \'\') = ?'
              )
              .get(targetMgmtId, sweeperId, date, String(att.taskId || ''));
            if (!existing) {
              db.prepare(
                `INSERT INTO attendance (managementId, sweeperId, sweeperName, sweeperEmail, taskId, date, status, checkIn, checkOut, inApprovalStatus, outApprovalStatus, approvedBy, approvedAt, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                targetMgmtId,
                sweeperId,
                String(att.sweeperName || ''),
                String(att.sweeperEmail || ''),
                att.taskId ? String(att.taskId) : null,
                date,
                String(att.status || 'Present'),
                att.checkIn ? String(att.checkIn) : null,
                att.checkOut ? String(att.checkOut) : null,
                String(
                  att.inApprovalStatus || (att.checkIn ? 'Approved' : 'Not Marked')
                ),
                String(att.outApprovalStatus || 'Not Marked'),
                att.approvedBy ? String(att.approvedBy) : null,
                att.approvedAt ? String(att.approvedAt) : null,
                String(att.createdAt || nowIso)
              );
              restoredCounts.attendance += 1;
            }
          }
        }

        if (Array.isArray(backup.cctvCameras)) {
          for (const cam of backup.cctvCameras) {
            const cameraId = String(cam.cameraId || '').trim().toUpperCase();
            if (!cameraId) continue;
            const existing = db
              .prepare('SELECT id FROM cctv_cameras WHERE managementId = ? AND UPPER(cameraId) = UPPER(?)')
              .get(targetMgmtId, cameraId);
            if (!existing) {
              db.prepare(
                `INSERT INTO cctv_cameras (managementId, cameraId, name, location, cameraType, streamUrl, cameraToken, status, createdAt)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                targetMgmtId,
                cameraId,
                String(cam.name || cameraId),
                String(cam.location || 'General Zone'),
                String(cam.cameraType || 'External Mobile'),
                cam.streamUrl ? String(cam.streamUrl) : null,
                String(cam.cameraToken || crypto.randomBytes(18).toString('hex')),
                String(cam.status || 'Standby'),
                String(cam.createdAt || nowIso)
              );
              restoredCounts.cctvCameras += 1;
            }
          }
        }

        db.exec('COMMIT');
        logActivity(
          targetMgmtId,
          `Restored ward backup (${restoredCounts.sweepers} sweepers, ${restoredCounts.tasks} tasks, ${restoredCounts.cctvCameras} cameras)`
        );

        const refreshedUser = db
          .prepare('SELECT id, fullName, email, role, managementId FROM users WHERE id = ?')
          .get(req.user!.id) as unknown as AuthUser;

        res.json({
          ok: true,
          restoredCounts,
          user: hydrateUserProfile(refreshedUser),
        });
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure
        }
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to restore backup.',
        });
      }
    }
  );

  // ============================================================================
  // Supervisor Management Routes (Admin Only: Role, Page Access & Sweeper Assign)
  // ============================================================================
  app.get(
    '/api/supervisors',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const mId = req.user!.managementId;
      if (!mId) {
        res.json({ connected: true, data: [], nextSupervisorId: 3001 });
        return;
      }

      const managementSweepers = db
        .prepare(
          'SELECT sweeperId, name, email, assignedArea FROM sweepers WHERE managementId = ? ORDER BY sweeperId ASC'
        )
        .all(mId) as Array<{
        sweeperId: number;
        name: string;
        email: string;
        assignedArea: string;
      }>;
      const sweeperMap = new Map(
        managementSweepers.map((sw) => [sw.sweeperId, sw])
      );

      const rows = (
        db
          .prepare(
            `SELECT id, supervisorId, managementId, userId, name, email, supervisorRole,
                    allowedPagesJson, assignedSweeperIdsJson, createdAt, updatedAt
             FROM supervisors
             WHERE managementId = ?
             ORDER BY supervisorId ASC`
          )
          .all(mId) as Array<{
          id: number;
          supervisorId: number;
          managementId: string;
          userId: number | null;
          name: string;
          email: string;
          supervisorRole: string;
          allowedPagesJson: string;
          assignedSweeperIdsJson: string;
          createdAt: string;
          updatedAt: string;
        }>
      ).map((row) => {
        const allowedPages = parseStringArray(row.allowedPagesJson);
        const assignedSweeperIds = parseNumberArray(
          row.assignedSweeperIdsJson
        ).filter((id) => sweeperMap.has(id));
        return {
          id: row.id,
          supervisorId: row.supervisorId,
          managementId: row.managementId,
          userId: row.userId,
          name: row.name,
          email: row.email,
          supervisorRole: row.supervisorRole,
          allowedPages,
          assignedSweeperIds,
          assignedSweepers: assignedSweeperIds
            .map((id) => sweeperMap.get(id))
            .filter(Boolean),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        };
      });

      const nextRow = db
        .prepare("SELECT value FROM counters WHERE key = 'next_supervisor_id'")
        .get() as { value: number } | undefined;

      res.json({
        connected: true,
        data: rows,
        nextSupervisorId: nextRow ? Number(nextRow.value) : 3001,
      });
    }
  );

  app.post(
    '/api/supervisors',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const mId = req.user!.managementId;
      if (!mId) {
        res.status(400).json({
          error:
            'Please configure your Management Profile before adding supervisors.',
        });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const supervisorRole = String(
        req.body?.supervisorRole || 'Supervisor'
      ).trim();

      const rawPages: unknown[] = Array.isArray(req.body?.allowedPages)
        ? req.body.allowedPages
        : [];
      const allowedPages = Array.from(
        new Set(
          rawPages
            .map((p) => String(p).trim())
            .filter((p) =>
              SUPERVISOR_PAGE_PATHS.includes(
                p as (typeof SUPERVISOR_PAGE_PATHS)[number]
              )
            )
        )
      );

      const rawSweeperIds: unknown[] = Array.isArray(
        req.body?.assignedSweeperIds
      )
        ? req.body.assignedSweeperIds
        : [];
      const requestedSweeperIds = Array.from(
        new Set(
          rawSweeperIds
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        )
      );

      if (!name || !email) {
        res.status(400).json({
          error: 'Supervisor name and email ID are required.',
        });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res
          .status(400)
          .json({ error: 'Please provide a valid supervisor email ID.' });
        return;
      }
      if (
        !SUPERVISOR_ROLES.includes(
          supervisorRole as (typeof SUPERVISOR_ROLES)[number]
        )
      ) {
        res.status(400).json({ error: 'Please select a valid supervisor role.' });
        return;
      }
      if (allowedPages.length === 0) {
        res.status(400).json({
          error: 'Select at least one accessible page for the supervisor.',
        });
        return;
      }

      const validSweepers = db
        .prepare('SELECT sweeperId FROM sweepers WHERE managementId = ?')
        .all(mId) as Array<{ sweeperId: number }>;
      const validSweeperSet = new Set(validSweepers.map((s) => s.sweeperId));
      const assignedSweeperIds = requestedSweeperIds.filter((id) =>
        validSweeperSet.has(id)
      );

      const duplicate = db
        .prepare(
          'SELECT id FROM supervisors WHERE managementId = ? AND LOWER(email) = LOWER(?)'
        )
        .get(mId, email);
      if (duplicate) {
        res.status(409).json({
          error:
            'A supervisor with this email ID is already added to your management.',
        });
        return;
      }

      const assignedSupervisorId = getNextCounter('next_supervisor_id');
      const matchedUser = db
        .prepare(
          "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND role = 'Supervisor'"
        )
        .get(email) as { id: number } | undefined;

      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO supervisors (supervisorId, managementId, userId, name, email, supervisorRole, allowedPagesJson, assignedSweeperIdsJson, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        assignedSupervisorId,
        mId,
        matchedUser ? matchedUser.id : null,
        name,
        email,
        supervisorRole,
        JSON.stringify(allowedPages),
        JSON.stringify(assignedSweeperIds),
        nowIso,
        nowIso
      );

      if (matchedUser) {
        db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
          mId,
          matchedUser.id
        );
        const existingSupConn = db
          .prepare(
            'SELECT id FROM supervisor_connections WHERE supervisorUserId = ? AND managementId = ? LIMIT 1'
          )
          .get(matchedUser.id, mId) as { id: number } | undefined;
        if (existingSupConn) {
          db.prepare(
            "UPDATE supervisor_connections SET status = 'Added' WHERE id = ?"
          ).run(existingSupConn.id);
        } else {
          db.prepare(
            `INSERT INTO supervisor_connections (supervisorUserId, supervisorName, supervisorEmail, managementId, status, createdAt)
             VALUES (?, ?, ?, ?, 'Added', ?)`
          ).run(matchedUser.id, name, email, mId, nowIso);
        }

        const mgt = db
          .prepare('SELECT managementName FROM managements WHERE managementId = ?')
          .get(mId) as { managementName: string } | undefined;

        createNotification({
          managementId: mId,
          recipientUserId: matchedUser.id,
          recipientRole: 'Supervisor',
          type: 'verification_update',
          title: 'Supervisor Access Configured',
          message: `You were assigned role "${supervisorRole}" in ${mgt?.managementName || mId} with ${allowedPages.length} accessible page(s) and ${assignedSweeperIds.length} sweeper(s).`,
        });
      }

      logActivity(
        mId,
        `Added ${supervisorRole} ${name} (ID: ${assignedSupervisorId}) with ${allowedPages.length} pages and ${assignedSweeperIds.length} sweepers`
      );

      res.status(201).json({
        ok: true,
        data: {
          supervisorId: assignedSupervisorId,
          managementId: mId,
          userId: matchedUser ? matchedUser.id : null,
          name,
          email,
          supervisorRole,
          allowedPages,
          assignedSweeperIds,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      });
    }
  );

  app.put(
    '/api/supervisors/:supervisorId',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const mId = req.user!.managementId;
      const supervisorId = Number(req.params.supervisorId);
      if (!mId || !Number.isFinite(supervisorId)) {
        res.status(400).json({ error: 'Invalid supervisor request.' });
        return;
      }

      const existing = db
        .prepare(
          'SELECT id, userId, email FROM supervisors WHERE supervisorId = ? AND managementId = ?'
        )
        .get(supervisorId, mId) as
        | { id: number; userId: number | null; email: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Supervisor record not found.' });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const supervisorRole = String(
        req.body?.supervisorRole || 'Supervisor'
      ).trim();

      const rawPages: unknown[] = Array.isArray(req.body?.allowedPages)
        ? req.body.allowedPages
        : [];
      const allowedPages = Array.from(
        new Set(
          rawPages
            .map((p) => String(p).trim())
            .filter((p) =>
              SUPERVISOR_PAGE_PATHS.includes(
                p as (typeof SUPERVISOR_PAGE_PATHS)[number]
              )
            )
        )
      );

      const rawSweeperIds: unknown[] = Array.isArray(
        req.body?.assignedSweeperIds
      )
        ? req.body.assignedSweeperIds
        : [];
      const requestedSweeperIds = Array.from(
        new Set(
          rawSweeperIds
            .map((id) => Number(id))
            .filter((id) => Number.isFinite(id) && id > 0)
        )
      );

      if (!name || !email) {
        res
          .status(400)
          .json({ error: 'Supervisor name and email ID are required.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res
          .status(400)
          .json({ error: 'Please provide a valid supervisor email ID.' });
        return;
      }
      if (
        !SUPERVISOR_ROLES.includes(
          supervisorRole as (typeof SUPERVISOR_ROLES)[number]
        )
      ) {
        res.status(400).json({ error: 'Please select a valid supervisor role.' });
        return;
      }
      if (allowedPages.length === 0) {
        res.status(400).json({
          error: 'Select at least one accessible page for the supervisor.',
        });
        return;
      }

      const emailConflict = db
        .prepare(
          'SELECT id FROM supervisors WHERE managementId = ? AND LOWER(email) = LOWER(?) AND supervisorId != ?'
        )
        .get(mId, email, supervisorId);
      if (emailConflict) {
        res.status(409).json({
          error:
            'Another supervisor with this email ID already exists in your management.',
        });
        return;
      }

      const validSweepers = db
        .prepare('SELECT sweeperId FROM sweepers WHERE managementId = ?')
        .all(mId) as Array<{ sweeperId: number }>;
      const validSweeperSet = new Set(validSweepers.map((s) => s.sweeperId));
      const assignedSweeperIds = requestedSweeperIds.filter((id) =>
        validSweeperSet.has(id)
      );

      const matchedUser = db
        .prepare(
          "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND role = 'Supervisor'"
        )
        .get(email) as { id: number } | undefined;

      const updatedAt = new Date().toISOString();
      db.prepare(
        `UPDATE supervisors
         SET userId = ?, name = ?, email = ?, supervisorRole = ?, allowedPagesJson = ?, assignedSweeperIdsJson = ?, updatedAt = ?
         WHERE supervisorId = ? AND managementId = ?`
      ).run(
        matchedUser ? matchedUser.id : null,
        name,
        email,
        supervisorRole,
        JSON.stringify(allowedPages),
        JSON.stringify(assignedSweeperIds),
        updatedAt,
        supervisorId,
        mId
      );

      if (matchedUser) {
        db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
          mId,
          matchedUser.id
        );
        const existingSupConn = db
          .prepare(
            'SELECT id FROM supervisor_connections WHERE supervisorUserId = ? AND managementId = ? LIMIT 1'
          )
          .get(matchedUser.id, mId) as { id: number } | undefined;
        if (existingSupConn) {
          db.prepare(
            "UPDATE supervisor_connections SET status = 'Added' WHERE id = ?"
          ).run(existingSupConn.id);
        } else {
          db.prepare(
            `INSERT INTO supervisor_connections (supervisorUserId, supervisorName, supervisorEmail, managementId, status, createdAt)
             VALUES (?, ?, ?, ?, 'Added', ?)`
          ).run(matchedUser.id, name, email, mId, updatedAt);
        }

        createNotification({
          managementId: mId,
          recipientUserId: matchedUser.id,
          recipientRole: 'Supervisor',
          type: 'verification_update',
          title: 'Supervisor Permissions Updated',
          message: `Your role (${supervisorRole}), ${allowedPages.length} accessible page(s), and ${assignedSweeperIds.length} assigned sweeper(s) were updated.`,
        });
      }

      logActivity(
        mId,
        `Updated ${supervisorRole} ${name} (ID: ${supervisorId})`
      );

      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/supervisors/:supervisorId',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const mId = req.user!.managementId;
      const supervisorId = Number(req.params.supervisorId);
      if (!mId || !Number.isFinite(supervisorId)) {
        res.status(400).json({ error: 'Invalid supervisor request.' });
        return;
      }

      const existing = db
        .prepare(
          'SELECT id, name, userId FROM supervisors WHERE supervisorId = ? AND managementId = ?'
        )
        .get(supervisorId, mId) as
        | { id: number; name: string; userId: number | null }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Supervisor record not found.' });
        return;
      }

      db.prepare('DELETE FROM supervisors WHERE id = ?').run(existing.id);

      if (existing.userId) {
        db.prepare(
          `UPDATE supervisor_connections
           SET status = 'Pending'
           WHERE supervisorUserId = ? AND managementId = ?`
        ).run(existing.userId, mId);
        db.prepare(
          'UPDATE users SET managementId = NULL WHERE id = ? AND managementId = ?'
        ).run(existing.userId, mId);
      }

      logActivity(
        mId,
        `Removed supervisor ${existing.name} (ID: ${supervisorId})`
      );

      res.json({ ok: true });
    }
  );

  // ============================================================================
  // Dashboard Overview
  // ============================================================================
  app.get(
    '/api/dashboard/overview',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/dashboard'])) {
        res.status(403).json({
          error: 'You do not have access to the Dashboard page.',
        });
        return;
      }

      const mId = req.user!.managementId;
      if (!mId) {
        res.json({
          connected: true,
          managementConfigured: false,
          summary: {
            totalSweepers: 0,
            presentSweepers: 0,
            absentSweepers: 0,
            assignedTasks: 0,
            completedTasks: 0,
          },
          recentActivity: [],
          message:
            req.user!.role === 'Admin'
              ? 'Set your Management Name and ID in Management Profile to begin.'
              : 'Choose a management to view operational data.',
        });
        return;
      }

      const today = getTodayDateString();
      let totalSweepers = 0;
      let presentSweepers = 0;
      let assignedTasks = 0;
      let completedTasks = 0;

      if (scope) {
        const ids = scope.assignedSweeperIds;
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(',');
          totalSweepers = (
            db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM sweepers WHERE managementId = ? AND sweeperId IN (${placeholders})`
              )
              .get(mId, ...ids) as { cnt: number }
          ).cnt;

          presentSweepers = (
            db
              .prepare(
                `SELECT COUNT(DISTINCT sweeperId) AS cnt FROM attendance
                 WHERE managementId = ? AND date = ? AND status = 'Present' AND sweeperId IN (${placeholders})`
              )
              .get(mId, today, ...ids) as { cnt: number }
          ).cnt;

          assignedTasks = (
            db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM tasks
                 WHERE managementId = ? AND status IN ('Pending', 'Assigned', 'In Progress') AND sweeperId IN (${placeholders})`
              )
              .get(mId, ...ids) as { cnt: number }
          ).cnt;

          completedTasks = (
            db
              .prepare(
                `SELECT COUNT(*) AS cnt FROM tasks
                 WHERE managementId = ? AND status IN ('Completed', 'Verified') AND sweeperId IN (${placeholders})`
              )
              .get(mId, ...ids) as { cnt: number }
          ).cnt;
        }
      } else {
        totalSweepers = (
          db
            .prepare('SELECT COUNT(*) AS cnt FROM sweepers WHERE managementId = ?')
            .get(mId) as { cnt: number }
        ).cnt;

        presentSweepers = (
          db
            .prepare(
              `SELECT COUNT(DISTINCT sweeperId) AS cnt FROM attendance
               WHERE managementId = ? AND date = ? AND status = 'Present'`
            )
            .get(mId, today) as { cnt: number }
        ).cnt;

        assignedTasks = (
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM tasks
               WHERE managementId = ? AND status IN ('Pending', 'Assigned', 'In Progress')`
            )
            .get(mId) as { cnt: number }
        ).cnt;

        completedTasks = (
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM tasks
               WHERE managementId = ? AND status IN ('Completed', 'Verified')`
            )
            .get(mId) as { cnt: number }
        ).cnt;
      }

      const absentSweepers = Math.max(0, totalSweepers - presentSweepers);

      const recentActivity = db
        .prepare(
          `SELECT id, description, area, timestamp
           FROM activity_logs
           WHERE managementId = ?
           ORDER BY id DESC
           LIMIT 10`
        )
        .all(mId);

      res.json({
        connected: true,
        managementConfigured: true,
        summary: {
          totalSweepers,
          presentSweepers,
          absentSweepers,
          assignedTasks,
          completedTasks,
        },
        recentActivity,
      });
    }
  );

  // ============================================================================
  // Sweeper Management Routes (Auto ID >= 2001 + Delete + Email Drag-Drop Link)
  // ============================================================================
  app.get(
    '/api/sweepers',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/sweepers', '/tasks'])) {
        res.status(403).json({
          error: 'You do not have access to Sweeper Management.',
        });
        return;
      }

      const mId = req.user!.managementId;
      if (!mId) {
        res.json({ connected: true, data: [], nextSweeperId: 2001 });
        return;
      }

      let rows: Array<Record<string, unknown>> = [];
      if (scope) {
        if (scope.assignedSweeperIds.length > 0) {
          const placeholders = scope.assignedSweeperIds.map(() => '?').join(',');
          rows = db
            .prepare(
              `SELECT id, sweeperId, managementId, userId, name, email, phone, assignedArea, employmentStatus, createdAt
               FROM sweepers
               WHERE managementId = ? AND sweeperId IN (${placeholders})
               ORDER BY sweeperId ASC`
            )
            .all(mId, ...scope.assignedSweeperIds) as Array<
            Record<string, unknown>
          >;
        }
      } else {
        rows = db
          .prepare(
            `SELECT id, sweeperId, managementId, userId, name, email, phone, assignedArea, employmentStatus, createdAt
             FROM sweepers
             WHERE managementId = ?
             ORDER BY sweeperId ASC`
          )
          .all(mId) as Array<Record<string, unknown>>;
      }

      const nextRow = db
        .prepare("SELECT value FROM counters WHERE key = 'next_sweeper_id'")
        .get() as { value: number } | undefined;

      res.json({
        connected: true,
        data: rows,
        nextSweeperId: nextRow ? Number(nextRow.value) : 2001,
      });
    }
  );

  app.post(
    '/api/sweepers',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/sweepers'])) {
        res.status(403).json({
          error: 'You do not have permission to add sweepers.',
        });
        return;
      }

      const mId = req.user!.managementId;
      if (!mId) {
        res.status(400).json({
          error: 'Please configure your Management Profile before adding sweepers.',
        });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const phone = String(req.body?.phone || '').trim();
      const assignedArea = String(req.body?.assignedArea || '').trim();
      const employmentStatus = String(req.body?.employmentStatus || 'Active').trim();

      if (!name || !email || !phone || !assignedArea) {
        res.status(400).json({
          error: 'Sweeper name, email ID, phone number, and assigned area are required.',
        });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please provide a valid sweeper email ID.' });
        return;
      }

      const duplicate = db
        .prepare(
          'SELECT id FROM sweepers WHERE managementId = ? AND LOWER(email) = LOWER(?)'
        )
        .get(mId, email);
      if (duplicate) {
        res.status(409).json({
          error: 'A sweeper with this email ID is already added to your management.',
        });
        return;
      }

      const assignedSweeperId = getNextCounter('next_sweeper_id');

      const matchedUser = db
        .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND role = 'Sweeper'")
        .get(email) as { id: number } | undefined;

      const createdAt = new Date().toISOString();
      db.prepare(
        `INSERT INTO sweepers (sweeperId, managementId, userId, name, email, phone, assignedArea, employmentStatus, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        assignedSweeperId,
        mId,
        matchedUser ? matchedUser.id : null,
        name,
        email,
        phone,
        assignedArea,
        employmentStatus,
        createdAt
      );

      if (matchedUser) {
        db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
          mId,
          matchedUser.id
        );
        const existingConn = db
          .prepare(
            'SELECT id FROM sweeper_connections WHERE sweeperUserId = ? AND managementId = ? LIMIT 1'
          )
          .get(matchedUser.id, mId) as { id: number } | undefined;
        if (existingConn) {
          db.prepare(
            "UPDATE sweeper_connections SET status = 'Added' WHERE id = ?"
          ).run(existingConn.id);
        } else {
          db.prepare(
            `INSERT INTO sweeper_connections (sweeperUserId, sweeperName, sweeperEmail, managementId, status, createdAt)
             VALUES (?, ?, ?, ?, 'Added', ?)`
          ).run(matchedUser.id, name, email, mId, createdAt);
        }

        const mgt = db
          .prepare('SELECT managementName FROM managements WHERE managementId = ?')
          .get(mId) as { managementName: string } | undefined;

        createNotification({
          managementId: mId,
          recipientUserId: matchedUser.id,
          recipientRole: 'Sweeper',
          type: 'verification_update',
          title: 'Sweeper Profile Activated',
          message: `You have been added to ${mgt?.managementName || mId} with Sweeper ID ${assignedSweeperId}.`,
        });
      }

      if (scope) {
        const updatedIds = Array.from(
          new Set([...scope.assignedSweeperIds, assignedSweeperId])
        );
        db.prepare(
          'UPDATE supervisors SET assignedSweeperIdsJson = ?, updatedAt = ? WHERE supervisorId = ? AND managementId = ?'
        ).run(
          JSON.stringify(updatedIds),
          new Date().toISOString(),
          scope.supervisorId,
          mId
        );
      }

      logActivity(
        mId,
        `Added sweeper ${name} (ID: ${assignedSweeperId})`,
        assignedArea
      );

      const created = db
        .prepare(
          'SELECT id, sweeperId, managementId, userId, name, email, phone, assignedArea, employmentStatus, createdAt FROM sweepers WHERE sweeperId = ?'
        )
        .get(assignedSweeperId);

      res.status(201).json({ ok: true, data: created });
    }
  );

  app.put(
    '/api/sweepers/:sweeperId',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/sweepers'])) {
        res.status(403).json({
          error: 'You do not have permission to edit sweepers.',
        });
        return;
      }

      const mId = req.user!.managementId;
      const sweeperId = Number(req.params.sweeperId);
      if (!mId || !Number.isFinite(sweeperId)) {
        res.status(400).json({ error: 'Invalid sweeper request.' });
        return;
      }
      if (!isSweeperInSupervisorScope(scope, sweeperId)) {
        res.status(403).json({
          error: 'This sweeper is not assigned to your supervisor account.',
        });
        return;
      }

      const existing = db
        .prepare('SELECT id FROM sweepers WHERE sweeperId = ? AND managementId = ?')
        .get(sweeperId, mId);
      if (!existing) {
        res.status(404).json({ error: 'Sweeper record not found.' });
        return;
      }

      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const phone = String(req.body?.phone || '').trim();
      const assignedArea = String(req.body?.assignedArea || '').trim();
      const employmentStatus = String(req.body?.employmentStatus || 'Active').trim();

      if (!name || !email || !phone || !assignedArea) {
        res.status(400).json({ error: 'All sweeper fields are required.' });
        return;
      }

      const matchedUser = db
        .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND role = 'Sweeper'")
        .get(email) as { id: number } | undefined;

      db.prepare(
        `UPDATE sweepers
         SET userId = ?, name = ?, email = ?, phone = ?, assignedArea = ?, employmentStatus = ?
         WHERE sweeperId = ? AND managementId = ?`
      ).run(
        matchedUser ? matchedUser.id : null,
        name,
        email,
        phone,
        assignedArea,
        employmentStatus,
        sweeperId,
        mId
      );

      if (matchedUser) {
        db.prepare('UPDATE users SET managementId = ? WHERE id = ?').run(
          mId,
          matchedUser.id
        );
        const existingConn = db
          .prepare(
            'SELECT id FROM sweeper_connections WHERE sweeperUserId = ? AND managementId = ? LIMIT 1'
          )
          .get(matchedUser.id, mId) as { id: number } | undefined;
        if (existingConn) {
          db.prepare(
            "UPDATE sweeper_connections SET status = 'Added' WHERE id = ?"
          ).run(existingConn.id);
        } else {
          db.prepare(
            `INSERT INTO sweeper_connections (sweeperUserId, sweeperName, sweeperEmail, managementId, status, createdAt)
             VALUES (?, ?, ?, ?, 'Added', ?)`
          ).run(matchedUser.id, name, email, mId, new Date().toISOString());
        }
      }

      logActivity(mId, `Updated sweeper ${name} (ID: ${sweeperId})`, assignedArea);

      const updated = db
        .prepare(
          'SELECT id, sweeperId, managementId, userId, name, email, phone, assignedArea, employmentStatus, createdAt FROM sweepers WHERE sweeperId = ?'
        )
        .get(sweeperId);

      res.json({ ok: true, data: updated });
    }
  );

  app.delete(
    '/api/sweepers/:sweeperId',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/sweepers'])) {
        res.status(403).json({
          error: 'You do not have permission to remove sweepers.',
        });
        return;
      }

      const mId = req.user!.managementId;
      const sweeperId = Number(req.params.sweeperId);
      if (!mId || !Number.isFinite(sweeperId)) {
        res.status(400).json({ error: 'Invalid sweeper request.' });
        return;
      }
      if (!isSweeperInSupervisorScope(scope, sweeperId)) {
        res.status(403).json({
          error: 'This sweeper is not assigned to your supervisor account.',
        });
        return;
      }

      const existing = db
        .prepare(
          'SELECT id, name, email, userId, assignedArea FROM sweepers WHERE sweeperId = ? AND managementId = ?'
        )
        .get(sweeperId, mId) as
        | {
            id: number;
            name: string;
            email: string;
            userId: number | null;
            assignedArea: string;
          }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Sweeper record not found.' });
        return;
      }

      db.prepare('DELETE FROM sweepers WHERE id = ?').run(existing.id);
      db.prepare(
        "DELETE FROM attendance WHERE managementId = ? AND sweeperId = ? AND status = 'Scheduled'"
      ).run(mId, sweeperId);

      // Remove deleted sweeperId from any supervisor assignment lists
      const supRows = db
        .prepare(
          'SELECT id, assignedSweeperIdsJson FROM supervisors WHERE managementId = ?'
        )
        .all(mId) as Array<{ id: number; assignedSweeperIdsJson: string }>;
      for (const supRow of supRows) {
        const ids = parseNumberArray(supRow.assignedSweeperIdsJson);
        if (ids.includes(sweeperId)) {
          const filteredIds = ids.filter((id) => id !== sweeperId);
          db.prepare(
            'UPDATE supervisors SET assignedSweeperIdsJson = ?, updatedAt = ? WHERE id = ?'
          ).run(JSON.stringify(filteredIds), new Date().toISOString(), supRow.id);
        }
      }

      if (existing.userId) {
        db.prepare(
          `UPDATE sweeper_connections
           SET status = 'Pending'
           WHERE sweeperUserId = ? AND managementId = ?`
        ).run(existing.userId, mId);
        db.prepare(
          'UPDATE users SET managementId = NULL WHERE id = ? AND managementId = ?'
        ).run(existing.userId, mId);
      }

      logActivity(
        mId,
        `Removed sweeper ${existing.name} (ID: ${sweeperId})`,
        existing.assignedArea
      );

      res.json({ ok: true });
    }
  );

  // ============================================================================
  // Area Management Routes
  // ============================================================================
  app.get(
    '/api/areas',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/areas', '/tasks'])) {
        res.status(403).json({
          error: 'You do not have access to Area Management.',
        });
        return;
      }

      const mId = req.user!.managementId;
      if (!mId) {
        res.json({ connected: true, data: [] });
        return;
      }
      const rows = db
        .prepare(
          'SELECT id, areaId, areaName, description, assignedSupervisor, createdAt FROM areas WHERE managementId = ? ORDER BY areaName ASC'
        )
        .all(mId);
      res.json({ connected: true, data: rows });
    }
  );

  app.post(
    '/api/areas',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/areas'])) {
        res.status(403).json({
          error: 'You do not have permission to add cleaning areas.',
        });
        return;
      }

      const mId = req.user!.managementId;
      if (!mId) {
        res.status(400).json({
          error: 'Please configure your Management Profile before adding areas.',
        });
        return;
      }

      const areaName = String(req.body?.areaName || '').trim();
      const areaId = String(req.body?.areaId || '').trim().toUpperCase();
      const description = String(req.body?.description || '').trim();
      const assignedSupervisor = String(req.body?.assignedSupervisor || '').trim();

      if (!areaName || !areaId || !description || !assignedSupervisor) {
        res.status(400).json({ error: 'All area fields are required.' });
        return;
      }

      const duplicate = db
        .prepare('SELECT id FROM areas WHERE managementId = ? AND areaId = ?')
        .get(mId, areaId);
      if (duplicate) {
        res.status(409).json({ error: 'An area with this Area ID already exists.' });
        return;
      }

      db.prepare(
        `INSERT INTO areas (managementId, areaId, areaName, description, assignedSupervisor, createdAt)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        mId,
        areaId,
        areaName,
        description,
        assignedSupervisor,
        new Date().toISOString()
      );

      logActivity(mId, `Added cleaning area ${areaName} (${areaId})`, areaName);

      const created = db
        .prepare(
          'SELECT id, areaId, areaName, description, assignedSupervisor, createdAt FROM areas WHERE managementId = ? AND areaId = ?'
        )
        .get(mId, areaId);
      res.status(201).json({ ok: true, data: created });
    }
  );

  app.put(
    '/api/areas/:areaId',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/areas'])) {
        res.status(403).json({
          error: 'You do not have permission to edit cleaning areas.',
        });
        return;
      }

      const mId = req.user!.managementId;
      const areaId = String(req.params.areaId || '').trim();
      if (!mId || !areaId) {
        res.status(400).json({ error: 'Invalid area request.' });
        return;
      }

      const areaName = String(req.body?.areaName || '').trim();
      const description = String(req.body?.description || '').trim();
      const assignedSupervisor = String(req.body?.assignedSupervisor || '').trim();

      if (!areaName || !description || !assignedSupervisor) {
        res.status(400).json({ error: 'All area fields are required.' });
        return;
      }

      const result = db
        .prepare(
          'UPDATE areas SET areaName = ?, description = ?, assignedSupervisor = ? WHERE managementId = ? AND areaId = ?'
        )
        .run(areaName, description, assignedSupervisor, mId, areaId);

      if (result.changes === 0) {
        res.status(404).json({ error: 'Cleaning area not found.' });
        return;
      }

      logActivity(mId, `Updated cleaning area ${areaName} (${areaId})`, areaName);
      res.json({ ok: true });
    }
  );

  // ============================================================================
  // Task Management & Automatic IN/OUT Attendance Workflow
  // ============================================================================
  app.get('/api/tasks', requireAuth, (req, res) => {
    const user = req.user!;
    const scope = getSupervisorScope(user);
    if (!hasSupervisorPageAccess(scope, ['/tasks'])) {
      res.status(403).json({
        error: 'You do not have access to Task Management.',
      });
      return;
    }

    const mId = user.managementId;
    if (!mId) {
      res.json({ connected: true, data: [] });
      return;
    }

    const today = getTodayDateString();
    let rows: Array<Record<string, unknown>> = [];
    if (user.role === 'Sweeper') {
      rows = db
        .prepare(
          `SELECT taskId, managementId, sweeperId, sweeperEmail, assignedSweeper, cleaningArea, taskDate, fromDate, toDate, description, priority, status, takenAt, completedAt, verifiedAt, verifiedBy, createdAt
           FROM tasks
           WHERE managementId = ? AND LOWER(sweeperEmail) = LOWER(?)
           ORDER BY id DESC`
        )
        .all(mId, user.email) as Array<Record<string, unknown>>;
    } else if (scope) {
      if (scope.assignedSweeperIds.length > 0) {
        const placeholders = scope.assignedSweeperIds.map(() => '?').join(',');
        rows = db
          .prepare(
            `SELECT taskId, managementId, sweeperId, sweeperEmail, assignedSweeper, cleaningArea, taskDate, fromDate, toDate, description, priority, status, takenAt, completedAt, verifiedAt, verifiedBy, createdAt
             FROM tasks
             WHERE managementId = ? AND sweeperId IN (${placeholders})
             ORDER BY id DESC`
          )
          .all(mId, ...scope.assignedSweeperIds) as Array<
          Record<string, unknown>
        >;
      }
    } else {
      rows = db
        .prepare(
          `SELECT taskId, managementId, sweeperId, sweeperEmail, assignedSweeper, cleaningArea, taskDate, fromDate, toDate, description, priority, status, takenAt, completedAt, verifiedAt, verifiedBy, createdAt
           FROM tasks
           WHERE managementId = ?
           ORDER BY id DESC`
        )
        .all(mId) as Array<Record<string, unknown>>;
    }

    const attendanceRows = db
      .prepare(
        `SELECT taskId, date, status, checkIn, checkOut, inApprovalStatus, outApprovalStatus
         FROM attendance
         WHERE managementId = ? AND taskId IS NOT NULL
         ORDER BY date ASC`
      )
      .all(mId) as Array<{
      taskId: string;
      date: string;
      status: string;
      checkIn: string | null;
      checkOut: string | null;
      inApprovalStatus: string;
      outApprovalStatus: string;
    }>;

    const attendanceByTask = new Map<
      string,
      Array<{
        date: string;
        status: string;
        checkIn: string | null;
        checkOut: string | null;
        inApprovalStatus: string;
        outApprovalStatus: string;
      }>
    >();

    for (const att of attendanceRows) {
      const list = attendanceByTask.get(att.taskId) || [];
      list.push({
        date: att.date,
        status: att.status,
        checkIn: att.checkIn,
        checkOut: att.checkOut,
        inApprovalStatus:
          att.inApprovalStatus || (att.checkIn ? 'Approved' : 'Not Marked'),
        outApprovalStatus: att.outApprovalStatus,
      });
      attendanceByTask.set(att.taskId, list);
    }

    const enriched = rows.map((row) => {
      const taskIdStr = String(row.taskId);
      const fromDate = String(row.fromDate || row.taskDate);
      const toDate = String(row.toDate || row.taskDate);
      const dailyAttendance = attendanceByTask.get(taskIdStr) || [];
      const todayAttendance =
        dailyAttendance.find((item) => item.date === today) || null;
      return {
        ...row,
        fromDate,
        toDate,
        todayDate: today,
        todayAttendance,
        dailyAttendance,
      };
    });

    res.json({ connected: true, data: enriched });
  });

  app.post(
    '/api/tasks',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/tasks'])) {
        res.status(403).json({
          error: 'You do not have permission to assign tasks.',
        });
        return;
      }

      const mId = req.user!.managementId;
      if (!mId) {
        res.status(400).json({
          error: 'Please configure or join a management before creating tasks.',
        });
        return;
      }

      const sweeperIdInput = Number(req.body?.sweeperId);
      const assignedSweeperInput = String(req.body?.assignedSweeper || '').trim();
      const cleaningArea = String(req.body?.cleaningArea || '').trim();
      const description = String(req.body?.description || '').trim();
      const priority =
        req.body?.priority === 'Urgent' ? 'Urgent' : 'Normal';

      let fromDate = '';
      let toDate = '';
      let scheduledDates: string[] = [];

      if (priority === 'Normal') {
        fromDate = String(
          req.body?.fromDate || req.body?.taskDate || ''
        ).trim();
        toDate = String(req.body?.toDate || fromDate).trim();

        if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate)) {
          res.status(400).json({
            error: 'Valid From Date and To Date are required for Normal tasks.',
          });
          return;
        }
        if (toDate < fromDate) {
          res.status(400).json({
            error: 'To Date must be on or after From Date.',
          });
          return;
        }
        scheduledDates = enumerateDateRange(fromDate, toDate);
        if (scheduledDates.length > 366) {
          res.status(400).json({
            error: 'Normal task date range cannot exceed 366 days.',
          });
          return;
        }
      } else {
        const singleDate = String(
          req.body?.taskDate || req.body?.fromDate || ''
        ).trim();
        if (!isValidIsoDate(singleDate)) {
          res.status(400).json({
            error: 'A valid Task Date is required for Urgent tasks.',
          });
          return;
        }
        fromDate = singleDate;
        toDate = singleDate;
        scheduledDates = [singleDate];
      }

      const taskDate = fromDate;

      if (!cleaningArea || !description) {
        res.status(400).json({
          error: 'Sweeper, cleaning area, dates, and description are required.',
        });
        return;
      }

      const sweeper =
        Number.isFinite(sweeperIdInput) && sweeperIdInput > 0
          ? (db
              .prepare(
                'SELECT sweeperId, userId, name, email FROM sweepers WHERE sweeperId = ? AND managementId = ?'
              )
              .get(sweeperIdInput, mId) as
              | { sweeperId: number; userId: number | null; name: string; email: string }
              | undefined)
          : (db
              .prepare(
                `SELECT sweeperId, userId, name, email FROM sweepers
                 WHERE managementId = ? AND (LOWER(name) = LOWER(?) OR LOWER(email) = LOWER(?))
                 LIMIT 1`
              )
              .get(mId, assignedSweeperInput, assignedSweeperInput) as
              | { sweeperId: number; userId: number | null; name: string; email: string }
              | undefined);

      if (!sweeper) {
        res.status(404).json({
          error:
            'Selected sweeper was not found in your management. Add the sweeper first in Sweeper Management.',
        });
        return;
      }
      if (!isSweeperInSupervisorScope(scope, sweeper.sweeperId)) {
        res.status(403).json({
          error: 'This sweeper is not assigned to your supervisor account.',
        });
        return;
      }

      const taskId = `TSK-${getNextCounter('next_task_seq')}`;
      const createdAt = new Date().toISOString();

      db.prepare(
        `INSERT INTO tasks (taskId, managementId, sweeperId, sweeperEmail, assignedSweeper, cleaningArea, taskDate, fromDate, toDate, description, priority, status, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Assigned', ?)`
      ).run(
        taskId,
        mId,
        sweeper.sweeperId,
        sweeper.email,
        sweeper.name,
        cleaningArea,
        taskDate,
        fromDate,
        toDate,
        description,
        priority,
        createdAt
      );

      // For Normal tasks, materialize daily attendance entries from From Date through To Date
      if (priority === 'Normal') {
        const insertAttendance = db.prepare(
          `INSERT INTO attendance (managementId, sweeperId, sweeperName, sweeperEmail, taskId, date, status, checkIn, checkOut, outApprovalStatus, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, 'Scheduled', NULL, NULL, 'Not Marked', ?)`
        );
        db.exec('BEGIN TRANSACTION');
        try {
          for (const dateStr of scheduledDates) {
            insertAttendance.run(
              mId,
              sweeper.sweeperId,
              sweeper.name,
              sweeper.email,
              taskId,
              dateStr,
              createdAt
            );
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      }

      const dateSummary =
        fromDate === toDate
          ? `on ${fromDate}`
          : `daily from ${fromDate} to ${toDate} (${scheduledDates.length} days)`;

      createNotification({
        managementId: mId,
        recipientUserId: sweeper.userId,
        recipientRole: 'Sweeper',
        type: priority === 'Urgent' ? 'urgent_cleaning' : 'task_assignment',
        title:
          priority === 'Urgent'
            ? `Urgent Cleaning Request: ${taskId}`
            : `New Daily Task Assigned: ${taskId}`,
        message: `${cleaningArea} ${dateSummary} — ${description}`,
      });

      logActivity(
        mId,
        `Assigned ${priority === 'Urgent' ? 'urgent ' : ''}task ${taskId} (${dateSummary}) to ${sweeper.name} (${sweeper.sweeperId})`,
        cleaningArea
      );

      const created = db
        .prepare('SELECT * FROM tasks WHERE taskId = ?')
        .get(taskId);
      res.status(201).json({ ok: true, data: created });
    }
  );

  // Sweeper takes assigned task -> automatically marks IN attendance for today
  app.post(
    '/api/tasks/:taskId/take',
    requireAuth,
    requireRole('Sweeper'),
    (req, res) => {
      const user = req.user!;
      const taskId = String(req.params.taskId || '').trim();

      const task = db
        .prepare('SELECT * FROM tasks WHERE taskId = ? AND LOWER(sweeperEmail) = LOWER(?)')
        .get(taskId, user.email) as
        | {
            id: number;
            taskId: string;
            managementId: string;
            sweeperId: number;
            assignedSweeper: string;
            sweeperEmail: string;
            cleaningArea: string;
            taskDate: string;
            fromDate: string | null;
            toDate: string | null;
            priority: 'Normal' | 'Urgent';
            status: string;
          }
        | undefined;

      if (!task) {
        res.status(404).json({ error: 'Assigned task not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const today = getTodayDateString();
      const currentTime = getCurrentTimeString();
      const startDate = task.fromDate || task.taskDate;
      const endDate = task.toDate || task.taskDate;
      const isMultiDayNormal =
        task.priority === 'Normal' && endDate > startDate;

      if (task.priority === 'Normal') {
        if (today < startDate) {
          res.status(400).json({
            error: `This task is scheduled to start on ${startDate}.`,
          });
          return;
        }
        if (today > endDate) {
          res.status(400).json({
            error: `This task schedule ended on ${endDate}.`,
          });
          return;
        }
      } else if (!['Pending', 'Assigned'].includes(task.status)) {
        res.status(400).json({ error: 'Task has already been started or completed.' });
        return;
      }

      const existingAttendance = db
        .prepare(
          'SELECT id, checkIn FROM attendance WHERE taskId = ? AND sweeperId = ? AND date = ? LIMIT 1'
        )
        .get(task.taskId, task.sweeperId, today) as
        | { id: number; checkIn: string | null }
        | undefined;

      if (existingAttendance?.checkIn) {
        res.status(400).json({
          error: isMultiDayNormal
            ? `Today's attendance (${today}) has already been started for this task.`
            : 'Task has already been started or completed.',
        });
        return;
      }

      db.prepare(
        "UPDATE tasks SET status = 'In Progress', takenAt = ? WHERE id = ?"
      ).run(nowIso, task.id);

      if (existingAttendance) {
        db.prepare(
          "UPDATE attendance SET status = 'Present', checkIn = ?, inApprovalStatus = 'Approved', outApprovalStatus = 'Not Marked' WHERE id = ?"
        ).run(currentTime, existingAttendance.id);
      } else {
        db.prepare(
          `INSERT INTO attendance (managementId, sweeperId, sweeperName, sweeperEmail, taskId, date, status, checkIn, checkOut, inApprovalStatus, outApprovalStatus, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, 'Present', ?, NULL, 'Approved', 'Not Marked', ?)`
        ).run(
          task.managementId,
          task.sweeperId,
          task.assignedSweeper,
          task.sweeperEmail,
          task.taskId,
          today,
          currentTime,
          nowIso
        );
      }

      db.prepare(
        "UPDATE gps_locations SET status = 'Active', lastUpdated = ? WHERE sweeperId = ?"
      ).run(nowIso, task.sweeperId);

      logActivity(
        task.managementId,
        `${task.assignedSweeper} started ${task.taskId} (${today}) — IN attendance approved at ${currentTime} & Live GPS activated`,
        task.cleaningArea
      );

      res.json({
        ok: true,
        gpsAutoStart: true,
        checkIn: currentTime,
        inApprovalStatus: 'Approved',
      });
    }
  );

  // Sweeper completes task -> automatically marks OUT attendance for today (Pending Supervisor/Admin manual approval)
  app.post(
    '/api/tasks/:taskId/complete',
    requireAuth,
    requireRole('Sweeper'),
    (req, res) => {
      const user = req.user!;
      const taskId = String(req.params.taskId || '').trim();

      const task = db
        .prepare('SELECT * FROM tasks WHERE taskId = ? AND LOWER(sweeperEmail) = LOWER(?)')
        .get(taskId, user.email) as
        | {
            id: number;
            taskId: string;
            managementId: string;
            sweeperId: number;
            assignedSweeper: string;
            sweeperEmail: string;
            cleaningArea: string;
            taskDate: string;
            fromDate: string | null;
            toDate: string | null;
            priority: 'Normal' | 'Urgent';
            status: string;
          }
        | undefined;

      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const today = getTodayDateString();
      const currentTime = getCurrentTimeString();
      const endDate = task.toDate || task.taskDate;

      const attendanceRow = db
        .prepare(
          'SELECT id, checkIn, checkOut FROM attendance WHERE taskId = ? AND sweeperId = ? AND date = ? LIMIT 1'
        )
        .get(task.taskId, task.sweeperId, today) as
        | { id: number; checkIn: string | null; checkOut: string | null }
        | undefined;

      if (!attendanceRow || !attendanceRow.checkIn) {
        res.status(400).json({
          error: 'You must take today’s task first before completing it.',
        });
        return;
      }

      if (attendanceRow.checkOut) {
        res.status(400).json({
          error: 'Today’s task has already been completed.',
        });
        return;
      }

      db.prepare(
        "UPDATE attendance SET checkOut = ?, outApprovalStatus = 'Pending Approval' WHERE id = ?"
      ).run(currentTime, attendanceRow.id);

      const nextTaskStatus =
        task.priority === 'Urgent' || today >= endDate
          ? 'Completed'
          : 'Assigned';

      db.prepare(
        'UPDATE tasks SET status = ?, completedAt = ? WHERE id = ?'
      ).run(nextTaskStatus, nowIso, task.id);

      createNotification({
        managementId: task.managementId,
        recipientRole: 'Admin',
        type: 'verification_update',
        title: `Task ${task.taskId} Completed (${today}) — Out Attendance Pending`,
        message: `${task.assignedSweeper} completed ${task.taskId} for ${today}. OUT attendance (${currentTime}) requires manual approval.`,
      });
      createNotification({
        managementId: task.managementId,
        recipientRole: 'Supervisor',
        type: 'verification_update',
        title: `Task ${task.taskId} Completed (${today}) — Out Attendance Pending`,
        message: `${task.assignedSweeper} completed ${task.taskId} for ${today}. OUT attendance (${currentTime}) requires manual approval.`,
      });

      const remainingActive = db
        .prepare(
          `SELECT t.id
           FROM tasks t
           LEFT JOIN attendance a
             ON a.taskId = t.taskId AND a.sweeperId = t.sweeperId AND a.date = ?
           WHERE t.sweeperId = ?
             AND t.id != ?
             AND ((a.checkIn IS NOT NULL AND a.checkOut IS NULL) OR (t.priority = 'Urgent' AND t.status = 'In Progress'))
           LIMIT 1`
        )
        .get(today, task.sweeperId, task.id) as { id: number } | undefined;

      const gpsAutoStop = !remainingActive;
      if (gpsAutoStop) {
        db.prepare(
          "UPDATE gps_locations SET status = 'Offline', lastUpdated = ? WHERE sweeperId = ?"
        ).run(nowIso, task.sweeperId);
      }

      logActivity(
        task.managementId,
        `${task.assignedSweeper} completed ${task.taskId} (${today}) — OUT attendance marked (${currentTime}, pending approval)${gpsAutoStop ? ' & Live GPS closed' : ''}`,
        task.cleaningArea
      );

      res.json({
        ok: true,
        gpsAutoStop,
        checkOut: currentTime,
      });
    }
  );

  app.patch(
    '/api/tasks/:taskId/verify',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/tasks'])) {
        res.status(403).json({
          error: 'You do not have permission to verify tasks.',
        });
        return;
      }

      const mId = req.user!.managementId;
      const taskId = String(req.params.taskId || '').trim();
      if (!mId) {
        res.status(400).json({ error: 'Management context required.' });
        return;
      }

      const task = db
        .prepare('SELECT * FROM tasks WHERE taskId = ? AND managementId = ?')
        .get(taskId, mId) as
        | {
            id: number;
            taskId: string;
            sweeperId: number;
            sweeperEmail: string;
            cleaningArea: string;
            status: string;
          }
        | undefined;

      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      if (!isSweeperInSupervisorScope(scope, task.sweeperId)) {
        res.status(403).json({
          error: 'This sweeper is not assigned to your supervisor account.',
        });
        return;
      }
      if (task.status !== 'Completed') {
        res.status(400).json({ error: 'Only completed tasks can be verified.' });
        return;
      }

      db.prepare(
        "UPDATE tasks SET status = 'Verified', verifiedAt = ?, verifiedBy = ? WHERE id = ?"
      ).run(new Date().toISOString(), req.user!.fullName, task.id);

      const sweeperUser = db
        .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
        .get(task.sweeperEmail) as { id: number } | undefined;

      if (sweeperUser) {
        createNotification({
          managementId: mId,
          recipientUserId: sweeperUser.id,
          recipientRole: 'Sweeper',
          type: 'verification_update',
          title: `Task ${task.taskId} Verified`,
          message: `${task.cleaningArea} was verified by ${req.user!.fullName}.`,
        });
      }

      logActivity(
        mId,
        `Verified task ${task.taskId} by ${req.user!.fullName}`,
        task.cleaningArea
      );

      res.json({ ok: true });
    }
  );

  // ============================================================================
  // Attendance Routes & Manual Out-Attendance Approval
  // ============================================================================
  app.get('/api/attendance', requireAuth, (req, res) => {
    const user = req.user!;
    const scope = getSupervisorScope(user);
    if (!hasSupervisorPageAccess(scope, ['/attendance'])) {
      res.status(403).json({
        error: 'You do not have access to Attendance Management.',
      });
      return;
    }

    const mId = user.managementId;
    if (!mId) {
      res.json({ connected: true, data: [] });
      return;
    }

    let rows: unknown[] = [];
    if (user.role === 'Sweeper') {
      rows = db
        .prepare(
          `SELECT a.id, a.managementId, a.sweeperId, a.sweeperName, a.sweeperEmail, a.taskId,
                  t.cleaningArea, t.priority, a.date, a.status, a.checkIn, a.checkOut,
                  a.inApprovalStatus, a.outApprovalStatus, a.approvedBy, a.approvedAt
           FROM attendance a
           LEFT JOIN tasks t ON t.taskId = a.taskId
           WHERE a.managementId = ? AND LOWER(a.sweeperEmail) = LOWER(?)
           ORDER BY a.date ASC, a.id DESC`
        )
        .all(mId, user.email);
    } else if (scope) {
      if (scope.assignedSweeperIds.length > 0) {
        const placeholders = scope.assignedSweeperIds.map(() => '?').join(',');
        rows = db
          .prepare(
            `SELECT a.id, a.managementId, a.sweeperId, a.sweeperName, a.sweeperEmail, a.taskId,
                    t.cleaningArea, t.priority, a.date, a.status, a.checkIn, a.checkOut,
                    a.inApprovalStatus, a.outApprovalStatus, a.approvedBy, a.approvedAt
             FROM attendance a
             LEFT JOIN tasks t ON t.taskId = a.taskId
             WHERE a.managementId = ? AND a.sweeperId IN (${placeholders})
             ORDER BY a.date ASC, a.id DESC`
          )
          .all(mId, ...scope.assignedSweeperIds);
      }
    } else {
      rows = db
        .prepare(
          `SELECT a.id, a.managementId, a.sweeperId, a.sweeperName, a.sweeperEmail, a.taskId,
                  t.cleaningArea, t.priority, a.date, a.status, a.checkIn, a.checkOut,
                  a.inApprovalStatus, a.outApprovalStatus, a.approvedBy, a.approvedAt
           FROM attendance a
           LEFT JOIN tasks t ON t.taskId = a.taskId
           WHERE a.managementId = ?
           ORDER BY a.date ASC, a.id DESC`
        )
        .all(mId);
    }

    res.json({ connected: true, data: rows });
  });

  app.patch(
    '/api/attendance/:id/approve-out',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/attendance'])) {
        res.status(403).json({
          error: 'You do not have permission to approve attendance.',
        });
        return;
      }

      const mId = req.user!.managementId;
      const attendanceId = Number(req.params.id);
      const decision =
        req.body?.decision === 'Rejected' ? 'Rejected' : 'Approved';

      if (!mId || !Number.isFinite(attendanceId)) {
        res.status(400).json({ error: 'Invalid attendance record ID.' });
        return;
      }

      const row = db
        .prepare('SELECT * FROM attendance WHERE id = ? AND managementId = ?')
        .get(attendanceId, mId) as
        | {
            id: number;
            sweeperId: number;
            sweeperName: string;
            sweeperEmail: string;
            taskId: string | null;
            date: string;
            checkOut: string | null;
          }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Attendance record not found.' });
        return;
      }
      if (!isSweeperInSupervisorScope(scope, row.sweeperId)) {
        res.status(403).json({
          error: 'This sweeper is not assigned to your supervisor account.',
        });
        return;
      }

      if (!row.checkOut) {
        res.status(400).json({
          error:
            'Out attendance cannot be approved before the sweeper completes the task and marks check-out.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        'UPDATE attendance SET outApprovalStatus = ?, approvedBy = ?, approvedAt = ? WHERE id = ?'
      ).run(decision, req.user!.fullName, nowIso, row.id);

      const sweeperUser = db
        .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
        .get(row.sweeperEmail) as { id: number } | undefined;

      if (sweeperUser) {
        createNotification({
          managementId: mId,
          recipientUserId: sweeperUser.id,
          recipientRole: 'Sweeper',
          type: 'verification_update',
          title: `Out Attendance ${decision}`,
          message: `Your check-out on ${row.date} (${row.checkOut}) was ${decision.toLowerCase()} by ${req.user!.fullName}.`,
        });
      }

      logActivity(
        mId,
        `${decision} OUT attendance for ${row.sweeperName} (ID: ${row.sweeperId})`,
        row.taskId || '-'
      );

      res.json({ ok: true });
    }
  );

  // ============================================================================
  // Cleaning Evidence Routes & Secure Photo Uploads
  // ============================================================================
  app.get('/api/uploads/:filename', requireAuth, (req, res) => {
    const filename = path.basename(String(req.params.filename || ''));
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  app.get('/api/evidence', requireAuth, (req, res) => {
    const user = req.user!;
    const scope = getSupervisorScope(user);
    if (!hasSupervisorPageAccess(scope, ['/cleaning-evidence'])) {
      res.status(403).json({
        error: 'You do not have access to Cleaning Evidence.',
      });
      return;
    }

    const mId = user.managementId;
    if (!mId) {
      res.json({ connected: true, data: [] });
      return;
    }

    let rows: unknown[] = [];
    if (user.role === 'Sweeper') {
      rows = db
        .prepare(
          `SELECT id, taskReference, sweeperId, associatedSweeper, sweeperEmail, assignedArea, submissionDateTime, beforePhotoPath, duringPhotoPath, afterPhotoPath, verificationStatus, verifiedBy
           FROM evidence
           WHERE managementId = ? AND LOWER(sweeperEmail) = LOWER(?)
           ORDER BY id DESC`
        )
        .all(mId, user.email);
    } else if (scope) {
      if (scope.assignedSweeperIds.length > 0) {
        const placeholders = scope.assignedSweeperIds.map(() => '?').join(',');
        rows = db
          .prepare(
            `SELECT id, taskReference, sweeperId, associatedSweeper, sweeperEmail, assignedArea, submissionDateTime, beforePhotoPath, duringPhotoPath, afterPhotoPath, verificationStatus, verifiedBy
             FROM evidence
             WHERE managementId = ? AND sweeperId IN (${placeholders})
             ORDER BY id DESC`
          )
          .all(mId, ...scope.assignedSweeperIds);
      }
    } else {
      rows = db
        .prepare(
          `SELECT id, taskReference, sweeperId, associatedSweeper, sweeperEmail, assignedArea, submissionDateTime, beforePhotoPath, duringPhotoPath, afterPhotoPath, verificationStatus, verifiedBy
           FROM evidence
           WHERE managementId = ?
           ORDER BY id DESC`
        )
        .all(mId);
    }

    res.json({ connected: true, data: rows });
  });

  app.post(
    '/api/evidence',
    requireAuth,
    upload.fields([
      { name: 'beforePhoto', maxCount: 1 },
      { name: 'duringPhoto', maxCount: 1 },
      { name: 'afterPhoto', maxCount: 1 },
    ]),
    (req, res) => {
      const user = req.user!;
      const mId = user.managementId;
      if (!mId) {
        res.status(400).json({
          error: 'You must belong to a management before submitting cleaning evidence.',
        });
        return;
      }

      const files = req.files as
        | Record<string, Express.Multer.File[]>
        | undefined;
      const beforeFile = files?.beforePhoto?.[0];
      const duringFile = files?.duringPhoto?.[0];
      const afterFile = files?.afterPhoto?.[0];

      const taskReference = String(req.body?.taskReference || '').trim();
      const associatedSweeper = String(
        req.body?.associatedSweeper || user.fullName
      ).trim();
      const assignedArea = String(req.body?.assignedArea || '').trim();
      const submissionDateTime = String(
        req.body?.submissionDateTime || new Date().toISOString()
      ).trim();

      if (
        !taskReference ||
        !associatedSweeper ||
        !assignedArea ||
        !beforeFile ||
        !duringFile ||
        !afterFile
      ) {
        res.status(400).json({
          error:
            'Task reference, sweeper, area, and all three photos (before, during, after) are required.',
        });
        return;
      }

      const sweeperRow = db
        .prepare(
          'SELECT sweeperId, email FROM sweepers WHERE managementId = ? AND (LOWER(email) = LOWER(?) OR LOWER(name) = LOWER(?)) LIMIT 1'
        )
        .get(mId, user.email, associatedSweeper) as
        | { sweeperId: number; email: string }
        | undefined;

      db.prepare(
        `INSERT INTO evidence (managementId, taskReference, sweeperId, associatedSweeper, sweeperEmail, assignedArea, submissionDateTime, beforePhotoPath, duringPhotoPath, afterPhotoPath, verificationStatus, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`
      ).run(
        mId,
        taskReference,
        sweeperRow ? sweeperRow.sweeperId : null,
        associatedSweeper,
        sweeperRow ? sweeperRow.email : user.email,
        assignedArea,
        submissionDateTime,
        `/api/uploads/${beforeFile.filename}`,
        `/api/uploads/${duringFile.filename}`,
        `/api/uploads/${afterFile.filename}`,
        new Date().toISOString()
      );

      createNotification({
        managementId: mId,
        recipientRole: 'Admin',
        type: 'verification_update',
        title: `New Evidence Uploaded: ${taskReference}`,
        message: `${associatedSweeper} submitted before/during/after photos for ${assignedArea}.`,
      });
      createNotification({
        managementId: mId,
        recipientRole: 'Supervisor',
        type: 'verification_update',
        title: `New Evidence Uploaded: ${taskReference}`,
        message: `${associatedSweeper} submitted before/during/after photos for ${assignedArea}.`,
      });

      logActivity(
        mId,
        `Submitted 3-photo evidence for ${taskReference}`,
        assignedArea
      );

      res.status(201).json({ ok: true });
    }
  );

  app.patch(
    '/api/evidence/:id/verify',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/cleaning-evidence'])) {
        res.status(403).json({
          error: 'You do not have permission to verify cleaning evidence.',
        });
        return;
      }

      const mId = req.user!.managementId;
      const evidenceId = Number(req.params.id);
      const status = req.body?.status === 'Rejected' ? 'Rejected' : 'Verified';

      if (!mId || !Number.isFinite(evidenceId)) {
        res.status(400).json({ error: 'Invalid evidence ID.' });
        return;
      }

      const row = db
        .prepare('SELECT * FROM evidence WHERE id = ? AND managementId = ?')
        .get(evidenceId, mId) as
        | {
            id: number;
            sweeperId: number | null;
            taskReference: string;
            sweeperEmail: string;
            assignedArea: string;
          }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Evidence record not found.' });
        return;
      }
      if (!isSweeperInSupervisorScope(scope, row.sweeperId)) {
        res.status(403).json({
          error: 'This sweeper is not assigned to your supervisor account.',
        });
        return;
      }

      db.prepare(
        'UPDATE evidence SET verificationStatus = ?, verifiedBy = ? WHERE id = ?'
      ).run(status, req.user!.fullName, row.id);

      const sweeperUser = db
        .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
        .get(row.sweeperEmail) as { id: number } | undefined;

      if (sweeperUser) {
        createNotification({
          managementId: mId,
          recipientUserId: sweeperUser.id,
          recipientRole: 'Sweeper',
          type: 'verification_update',
          title: `Evidence ${status}: ${row.taskReference}`,
          message: `Cleaning evidence for ${row.assignedArea} was ${status.toLowerCase()} by ${req.user!.fullName}.`,
        });
      }

      logActivity(
        mId,
        `Marked evidence ${row.taskReference} as ${status}`,
        row.assignedArea
      );

      res.json({ ok: true });
    }
  );

  // ============================================================================
  // GPS Tracking & Forecast Routes
  // ============================================================================
  interface GpsTrailPoint {
    lat: number;
    lng: number;
    timestamp: string;
  }

  function parseGpsTrail(raw: unknown): GpsTrailPoint[] {
    if (typeof raw !== 'string') return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (pt) =>
            pt &&
            Number.isFinite(Number(pt.lat)) &&
            Number.isFinite(Number(pt.lng))
        )
        .map((pt) => ({
          lat: Number(pt.lat),
          lng: Number(pt.lng),
          timestamp: String(pt.timestamp || ''),
        }));
    } catch {
      return [];
    }
  }

  app.get(
    '/api/gps/sweepers',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      const scope = getSupervisorScope(req.user!);
      if (!hasSupervisorPageAccess(scope, ['/gps-tracking'])) {
        res.status(403).json({
          error: 'You do not have access to GPS Tracking.',
        });
        return;
      }

      const mapConfigured = Boolean(
        process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.VITE_MAP_API_KEY
      );
      const mId = req.user!.managementId;
      if (!mId) {
        res.json({
          connected: true,
          mapConfigured,
          locations: [],
          totalSweepers: 0,
          message: 'Configure your Management Profile to track sweepers live.',
        });
        return;
      }

      let rawRows: Array<{
        sweeperId: number;
        sweeperName: string;
        assignedArea: string;
        latitude: number;
        longitude: number;
        accuracy: number | null;
        speed: number | null;
        trailJson: string;
        status: string;
        lastUpdated: string;
      }> = [];
      let totalSweepers = 0;

      if (scope) {
        totalSweepers = scope.assignedSweeperIds.length;
        if (scope.assignedSweeperIds.length > 0) {
          const placeholders = scope.assignedSweeperIds.map(() => '?').join(',');
          rawRows = db
            .prepare(
              `SELECT sweeperId, sweeperName, assignedArea, latitude, longitude, accuracy, speed, trailJson, status, lastUpdated
               FROM gps_locations
               WHERE managementId = ? AND sweeperId IN (${placeholders})
               ORDER BY lastUpdated DESC`
            )
            .all(mId, ...scope.assignedSweeperIds) as typeof rawRows;
        }
      } else {
        const countRow = db
          .prepare('SELECT COUNT(*) as total FROM sweepers WHERE managementId = ?')
          .get(mId) as { total: number };
        totalSweepers = Number(countRow?.total || 0);
        rawRows = db
          .prepare(
            `SELECT sweeperId, sweeperName, assignedArea, latitude, longitude, accuracy, speed, trailJson, status, lastUpdated
             FROM gps_locations
             WHERE managementId = ?
             ORDER BY lastUpdated DESC`
          )
          .all(mId) as typeof rawRows;
      }

      const nowMs = Date.now();
      const locations = rawRows.map((row) => {
        const updatedMs = row.lastUpdated ? Date.parse(row.lastUpdated) : 0;
        const isLive =
          row.status !== 'Offline' &&
          updatedMs > 0 &&
          nowMs - updatedMs <= 90_000;
        return {
          sweeperId: row.sweeperId,
          sweeperName: row.sweeperName,
          assignedArea: row.assignedArea,
          latitude: row.latitude,
          longitude: row.longitude,
          accuracy: row.accuracy,
          speed: row.speed,
          trail: parseGpsTrail(row.trailJson),
          status: row.status,
          isLive,
          lastUpdated: row.lastUpdated,
        };
      });

      res.json({
        connected: true,
        mapConfigured,
        totalSweepers,
        locations,
        message:
          locations.length > 0
            ? 'Live GPS telemetry connected.'
            : 'No sweepers are sharing GPS yet. Sweepers can tap Start Live GPS on their mobile dashboard.',
      });
    }
  );

  app.get(
    '/api/gps/my-status',
    requireAuth,
    requireRole('Sweeper'),
    (req, res) => {
      const user = req.user!;
      const sweeper = db
        .prepare(
          'SELECT sweeperId, managementId, name, assignedArea FROM sweepers WHERE userId = ? OR LOWER(email) = LOWER(?) ORDER BY id DESC LIMIT 1'
        )
        .get(user.id, user.email) as
        | {
            sweeperId: number;
            managementId: string;
            name: string;
            assignedArea: string;
          }
        | undefined;

      if (!sweeper) {
        res.json({
          ok: true,
          linked: false,
          location: null,
          activeTask: null,
          shouldAutoTrack: false,
        });
        return;
      }

      const row = db
        .prepare(
          'SELECT sweeperId, latitude, longitude, accuracy, status, lastUpdated FROM gps_locations WHERE sweeperId = ?'
        )
        .get(sweeper.sweeperId);

      const today = getTodayDateString();
      const activeTask = db
        .prepare(
          `SELECT t.taskId, t.cleaningArea, t.priority, t.takenAt
           FROM tasks t
           LEFT JOIN attendance a
             ON a.taskId = t.taskId AND a.sweeperId = t.sweeperId AND a.date = ?
           WHERE t.sweeperId = ?
             AND ((a.checkIn IS NOT NULL AND a.checkOut IS NULL) OR (t.priority = 'Urgent' AND t.status = 'In Progress'))
           ORDER BY t.id DESC
           LIMIT 1`
        )
        .get(today, sweeper.sweeperId) as
        | {
            taskId: string;
            cleaningArea: string;
            priority: string;
            takenAt: string | null;
          }
        | undefined;

      res.json({
        ok: true,
        linked: true,
        location: row || null,
        activeTask: activeTask || null,
        shouldAutoTrack: Boolean(activeTask),
      });
    }
  );

  app.post(
    '/api/gps/ping',
    requireAuth,
    requireRole('Sweeper'),
    (req, res) => {
      const user = req.user!;
      const sweeper = db
        .prepare(
          'SELECT sweeperId, managementId, name, assignedArea FROM sweepers WHERE userId = ? OR LOWER(email) = LOWER(?) ORDER BY id DESC LIMIT 1'
        )
        .get(user.id, user.email) as
        | {
            sweeperId: number;
            managementId: string;
            name: string;
            assignedArea: string;
          }
        | undefined;

      if (!sweeper) {
        res.status(400).json({
          error: 'Your account must be added to a management before sharing GPS location.',
        });
        return;
      }

      const allowedGpsStatuses = ['Active', 'On Duty', 'Idle', 'Offline'];
      const rawStatus = String(req.body?.status || 'Active').trim();
      const status = allowedGpsStatuses.includes(rawStatus) ? rawStatus : 'Active';
      const nowIso = new Date().toISOString();

      if (status === 'Offline') {
        db.prepare(
          "UPDATE gps_locations SET status = 'Offline', lastUpdated = ? WHERE sweeperId = ?"
        ).run(nowIso, sweeper.sweeperId);
        res.json({ ok: true, status: 'Offline', lastUpdated: nowIso });
        return;
      }

      const latitude = Number(req.body?.latitude);
      const longitude = Number(req.body?.longitude);
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        res.status(400).json({
          error: 'Valid latitude and longitude coordinates are required.',
        });
        return;
      }

      const accuracy = Number.isFinite(Number(req.body?.accuracy))
        ? Math.round(Number(req.body.accuracy))
        : null;
      const speed = Number.isFinite(Number(req.body?.speed))
        ? Number(req.body.speed)
        : null;

      const existing = db
        .prepare('SELECT trailJson FROM gps_locations WHERE sweeperId = ?')
        .get(sweeper.sweeperId) as { trailJson?: string } | undefined;

      const trail = parseGpsTrail(existing?.trailJson);
      const lastPoint = trail[trail.length - 1];
      const movedEnough =
        !lastPoint ||
        Math.abs(lastPoint.lat - latitude) >= 0.00004 ||
        Math.abs(lastPoint.lng - longitude) >= 0.00004 ||
        Date.now() - Date.parse(lastPoint.timestamp || '0') >= 60_000;

      if (movedEnough) {
        trail.push({ lat: latitude, lng: longitude, timestamp: nowIso });
      }
      const trimmedTrail = trail.slice(-30);

      db.prepare(
        `INSERT INTO gps_locations (managementId, sweeperId, sweeperName, assignedArea, latitude, longitude, accuracy, speed, trailJson, status, lastUpdated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(sweeperId) DO UPDATE SET
           managementId = excluded.managementId,
           sweeperName = excluded.sweeperName,
           assignedArea = excluded.assignedArea,
           latitude = excluded.latitude,
           longitude = excluded.longitude,
           accuracy = excluded.accuracy,
           speed = excluded.speed,
           trailJson = excluded.trailJson,
           status = excluded.status,
           lastUpdated = excluded.lastUpdated`
      ).run(
        sweeper.managementId,
        sweeper.sweeperId,
        sweeper.name,
        sweeper.assignedArea,
        latitude,
        longitude,
        accuracy,
        speed,
        JSON.stringify(trimmedTrail),
        status,
        nowIso
      );

      res.json({
        ok: true,
        location: {
          sweeperId: sweeper.sweeperId,
          sweeperName: sweeper.name,
          assignedArea: sweeper.assignedArea,
          latitude,
          longitude,
          accuracy,
          speed,
          status,
          lastUpdated: nowIso,
        },
      });
    }
  );

  app.get(
    '/api/forecast',
    requireAuth,
    requireRole('Admin', 'Supervisor'),
    (req, res) => {
      if (req.user!.role === 'Supervisor') {
        const scope = getSupervisorScope(req.user!);
        if (!scope || !hasSupervisorPageAccess(scope, ['/cleaning-forecast'])) {
          res.status(403).json({
            error: 'You do not have access to Cleaning Forecast.',
          });
          return;
        }
      }

      const mId = req.user!.managementId;
      if (!mId) {
        res.json({
          connected: true,
          areaForecasts: [],
          dailyForecast: [],
          summary: null,
          message: 'Set up your Management Profile to view area forecasts.',
        });
        return;
      }

      const areas = db
        .prepare('SELECT areaId, areaName FROM areas WHERE managementId = ?')
        .all(mId) as Array<{ areaId: string; areaName: string }>;

      const tasks = db
        .prepare(
          'SELECT cleaningArea, taskDate, fromDate, toDate, priority, status FROM tasks WHERE managementId = ?'
        )
        .all(mId) as Array<{
        cleaningArea: string;
        taskDate: string;
        fromDate: string | null;
        toDate: string | null;
        priority: string;
        status: string;
      }>;

      if (areas.length === 0 && tasks.length === 0) {
        res.json({
          connected: true,
          areaForecasts: [],
          dailyForecast: [],
          summary: null,
          message:
            'Add cleaning areas and tasks to generate 7-day workload schedules.',
        });
        return;
      }

      const dailyForecast = Array.from({ length: 7 }, (_, offset) => {
        const d = new Date();
        d.setDate(d.getDate() + offset);
        const dateStr = d.toISOString().slice(0, 10);
        const dayTasks = tasks.filter((t) => {
          const start = t.fromDate || t.taskDate;
          const end = t.toDate || t.taskDate;
          return dateStr >= start && dateStr <= end;
        });
        const hasUrgent = dayTasks.some((t) => t.priority === 'Urgent');
        return {
          date: dateStr,
          workload: `${dayTasks.length} tasks`,
          priority: hasUrgent
            ? 'High'
            : dayTasks.length > 0
              ? 'Medium'
              : 'Low',
        };
      });

      const areaForecasts = areas.map((area) => {
        const areaTasks = tasks.filter(
          (t) =>
            t.cleaningArea.toLowerCase() === area.areaName.toLowerCase() ||
            t.cleaningArea.toLowerCase() === area.areaId.toLowerCase()
        );
        const urgentCount = areaTasks.filter((t) => t.priority === 'Urgent').length;
        const priority =
          urgentCount > 0 ? 'High' : areaTasks.length >= 2 ? 'Medium' : 'Low';
        return {
          areaId: area.areaId,
          areaName: area.areaName,
          outlook: `${areaTasks.length} scheduled task${areaTasks.length === 1 ? '' : 's'}`,
          priority,
        };
      });

      res.json({
        connected: true,
        areaForecasts,
        dailyForecast,
        summary: `${areas.length} cleaning area(s) and ${tasks.length} task(s) tracked for the next 7 days.`,
      });
    }
  );

  // ============================================================================
  // Notification Center Routes
  // ============================================================================
  app.get('/api/notifications', requireAuth, (req, res) => {
    const user = req.user!;
    const rows = db
      .prepare(
        `SELECT id, type, title, message, read, timestamp
         FROM notifications
         WHERE recipientUserId = ?
            OR (managementId IS NOT NULL AND managementId = ? AND recipientRole = ? AND recipientUserId IS NULL)
         ORDER BY id DESC
         LIMIT 50`
      )
      .all(user.id, user.managementId || '', user.role)
      .map((row: Record<string, unknown>) => ({
        ...row,
        read: Boolean(row.read),
      }));

    res.json({ connected: true, data: rows });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }

    db.prepare(
      `UPDATE notifications
       SET read = 1
       WHERE id = ?
         AND (recipientUserId = ? OR (managementId = ? AND recipientRole = ? AND recipientUserId IS NULL))`
    ).run(id, user.id, user.managementId || '', user.role);

    res.json({ ok: true });
  });

  app.patch('/api/notifications/read-all', requireAuth, (req, res) => {
    const user = req.user!;
    db.prepare(
      `UPDATE notifications
       SET read = 1
       WHERE recipientUserId = ?
          OR (managementId = ? AND recipientRole = ? AND recipientUserId IS NULL)`
    ).run(user.id, user.managementId || '', user.role);

    res.json({ ok: true });
  });

  // ============================================================================
  // CCTV Cameras & Admin Autopilot Live Garbage Detection Routes
  // ============================================================================
  interface CctvCameraRow {
    id: number;
    managementId: string;
    cameraId: string;
    name: string;
    location: string;
    cameraType: string;
    streamUrl: string | null;
    cameraToken: string;
    status: string;
    lastScanAt: string | null;
    lastDetectionAt: string | null;
    lastDetectionSummary: string | null;
    lastFramePath: string | null;
    createdAt: string;
  }

  interface LiveCctvFrame {
    buffer: Buffer;
    mimeType: string;
    updatedAt: string;
  }

  const liveCctvFrames = new Map<string, LiveCctvFrame>();

  function setLiveCctvFrame(
    managementId: string,
    cameraId: string,
    frame: LiveCctvFrame
  ) {
    const key = `${managementId}:${cameraId.toUpperCase()}`;
    if (!liveCctvFrames.has(key) && liveCctvFrames.size >= 200) {
      const oldestKey = liveCctvFrames.keys().next().value;
      if (oldestKey) liveCctvFrames.delete(oldestKey);
    }
    liveCctvFrames.set(key, frame);
  }

  function isAutopilotEnabled(managementId: string): boolean {
    const row = db
      .prepare('SELECT enabled FROM autopilot_settings WHERE managementId = ?')
      .get(managementId) as { enabled: number } | undefined;
    return Boolean(row?.enabled);
  }

  function verifyPublicCameraToken(
    managementId: string,
    cameraId: string,
    providedToken: string
  ): CctvCameraRow | null {
    if (!managementId || !cameraId || !providedToken) return null;
    const camera = db
      .prepare(
        'SELECT * FROM cctv_cameras WHERE managementId = ? AND UPPER(cameraId) = UPPER(?) LIMIT 1'
      )
      .get(managementId, cameraId) as CctvCameraRow | undefined;

    if (!camera || !camera.cameraToken) return null;
    const expectedBuf = Buffer.from(camera.cameraToken, 'utf8');
    const providedBuf = Buffer.from(providedToken.trim(), 'utf8');
    if (expectedBuf.length !== providedBuf.length) return null;
    if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) return null;
    return camera;
  }

  function selectBestSweeperForLocation(managementId: string, location: string) {
    const sweepers = db
      .prepare(
        `SELECT s.sweeperId, s.userId, s.name, s.email, s.assignedArea, s.employmentStatus,
                (SELECT COUNT(*) FROM tasks t
                 WHERE t.managementId = s.managementId
                   AND t.sweeperId = s.sweeperId
                   AND t.status IN ('Pending', 'Assigned', 'In Progress')) AS openTasks
         FROM sweepers s
         WHERE s.managementId = ?`
      )
      .all(managementId) as Array<{
      sweeperId: number;
      userId: number | null;
      name: string;
      email: string;
      assignedArea: string;
      employmentStatus: string;
      openTasks: number;
    }>;

    if (sweepers.length === 0) return null;

    const normLoc = location.trim().toLowerCase();
    const activePool = sweepers.filter((s) => s.employmentStatus === 'Active');
    const pool = activePool.length > 0 ? activePool : sweepers;

    const scored = pool.map((s) => {
      const area = (s.assignedArea || '').trim().toLowerCase();
      let matchScore = 0;
      if (area && normLoc) {
        if (area === normLoc) {
          matchScore = 3;
        } else if (area.includes(normLoc) || normLoc.includes(area)) {
          matchScore = 2;
        } else {
          const locWords = normLoc.split(/\s+/).filter((w) => w.length >= 3);
          if (locWords.some((w) => area.includes(w))) {
            matchScore = 1;
          }
        }
      }
      return { sweeper: s, matchScore };
    });

    scored.sort((a, b) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      if (a.sweeper.openTasks !== b.sweeper.openTasks) {
        return a.sweeper.openTasks - b.sweeper.openTasks;
      }
      return a.sweeper.sweeperId - b.sweeper.sweeperId;
    });

    return scored[0].sweeper;
  }

  function removeUploadedFileQuietly(filePath?: string) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore cleanup failures
    }
  }

  async function processCctvFrameScan(params: {
    camera: CctvCameraRow;
    file: Express.Multer.File;
  }) {
    const { camera, file } = params;
    const nowIso = new Date().toISOString();
    const today = getTodayDateString();

    let detection: GarbageDetectionResult;
    try {
      const buffer = fs.readFileSync(file.path);
      setLiveCctvFrame(camera.managementId, camera.cameraId, {
        buffer,
        mimeType: file.mimetype || 'image/jpeg',
        updatedAt: nowIso,
      });
      detection = await analyzeCctvFrameForGarbage(buffer, file.mimetype);
    } catch (err) {
      removeUploadedFileQuietly(file.path);
      throw err;
    }

    if (!detection.garbageDetected) {
      removeUploadedFileQuietly(file.path);
      const nextStatus = isAutopilotEnabled(camera.managementId)
        ? 'Scanning Live'
        : 'Standby';
      db.prepare(
        `UPDATE cctv_cameras
         SET lastScanAt = ?, status = ?, lastDetectionSummary = ?
         WHERE id = ?`
      ).run(nowIso, nextStatus, detection.summary, camera.id);

      return {
        garbageDetected: false,
        detection,
        assignedTask: null,
      };
    }

    const snapshotPath = `/api/uploads/${file.filename}`;
    db.prepare(
      `UPDATE cctv_cameras
       SET lastScanAt = ?, lastDetectionAt = ?, status = 'Alert Detected', lastDetectionSummary = ?, lastFramePath = ?
       WHERE id = ?`
    ).run(
      nowIso,
      nowIso,
      `${detection.wasteType}: ${detection.summary}`,
      snapshotPath,
      camera.id
    );

    const existingOpenTask = db
      .prepare(
        `SELECT taskId, sweeperId, assignedSweeper, cleaningArea, priority, status
         FROM tasks
         WHERE managementId = ?
           AND taskDate = ?
           AND priority = 'Urgent'
           AND status IN ('Pending', 'Assigned', 'In Progress')
           AND description LIKE ?
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(camera.managementId, today, `%[${camera.cameraId}]%`) as
      | {
          taskId: string;
          sweeperId: number;
          assignedSweeper: string;
          cleaningArea: string;
          priority: string;
          status: string;
        }
      | undefined;

    let assignedTask: {
      taskId: string;
      sweeperId: number;
      assignedSweeper: string;
      cleaningArea: string;
      priority: string;
      reusedExisting?: boolean;
    } | null = null;

    if (existingOpenTask) {
      assignedTask = {
        taskId: existingOpenTask.taskId,
        sweeperId: existingOpenTask.sweeperId,
        assignedSweeper: existingOpenTask.assignedSweeper,
        cleaningArea: existingOpenTask.cleaningArea,
        priority: existingOpenTask.priority,
        reusedExisting: true,
      };
    } else {
      const chosenSweeper = selectBestSweeperForLocation(
        camera.managementId,
        camera.location
      );

      if (chosenSweeper) {
        const taskId = `TSK-${getNextCounter('next_task_seq')}`;
        const description = `[${camera.cameraId}] Autopilot CCTV (${camera.name}): ${detection.wasteType} — ${detection.summary}`;

        db.prepare(
          `INSERT INTO tasks (taskId, managementId, sweeperId, sweeperEmail, assignedSweeper, cleaningArea, taskDate, fromDate, toDate, description, priority, status, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Urgent', 'Assigned', ?)`
        ).run(
          taskId,
          camera.managementId,
          chosenSweeper.sweeperId,
          chosenSweeper.email,
          chosenSweeper.name,
          camera.location,
          today,
          today,
          today,
          description,
          nowIso
        );

        createNotification({
          managementId: camera.managementId,
          recipientUserId: chosenSweeper.userId,
          recipientRole: 'Sweeper',
          type: 'urgent_cleaning',
          title: `Urgent CCTV Cleanup: ${taskId}`,
          message: `${camera.name} (${camera.location}) detected ${detection.wasteType}. Urgent task assigned automatically.`,
        });

        createNotification({
          managementId: camera.managementId,
          recipientRole: 'Admin',
          type: 'urgent_cleaning',
          title: `Autopilot Urgent Dispatch: ${taskId}`,
          message: `${camera.name} (${camera.location}) detected ${detection.wasteType} (${detection.confidence}). Assigned to ${chosenSweeper.name} (ID ${chosenSweeper.sweeperId}).`,
        });

        createNotification({
          managementId: camera.managementId,
          recipientRole: 'Supervisor',
          type: 'urgent_cleaning',
          title: `Autopilot CCTV Alert: ${camera.location}`,
          message: `${detection.wasteType} detected at ${camera.location}. Urgent task ${taskId} assigned to ${chosenSweeper.name}.`,
        });

        logActivity(
          camera.managementId,
          `Autopilot CCTV ${camera.cameraId} detected ${detection.wasteType} — Urgent task ${taskId} assigned to ${chosenSweeper.name} (${chosenSweeper.sweeperId})`,
          camera.location
        );

        assignedTask = {
          taskId,
          sweeperId: chosenSweeper.sweeperId,
          assignedSweeper: chosenSweeper.name,
          cleaningArea: camera.location,
          priority: 'Urgent',
        };
      } else {
        createNotification({
          managementId: camera.managementId,
          recipientRole: 'Admin',
          type: 'urgent_cleaning',
          title: `CCTV Garbage Alert: ${camera.location}`,
          message: `${camera.name} detected ${detection.wasteType}, but no sweepers are added to your management yet.`,
        });

        logActivity(
          camera.managementId,
          `Autopilot CCTV ${camera.cameraId} detected ${detection.wasteType} (no sweepers available to assign)`,
          camera.location
        );
      }
    }

    db.prepare(
      `INSERT INTO cctv_detections (managementId, cameraId, cameraName, location, garbageDetected, confidence, summary, snapshotPath, assignedTaskId, assignedSweeperId, assignedSweeperName, detectedAt)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      camera.managementId,
      camera.cameraId,
      camera.name,
      camera.location,
      detection.confidence,
      `${detection.wasteType} — ${detection.summary}`,
      snapshotPath,
      assignedTask ? assignedTask.taskId : null,
      assignedTask ? assignedTask.sweeperId : null,
      assignedTask ? assignedTask.assignedSweeper : null,
      nowIso
    );

    return {
      garbageDetected: true,
      detection,
      snapshotPath,
      assignedTask,
    };
  }

  app.get('/api/cctv/autopilot', requireAuth, requireRole('Admin'), (req, res) => {
    const mId = req.user!.managementId;
    if (!mId) {
      res.json({ connected: true, enabled: false, updatedAt: null, updatedBy: null });
      return;
    }
    const row = db
      .prepare('SELECT enabled, updatedAt, updatedBy FROM autopilot_settings WHERE managementId = ?')
      .get(mId) as { enabled: number; updatedAt: string; updatedBy: string | null } | undefined;

    res.json({
      connected: true,
      enabled: Boolean(row?.enabled),
      updatedAt: row?.updatedAt || null,
      updatedBy: row?.updatedBy || null,
    });
  });

  app.patch('/api/cctv/autopilot', requireAuth, requireRole('Admin'), (req, res) => {
    const mId = req.user!.managementId;
    if (!mId) {
      res.status(400).json({
        error: 'Please configure your Management Profile before enabling Autopilot.',
      });
      return;
    }

    const enabled = Boolean(req.body?.enabled);
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO autopilot_settings (managementId, enabled, updatedAt, updatedBy)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(managementId) DO UPDATE SET
         enabled = excluded.enabled,
         updatedAt = excluded.updatedAt,
         updatedBy = excluded.updatedBy`
    ).run(mId, enabled ? 1 : 0, nowIso, req.user!.fullName);

    db.prepare(
      `UPDATE cctv_cameras
       SET status = ?
       WHERE managementId = ?`
    ).run(enabled ? 'Scanning Live' : 'Standby', mId);

    logActivity(
      mId,
      `Admin ${req.user!.fullName} turned ${enabled ? 'ON' : 'OFF'} CCTV Autopilot`,
      'All CCTV Zones'
    );

    res.json({ ok: true, enabled, updatedAt: nowIso });
  });

  app.get('/api/cctv/cameras', requireAuth, requireRole('Admin'), (req, res) => {
    const mId = req.user!.managementId;
    if (!mId) {
      res.json({ connected: true, autopilotEnabled: false, data: [] });
      return;
    }

    const autopilotEnabled = isAutopilotEnabled(mId);
    const nowMs = Date.now();
    const rows = db
      .prepare(
        `SELECT id, managementId, cameraId, name, location, cameraType, streamUrl, cameraToken, status, lastScanAt, lastDetectionAt, lastDetectionSummary, lastFramePath, createdAt
         FROM cctv_cameras
         WHERE managementId = ?
         ORDER BY id DESC`
      )
      .all(mId) as unknown as CctvCameraRow[];

    const data = rows.map((cam) => {
      const liveFrame = liveCctvFrames.get(
        `${mId}:${cam.cameraId.toUpperCase()}`
      );
      const liveFrameMs = liveFrame ? Date.parse(liveFrame.updatedAt) : 0;
      const livePreviewActive =
        liveFrameMs > 0 && nowMs - liveFrameMs <= 12_000;
      const lastScanMs = cam.lastScanAt ? Date.parse(cam.lastScanAt) : 0;
      const liveScanning =
        autopilotEnabled &&
        ((lastScanMs > 0 && nowMs - lastScanMs <= 20_000) || livePreviewActive);
      return {
        ...cam,
        hasLiveFrame: Boolean(liveFrame),
        livePreviewActive,
        liveFrameUpdatedAt: liveFrame?.updatedAt || null,
        liveScanning,
      };
    });

    res.json({ connected: true, autopilotEnabled, data });
  });

  app.get(
    '/api/cctv/cameras/:cameraId/live-frame',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const mId = req.user!.managementId;
      const cameraId = String(req.params.cameraId || '').trim().toUpperCase();
      if (!mId || !cameraId) {
        res.status(400).json({ error: 'Invalid camera request.' });
        return;
      }

      const camera = db
        .prepare(
          'SELECT cameraId FROM cctv_cameras WHERE managementId = ? AND UPPER(cameraId) = UPPER(?) LIMIT 1'
        )
        .get(mId, cameraId) as { cameraId: string } | undefined;

      if (!camera) {
        res.status(404).json({ error: 'CCTV camera not found.' });
        return;
      }

      const liveFrame = liveCctvFrames.get(
        `${mId}:${camera.cameraId.toUpperCase()}`
      );
      if (!liveFrame) {
        res.status(404).json({ error: 'No live frame streamed yet.' });
        return;
      }

      res.setHeader('Content-Type', liveFrame.mimeType || 'image/jpeg');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Live-Updated-At', liveFrame.updatedAt);
      res.send(liveFrame.buffer);
    }
  );

  app.post('/api/cctv/cameras', requireAuth, requireRole('Admin'), (req, res) => {
    const mId = req.user!.managementId;
    if (!mId) {
      res.status(400).json({
        error: 'Please configure your Management Profile before adding CCTV cameras.',
      });
      return;
    }

    const name = String(req.body?.name || '').trim();
    const location = String(req.body?.location || '').trim();
    const cameraId = String(req.body?.cameraId || '')
      .trim()
      .toUpperCase();
    const cameraType =
      req.body?.cameraType === 'Hardware CCTV'
        ? 'Hardware CCTV'
        : 'External Mobile';
    const rawStreamUrl = String(req.body?.streamUrl || '').trim();

    if (!name || !location || !cameraId) {
      res.status(400).json({
        error: 'CCTV Name, Location, and CCTV ID are required.',
      });
      return;
    }

    if (!/^[A-Z0-9_-]{2,32}$/.test(cameraId)) {
      res.status(400).json({
        error: 'CCTV ID must be 2–32 characters using letters, numbers, dashes, or underscores.',
      });
      return;
    }

    if (rawStreamUrl) {
      try {
        const parsed = new URL(rawStreamUrl);
        if (!['http:', 'https:', 'rtsp:'].includes(parsed.protocol)) {
          res.status(400).json({
            error: 'Stream URL must use http://, https://, or rtsp://.',
          });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Please enter a valid Stream URL.' });
        return;
      }
    }

    const duplicate = db
      .prepare(
        'SELECT id FROM cctv_cameras WHERE managementId = ? AND UPPER(cameraId) = UPPER(?)'
      )
      .get(mId, cameraId);
    if (duplicate) {
      res.status(409).json({
        error: `A CCTV camera with ID ${cameraId} already exists in your management.`,
      });
      return;
    }

    const cameraToken = crypto.randomBytes(18).toString('hex');
    const createdAt = new Date().toISOString();
    const autopilotEnabled = isAutopilotEnabled(mId);
    const initialStatus = autopilotEnabled ? 'Scanning Live' : 'Standby';

    db.prepare(
      `INSERT INTO cctv_cameras (managementId, cameraId, name, location, cameraType, streamUrl, cameraToken, status, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      mId,
      cameraId,
      name,
      location,
      cameraType,
      rawStreamUrl || null,
      cameraToken,
      initialStatus,
      createdAt
    );

    logActivity(
      mId,
      `Added ${cameraType} camera ${name} (${cameraId})`,
      location
    );

    const created = db
      .prepare('SELECT * FROM cctv_cameras WHERE managementId = ? AND cameraId = ?')
      .get(mId, cameraId);

    res.status(201).json({ ok: true, data: created });
  });

  app.delete(
    '/api/cctv/cameras/:cameraId',
    requireAuth,
    requireRole('Admin'),
    (req, res) => {
      const mId = req.user!.managementId;
      const cameraId = String(req.params.cameraId || '').trim().toUpperCase();
      if (!mId || !cameraId) {
        res.status(400).json({ error: 'Invalid camera request.' });
        return;
      }

      const existing = db
        .prepare(
          'SELECT id, name, location FROM cctv_cameras WHERE managementId = ? AND UPPER(cameraId) = UPPER(?)'
        )
        .get(mId, cameraId) as
        | { id: number; name: string; location: string }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'CCTV camera not found.' });
        return;
      }

      db.prepare('DELETE FROM cctv_cameras WHERE id = ?').run(existing.id);
      liveCctvFrames.delete(`${mId}:${cameraId.toUpperCase()}`);
      logActivity(
        mId,
        `Removed CCTV camera ${existing.name} (${cameraId})`,
        existing.location
      );

      res.json({ ok: true });
    }
  );

  app.get('/api/cctv/detections', requireAuth, requireRole('Admin'), (req, res) => {
    const mId = req.user!.managementId;
    if (!mId) {
      res.json({ connected: true, data: [] });
      return;
    }

    const rows = db
      .prepare(
        `SELECT id, managementId, cameraId, cameraName, location, garbageDetected, confidence, summary, snapshotPath, assignedTaskId, assignedSweeperId, assignedSweeperName, detectedAt
         FROM cctv_detections
         WHERE managementId = ?
         ORDER BY id DESC
         LIMIT 30`
      )
      .all(mId)
      .map((row: Record<string, unknown>) => ({
        ...row,
        garbageDetected: Boolean(row.garbageDetected),
      }));

    res.json({ connected: true, data: rows });
  });

  app.post(
    '/api/cctv/cameras/:cameraId/scan-frame',
    requireAuth,
    requireRole('Admin'),
    upload.single('frame'),
    async (req, res) => {
      const mId = req.user!.managementId;
      const cameraId = String(req.params.cameraId || '').trim().toUpperCase();
      const file = req.file;

      if (!mId || !cameraId) {
        removeUploadedFileQuietly(file?.path);
        res.status(400).json({ error: 'Invalid CCTV camera request.' });
        return;
      }
      if (!file) {
        res.status(400).json({ error: 'Camera frame image is required.' });
        return;
      }

      const camera = db
        .prepare(
          'SELECT * FROM cctv_cameras WHERE managementId = ? AND UPPER(cameraId) = UPPER(?) LIMIT 1'
        )
        .get(mId, cameraId) as CctvCameraRow | undefined;

      if (!camera) {
        removeUploadedFileQuietly(file.path);
        res.status(404).json({ error: 'CCTV camera not found.' });
        return;
      }

      try {
        const result = await processCctvFrameScan({ camera, file });
        res.json({ ok: true, ...result });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to analyze CCTV frame.';
        const statusCode = msg.includes('GEMINI_API_KEY') ? 503 : 502;
        res.status(statusCode).json({ error: msg });
      }
    }
  );

  // Public Token-Verified External Mobile Camera Endpoints
  app.get('/api/cctv/public/status', (req, res) => {
    const managementId = String(req.query.m || '').trim().toUpperCase();
    const cameraId = String(req.query.cameraId || '').trim().toUpperCase();
    const token = String(req.query.token || '').trim();

    const camera = verifyPublicCameraToken(managementId, cameraId, token);
    if (!camera) {
      res.status(403).json({
        error: 'Invalid or expired CCTV camera link. Ask your Admin for a valid camera URL.',
      });
      return;
    }

    const autopilotEnabled = isAutopilotEnabled(camera.managementId);
    const management = db
      .prepare('SELECT managementName FROM managements WHERE managementId = ?')
      .get(camera.managementId) as { managementName: string } | undefined;

    res.json({
      ok: true,
      autopilotEnabled,
      camera: {
        cameraId: camera.cameraId,
        managementId: camera.managementId,
        managementName: management?.managementName || camera.managementId,
        name: camera.name,
        location: camera.location,
        cameraType: camera.cameraType,
        status: autopilotEnabled ? 'Scanning Live' : 'Standby',
        lastScanAt: camera.lastScanAt,
        lastDetectionAt: camera.lastDetectionAt,
        lastDetectionSummary: camera.lastDetectionSummary,
      },
    });
  });

  app.post(
    '/api/cctv/public/live-frame',
    liveFrameUpload.single('frame'),
    (req, res) => {
      const managementId = String(
        req.body?.managementId || req.query.m || ''
      )
        .trim()
        .toUpperCase();
      const cameraId = String(
        req.body?.cameraId || req.query.cameraId || ''
      )
        .trim()
        .toUpperCase();
      const token = String(req.body?.token || req.query.token || '').trim();
      const file = req.file;

      const camera = verifyPublicCameraToken(managementId, cameraId, token);
      if (!camera) {
        res.status(403).json({
          error: 'Invalid or expired CCTV camera link.',
        });
        return;
      }

      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Live frame image is required.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const autopilotEnabled = isAutopilotEnabled(camera.managementId);

      setLiveCctvFrame(camera.managementId, camera.cameraId, {
        buffer: file.buffer,
        mimeType: file.mimetype || 'image/jpeg',
        updatedAt: nowIso,
      });

      db.prepare(
        `UPDATE cctv_cameras
         SET lastScanAt = ?, status = ?
         WHERE id = ?`
      ).run(
        nowIso,
        autopilotEnabled ? 'Scanning Live' : 'Live Preview',
        camera.id
      );

      res.json({
        ok: true,
        autopilotEnabled,
        updatedAt: nowIso,
      });
    }
  );

  app.post(
    '/api/cctv/public/scan',
    upload.single('frame'),
    async (req, res) => {
      const managementId = String(
        req.body?.managementId || req.query.m || ''
      )
        .trim()
        .toUpperCase();
      const cameraId = String(
        req.body?.cameraId || req.query.cameraId || ''
      )
        .trim()
        .toUpperCase();
      const token = String(req.body?.token || req.query.token || '').trim();
      const file = req.file;

      const camera = verifyPublicCameraToken(managementId, cameraId, token);
      if (!camera) {
        removeUploadedFileQuietly(file?.path);
        res.status(403).json({
          error: 'Invalid or expired CCTV camera link.',
        });
        return;
      }

      if (!file) {
        res.status(400).json({ error: 'Camera frame image is required.' });
        return;
      }

      const autopilotEnabled = isAutopilotEnabled(camera.managementId);
      const isTestUpload = String(req.body?.isTestUpload || '') === '1';

      if (!autopilotEnabled && !isTestUpload) {
        removeUploadedFileQuietly(file.path);
        db.prepare(
          "UPDATE cctv_cameras SET status = 'Standby' WHERE id = ?"
        ).run(camera.id);
        res.json({
          ok: true,
          skipped: true,
          autopilotEnabled: false,
          message: 'Admin Autopilot is currently Standby.',
        });
        return;
      }

      try {
        const result = await processCctvFrameScan({ camera, file });
        res.json({
          ok: true,
          skipped: false,
          autopilotEnabled,
          testUpload: isTestUpload,
          ...result,
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to analyze live camera frame.';
        const statusCode = msg.includes('GEMINI_API_KEY') ? 503 : 502;
        res.status(statusCode).json({ error: msg });
      }
    }
  );

  // ============================================================================
  // Vite / Static Frontend Serving
  // ============================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`CleanCity AI server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
        // Ignore if already closed
      }
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();
