// The courses, their status and this month's budget, shared by the navigation (its counts and
// targets) and the dashboard (spec 002 FR-010, FR-011). Read through the same bridge operations as
// before (`GET /courses`, `/courses/:id/status`, `/budget`); nothing is stored beyond this tab's
// choice of course. The dashboard reloads on every visit, so counts are fresh after a review.
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { Result } from '../gateway/bridge.ts';
import type { BudgetStatus, CourseStatus, CourseSummary } from '../gateway/types.ts';

export type ConsoleData = {
  courses?: Result<CourseSummary[]>;
  statuses: Record<string, Result<CourseStatus>>;
  budget?: Result<BudgetStatus>;
  /** The course shown: the tab's choice, else the first. */
  course?: CourseSummary;
  selectCourse: (courseId: string) => void;
  reload: () => Promise<void>;
  /** Loads once, if nothing has been loaded yet. */
  ensure: () => void;
};

const COURSE_KEY = 'soro.course';
const Ctx = createContext<ConsoleData | undefined>(undefined);

const stored = () => {
  try {
    return window.sessionStorage.getItem(COURSE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
};

export function ConsoleDataProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const { review } = auth;
  const isMaintainer = auth.state.kind === 'signedIn' && auth.state.session.isMaintainer;
  const [courses, setCourses] = useState<Result<CourseSummary[]>>();
  const [statuses, setStatuses] = useState<Record<string, Result<CourseStatus>>>({});
  const [budget, setBudget] = useState<Result<BudgetStatus>>();
  const [chosen, setChosen] = useState<string | undefined>(stored);
  const started = useRef(false);

  const reload = useCallback(async () => {
    started.current = true;
    const c = await review.courses();
    setCourses(c);
    if (isMaintainer && review.budget) void review.budget().then(setBudget);
    await Promise.all(
      (c.outcome.data ?? []).map((course) =>
        review
          .status(course.courseId)
          .then((s) => setStatuses((m) => ({ ...m, [course.courseId]: s }))),
      ),
    );
  }, [review, isMaintainer]);

  const ensure = useCallback(() => {
    if (!started.current) void reload();
  }, [reload]);

  const selectCourse = useCallback((courseId: string) => {
    setChosen(courseId);
    try {
      window.sessionStorage.setItem(COURSE_KEY, courseId);
    } catch {
      // A tab without storage keeps the choice until it reloads.
    }
  }, []);

  const value = useMemo<ConsoleData>(() => {
    const list = courses?.outcome.data ?? [];
    const course = list.find((c) => c.courseId === chosen) ?? list[0];
    return { courses, statuses, budget, course, selectCourse, reload, ensure };
  }, [courses, statuses, budget, chosen, selectCourse, reload, ensure]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The shared data, or undefined outside a provider (a screen rendered on its own). */
export const useConsoleDataOptional = () => useContext(Ctx);

export function useConsoleData(): ConsoleData {
  const data = useContext(Ctx);
  if (!data) throw new Error('useConsoleData needs a ConsoleDataProvider');
  return data;
}

/** Renders `children` inside a provider unless one is already above. */
export function WithConsoleData({ children }: { children: ReactNode }) {
  return useContext(Ctx) ? <>{children}</> : <ConsoleDataProvider>{children}</ConsoleDataProvider>;
}
