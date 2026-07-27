/**
 * Keyboard-Done wall — static anti-pattern scan (KEYBOARD_DONE_APPWIDE_RECON §5).
 *
 * The double-Done-bar and keyboard-gap defects regressed screen-by-screen for
 * months because nothing stopped a new screen from hand-rolling an input or
 * bar. This scan fails CI on the four anti-patterns that caused the class:
 *
 *  1. Raw `TextInput` imported from react-native outside the sanctioned door
 *     (the shared wrapper mints the per-instance attached Done accessory).
 *  2. String-literal inputAccessoryViewID constants — a shared ID between
 *     inputs is exactly RN #47865; every ID must come from useId().
 *  3. Any reference to the retired global KeyboardDoneBar / keyboardBarStore
 *     (listener-positioned bars can never sit flush on the keyboard).
 *  4. `insets.bottom` padding on a text-input screen outside the shared
 *     ScreenFooter (the #463 unconditional-inset gap class).
 *
 * The ESLint wall enforces 1 and 3 at lint time too; this scan is the
 * belt-and-suspenders pass that also catches 2 and 4 and runs in the same
 * Mobile CI Checks job.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '..');
const SCAN_DIRS = ['app', 'src'];

// The one door for raw RN TextInput, plus the two sanctioned
// per-instance-accessory owners that predate it (QA-5 #267 prod mileage).
// Each raw input in these files carries its OWN co-mounted accessory: on
// Fabric one InputAccessoryView binds to exactly one TextInput, so a shared
// nativeID leaves the later inputs bar-less. Mirrors .eslintrc.js — keep the
// two lists in step. RecurrenceConfig came OFF this list when its interval
// editor moved into RecurrenceIntervalRow (which owns the input/accessory
// pair); the wall now guards RecurrenceConfig again.
const RAW_TEXTINPUT_ALLOWLIST = [
  'src/components/ui/TextInput.tsx',
  'src/components/ui/PointStepper.tsx',
  'src/components/chores/RecurrenceIntervalRow.tsx',
];

// insets.bottom used for a floating FAB offset, not a footer reservation.
const INSETS_ALLOWLIST = [
  'src/components/FeedbackButton.tsx',
  'src/components/ui/ScreenFooter.tsx',
];

function listSourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules') continue;
        walk(full);
      } else if (/\.tsx?$/.test(entry.name)) {
        out.push(full);
      }
    }
  };
  for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir));
  return out;
}

const rel = (f: string) => path.relative(ROOT, f);
const files = listSourceFiles();

describe('keyboard-Done wall (static scan)', () => {
  it('bans raw react-native TextInput imports outside the shared wrapper', () => {
    const offenders = files.filter(f => {
      if (RAW_TEXTINPUT_ALLOWLIST.includes(rel(f))) return false;
      const src = fs.readFileSync(f, 'utf8');
      const imports =
        src.match(/import\s*(?:type\s*)?\{[^}]*\}\s*from\s*['"]react-native['"]/gs) ?? [];
      return imports.some(i => /\bTextInput\b/.test(i));
    });
    expect(offenders.map(rel)).toEqual([]);
  });

  it('bans string-literal inputAccessoryViewID values (shared IDs = RN #47865)', () => {
    const offenders = files.filter(f => {
      const src = fs.readFileSync(f, 'utf8');
      // Inline literal on JSX, or a module-level accessory-id constant.
      return (
        /inputAccessoryViewID\s*=\s*(?:\{\s*)?['"]/.test(src) ||
        /const\s+\w*ACCESSORY\w*\s*=\s*['"]/.test(src)
      );
    });
    expect(offenders.map(rel)).toEqual([]);
  });

  it('bans references to the retired KeyboardDoneBar / keyboardBarStore', () => {
    const offenders = files.filter(f => {
      const src = fs.readFileSync(f, 'utf8');
      return /KeyboardDoneBar|keyboardBarStore|useKeyboardDoneBarHandlers|useKeyboardBarStore/.test(
        src
      );
    });
    expect(offenders.map(rel)).toEqual([]);
  });

  it('requires ScreenFooter for insets.bottom padding on text-input screens', () => {
    const offenders = files.filter(f => {
      if (INSETS_ALLOWLIST.includes(rel(f))) return false;
      const src = fs.readFileSync(f, 'utf8');
      const rendersInputs =
        /from\s*['"][^'"]*components\/ui['"]/.test(src) &&
        /\b(TextInput|SearchBar|NumericTextInput)\b/.test(src);
      if (!rendersInputs) return false;
      return /insets\.bottom/.test(src) && !/\bScreenFooter\b/.test(src);
    });
    expect(offenders.map(rel)).toEqual([]);
  });
});
