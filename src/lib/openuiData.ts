/// What a model wrote, made safe to draw: the parser checks which props exist,
/// not what is in them. Lists are capped so one reply cannot stall the phone.

export const MAX_ROWS = 200;

export const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : fallback;

export const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const list = (value: unknown, max = MAX_ROWS): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);

export const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export type Field = { name: string; label: string; type: string; options: string[] };
export type Values = Record<string, string | boolean>;

export function formFields(value: unknown): Field[] {
  return list(value, 24).map((entry, k) => {
    const f = obj(entry);
    const name = str(f.name) || `field${k + 1}`;
    const options = list(f.options, 40).map((o) => str(o));
    const type = str(f.type, 'text');
    // A choice with nothing to choose from is still answerable as text.
    return { name, label: str(f.label) || name, type: (type === 'select' || type === 'radio') && !options.length ? 'text' : type, options };
  });
}

/** The message a sent form becomes: the same words NovaDesk sends. */
export function formMessage(title: string, fields: Field[], values: Values): string {
  const lines = fields.map((f) => `- ${f.label}: ${f.type === 'checkbox' ? (values[f.name] ? 'yes' : 'no') : String(values[f.name] ?? '') || '(blank)'}`);
  return `${title ? `${title}:` : 'My answers:'}\n${lines.join('\n')}`;
}
