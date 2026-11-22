import { describe, expect, it } from 'vitest';

/**
 * CLAUDE.md's hard rules, checked against the source text itself. Nothing is executed: every file under
 * src/ is read and scanned (comments removed), so a rule broken by a careless import or a stray API call
 * fails here even if no behavioural test notices. Vite reads the files, so no Node types are needed.
 */
const raw = import.meta.glob<string>('../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

/** 'src/agents/vision/visionAgent.ts' -> source text with comments removed (strings are kept). */
const sources = new Map<string, string>();
const unbalanced: string[] = [];

/**
 * Removes // and block comments, leaving strings, template literals and regular-expression literals alone
 * (a quote inside a regex must not be mistaken for a string). Returns whether the scan ended outside any
 * string, template or comment: if not, the scanner lost its place and the scan of that file cannot be trusted.
 */
export function stripComments(src: string): { text: string; clean: boolean } {
  let out = '';
  let i = 0;
  let mode: 'code' | "'" | '"' | '`' | 'line' | 'block' = 'code';
  let depth = 0;              // { } nesting inside the current ${ } (or the top level)
  const resume: number[] = []; // for each open ${ }: the depth to return to
  const regexCanStart = () => {
    const t = out.trimEnd();
    return t === '' || /[(,=:[!&|?{;]$/.test(t) || /\b(return|typeof|case|in|of|void)$/.test(t);
  };
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'line'; i += 2; continue; }
      if (c === '/' && n === '*') { mode = 'block'; i += 2; continue; }
      if (c === '/' && regexCanStart()) {
        let j = i + 1;
        let inClass = false;
        while (j < src.length && src[j] !== '\n') {
          const d = src[j]!;
          if (d === '\\') { j += 2; continue; }
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) break;
          j++;
        }
        if (src[j] === '/') {
          j++;
          while (j < src.length && /[a-z]/i.test(src[j]!)) j++;
          out += src.slice(i, j); i = j; continue;
        }
      }
      if (c === '{') depth++;
      if (c === '}') {
        if (depth === 0 && resume.length > 0) { depth = resume.pop()!; mode = '`'; out += c; i++; continue; }
        depth--;
      }
      if (c === "'" || c === '"' || c === '`') mode = c;
      out += c; i++;
    } else if (mode === 'line') {
      if (c === '\n') { mode = 'code'; out += c; }
      i++;
    } else if (mode === 'block') {
      if (c === '*' && n === '/') { mode = 'code'; i += 2; continue; }
      if (c === '\n') out += c;
      i++;
    } else if (mode === '`') {
      if (c === '\\') { out += c + (n ?? ''); i += 2; continue; }
      if (c === '$' && n === '{') { out += '${'; resume.push(depth); depth = 0; mode = 'code'; i += 2; continue; }
      out += c;
      if (c === '`') mode = 'code';
      i++;
    } else {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === mode) mode = 'code';
      else if (c === '\n') mode = 'code'; // an unterminated quote ends at the line end
      i++;
    }
  }
  // A file may end inside a // comment (no final newline); anything else still open means the scanner lost its place.
  return { text: out, clean: (mode === 'code' || mode === 'line') && resume.length === 0 };
}

