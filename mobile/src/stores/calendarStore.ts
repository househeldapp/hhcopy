import { create } from 'zustand';
import { format, addDays, subDays } from 'date-fns';

interface CalendarState {
  viewMode: 'month' | 'week';
  selectedDate: string;
  currentMonth: { year: number; month: number };
  groupBy: 'all' | 'child' | 'chore';
  chartZoom: number;
  selectedProfileIds: string[];

  // Actions
  setViewMode: (mode: 'month' | 'week') => void;
  setSelectedProfileIds: (ids: string[]) => void;
  setSelectedDate: (date: string) => void;
  navigateMonth: (delta: number) => void;
  navigateWeek: (delta: number) => void;
  setGroupBy: (groupBy: 'all' | 'child' | 'chore') => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

const now = new Date();

export const useCalendarStore = create<CalendarState>(set => ({
  viewMode: 'month',
  selectedDate: format(now, 'yyyy-MM-dd'),
  currentMonth: { year: now.getFullYear(), month: now.getMonth() + 1 },
  groupBy: 'all',
  chartZoom: 14,
  selectedProfileIds: [],

  setViewMode: mode => set({ viewMode: mode }),
  setSelectedProfileIds: ids => set({ selectedProfileIds: ids }),

  setSelectedDate: date => set({ selectedDate: date }),

  navigateMonth: delta =>
    set(state => {
      let newMonth = state.currentMonth.month + delta;
      let newYear = state.currentMonth.year;
      if (newMonth > 12) {
        newMonth = 1;
        newYear += 1;
      } else if (newMonth < 1) {
        newMonth = 12;
        newYear -= 1;
      }
      return { currentMonth: { year: newYear, month: newMonth } };
    }),

  navigateWeek: delta =>
    set(state => {
      const current = new Date(state.selectedDate + 'T00:00:00');
      const days = delta * 7;
      const newDate = days > 0 ? addDays(current, days) : subDays(current, Math.abs(days));
      return { selectedDate: format(newDate, 'yyyy-MM-dd') };
    }),

  setGroupBy: groupBy => set({ groupBy }),

  zoomIn: () =>
    set(state => ({
      chartZoom: Math.max(7, state.chartZoom - 1),
    })),

  zoomOut: () =>
    set(state => ({
      chartZoom: Math.min(30, state.chartZoom + 1),
    })),
}));
