import { create } from 'zustand';

interface AuthState {
  isAuthenticated: boolean;
  mockToken: string | null;
  loading: boolean;
  login: (email: string, password: string) => void;
  register: (email: string, password: string) => void;
  logout: () => void;
  checkStoredAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: false,
  mockToken: null,
  loading: true,
  login: (_email: string, _password: string) => {
    set({ isAuthenticated: true, mockToken: 'mock-token-123', loading: false });
  },
  register: (_email: string, _password: string) => {
    set({ isAuthenticated: true, mockToken: 'mock-token-456', loading: false });
  },
  logout: () => {
    set({ isAuthenticated: false, mockToken: null, loading: false });
  },
  checkStoredAuth: () => {
    // Mock: always start as not authenticated
    set({ loading: false });
  },
}));
