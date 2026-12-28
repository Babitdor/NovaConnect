import type { LibraryFile } from './bots';

/** One line of the Library list: a folder or a file, with how deep it sits. */
export type LibraryRow = { file: LibraryFile; depth: number; label: string };

/** The tree NovaDesk sends (folders first, depth-first), minus what a closed folder hides. */
export function libraryRows(files: LibraryFile[], closed: ReadonlySet<string>): LibraryRow[] {
  return files
    .filter((file) => ![...closed].some((folder) => file.name.startsWith(`${folder}/`)))
    .map((file) => {
      const parts = file.name.split('/');
      return { file, depth: parts.length - 1, label: parts[parts.length - 1] };
    });
}

/** How many files a folder holds, at any depth. */
export function filesIn(files: LibraryFile[], folder: string): number {
  return files.filter((file) => !file.dir && file.name.startsWith(`${folder}/`)).length;
}

/**
 * How a file previews on the phone. Images, text, tables and sound show in the
 * app; video, PDFs and office documents open in another app on the phone.
 */
export type FileKind = 'image' | 'markdown' | 'table' | 'json' | 'html' | 'code' | 'text' | 'audio' | 'video' | 'pdf' | 'document' | 'archive' | 'other';

// Each extension: its kind, its MIME type, and the words the preview names it with.
const TYPES: Record<string, [FileKind, string, string]> = {
  png: ['image', 'image/png', 'PNG image'],
  jpg: ['image', 'image/jpeg', 'JPEG image'],
  jpeg: ['image', 'image/jpeg', 'JPEG image'],
  gif: ['image', 'image/gif', 'GIF image'],
  webp: ['image', 'image/webp', 'WebP image'],
  bmp: ['image', 'image/bmp', 'Bitmap image'],
  svg: ['image', 'image/svg+xml', 'SVG image'],
  md: ['markdown', 'text/markdown', 'Markdown'],
  markdown: ['markdown', 'text/markdown', 'Markdown'],
  csv: ['table', 'text/csv', 'CSV table'],
  tsv: ['table', 'text/tab-separated-values', 'TSV table'],
  json: ['json', 'application/json', 'JSON'],
  html: ['html', 'text/html', 'HTML page'],
  htm: ['html', 'text/html', 'HTML page'],
  txt: ['text', 'text/plain', 'Text'],
  log: ['text', 'text/plain', 'Log'],
  env: ['text', 'text/plain', 'Environment file'],
  ini: ['code', 'text/plain', 'INI settings'],
  toml: ['code', 'text/plain', 'TOML'],
  yaml: ['code', 'text/yaml', 'YAML'],
  yml: ['code', 'text/yaml', 'YAML'],
  xml: ['code', 'text/xml', 'XML'],
  css: ['code', 'text/css', 'CSS'],
  js: ['code', 'text/javascript', 'JavaScript'],
  jsx: ['code', 'text/javascript', 'JavaScript'],
  ts: ['code', 'text/plain', 'TypeScript'],
  tsx: ['code', 'text/plain', 'TypeScript'],
  py: ['code', 'text/x-python', 'Python'],
  rs: ['code', 'text/plain', 'Rust'],
  go: ['code', 'text/plain', 'Go'],
  java: ['code', 'text/plain', 'Java'],
  c: ['code', 'text/plain', 'C'],
  h: ['code', 'text/plain', 'C header'],
  cpp: ['code', 'text/plain', 'C++'],
  sh: ['code', 'text/x-sh', 'Shell script'],
  ps1: ['code', 'text/plain', 'PowerShell script'],
  sql: ['code', 'text/plain', 'SQL'],
  mp3: ['audio', 'audio/mpeg', 'MP3 audio'],
  wav: ['audio', 'audio/wav', 'WAV audio'],
  m4a: ['audio', 'audio/mp4', 'M4A audio'],
  aac: ['audio', 'audio/aac', 'AAC audio'],
  ogg: ['audio', 'audio/ogg', 'Ogg audio'],
  flac: ['audio', 'audio/flac', 'FLAC audio'],
  mp4: ['video', 'video/mp4', 'MP4 video'],
  mov: ['video', 'video/quicktime', 'QuickTime video'],
  webm: ['video', 'video/webm', 'WebM video'],
  mkv: ['video', 'video/x-matroska', 'MKV video'],
  pdf: ['pdf', 'application/pdf', 'PDF document'],
  doc: ['document', 'application/msword', 'Word document'],
  docx: ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word document'],
  xls: ['document', 'application/vnd.ms-excel', 'Excel workbook'],
  xlsx: ['document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel workbook'],
  ppt: ['document', 'application/vnd.ms-powerpoint', 'PowerPoint deck'],
  pptx: ['document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'PowerPoint deck'],
  odt: ['document', 'application/vnd.oasis.opendocument.text', 'OpenDocument text'],
  rtf: ['document', 'application/rtf', 'Rich text'],
  zip: ['archive', 'application/zip', 'ZIP archive'],
  gz: ['archive', 'application/gzip', 'Gzip archive'],
  tar: ['archive', 'application/x-tar', 'Tar archive'],
  '7z': ['archive', 'application/x-7z-compressed', '7-Zip archive'],
};

/** A file's kind, MIME type and name for people, from its extension. */
export function fileType(name: string): { kind: FileKind; mime: string; label: string } {
  const base = name.split('/').pop() ?? name;
  const ext = base.includes('.') ? (base.split('.').pop() ?? '').toLowerCase() : '';
  const known = TYPES[ext];
  if (known) return { kind: known[0], mime: known[1], label: known[2] };
  return { kind: 'other', mime: 'application/octet-stream', label: ext ? `${ext.toUpperCase()} file` : 'File' };
}

/** Kinds the app reads as text. */
export const TEXT_KINDS: ReadonlySet<FileKind> = new Set(['markdown', 'table', 'json', 'html', 'code', 'text']);

/**
 * Rows of a CSV (or, with a tab, a TSV): quoted fields may hold the separator,
 * line breaks and doubled quotes. Stops after `limit` rows.
 */
export function parseDelimited(text: string, separator: string, limit = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === separator) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if ((field || row.length) && rows.length < limit) rows.push([...row, field]);
  return rows;
}

/** "3 min ago", "yesterday", or the date: when a file was last saved. `modified` is in seconds or ms. */
export function savedWhen(modified: number, now = Date.now()): string {
  const ms = modified < 1e12 ? modified * 1000 : modified;
  const minutes = Math.floor((now - ms) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  if (hours < 48) return 'yesterday';
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
