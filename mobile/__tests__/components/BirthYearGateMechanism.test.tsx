/**
 * BirthYearGate — the mechanism, and the promise its copy makes.
 *
 * The GAP-4 invariants (the $1 CTA raises a gate, nothing links out until it
 * is satisfied) live in `SetupPaymentParentalGate.test.tsx`. This file is about
 * the gate itself.
 *
 * ★ Two things here are NOT ordinary component tests and must not be trimmed:
 *
 *   1. The no-persistence wall. The helper copy tells the user "We don't save
 *      your answer." That is a promise made to a user about their data, so it
 *      is pinned structurally — the component may not import any storage,
 *      network or telemetry module — rather than left to reviewer diligence.
 *
 *   2. The boundary cases of `isAdultBirthYear`. They are computed against a
 *      pinned `now` rather than the real clock, so this suite does not start
 *      failing on 1 January.
 *
 * ★ This gate is deliberately WEAKER than the math challenge it replaced. A
 * child who knows a parent's birth year passes, and so does anyone who types
 * any year more than 18 back. Nothing below should be read as brute-force
 * resistance, and this gate must never be promoted into an authorization check.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';

import {
  BirthYearGate,
  BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE,
  BIRTH_YEAR_GATE_ERROR_UNDER_AGE,
  BIRTH_YEAR_GATE_HELPER,
  BIRTH_YEAR_GATE_NEW_STRINGS,
  BIRTH_YEAR_GATE_PROMPT,
  classifyBirthYear,
  isAdultBirthYear,
} from '../../src/components/ui/BirthYearGate';

// Pinned so the boundary cases never depend on the day this runs.
const NOW = new Date('2026-06-15T12:00:00Z');

describe('classifyBirthYear — three outcomes, not two', () => {
  it('accepts exactly 18 years old', () => {
    expect(classifyBirthYear('2008', NOW)).toBe('adult');
  });

  it('★ one year short of 18 is UNDER-AGE, not implausible', () => {
    // The whole reason the error was split: this input parses fine. Calling it
    // implausible is what told a child to try another number.
    expect(classifyBirthYear('2009', NOW)).toBe('under-age');
  });

  it('★ a young child is under-age, not implausible', () => {
    expect(classifyBirthYear('2018', NOW)).toBe('under-age');
    expect(classifyBirthYear('2026', NOW)).toBe('under-age'); // born this year
  });

  it('★ a future year is IMPLAUSIBLE, not under-age', () => {
    // 2099 is a typo, not a young person — "only a parent may continue" would
    // be nonsense feedback for it.
    expect(classifyBirthYear('2030', NOW)).toBe('implausible');
    expect(classifyBirthYear('2099', NOW)).toBe('implausible');
  });

  it('accepts the far end of a plausible lifetime and rejects beyond it', () => {
    expect(classifyBirthYear('1906', NOW)).toBe('adult'); // 120
    expect(classifyBirthYear('1905', NOW)).toBe('implausible'); // 121 — typo territory
  });

  it('treats non-4-digit and non-numeric input as implausible', () => {
    for (const bad of ['', '19', '198', '20088', 'abcd', '19x8', '  ', '-200']) {
      expect(classifyBirthYear(bad, NOW)).toBe('implausible');
    }
  });

  it('tolerates surrounding whitespace', () => {
    expect(classifyBirthYear(' 1990 ', NOW)).toBe('adult');
  });

  it('isAdultBirthYear stays a thin wrapper — only "adult" passes', () => {
    expect(isAdultBirthYear('1990', NOW)).toBe(true);
    expect(isAdultBirthYear('2009', NOW)).toBe(false); // under-age
    expect(isAdultBirthYear('2099', NOW)).toBe(false); // implausible
  });
});

describe('★ the under-age message must not hint at the threshold', () => {
  /**
   * The constraint that motivated splitting the error. A child who is told
   * "that doesn't look right" retries with a different number until one lands.
   * The under-age message has to state WHO may proceed and stop — anything
   * that leaks the boundary hands a child the answer.
   *
   * Asserted on the string itself, not on a render, because the constraint is
   * a property of the copy and must survive wherever it is shown.
   */
  it('mentions no year, no number, and no age', () => {
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).not.toMatch(/\d/);
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).not.toMatch(/\byears?\b/i);
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).not.toMatch(/\bage[ds]?\b/i);
  });

  it('does not tell the user to try a different value', () => {
    // "older", "try again", "must be" — all invitations to iterate.
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).not.toMatch(/\bolder\b/i);
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).not.toMatch(/try again/i);
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).not.toMatch(/\bmust be\b/i);
  });

  it('states who may proceed', () => {
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).toMatch(/parent|guardian/i);
  });

  it('the two errors are genuinely different messages', () => {
    // A merge back to one string would make every test above pass vacuously
    // against whichever survived.
    expect(BIRTH_YEAR_GATE_ERROR_UNDER_AGE).not.toBe(BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE);
  });
});

