/**
 * Central API Service Layer for Rahaa Platform
 * Handles communication with the Laravel REST API
 */
import { normalizePayloadDigits, toWesternDigits } from '../utils/arabicLocalization';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://rahaa-platform-production.up.railway.app/api';

/**
 * Helper to get active auth token from localStorage
 */
export const getToken = () => localStorage.getItem('rahaa_token');
export const setToken = (token) => localStorage.setItem('rahaa_token', token);
export const removeToken = () => localStorage.removeItem('rahaa_token');

export const getCurrentUser = () => {
  const user = localStorage.getItem('rahaa_user');
  return user ? JSON.parse(user) : null;
};
export const setCurrentUser = (user) => localStorage.setItem('rahaa_user', JSON.stringify(user));
export const removeCurrentUser = () => localStorage.removeItem('rahaa_user');

export const ADMIN_PERMISSION_ROUTES = [
  { key: 'overview', path: '/admin' },
  { key: 'vehicles', path: '/admin/transport' },
  { key: 'trips', path: '/admin/trips' },
  { key: 'drivers', path: '/admin/drivers' },
  { key: 'users', path: '/admin/users' },
  { key: 'complaints', path: '/admin/complaints' },
  { key: 'analytics', path: '/admin/analytics' },
  { key: 'supervisors', path: '/admin/supervisors' },
  { key: 'settings', path: '/admin/settings' },
];

export const isAdminOrSupervisor = (user = getCurrentUser()) =>
  Boolean(user && (user.role === 'admin' || user.role === 'supervisor'));

export const hasAdminPermission = (permission, user = getCurrentUser()) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'supervisor') return false;
  if (!permission) return true;
  if (permission === 'supervisors') return false;
  return Array.isArray(user.permissions) && user.permissions.includes(permission);
};

export const getAdminDefaultRoute = (user = getCurrentUser()) => {
  if (!user) return '/login';
  if (user.role === 'admin') return '/admin';
  if (user.role === 'supervisor') {
    const firstAllowed = ADMIN_PERMISSION_ROUTES.find((r) => hasAdminPermission(r.key, user));
    return firstAllowed ? firstAllowed.path : '/admin/help';
  }
  return '/login';
};

/**
 * Determine the specific transport service owned by the driver ('taxi' | 'rental' | 'truck' | 'motorcycle')
 */
export const getDriverPrimaryService = (user = getCurrentUser()) => {
  if (!user || user.role !== 'driver') return 'taxi';
  if (user.primary_service && ['taxi', 'rental', 'truck', 'motorcycle'].includes(user.primary_service)) {
    return user.primary_service;
  }
  if (Array.isArray(user.driver_services) && user.driver_services.length > 0) {
    const firstSrv = user.driver_services[0]?.service_type;
    if (['taxi', 'rental', 'truck', 'motorcycle'].includes(firstSrv)) return firstSrv;
  }
  if (Array.isArray(user.vehicles) && user.vehicles.length > 0) {
    const firstVeh = user.vehicles[0]?.service_type;
    if (['taxi', 'rental', 'truck', 'motorcycle'].includes(firstVeh)) return firstVeh;
  }
  const phone = toWesternDigits(String(user.phone || ''));
  if (phone === '774445566') return 'rental';
  if (phone === '775556677') return 'truck';
  if (phone === '776667788') return 'motorcycle';
  return 'taxi';
};

/**
 * Get the dedicated portal route for the driver's specific transport mode
 */
export const getDriverPortalRoute = (user = getCurrentUser()) => {
  const srv = getDriverPrimaryService(user);
  return `/driver/${srv}`;
};

/**
 * Central request wrapper
 */
async function request(endpoint, options = {}) {
  const normalizedEndpoint = toWesternDigits(endpoint);
  const url = `${API_BASE_URL}${normalizedEndpoint}`;
  const token = getToken();

  const headers = {
    'Accept': 'application/json',
    ...(options.headers || {})
  };

  let body = options.body;
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      body = JSON.stringify(normalizePayloadDigits(parsed));
    } catch {
      body = toWesternDigits(body);
    }
  } else if (body instanceof FormData) {
    for (const [key, val] of Array.from(body.entries())) {
      if (typeof val === 'string') {
        body.set(key, toWesternDigits(val));
      }
    }
  }

  if (!(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const config = {
    ...options,
    body,
    headers,
  };

  try {
    const response = await fetch(url, config);
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401 && token && !normalizedEndpoint.startsWith('/auth/login')) {
        removeToken();
        removeCurrentUser();
        if (typeof window !== 'undefined') {
          const path = window.location.pathname;
          const isAdminPortal = path.startsWith('/admin') || path.startsWith('/supervisor');
          const isAuthPage = path === '/login' || path === '/admin/login' || path === '/supervisor/login';
          if (!isAuthPage) {
            window.location.href = isAdminPortal ? '/admin/login' : '/login';
          }
        }
      }
      const errorMsg = data.message || `خطأ في الخادم (${response.status})`;
      const error = new Error(errorMsg);
      error.status = response.status;
      error.data = data;
      throw error;
    }

    return data;
  } catch (err) {
    if (err.status) throw err;
    throw new Error('تعذر الاتصال بالخادم حالياً. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.');
  }
}

