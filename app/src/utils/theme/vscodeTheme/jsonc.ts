/**
 * Tolerant JSONC pre-parse for VS Code theme files: strip `//` line comments,
 * `/* block *​/` comments, and trailing commas while respecting string literals
 * (comment-like sequences inside a string are preserved verbatim). The result is
 * plain JSON ready for JSON.parse.
 *
 * Implemented as a character state machine over four states (outside / in-string
 * / in-line-comment / in-block-comment); each handler returns the index to
 * resume at (advancing past a consumed second character) and `emit`s any output.
 */

interface CommentState {
  inStr: boolean;
  strCh: string;
  inLine: boolean;
  inBlock: boolean;
}

type Emit = (character: string | undefined) => void;

// State inside a string literal: copy the char; a backslash copies the next char
// too (escape); the matching quote ends the string.
function inString(s: CommentState, ch: string, next: string | undefined, i: number, emit: Emit) {
  emit(ch);
  if (ch === '\\') { emit(next); return i + 1; }
  if (ch === s.strCh) s.inStr = false;
  return i;
}

// Outside any string/comment: open a string, a `//` line comment, or a `/*`
// block comment, else copy the char.
function outside(s: CommentState, ch: string, next: string | undefined, i: number, emit: Emit) {
  if (ch === '"' || ch === "'") { s.inStr = true; s.strCh = ch; emit(ch); return i; }
  if (ch === '/' && next === '/') { s.inLine = true; return i + 1; }
  if (ch === '/' && next === '*') { s.inBlock = true; return i + 1; }
  emit(ch);
  return i;
}

function consumeChar(s: CommentState, text: string, i: number, emit: Emit) {
  const ch = text.charAt(i), next = text[i + 1];
  if (s.inLine)  { if (ch === '\n') { s.inLine = false; emit(ch); } return i; }
  if (s.inBlock) { if (ch === '*' && next === '/') { s.inBlock = false; return i + 1; } return i; }
  if (s.inStr)   return inString(s, ch, next, i, emit);
  return outside(s, ch, next, i, emit);
}

function copyQuotedToken(text: string, start: number) {
  const quote = text.charAt(start);
  let token = quote;
  for (let i = start + 1; i < text.length; i++) {
    const ch = text.charAt(i);
    token += ch;
    if (ch === '\\' && i + 1 < text.length) token += text.charAt(++i);
    else if (ch === quote) return { token, end: i };
  }
  return { token, end: text.length - 1 };
}

function commaPrecedesClosingToken(text: string, commaIndex: number) {
  let next = commaIndex + 1;
  while (next < text.length && /\s/.test(text.charAt(next))) next++;
  return text[next] === '}' || text[next] === ']';
}

function stripTrailingCommas(text: string) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (ch === '"' || ch === "'") {
      const quoted = copyQuotedToken(text, i);
      out += quoted.token;
      i = quoted.end;
    } else if (ch !== ',' || !commaPrecedesClosingToken(text, i)) {
      out += ch;
    }
  }
  return out;
}

export function stripJsonc(text: string): string {
  let out = '';
  const emit: Emit = (c) => { out += c; };
  const s = { inStr: false, strCh: '', inLine: false, inBlock: false };
  for (let i = 0; i < text.length; i++) {
    i = consumeChar(s, text, i, emit);
  }
  return stripTrailingCommas(out);
}
