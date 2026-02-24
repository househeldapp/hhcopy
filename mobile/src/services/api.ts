import axios from 'axios';

import { Config } from '../constants/config';

export const api = axios.create({
  baseURL: `${Config.API_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token
api.interceptors.request.use(
  async config => {
    return config;
  },
  error => {
    return Promise.reject(error);
  }
);

// Response interceptor to handle token refresh
api.interceptors.response.use(
  response => response,
  async error => {
    return Promise.reject(error);
  }
);

export default api;
