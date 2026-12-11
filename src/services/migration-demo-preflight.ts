// Shared by the demo receiver and the explicitly built offline source checker.
// This is a conservative allowlist for the isolated migration demo, not a new
// public archive format or a substitute for rendering the actual project.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { parse, type Expression, type Literal, type MemberExpression } from 'acorn';
import { parseHTMLContent } from '@hyperframes/core/compiler';
import { readProjectZip } from '../../shared/project-zip.ts';
import { assertWritableProjectPath, isTextProjectPath, projectPath, validateProjectTitle } from '../../shared/project-validation.ts';
import { getMimeType, sha256Hex } from '../studio/etag.ts';
import { lintProjectInMemory } from '../studio/engine/lint-project.ts';
import { InMemoryVirtualProject, resolveVirtualPath, virtualDirname, type VirtualFileRecord } from '../studio/virtual-project-store.ts';

export const MIGRATION_DEMO_MAX_BYTES = 20 * 1024 * 1024;
export const MIGRATION_DEMO_MAX_TEXT_BYTES = 16 * 1024 * 1024;
export const MIGRATION_PREFLIGHT_VERSION = 1;
export const migrationPreflightReasons = [
  'INVALID_TITLE', 'ARCHIVE_SIZE', 'ARCHIVE_MISMATCH', 'INVALID_ZIP', 'INVALID_PATH',
  'UNSUPPORTED_KIND', 'MISSING_ENTRY', 'INVALID_UTF8', 'TEXT_SIZE', 'INVALID_METADATA',
  'MISSING_REFERENCE', 'OFFLINE_POLICY', 'UNSUPPORTED_CONTENT', 'INVALID_MEDIA',
  'RENDER_LINT', 'PREFLIGHT_UNAVAILABLE',
] as const;
export type MigrationPreflightReason = typeof migrationPreflightReasons[number];
export type MigrationPreflightResult =
  | { outcome: 'eligible'; version: typeof MIGRATION_PREFLIGHT_VERSION }
  | { outcome: 'stay_on_old'; reason: MigrationPreflightReason };

type SourceKind = 'motion' | 'unsupported' | 'unknown';
type PreflightInput = {
  title: string; archiveSha256: string; bytes: number; archive: Buffer;
  /** An authoritative old-project classification may narrow, never widen, eligibility. */
  sourceKind?: SourceKind;
};
class StayOnOld extends Error {
  readonly reason: MigrationPreflightReason;
  constructor(reason: MigrationPreflightReason) { super(reason); this.reason = reason; }
}
function hold(reason: MigrationPreflightReason): never { throw new StayOnOld(reason); }

const MEDIA_FORMATS = new Map<string, { demuxer: string; kind: 'image' | 'audio' | 'video' }>([
  ['.png', { demuxer: 'png_pipe', kind: 'image' }],
  ['.jpg', { demuxer: 'jpeg_pipe', kind: 'image' }],
  ['.jpeg', { demuxer: 'jpeg_pipe', kind: 'image' }],
  ['.webp', { demuxer: 'webp_pipe', kind: 'image' }],
  ['.gif', { demuxer: 'gif_pipe', kind: 'image' }],
  ['.wav', { demuxer: 'wav', kind: 'audio' }],
  ['.mp3', { demuxer: 'mp3', kind: 'audio' }],
  ['.aac', { demuxer: 'aac', kind: 'audio' }],
  ['.flac', { demuxer: 'flac', kind: 'audio' }],
  ['.ogg', { demuxer: 'ogg', kind: 'audio' }],
  ['.m4a', { demuxer: 'mov', kind: 'audio' }],
  ['.mp4', { demuxer: 'mov', kind: 'video' }],
  ['.mov', { demuxer: 'mov', kind: 'video' }],
  ['.webm', { demuxer: 'matroska', kind: 'video' }],
]);

