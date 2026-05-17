import axios, { AxiosInstance, InternalAxiosRequestConfig, AxiosResponse, AxiosError } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../config';

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

const BASE_URL: string = Config.API_BASE_URL;

const api: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await AsyncStorage.getItem('access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError) => {
    const original: RetryableConfig | undefined = error.config as RetryableConfig | undefined;
    if (error.response?.status === 401 && original && !original._retry) {
      original._retry = true;
      try {
        const refreshToken = await AsyncStorage.getItem('refresh_token');
        const res = await axios.post(`${BASE_URL}/auth/refresh`, { refresh_token: refreshToken });
        const { access_token, refresh_token } = res.data;
        await AsyncStorage.setItem('access_token', access_token);
        await AsyncStorage.setItem('refresh_token', refresh_token);
        original.headers.Authorization = `Bearer ${access_token}`;
        return api(original);
      } catch {
        await AsyncStorage.multiRemove(['access_token', 'refresh_token']);
      }
    }
    return Promise.reject(error);
  }
);

export const authApi = {
  requestOtp: (phone: string) => api.post('/auth/request-otp', { phone }),
  verifyOtp: (phone: string, otp: string) => api.post('/auth/verify-otp', { phone, otp }),
  logout: () => api.delete('/auth/logout'),
};

export const callsApi = {
  create: (callerNumber: string) => api.post('/calls', { caller_number: callerNumber }),
  list: (params?: { page?: number; limit?: number; classification?: string }) =>
    api.get('/calls', { params }),
  get: (id: string) => api.get(`/calls/${id}`),
  updateAction: (id: string, data: {
    action_taken: string;
    classification?: string;
    confidence?: number;
    urgency_score?: number;
    ai_summary?: string;
    duration_secs?: number;
  }) => api.put(`/calls/${id}/action`, data),
  delete: (id: string) => api.delete(`/calls/${id}`),
  classify: (id: string) => api.post(`/calls/${id}/classify`),
};

export const spamApi = {
  check: (number: string) => api.get('/spam/check', { params: { number } }),
  report: (data: { phone_number: string; category?: string; notes?: string }) =>
    api.post('/spam/report', data),
  sync: (since?: string) => api.get('/spam/sync', { params: { since } }),
};

export const usersApi = {
  getMe: () => api.get('/users/me'),
  updateMe: (data: {
    name?: string;
    sensitivity?: 'low' | 'medium' | 'high';
    cloud_ai_on?: boolean;
    local_only?: boolean;
    device_token?: string;
  }) => api.patch('/users/me', data),
  deleteMe: () => api.delete('/users/me'),
};

export const devicesApi = {
  register: (data: {
    device_fingerprint: string;
    integrity_verdict?: string;
    is_rooted?: boolean;
    is_emulator?: boolean;
  }) => api.post('/devices/register', data),
  incrementUsage: (device_fingerprint: string) =>
    api.post('/devices/increment-usage', { device_fingerprint }),
  getStatus: (fingerprint: string) =>
    api.get('/devices/status', { params: { fingerprint } }),
};

export const subscriptionsApi = {
  verify: (data: {
    purchase_token: string;
    product_id: string;
    order_id?: string;
    package_name?: string;
  }) => api.post('/subscriptions/verify', data),
  getStatus: () => api.get('/subscriptions/status'),
  cancel: () => api.post('/subscriptions/cancel', {}),
};

export default api;