export const api = {
  // Auth
  login: (credentials) => request('/auth/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  }),

  registerPassenger: (data) => request('/auth/register/passenger', {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  registerDriver: (formData) => request('/auth/register/driver', {
    method: 'POST',
    body: formData,
  }),

  me: () => request('/auth/me', { method: 'GET' }),

  updateProfile: (data) => request('/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(data),
  }),

  logout: () => request('/auth/logout', { method: 'POST' }),

  // Password Reset via SMS (Passenger & Driver ONLY)
  requestSmsReset: (phone) => request('/auth/password-reset/sms/request', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  }),

  verifySmsCode: (phone, code) => request('/auth/password-reset/sms/verify', {
    method: 'POST',
    body: JSON.stringify({ phone, code }),
  }),

  resetPasswordWithSms: (data) => request('/auth/password-reset/sms/reset', {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  // Admin: Change Password strictly inside Admin Dashboard
  adminChangePassword: (data) => request('/admin/change-password', {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  // Admin & Supervisor Dashboard & Management
  getAdminStats: (period = '30d') => request(`/admin/stats?period=${encodeURIComponent(period)}`, { method: 'GET' }),

  // Users Management
  getAdminUsers: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.append(k, v);
    });
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/admin/users${query}`, { method: 'GET' });
  },
  getAdminUser: (id) => request(`/admin/users/${id}`, { method: 'GET' }),
  updateAdminUser: (id, data) => request(`/admin/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  getPassengers: () => request('/admin/passengers', { method: 'GET' }),
  toggleUserStatus: (id) => request(`/admin/users/${id}/toggle-status`, { method: 'POST' }),

  // Drivers Management
  getDrivers: (paramsOrStatus = 'all') => {
    if (typeof paramsOrStatus === 'string') {
      return request(`/admin/drivers?status=${encodeURIComponent(paramsOrStatus)}`, { method: 'GET' });
    }
    const qs = new URLSearchParams();
    Object.entries(paramsOrStatus || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.append(k, v);
    });
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/admin/drivers${query}`, { method: 'GET' });
  },
  getAdminDriver: (id) => request(`/admin/drivers/${id}`, { method: 'GET' }),
  approveDriver: (id) => request(`/admin/drivers/${id}/approve`, { method: 'POST' }),
  rejectDriver: (id, reason) => request(`/admin/drivers/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  }),

  // Trips Management
  getAdminTrips: (paramsOrStatus = 'all') => {
    if (typeof paramsOrStatus === 'string') {
      return request(`/admin/trips?status=${encodeURIComponent(paramsOrStatus)}`, { method: 'GET' });
    }
    const qs = new URLSearchParams();
    Object.entries(paramsOrStatus || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.append(k, v);
    });
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/admin/trips${query}`, { method: 'GET' });
  },
  getAdminTrip: (id) => request(`/admin/trips/${id}`, { method: 'GET' }),

  // Vehicles Update
  updateAdminVehicle: (id, data) => request(`/admin/transport/vehicles/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),

  // Complaints & Reports
  submitComplaint: (data) => request('/complaints', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  getMyComplaints: () => request('/complaints/my', { method: 'GET' }),
  getAdminComplaints: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.append(k, v);
    });
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/admin/complaints${query}`, { method: 'GET' });
  },
  getAdminComplaint: (id) => request(`/admin/complaints/${id}`, { method: 'GET' }),
  updateAdminComplaint: (id, data) => request(`/admin/complaints/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),

  // Supervisors & Audit Logs (Admin-Only)
  getSupervisors: () => request('/admin/supervisors', { method: 'GET' }),
  createSupervisor: (data) => request('/admin/supervisors', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  updateSupervisor: (id, data) => request(`/admin/supervisors/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  toggleSupervisorStatus: (id) => request(`/admin/supervisors/${id}/toggle-status`, { method: 'POST' }),
  getAuditLogs: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.append(k, v);
    });
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/admin/audit-logs${query}`, { method: 'GET' });
  },

  // Reports & CSV/Excel Export
  getAdminReports: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.append(k, v);
    });
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/admin/reports${query}`, { method: 'GET' });
  },
  exportAdminReport: async (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.append(k, v);
    });
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const token = getToken();
    const res = await fetch(`${API_BASE_URL}/admin/reports/export${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('فشل تصدير التقرير');
    return res.blob();
  },

  // Trips
  getActiveTrip: () => request('/trips/active', { method: 'GET' }),
  getMyTrips: () => request('/trips/my-trips', { method: 'GET' }),
  getTrip: (id) => request(`/trips/${id}`, { method: 'GET' }),
  requestTrip: (tripData) => request('/trips/request', {
    method: 'POST',
    body: JSON.stringify(tripData),
  }),
  getAvailableTrips: () => request('/trips/available', { method: 'GET' }),
  acceptTrip: (id) => request(`/trips/${id}/accept`, { method: 'POST' }),
  updateTripStatus: (id, status, reason = null) => request(`/trips/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, cancellation_reason: reason }),
  }),
  updateTripDriverLocation: (id, lat, lng) => request(`/trips/${id}/driver-location`, {
    method: 'POST',
    body: JSON.stringify({ lat, lng }),
  }),
  confirmTripPayment: (id, result = 'paid') => request(`/trips/${id}/payment`, {
    method: 'POST',
    body: JSON.stringify({ result }),
  }),
  rateTrip: (id, rating, review = '') => request(`/trips/${id}/rate`, {
    method: 'POST',
    body: JSON.stringify({ rating, review }),
  }),

  // Multi-Transport System Endpoints
  getTransportServices: () => request('/transport/services', { method: 'GET' }),
  getRentals: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.category && filters.category !== 'all') params.append('category', filters.category);
    if (filters.make && filters.make !== 'all') params.append('make', filters.make);
    if (filters.mode) params.append('mode', filters.mode);
    if (filters.max_daily_rate) params.append('max_daily_rate', filters.max_daily_rate);
    const query = params.toString() ? `?${params.toString()}` : '';
    return request(`/transport/rentals${query}`, { method: 'GET' });
  },
  getRentalDetails: (id) => request(`/transport/rentals/${id}`, { method: 'GET' }),
  bookRental: (bookingData) => request('/transport/rentals/book', {
    method: 'POST',
    body: JSON.stringify(bookingData),
  }),
  getMyRentalBookings: () => request('/transport/rentals/my-bookings', { method: 'GET' }),
  updateRentalBookingStatus: (id, status, cancellation_reason = null) => request(`/transport/rentals/bookings/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, cancellation_reason }),
  }),

  // Cargo & Motorcycles
  requestCargo: (cargoData) => request('/transport/cargo/request', {
    method: 'POST',
    body: JSON.stringify(cargoData),
  }),
  getAvailableCargoOrders: () => request('/transport/cargo/available', { method: 'GET' }),
  acceptCargoOrder: (id) => request(`/transport/cargo/${id}/accept`, { method: 'POST' }),
  updateCargoStatus: (id, status, cancellation_reason = null) => request(`/transport/cargo/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, cancellation_reason }),
  }),

  // Vehicle & Verification
  addVehicle: (vehicleData) => request('/transport/vehicles/add', {
    method: 'POST',
    body: JSON.stringify(vehicleData),
  }),
  uploadVerificationDocument: (formData) => request('/transport/documents/upload', {
    method: 'POST',
    body: formData,
  }),
  getMyTransportServices: () => request('/transport/my-services', { method: 'GET' }),

  // Renter Verification, Guarantees & Handover
  getActiveOrder: () => request('/transport/active-order', { method: 'GET' }),
  getRenterVerification: () => request('/transport/rentals/verification', { method: 'GET' }),
  submitRenterVerification: (formData) => request('/transport/rentals/verification', {
    method: 'POST',
    body: formData,
  }),
  updateRentalGuaranteeStatus: (bookingId, data) => request(`/transport/rentals/bookings/${bookingId}/guarantee`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  recordVehicleHandover: (bookingId, data) => request(`/transport/rentals/bookings/${bookingId}/handover`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  rateRentalBooking: (bookingId, rating, review = '') => request(`/transport/rentals/bookings/${bookingId}/rate`, {
    method: 'POST',
    body: JSON.stringify({ rating, review }),
  }),
  rateCargoRequest: (cargoId, rating, review = '') => request(`/transport/cargo/${cargoId}/rate`, {
    method: 'POST',
    body: JSON.stringify({ rating, review }),
  }),

  // Driver Unified My Requests
  getDriverRequests: (tab = 'all') =>
    request(`/driver/requests?tab=${encodeURIComponent(tab)}`, { method: 'GET' }),
  getDriverRequestDetails: (type, id) =>
    request(`/driver/requests/${type}/${id}`, { method: 'GET' }),
  acceptDriverRequest: (type, id) =>
    request(`/driver/requests/${type}/${id}/accept`, { method: 'POST' }),
  rejectDriverRequest: (type, id, reason = '') =>
    request(`/driver/requests/${type}/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  // Admin Transport Management
  getAdminVehicles: (serviceType = 'all', status = 'all') =>
    request(`/admin/transport/vehicles?service_type=${serviceType}&status=${status}`, { method: 'GET' }),
  approveAdminVehicle: (id) => request(`/admin/transport/vehicles/${id}/approve`, { method: 'POST' }),
  rejectAdminVehicle: (id, reason) => request(`/admin/transport/vehicles/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  }),
  getAdminDocuments: (status = 'all') => request(`/admin/transport/documents?status=${status}`, { method: 'GET' }),
  verifyAdminDocument: (id, status, notes = null) => request(`/admin/transport/documents/${id}/verify`, {
    method: 'POST',
    body: JSON.stringify({ status, notes }),
  }),
  getAdminRentalBookings: () => request('/admin/transport/rentals/bookings', { method: 'GET' }),
  getAdminCargoRequests: () => request('/admin/transport/cargo/requests', { method: 'GET' }),
  updateAdminServiceType: (slug, data) => request(`/admin/transport/services/${slug}`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
};

export default api;
