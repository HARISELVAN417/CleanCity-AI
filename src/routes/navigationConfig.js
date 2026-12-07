import {
  Building2,
  CalendarCheck,
  Camera,
  ClipboardList,
  LayoutDashboard,
  MapPin,
  MapPinned,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { USER_ROLES } from '../firebase/authService.js';

export const SUPERVISOR_ROLES = [
  'Supervisor',
  'Senior Supervisor',
  'Area Supervisor',
  'Ward Inspector',
  'Sanitation Officer',
];

export const SUPERVISOR_PAGE_OPTIONS = [
  {
    label: 'Dashboard',
    path: '/dashboard',
    description: 'Overview KPIs and recent activity',
  },
  {
    label: 'Sweeper Management',
    path: '/sweepers',
    description: 'View and manage assigned sweepers',
  },
  {
    label: 'Area Management',
    path: '/areas',
    description: 'View and update cleaning areas',
  },
  {
    label: 'Attendance Management',
    path: '/attendance',
    description: 'Review and approve out attendance',
  },
  {
    label: 'Task Management',
    path: '/tasks',
    description: 'Assign and verify cleaning tasks',
  },
  {
    label: 'GPS Tracking',
    path: '/gps-tracking',
    description: 'Monitor assigned sweeper locations',
  },
  {
    label: 'Cleaning Evidence',
    path: '/cleaning-evidence',
    description: 'Verify submitted cleaning photos',
  },
  {
    label: 'Cleaning Forecast',
    path: '/cleaning-forecast',
    description: 'View 7-day sanitation schedule forecast',
  },
];

export const ROLE_HOME_ROUTES = {
  [USER_ROLES.ADMIN]: '/dashboard',
  [USER_ROLES.SUPERVISOR]: '/dashboard',
  [USER_ROLES.SWEEPER]: '/my-profile',
};

export const ROLE_NAVIGATION = {
  [USER_ROLES.ADMIN]: [
    { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { label: 'Management Profile', path: '/admin-profile', icon: Building2 },
    { label: 'Supervisor Management', path: '/supervisors', icon: ShieldCheck },
    { label: 'Sweeper Management', path: '/sweepers', icon: Users },
    { label: 'Area Management', path: '/areas', icon: MapPinned },
    { label: 'Attendance', path: '/attendance', icon: CalendarCheck },
    { label: 'Task Management', path: '/tasks', icon: ClipboardList },
    { label: 'GPS Tracking', path: '/gps-tracking', icon: MapPin },
    { label: 'Cleaning Evidence', path: '/cleaning-evidence', icon: Camera },
    { label: 'CCTV Cameras', path: '/cctv-cameras', icon: Video },
    { label: 'Cleaning Forecast', path: '/cleaning-forecast', icon: TrendingUp },
  ],
  [USER_ROLES.SUPERVISOR]: [
    { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { label: 'Sweeper Management', path: '/sweepers', icon: Users },
    { label: 'Area Management', path: '/areas', icon: MapPinned },
    { label: 'Attendance', path: '/attendance', icon: CalendarCheck },
    { label: 'Task Management', path: '/tasks', icon: ClipboardList },
    { label: 'GPS Tracking', path: '/gps-tracking', icon: MapPin },
    { label: 'Cleaning Evidence', path: '/cleaning-evidence', icon: Camera },
    { label: 'Cleaning Forecast', path: '/cleaning-forecast', icon: TrendingUp },
  ],
  [USER_ROLES.SWEEPER]: [
    { label: 'My Profile', path: '/my-profile', icon: UserCheck },
    { label: 'My Attendance', path: '/my-attendance', icon: CalendarCheck },
    { label: 'My Assigned Tasks', path: '/my-tasks', icon: ClipboardList },
    { label: 'My Cleaning Evidence', path: '/my-evidence', icon: Camera },
  ],
};

export function getNavigationForRole(role) {
  return ROLE_NAVIGATION[role] || [];
}

export function getNavigationForUser(user) {
  const role = user?.role;
  if (!role) return [];
  if (role === USER_ROLES.SUPERVISOR) {
    const allowedPages = user?.supervisorProfile?.allowedPages;
    if (Array.isArray(allowedPages) && allowedPages.length > 0) {
      return ROLE_NAVIGATION[USER_ROLES.SUPERVISOR].filter((item) =>
        allowedPages.includes(item.path)
      );
    }
    // Unconfigured supervisor sees default supervisor pages except Admin-only forecast
    return ROLE_NAVIGATION[USER_ROLES.SUPERVISOR].filter(
      (item) => item.path !== '/cleaning-forecast'
    );
  }
  return ROLE_NAVIGATION[role] || [];
}

export function getDefaultRouteForRole(role) {
  return ROLE_HOME_ROUTES[role] || '/dashboard';
}

export function getDefaultRouteForUser(user) {
  const role = user?.role;
  if (role === USER_ROLES.SUPERVISOR) {
    const nav = getNavigationForUser(user);
    if (nav.length > 0) {
      return nav[0].path;
    }
  }
  return ROLE_HOME_ROUTES[role] || '/dashboard';
}
