// limelog#364: "127.5 kg" and "4×3 @ 132.5 kg" are laid out as "kg 127.5" and
// "3×4 …" inside a right-to-left line, because the number, the sign and the
// Latin unit are separate runs there. An isolate keeps such a reading in one
// left-to-right piece. It also works where <bdi> can't go: SVG text, labels and
// translated sentences. Left-to-right languages get the text as it is.
export function ltr(text: string): string {
  return typeof document !== 'undefined' && document.documentElement?.dir === 'rtl' ? `\u2066${text}\u2069` : text;
}