describe('BirthYearGate — behaviour', () => {
  const adult = String(new Date().getFullYear() - 30);
  const child = String(new Date().getFullYear() - 8);

  it('renders the prompt and the helper', () => {
    render(<BirthYearGate visible onSuccess={jest.fn()} onCancel={jest.fn()} />);

    expect(screen.getByText(BIRTH_YEAR_GATE_PROMPT)).toBeTruthy();
    expect(screen.getByText(BIRTH_YEAR_GATE_HELPER)).toBeTruthy();
    expect(screen.getByText('Parents only')).toBeTruthy();
  });

  it('Continue is disabled until four digits are entered', () => {
    const onSuccess = jest.fn();
    render(<BirthYearGate visible onSuccess={onSuccess} onCancel={jest.fn()} />);

    fireEvent.changeText(screen.getByPlaceholderText('YYYY'), '199');
    fireEvent.press(screen.getByText('Continue'));
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('an adult year calls onSuccess exactly once', () => {
    const onSuccess = jest.fn();
    render(<BirthYearGate visible onSuccess={onSuccess} onCancel={jest.fn()} />);

    fireEvent.changeText(screen.getByPlaceholderText('YYYY'), adult);
    fireEvent.press(screen.getByText('Continue'));
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('★ a child year shows the UNDER-AGE message, not the implausible one', () => {
    const onSuccess = jest.fn();
    render(<BirthYearGate visible onSuccess={onSuccess} onCancel={jest.fn()} />);

    fireEvent.changeText(screen.getByPlaceholderText('YYYY'), child);
    fireEvent.press(screen.getByText('Continue'));

    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByText(BIRTH_YEAR_GATE_ERROR_UNDER_AGE)).toBeTruthy();
    expect(screen.queryByText(BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE)).toBeNull();
    expect(screen.getByPlaceholderText('YYYY').props.value).toBe('');
  });

  it('★ a future year shows the IMPLAUSIBLE message, not the under-age one', () => {
    const onSuccess = jest.fn();
    render(<BirthYearGate visible onSuccess={onSuccess} onCancel={jest.fn()} />);

    fireEvent.changeText(screen.getByPlaceholderText('YYYY'), String(new Date().getFullYear() + 4));
    fireEvent.press(screen.getByText('Continue'));

    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByText(BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE)).toBeTruthy();
    expect(screen.queryByText(BIRTH_YEAR_GATE_ERROR_UNDER_AGE)).toBeNull();
    expect(screen.getByPlaceholderText('YYYY').props.value).toBe('');
  });

  it('★ an absurdly old year shows the IMPLAUSIBLE message', () => {
    render(<BirthYearGate visible onSuccess={jest.fn()} onCancel={jest.fn()} />);

    fireEvent.changeText(screen.getByPlaceholderText('YYYY'), '1400');
    fireEvent.press(screen.getByText('Continue'));

    expect(screen.getByText(BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE)).toBeTruthy();
    expect(screen.queryByText(BIRTH_YEAR_GATE_ERROR_UNDER_AGE)).toBeNull();
  });

  it('reopening starts empty — a previous entry cannot carry through', () => {
    const { rerender } = render(
      <BirthYearGate visible={false} onSuccess={jest.fn()} onCancel={jest.fn()} />
    );
    rerender(<BirthYearGate visible onSuccess={jest.fn()} onCancel={jest.fn()} />);
    fireEvent.changeText(screen.getByPlaceholderText('YYYY'), adult);

    rerender(<BirthYearGate visible={false} onSuccess={jest.fn()} onCancel={jest.fn()} />);
    rerender(<BirthYearGate visible onSuccess={jest.fn()} onCancel={jest.fn()} />);

    // Left populated, the next open would let a tap through with no entry.
    expect(screen.getByPlaceholderText('YYYY').props.value).toBe('');
  });

  it('Cancel calls onCancel and never onSuccess', () => {
    const onSuccess = jest.fn();
    const onCancel = jest.fn();
    render(<BirthYearGate visible onSuccess={onSuccess} onCancel={onCancel} />);

    fireEvent.press(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe('★ "We don\'t save your answer." is structurally true', () => {
  const SRC = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'components', 'ui', 'BirthYearGate.tsx'),
    'utf8'
  );

  // Anything that could carry the entered year off the screen.
  const FORBIDDEN = [
    'expo-secure-store',
    'AsyncStorage',
    '@react-native-async-storage',
    'services/api',
    'services/auth',
    'axios',
    '@sentry',
    'Sentry',
    'analytics',
    'console.log',
    'stores/',
  ];

  /**
   * Scan IMPORTS and executable code only, never comments. The file's own
   * doc-block names the modules it promises not to use ("no SecureStore /
   * AsyncStorage, no analytics, no Sentry breadcrumb"), and a naive
   * whole-file scan reports those words as offenders — the wall firing on the
   * documentation of the rule it enforces.
   */
  const stripComments = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  const CODE = stripComments(SRC);

  it('the component imports nothing that could persist or transmit the year', () => {
    const offenders = FORBIDDEN.filter(needle => CODE.includes(needle));
    expect(offenders).toEqual([]);
  });

  it('the wall can see (positive control — a planted import is caught)', () => {
    // Guards against a typo'd needle list, or a comment-stripper so greedy it
    // eats the code, silently matching nothing forever.
    const planted = CODE + "\nimport AsyncStorage from '@react-native-async-storage';";
    expect(FORBIDDEN.filter(n => planted.includes(n))).toContain('AsyncStorage');
  });

  it('the stripper leaves the real code intact (guards a vacuous pass above)', () => {
    // If stripComments ever ate everything, the offender scan would pass on an
    // empty string. Pin that the code it scans is still the component.
    expect(CODE).toContain('export const BirthYearGate');
    expect(CODE).toContain('isAdultBirthYear');
  });

  it('the year never reaches a prop that outlives the modal', () => {
    // onSuccess/onCancel take no arguments by design — the entered value
    // cannot leave the component even by being handed to the caller.
    const onSuccess = jest.fn();
    render(<BirthYearGate visible onSuccess={onSuccess} onCancel={jest.fn()} />);

    fireEvent.changeText(
      screen.getByPlaceholderText('YYYY'),
      String(new Date().getFullYear() - 30)
    );
    fireEvent.press(screen.getByText('Continue'));

    expect(onSuccess).toHaveBeenCalledWith();
  });
});

describe('the new UI strings are reviewed as a set', () => {
  it('there are exactly four, all non-empty and all distinct', () => {
    // ★ Four, not three: the error was SPLIT during review (an under-18 answer
    // and an unparseable one must not read the same). If a fifth appears it was
    // added without going through copy review — which is what this surfaces.
    expect(BIRTH_YEAR_GATE_NEW_STRINGS).toHaveLength(4);
    for (const s of BIRTH_YEAR_GATE_NEW_STRINGS) {
      expect(s.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(BIRTH_YEAR_GATE_NEW_STRINGS).size).toBe(4);
  });
});