for (const [key, text] of Object.entries(raw)) {
  const path = key.replace(/^\.\.\//, '');
  const s = stripComments(text);
  if (!s.clean) unbalanced.push(path);
  sources.set(path, s.text);
}

/** Folder a source file belongs to: 'agents/vision', 'core', 'ai', 'orchestrator', 'ui', 'app' (the top-level files)... */
function area(path: string): string {
  const p = path.replace(/^src\//, '').split('/');
  if (p.length === 1) return 'app';
  return p[0] === 'agents' ? `agents/${p[1]}` : p[0]!;
}

/** Where an import points: an area name, or the package name for a bare import. */
function resolve(from: string, spec: string): { kind: 'area'; area: string } | { kind: 'package'; name: string } {
  if (!spec.startsWith('.')) return { kind: 'package', name: spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]! };
  const parts = from.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return { kind: 'area', area: area(parts.join('/') + '.ts') };
}

function importsOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*(['"])([^'"\n]+)\1/g)) out.push(m[2]!);
  return out;
}

/** Every file in an area, with what it imports. */
function importGraph(inArea: (a: string) => boolean) {
  const rows: { file: string; area: string; target: ReturnType<typeof resolve> }[] = [];
  for (const [file, text] of sources) {
    if (!inArea(area(file))) continue;
    for (const spec of importsOf(text)) rows.push({ file, area: area(file), target: resolve(file, spec) });
  }
  return rows;
}

function violations(inArea: (a: string) => boolean, allowed: (row: { area: string; target: ReturnType<typeof resolve> }) => boolean): string[] {
  return importGraph(inArea).filter((r) => !allowed(r)).map((r) => `${r.file} imports ${r.target.kind === 'area' ? r.target.area : r.target.name}`);
}

/** Files (other than the allowed ones) whose code matches the pattern. */
function offenders(pattern: RegExp, allowedFiles: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const [file, text] of sources) {
    if (allowedFiles.includes(file)) continue;
    const m = text.match(pattern);
    if (m) out.push(`${file}: ${m[0]}`);
  }
  return out;
}

describe('the scan itself', () => {
  it('reads the whole source tree and keeps its place in every file', () => {
    expect(sources.size).toBeGreaterThan(80);
    for (const f of ['src/core/events.ts', 'src/orchestrator/orchestrator.ts', 'src/agents/vision/visionAgent.ts', 'src/runtime.ts']) expect(sources.has(f)).toBe(true);
    expect(unbalanced).toEqual([]);
  });

  it('removes comments but not strings', () => {
    const t = stripComments("const a = 'x // not a comment'; // gone\n/* gone */ const b = `y /* kept */`;").text;
    expect(t).toContain('x // not a comment');
    expect(t).toContain('y /* kept */');
    expect(t).not.toContain('gone');
  });

  it('is not fooled by quotes in regular expressions or by templates inside templates', () => {
    const re = stripComments('const r = /[",\\r\\n]/.test(s) ? 1 : 2; // gone');
    expect(re.clean).toBe(true);
    expect(re.text).toContain('/[",\\r\\n]/');
    expect(re.text).not.toContain('gone');
    const nested = stripComments('const t = `a ${ok ? `b ${x.replace(/"/g, \'""\')}` : "c"} d`; // gone\nconst after = 1;');
    expect(nested.clean).toBe(true);
    expect(nested.text).toContain('const after = 1;');
    expect(nested.text).not.toContain('gone');
    expect(stripComments('const half = 10 / 2; // gone').text).toBe('const half = 10 / 2; ');
  });

  it('reports a file it could not follow', () => {
    expect(stripComments("const open = 'never closed\n`still open").clean).toBe(false);
  });

  it('finds the imports it is supposed to find', () => {
    expect(importsOf("import a from './a'; import type { B } from '../b'; export { c } from '../../c'; const d = await import('../d');"))
      .toEqual(['./a', '../b', '../../c', '../d']);
    expect(resolve('src/agents/vision/x.ts', '../../core/random')).toEqual({ kind: 'area', area: 'core' });
    expect(resolve('src/agents/vision/x.ts', '../horror/horrorAgent')).toEqual({ kind: 'area', area: 'agents/horror' });
    expect(resolve('src/agents/vision/x.ts', '@mediapipe/tasks-vision')).toEqual({ kind: 'package', name: '@mediapipe/tasks-vision' });
  });
});

describe('who may import whom (CLAUDE.md rule 2 and the layout)', () => {
  it('agents never import each other: only core, ai and their own folder', () => {
    expect(violations((a) => a.startsWith('agents/'), (r) => r.target.kind === 'package' || r.target.area === r.area || r.target.area === 'core' || r.target.area === 'ai')).toEqual([]);
  });

  it('agents use no UI or 3D libraries', () => {
    expect(violations((a) => a.startsWith('agents/'), (r) => r.target.kind === 'area' || !/^(react|react-dom|three)$/.test(r.target.name))).toEqual([]);
  });

  it('core depends on nothing else', () => {
    expect(violations((a) => a === 'core', (r) => r.target.kind === 'area' && r.target.area === 'core')).toEqual([]);
  });

  it('ai (the algorithms) depends only on ai and core, and touches no browser globals', () => {
    expect(violations((a) => a === 'ai', (r) => r.target.kind === 'area' && (r.target.area === 'ai' || r.target.area === 'core'))).toEqual([]);
    expect(offenders(/\b(document|window|navigator|globalThis)\s*\.|typeof\s+(window|document)|\b(localStorage|sessionStorage|indexedDB)\b/).filter((o) => o.startsWith('src/ai/'))).toEqual([]);
  });

  it('Admin Mode logic has no UI', () => {
    expect(violations((a) => a === 'admin', (r) => r.target.kind === 'area' ? ['admin', 'core', 'agents/performance', 'agents/vision'].includes(r.target.area) || r.target.area.startsWith('agents/') : !/^(react|react-dom)$/.test(r.target.name))).toEqual([]);
  });

  it('the Orchestrator and the demo controller sit above the agents and below the UI', () => {
    expect(violations((a) => a === 'orchestrator' || a === 'demo', (r) => r.target.kind === 'package' || ['orchestrator', 'demo', 'core', 'ai'].includes(r.target.area) || r.target.area.startsWith('agents/'))).toEqual([]);
  });
});

describe('who may publish what (rules 1, 3 and 7)', () => {
  it('only the Coordinator emits HORROR_EVENT_SELECTED, so the Director can only propose', () => {
    expect(offenders(/emit\(\s*['"]HORROR_EVENT_SELECTED['"]/, ['src/orchestrator/coordinator.ts'])).toEqual([]);
    expect(sources.get('src/orchestrator/coordinator.ts')).toMatch(/emit\(\s*['"]HORROR_EVENT_SELECTED['"]/);
  });

  it('only the Vision Agent emits BLINK_CONFIRMED', () => {
    expect(offenders(/emit\(\s*['"]BLINK_CONFIRMED['"]/, ['src/agents/vision/visionAgent.ts'])).toEqual([]);
    expect(sources.get('src/agents/vision/visionAgent.ts')).toMatch(/emit\(\s*['"]BLINK_CONFIRMED['"]/);
  });

  it('only the Orchestrator ends a run in production code (the one other call is the dev-only button)', () => {
    const calls = [...sources].filter(([, t]) => /\.eliminate\(/.test(t)).map(([f]) => f).sort();
    expect(calls).toEqual(['src/orchestrator/orchestrator.ts', 'src/ui/screens/Game.tsx']);
    // The UI call must sit behind the development-build switch.
    expect(sources.get('src/ui/screens/Game.tsx')).toMatch(/import\.meta\.env\.DEV\s*&&\s*\(\s*<button[\s\S]{0,120}?game\.eliminate\(\)/);
  });

  it('the demo controller emits no game events', () => {
    expect(offenders(/\.emit\(/).filter((o) => o.startsWith('src/demo/'))).toEqual([]);
  });
});

describe('what stays on this laptop (rule 4)', () => {
  it('no network API is used except one same-origin fetch for the game\'s own sound files', () => {
    expect(offenders(/XMLHttpRequest|\bWebSocket\b|sendBeacon|\bEventSource\b|RTCPeerConnection|serviceWorker|\bfetch\s*\(/, ['src/agents/horror/webAudioEngine.ts'])).toEqual([]);
    const audio = sources.get('src/agents/horror/webAudioEngine.ts')!;
    expect(audio.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(audio).toMatch(/fetch\(\s*BASE\s*\+/);
    expect(audio).not.toMatch(/https?:\/\//);
  });

  it('nothing can record or capture the camera picture', () => {
    expect(offenders(/toDataURL|toBlob\s*\(|MediaRecorder|ImageCapture|createImageBitmap|captureStream|getDisplayMedia/)).toEqual([]);
  });

  it('the only pixels ever read are a tiny brightness sample', () => {
    const readers = [...sources].filter(([, t]) => /getImageData/.test(t));
    expect(readers.map(([f]) => f)).toEqual(['src/agents/vision/visionAgent.ts']);
    const calls = [...readers[0]![1].matchAll(/getImageData\(([^)]*)\)/g)].map((m) => m[1]!.split(',').map((x) => Number(x.trim())));
    expect(calls.length).toBeGreaterThan(0);
    for (const [x, y, w, h] of calls) {
      expect([x, y]).toEqual([0, 0]);
      expect(Number.isFinite(w! * h!)).toBe(true);
      expect(w! * h!).toBeLessThanOrEqual(256);
    }
  });

  it('results go to IndexedDB in one place, settings and the PIN to localStorage in one place, and no cookies', () => {
    expect(offenders(/\bindexedDB\b/, ['src/agents/performance/resultStore.ts'])).toEqual([]);
    expect(offenders(/\blocalStorage\b|\bsessionStorage\b/, ['src/admin/keyValueStore.ts'])).toEqual([]);
    expect(offenders(/document\.cookie/)).toEqual([]);
  });
});
