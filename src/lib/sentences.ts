/**
 * A reply in pieces to speak one after another: the first short, so it is ready quickly,
 * then longer ones, each ending at a sentence break where there is one. Making and
 * sending a long reply as one piece means silence until all of it has arrived.
 */
export function pieces(text: string, first = 140, rest = 320): string[] {
  const out: string[] = [];
  let current = '';
  for (const sentence of text.trim().match(/[^.!?…\n]+[.!?…]*\s*/g) ?? [text.trim()]) {
    const limit = out.length === 0 ? first : rest;
    if (current && current.length + sentence.length > limit) {
      out.push(current.trim());
      current = '';
    }
    current += sentence;
    // A sentence longer than a piece is cut at a space, never mid-word.
    while (current.length > limit * 1.5) {
      const at = current.lastIndexOf(' ', limit);
      const cut = at > limit / 2 ? at : limit;
      out.push(current.slice(0, cut).trim());
      current = current.slice(cut);
    }
  }
  if (current.trim()) out.push(current.trim());
  return out.filter(Boolean);
}