// Only stdin is an input protocol. No archive path is handed to FFmpeg, no
// probing of remote resources or execution of project scripts is permitted.
async function decodeMedia(data: Buffer, format: { demuxer: string; kind: 'image' | 'audio' | 'video' }, ffmpeg: string, timeout: number) {
  if (timeout <= 0) hold('PREFLIGHT_UNAVAILABLE');
  await new Promise<void>((resolve, reject) => {
    const maps = format.kind === 'audio' ? ['-map', '0:a'] :
      format.kind === 'video' ? ['-map', '0:v', '-map', '0:a?'] : ['-map', '0:v'];
    const child = spawn(ffmpeg, [
      '-hide_banner', '-v', 'error', '-xerror', '-err_detect', 'explode', '-nostdin',
      '-max_alloc', '134217728', '-threads', '1', '-protocol_whitelist', 'pipe',
      '-f', format.demuxer, '-i', 'pipe:0', ...maps, '-threads', '1',
      '-progress', 'pipe:1', '-nostats', '-f', 'null', '-',
    ], { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } });
    let progress = '', tooMuch = false, timedOut = false, unavailable = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, Math.min(timeout, 20_000));
    child.stdout.on('data', (chunk: Buffer) => {
      if (progress.length + chunk.length > 64 * 1024) { tooMuch = true; child.kill('SIGKILL'); }
      else progress += chunk.toString('ascii');
    });
    child.stdin.on('error', () => { /* A decode failure may close stdin early. */ });
    child.on('error', () => { unavailable = true; });
    child.on('close', code => {
      clearTimeout(timer);
      if (unavailable || timedOut || tooMuch) return reject(new StayOnOld('PREFLIGHT_UNAVAILABLE'));
      const decoded = format.kind === 'audio' ? /(?:^|\n)out_time_us=[1-9]\d*/ : /(?:^|\n)frame=\s*[1-9]\d*/;
      if (code !== 0 || !decoded.test(progress) || !progress.includes('progress=end')) return reject(new StayOnOld('INVALID_MEDIA'));
      resolve();
    });
    child.stdin.end(data);
  });
}

