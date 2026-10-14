/**
 * Every hand-rolled back button has a spoken name.
 *
 * Sweep S-02 required `IconButton` to take an accessibilityLabel, but six
 * screens draw their own header back button (a Pressable around an
 * `arrow-back` Ionicon) and were missed: TalkBack/VoiceOver read the icon
 * font's private-use glyph (U+F127) instead of "Back". The re-walk caught two
 * of them (Assign Chores, Allowance Settings); a search found four more.
 *
 * A source-level guard because these are full screens with heavy data
 * dependencies, and the property is purely local: the Pressable that wraps
 * the arrow must say what it is.
 */
import fs from 'fs';
import path from 'path';

const APP_DIR = path.join(__dirname, '..', '..', 'app');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}

/** The opening `<Pressable ...>` tag that encloses the arrow on `line`. */
function enclosingPressableTag(lines: string[], line: number): string | null {
  for (let i = line - 1; i >= 0 && i >= line - 12; i--) {
    if (lines[i].includes('<Pressable')) return lines.slice(i, line).join('\n');
  }
  return null;
}

it('every arrow-back button is labelled', () => {
  const unlabelled: string[] = [];
  for (const file of sourceFiles(APP_DIR)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((text, i) => {
      if (!text.includes('name="arrow-back"')) return;
      const tag = enclosingPressableTag(lines, i);
      if (tag === null) return; // not a hand-rolled button (e.g. inside IconButton)
      if (!/accessibilityLabel=/.test(tag)) {
        unlabelled.push(`${path.relative(APP_DIR, file)}:${i + 1}`);
      }
    });
  }
  expect(unlabelled).toEqual([]);
});