// This demo recognizes only declarative, literal-valued native GSAP timelines
// plus the exact locked GSAP 3.15.0 dependency. Arbitrary JavaScript, modules,
// runtime fetches and computed dependencies require a different acceptance gate.
const LOCKED_GSAP_SHA256 = '92bb9a96476f983d212a2bc4f54c889039c1696dd4461d40a736860938570fbb';
const forbiddenKeys = new Set(['__proto__', 'prototype', 'constructor']);
const animationKeys = new Set([
  'paused', 'duration', 'ease', 'delay', 'repeat', 'repeatDelay', 'yoyo', 'defaults',
  'x', 'y', 'z', 'xPercent', 'yPercent', 'scale', 'scaleX', 'scaleY', 'rotation',
  'rotationX', 'rotationY', 'skewX', 'skewY', 'opacity', 'autoAlpha', 'transformOrigin',
  'stagger', 'overwrite', 'immediateRender', 'visibility', 'display', 'fill', 'stroke',
  'color', 'backgroundColor',
]);
function propertyName(e: MemberExpression): string | undefined {
  if (!e.computed && e.property.type === 'Identifier') return e.property.name;
  if (e.computed && e.property.type === 'Literal' && typeof e.property.value === 'string') return e.property.value;
}
function member(e: Expression | Literal, object: string, property: string) {
  return e.type === 'MemberExpression' && e.object.type === 'Identifier' && e.object.name === object &&
    propertyName(e) === property;
}
function literal(e: Expression | Literal | null): boolean {
  if (!e) return false;
  if (e.type === 'Literal') {
    return e.value === null || typeof e.value === 'boolean' || typeof e.value === 'number' && Number.isFinite(e.value) ||
      typeof e.value === 'string' && !/url\s*\(|(?:https?|file|blob|data):|\/\//i.test(e.value);
  }
  if (e.type === 'UnaryExpression' && ['-', '+'].includes(e.operator)) return e.argument.type === 'Literal' && typeof e.argument.value === 'number';
  if (e.type === 'ArrayExpression') return e.elements.every(x => x !== null && x.type !== 'SpreadElement' && literal(x));
  if (e.type === 'ObjectExpression') return e.properties.every(p => p.type === 'Property' && p.kind === 'init' &&
    !p.computed && !p.method && !p.shorthand && animationKeys.has(p.key.type === 'Identifier' ? p.key.name : String(p.key.type === 'Literal' ? p.key.value : '')) &&
    literal(p.value as Expression));
  return false;
}
function isRegistry(e: Expression | Literal) { return member(e, 'window', '__timelines'); }
function timelineCall(e: Expression | Literal) {
  return e.type === 'CallExpression' && e.callee.type !== 'Super' && member(e.callee, 'gsap', 'timeline') &&
    e.arguments.length === 1 && e.arguments[0]?.type === 'ObjectExpression' &&
    e.arguments[0].properties.some(p => p.type === 'Property' && p.key.type === 'Identifier' &&
      p.key.name === 'paused' && p.value.type === 'Literal' && p.value.value === true) &&
    e.arguments.every(arg => arg.type !== 'SpreadElement' && literal(arg));
}
function checkScript(source: string, digest?: string): Set<string> {
  const registered = new Set<string>();
  if (digest === LOCKED_GSAP_SHA256 || !source.trim()) return registered;
  let ast;
  try { ast = parse(source, { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch { hold('RENDER_LINT'); }
  const timelines = new Set<string>();
  for (const statement of ast.body) {
    if (statement.type === 'EmptyStatement') continue;
    if (statement.type === 'VariableDeclaration' && ['const', 'let', 'var'].includes(statement.kind)) {
      for (const d of statement.declarations) {
        if (d.id.type !== 'Identifier' || !d.init || !timelineCall(d.init) || ['window', 'gsap'].includes(d.id.name)) hold('OFFLINE_POLICY');
        timelines.add(d.id.name);
      }
      continue;
    }
    if (statement.type !== 'ExpressionStatement') hold('OFFLINE_POLICY');
    const e = statement.expression;
    if (e.type === 'AssignmentExpression' && e.operator === '=' && e.left.type === 'MemberExpression') {
      if (isRegistry(e.left)) {
        const r = e.right;
        if (r.type === 'ObjectExpression' && r.properties.length === 0 ||
            r.type === 'LogicalExpression' && r.operator === '||' && isRegistry(r.left) &&
            r.right.type === 'ObjectExpression' && r.right.properties.length === 0) continue;
      } else if (e.left.object.type !== 'Super' && isRegistry(e.left.object) && propertyName(e.left) && !forbiddenKeys.has(propertyName(e.left)!)) {
        if (timelineCall(e.right) || e.right.type === 'Identifier' && timelines.has(e.right.name)) {
          registered.add(propertyName(e.left)!);
          continue;
        }
      }
    }
    if (e.type === 'CallExpression' && e.callee.type === 'MemberExpression' &&
        e.callee.object.type === 'Identifier' && timelines.has(e.callee.object.name) &&
        ['to', 'from', 'fromTo', 'set', 'addLabel'].includes(propertyName(e.callee) ?? '') &&
        e.arguments.every(a => a.type !== 'SpreadElement' && literal(a))) continue;
    hold('OFFLINE_POLICY');
  }
  return registered;
}

function reference(files: ReadonlyMap<string, Buffer>, owner: string, raw: string, optionalFragment = false): string | undefined {
  const value = raw.trim();
  if (optionalFragment && value.startsWith('#')) return;
  if (!value || value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(value) || /[\\\x00-\x1f]/.test(value)) hold('OFFLINE_POLICY');
  let base: string;
  try { base = decodeURIComponent(value.split(/[?#]/, 1)[0] ?? ''); }
  catch { hold('OFFLINE_POLICY'); }
  if (!base || base.startsWith('/') || /[\\\x00-\x1f]/.test(base) || /^[a-z][a-z0-9+.-]*:/i.test(base)) hold('OFFLINE_POLICY');
  const resolved = resolveVirtualPath(virtualDirname(owner), base);
  if (!resolved || !files.has(resolved)) hold('MISSING_REFERENCE');
  return resolved;
}
/** Internal CSS lexical step for the conservative demo dependency scan. */
export function cssWithoutComments(css: string): string {
  // A comment marker inside a CSS quoted value is text, not a comment.
  // Keep the original string tokens and reject unknown escape syntax.
  let text = '', quote: string | undefined;
  for (let i = 0; i < css.length; i++) {
    const char = css[i]!;
    if (char === '\\') hold('OFFLINE_POLICY');
    if (quote) {
      text += char;
      if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'") {
      quote = char;
      text += char;
    } else if (char === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) hold('RENDER_LINT');
      text += ' ';
      i = end + 1;
    } else text += char;
  }
  if (quote) hold('RENDER_LINT');
  return text;
}
function checkCss(files: ReadonlyMap<string, Buffer>, owner: string, css: string) {
  // Unsupported CSS escapes or indirection are held rather than guessed.
  const text = cssWithoutComments(css);
  if (text.includes('\\') || /@import\s+(?!url\s*\()/i.test(text) || /(?:image-set|image|src)\s*\(/i.test(text) || /(?:https?|file|blob|data):|\/\//i.test(text)) hold('OFFLINE_POLICY');
  const urls = [...text.matchAll(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^()"'\s]+))\s*\)/gi)];
  if (urls.length !== [...text.matchAll(/url\s*\(/gi)].length) hold('OFFLINE_POLICY');
  for (const m of urls) {
    const target = reference(files, owner, m[1] ?? m[2] ?? m[3]!, true);
    if (target) {
      const isImport = /@import\s*$/i.test(text.slice(0, m.index));
      if (isImport ? !/\.css$/i.test(target) : MEDIA_FORMATS.get(path.posix.extname(target).toLowerCase())?.kind !== 'image') hold('UNSUPPORTED_CONTENT');
    }
  }
}
function requireMedia(target: string | undefined, kind: 'image' | 'audio' | 'video') {
  if (!target || MEDIA_FORMATS.get(path.posix.extname(target).toLowerCase())?.kind !== kind) hold('INVALID_MEDIA');
}
function checkMarkup(files: ReadonlyMap<string, Buffer>, owner: string, html: string) {
  const doc = parseHTMLContent(html);
  // The native project linter traverses index and compositions/. A second
  // standalone design page elsewhere is not an editable Motion composition.
  if (owner !== 'index.html' && !owner.startsWith('compositions/')) hold('UNSUPPORTED_CONTENT');
  if (!owner.startsWith('compositions/components/') && !doc.querySelector('[data-composition-id]')) hold('UNSUPPORTED_KIND');
  const elements = new Set(Array.from(doc.querySelectorAll('*')));
  for (const el of elements) {
    if (el.localName.toLowerCase() === 'template') {
      const content = (el as HTMLTemplateElement).content;
      if (content) for (const nested of Array.from(content.querySelectorAll('*'))) elements.add(nested);
    }
  }
  let gsapLoaded = false;
  const registered = new Set<string>();
  for (const el of elements) {
    const tag = el.localName.toLowerCase();
    if (['iframe', 'object', 'embed', 'base', 'form', 'frame', 'portal'].includes(tag) ||
        ['srcdoc', 'ping', 'action', 'formaction', 'manifest'].some(a => el.hasAttribute(a)) || el.getAttributeNames().some(n => /^on/i.test(n)) ||
        tag === 'meta' && el.hasAttribute('http-equiv')) hold('OFFLINE_POLICY');
    for (const name of ['src', 'href', 'xlink:href', 'poster', 'data-composition-src', 'data-composition-file', 'background']) {
      const value = el.getAttribute(name);
      if (value === null) continue;
      const target = reference(files, owner, value, name === 'href' || name === 'xlink:href');
      if ((name === 'data-composition-src' || name === 'data-composition-file') && (!target || !target.startsWith('compositions/') || !target.endsWith('.html'))) hold('UNSUPPORTED_CONTENT');
      if (tag === 'script' && name === 'src' && target && !/\.m?js$/i.test(target)) hold('OFFLINE_POLICY');
      if (name === 'poster' || name === 'background' || name === 'src' && tag === 'img' ||
          (name === 'href' || name === 'xlink:href') && tag === 'image') requireMedia(target, 'image');
      if (name === 'src' && (tag === 'audio' || tag === 'video')) requireMedia(target, tag);
      if (name === 'src' && tag === 'source') {
        const parent = el.parentElement?.localName.toLowerCase();
        if (parent === 'audio' || parent === 'video') requireMedia(target, parent);
        else if (parent === 'picture') requireMedia(target, 'image');
        else hold('UNSUPPORTED_CONTENT');
      }
      if (name === 'href' && tag === 'link') {
        const rel = (el.getAttribute('rel') ?? '').trim().toLowerCase();
        if (rel === 'stylesheet') {
          if (!target || !/\.css$/i.test(target)) hold('UNSUPPORTED_CONTENT');
        } else if (['icon', 'shortcut icon', 'apple-touch-icon'].includes(rel)) requireMedia(target, 'image');
        else if (rel === 'alternate' && el.getAttribute('type') === 'video/mp4') requireMedia(target, 'video');
        else hold('OFFLINE_POLICY');
      }
      if (name === 'src' && tag === 'track' && (!target || !/\.vtt$/i.test(target))) hold('UNSUPPORTED_CONTENT');
    }
    if (el.hasAttribute('srcset')) {
      for (const candidate of el.getAttribute('srcset')!.split(',')) requireMedia(reference(files, owner, candidate.trim().split(/\s+/)[0] ?? ''), 'image');
    }
    for (const name of el.getAttributeNames()) {
      const value = el.getAttribute(name) ?? '';
      if (name === 'style' || /url\s*\(/i.test(value)) checkCss(files, owner, value);
    }
    if (tag === 'style') checkCss(files, owner, el.textContent ?? '');
    if (tag === 'script') {
      const type = (el.getAttribute('type') ?? '').trim().toLowerCase();
      if (type === 'application/json' || type === 'application/ld+json') {
        try { JSON.parse(el.textContent ?? ''); } catch { hold('INVALID_METADATA'); }
      } else {
        if (type && !['text/javascript', 'application/javascript'].includes(type)) hold('OFFLINE_POLICY');
        if (el.hasAttribute('async') || el.hasAttribute('defer')) hold('OFFLINE_POLICY');
        const src = el.getAttribute('src');
        if (src !== null) {
          const target = reference(files, owner, src);
          const data = target && files.get(target);
          if (!data) hold('MISSING_REFERENCE');
          if (sha256Hex(data) === LOCKED_GSAP_SHA256) gsapLoaded = true;
          else {
            if (!gsapLoaded) hold('OFFLINE_POLICY');
            for (const id of checkScript(data.toString('utf8'))) registered.add(id);
          }
        } else if ((el.textContent ?? '').trim()) {
          if (!gsapLoaded) hold('OFFLINE_POLICY');
          for (const id of checkScript(el.textContent ?? '')) registered.add(id);
        }
      }
    }
  }
  // A registry initializer alone is not an actual editable timeline.
  // A mounted composition delegates its timeline to the referenced document.
  for (const el of elements) {
    const id = el.getAttribute('data-composition-id');
    if (id && !el.hasAttribute('data-no-timeline') && !el.hasAttribute('data-composition-src') &&
        !el.hasAttribute('data-composition-file') && !registered.has(id)) hold('RENDER_LINT');
  }
  return doc;
}

type JsonRecord = Record<string, unknown>;
function object(value: unknown): value is JsonRecord { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function stringList(value: unknown): value is string[] { return Array.isArray(value) && value.every(v => typeof v === 'string'); }
function checkMetadata(files: ReadonlyMap<string, Buffer>, name: string, source: string) {
  let data: unknown;
  try { data = JSON.parse(source.trim()); } catch { hold('INVALID_METADATA'); }
  const markers = ['project.json', 'meta.json', 'hyperframes.json', 'motion-project.json', 'motion-assets.json', 'DESIGN-MANIFEST.json'];
  if (!markers.includes(name)) {
    if (markers.some(marker => marker.toLowerCase() === name.toLowerCase())) hold('INVALID_METADATA');
    return;
  }
  if (!object(data)) hold('INVALID_METADATA');
  for (const key of ['name', 'title', 'namingLanguage']) if (key in data && (typeof data[key] !== 'string' || !(data[key] as string).trim())) hold('INVALID_METADATA');
  if ('kind' in data && typeof data.kind !== 'string') hold('INVALID_METADATA');
  if (typeof data.kind === 'string' && !['motion', 'video', 'hyperframes'].includes(data.kind) ||
      'videoModel' in data && data.videoModel !== 'hyperframes-html') hold('UNSUPPORTED_KIND');
  if (name === 'DESIGN-MANIFEST.json') {
    if (data.schema !== 'open-design.design-manifest.v1' || typeof data.entryFile !== 'string' ||
        !object(data.sourceFiles) || !Array.isArray(data.screens) || !data.screens.every(s => object(s) && typeof s.file === 'string' && typeof s.role === 'string')) hold('INVALID_METADATA');
    if (data.entryFile !== 'index.html') hold('MISSING_ENTRY');
    for (const field of ['all', 'html', 'css', 'scriptsAndComponents', 'assets']) {
      const entries = data.sourceFiles[field];
      if (!stringList(entries)) hold('INVALID_METADATA');
      for (const entry of entries) reference(files, name, entry);
    }
    for (const screen of data.screens) reference(files, name, (screen as JsonRecord).file as string);
  } else if (name === 'hyperframes.json') {
    if (!('entry' in data) && !('paths' in data)) hold('INVALID_METADATA');
    if ('$schema' in data && data.$schema !== 'https://hyperframes.heygen.com/schema/hyperframes.json') hold('INVALID_METADATA');
    for (const key of ['width', 'height', 'fps', 'duration']) {
      if (key in data && (typeof data[key] !== 'number' || !Number.isFinite(data[key]) || Number(data[key]) <= 0)) hold('INVALID_METADATA');
    }
    if ('entry' in data && data.entry !== 'index.html') hold('INVALID_METADATA');
    if ('paths' in data && (!object(data.paths) || Object.values(data.paths).some(v => typeof v !== 'string' || v.startsWith('/') || v.includes('..') || /[:\\]/.test(v)))) hold('INVALID_METADATA');
  } else if (name === 'motion-assets.json') {
    if (!Array.isArray(data.assets)) hold('INVALID_METADATA');
    for (const asset of data.assets) {
      if (!object(asset) || typeof asset.path !== 'string') hold('INVALID_METADATA');
      reference(files, name, asset.path);
    }
  } else {
    if (!['title', 'name', 'entry', 'entryFile', 'namingLanguage', 'kind', 'videoModel'].some(k => k in data)) hold('INVALID_METADATA');
    if ('entryFile' in data && data.entryFile !== 'index.html' || 'entry' in data && data.entry !== 'index.html') hold('INVALID_METADATA');
  }
  // Unknown versions of recognized metadata are not silently interpreted.
  if ('schemaVersion' in data && data.schemaVersion !== 1 || 'version' in data && data.version !== 1) hold('INVALID_METADATA');
}

export async function preflightMigrationArchive(input: PreflightInput, ffmpeg = process.env.MOTION_MIGRATION_DEMO_FFMPEG): Promise<MigrationPreflightResult> {
  try {
    if (input.title.length > 100) hold('INVALID_TITLE');
    try { validateProjectTitle(input.title); } catch { hold('INVALID_TITLE'); }
    if (!input.archive.length || input.archive.length > MIGRATION_DEMO_MAX_BYTES) hold('ARCHIVE_SIZE');
    if (input.bytes !== input.archive.length || sha256Hex(input.archive) !== input.archiveSha256) hold('ARCHIVE_MISMATCH');
    if (input.sourceKind === 'unsupported') hold('UNSUPPORTED_KIND');
    let files: Map<string, Buffer>;
    try { files = readProjectZip(input.archive, MIGRATION_DEMO_MAX_BYTES); }
    catch (e) { hold(e instanceof Error && e.message.startsWith('PROJECT_ARCHIVE_TOO_LARGE') ? 'ARCHIVE_SIZE' : 'INVALID_ZIP'); }
    if (files.has('openmotion-projects.json')) hold('UNSUPPORTED_CONTENT');
    if (!files.has('index.html')) {
      // A Motion entry in another location is still incompatible with this
      // single-root contract; do not rename files or invent a composition.
      const hasMotionEntry = [...files].some(([name, data]) => /\.html?$/i.test(name) && data.toString('utf8').includes('data-composition-id'));
      hold(input.sourceKind === 'motion' || hasMotionEntry ? 'MISSING_ENTRY' : 'UNSUPPORTED_KIND');
    }
    const texts = new Map<string, string>();
    const records: VirtualFileRecord[] = [];
    const media = new Map<string, { data: Buffer; format: NonNullable<ReturnType<typeof MEDIA_FORMATS.get>> }>();
    for (const [name, data] of files) {
      try { assertWritableProjectPath(projectPath(name, true)); } catch { hold('INVALID_PATH'); }
      // These native Studio manifests are not emitted by the supported old
      // source formats. Do not silently accept unverified edit metadata.
      if (name.startsWith('.hyperframes/')) hold('UNSUPPORTED_CONTENT');
      const ext = path.posix.extname(name).toLowerCase();
      const isText = isTextProjectPath(name);
      const digest = sha256Hex(data);
      if (isText) {
        if (data.length > MIGRATION_DEMO_MAX_TEXT_BYTES) hold('TEXT_SIZE');
        let text: string;
        try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data); }
        catch { hold('INVALID_UTF8'); }
        if (text.includes('\0')) hold('INVALID_UTF8');
        texts.set(name, text);
        if (ext === '.svg') hold('UNSUPPORTED_CONTENT'); // No SVG decoder in this demo.
      } else {
        const format = MEDIA_FORMATS.get(ext);
        if (!format) hold('UNSUPPORTED_CONTENT');
        media.set(ext + ':' + digest, { data, format });
      }
      records.push({ path: name, blobScope: 'workspace', sha256: digest, sizeBytes: data.length, mimeType: getMimeType(name), isText, updatedAt: new Date(0) });
    }
    const rootHtml = texts.get('index.html')!;
    if (!rootHtml.trim()) hold('RENDER_LINT');
    const root = parseHTMLContent(rootHtml).querySelector('[data-composition-id]');
    if (!root) hold(input.sourceKind === 'motion' ? 'RENDER_LINT' : 'UNSUPPORTED_KIND');
    if (!root.getAttribute('data-composition-id')?.trim() ||
        ['data-width', 'data-height', 'data-duration'].some(k => !Number.isFinite(Number(root.getAttribute(k))) || Number(root.getAttribute(k)) <= 0)) hold('RENDER_LINT');
    for (const [name, text] of texts) {
      const ext = path.posix.extname(name).toLowerCase();
      if (ext === '.json') checkMetadata(files, name, text);
      if (ext === '.html') checkMarkup(files, name, text);
      if (ext === '.css') checkCss(files, name, text);
      if (ext === '.js' || ext === '.mjs') checkScript(text, sha256Hex(files.get(name)!));
    }
    const virtual = new InMemoryVirtualProject({ projectId: 'migration-validation', projectName: input.title,
      revision: input.archiveSha256, files: records, textContents: texts });
    const lint = await lintProjectInMemory(virtual);
    if (lint.totalErrors || lint.blocksRender) hold('RENDER_LINT');
    // In this isolated demo, media checks require the operator's explicit
    // local decoder. Never select an arbitrary executable from PATH.
    if (media.size && (!ffmpeg || !path.isAbsolute(ffmpeg))) hold('PREFLIGHT_UNAVAILABLE');
    const deadline = Date.now() + 60_000;
    for (const { data, format } of media.values()) await decodeMedia(data, format, ffmpeg!, deadline - Date.now());
    return { outcome: 'eligible', version: MIGRATION_PREFLIGHT_VERSION };
  } catch (error) {
    return { outcome: 'stay_on_old', reason: error instanceof StayOnOld ? error.reason : 'PREFLIGHT_UNAVAILABLE' };
  }
}
