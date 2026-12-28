export type MarkdownInlineNode =
  | { type: 'text'; text: string }
  | { type: 'break' }
  | { type: 'code'; code: string }
  | { type: 'strong'; children: MarkdownInlineNode[] }
  | { type: 'em'; children: MarkdownInlineNode[] }
  | { type: 'del'; children: MarkdownInlineNode[] }
  | { type: 'link'; href: string; children: MarkdownInlineNode[] }
  | { type: 'image'; src: string; alt: string };

export interface MarkdownListItem {
  checked?: boolean;
  blocks: MarkdownBlockNode[];
}

export type MarkdownTableAlign = 'left' | 'center' | 'right' | null;

export type MarkdownBlockNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInlineNode[] }
  | { type: 'paragraph'; children: MarkdownInlineNode[] }
  | { type: 'code_block'; language: string; code: string }
  | { type: 'blockquote'; children: MarkdownBlockNode[] }
  | { type: 'list'; ordered: boolean; start: number; items: MarkdownListItem[] }
  | {
      type: 'table';
      headers: MarkdownInlineNode[][];
      alignments: MarkdownTableAlign[];
      rows: MarkdownInlineNode[][][];
    }
  | { type: 'hr' }
  | { type: 'details'; summary: MarkdownInlineNode[]; children: MarkdownBlockNode[] };

export interface ParseMarkdownOptions {
  /** Optional origin or base URL (e.g. https://gitlab.com/org/repo) for resolving root-relative links/images. */
  baseUrl?: string;
}

const MAX_INLINE_DEPTH = 8;
const MAX_BLOCK_DEPTH = 8;

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m) => HTML_ENTITIES[m] ?? m);
}

/**
 * Validates and normalizes URLs for links and images.
 * Allows http:, https:, and mailto: URLs; resolves root-relative paths when baseUrl is provided.
 * Rejects javascript:, data:, vbscript:, and malformed URLs.
 */
export function sanitizeMarkdownUrl(rawUrl: string, baseUrl?: string): string | null {
  const cleaned = decodeEntities(rawUrl)
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  if (!cleaned) return null;

  if (cleaned.startsWith('/') && !cleaned.startsWith('//') && baseUrl) {
    try {
      const parsedBase = new URL(baseUrl);
      if (parsedBase.protocol === 'http:' || parsedBase.protocol === 'https:') {
        // GitLab MR uploads (/uploads/<hash>/<file>) are relative to the project root (before /-/...)
        if (cleaned.startsWith('/uploads/') && parsedBase.pathname.includes('/-/')) {
          const projectPath = parsedBase.pathname.split('/-/')[0];
          return new URL(`${projectPath}${cleaned}`, parsedBase.origin).toString();
        }
        return new URL(cleaned, parsedBase.origin).toString();
      }
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(cleaned);
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function isHorizontalRule(line: string): boolean {
  return (
    /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line) ||
    /^\s*<hr\s*\/?>\s*$/i.test(line)
  );
}

function parseFenceOpen(line: string): { indent: number; char: '`' | '~'; count: number; lang: string } | null {
  const match = line.match(/^([ ]{0,3})(`{3,}|~{3,})(.*)$/);
  if (!match) return null;
  const char = match[2][0] as '`' | '~';
  const lang = match[3].trim();
  // CommonMark: backtick info strings cannot contain backticks
  if (char === '`' && lang.includes('`')) return null;
  return { indent: match[1].length, char, count: match[2].length, lang };
}

function isFenceClose(line: string, char: '`' | '~', minCount: number): boolean {
  const match = line.match(/^[ ]{0,3}(`{3,}|~{3,})\s*$/);
  if (!match) return false;
  return match[1][0] === char && match[1].length >= minCount;
}

function isTableSeparator(line: string): boolean {
  if (!line.includes('-')) return false;
  return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  let inCode = false;
  let codeTickLen = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && !inCode && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
      current += '|';
      i++;
      continue;
    }
    if (ch === '`') {
      let ticks = 1;
      while (i + ticks < trimmed.length && trimmed[i + ticks] === '`') ticks++;
      current += '`'.repeat(ticks);
      if (!inCode) {
        inCode = true;
        codeTickLen = ticks;
      } else if (ticks === codeTickLen) {
        inCode = false;
        codeTickLen = 0;
      }
      i += ticks - 1;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableAlignments(line: string): MarkdownTableAlign[] {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

function matchListStart(line: string): { indent: number; ordered: boolean; start: number; content: string; markerWidth: number } | null {
  if (isHorizontalRule(line)) return null;
  const ul = line.match(/^([ ]*)([-*+])[ \t]+(.*)$/);
  if (ul) {
    return {
      indent: ul[1].length,
      ordered: false,
      start: 1,
      content: ul[3],
      markerWidth: ul[1].length + 2,
    };
  }
  const ol = line.match(/^([ ]*)(\d{1,9})\.[ \t]+(.*)$/);
  if (ol) {
    return {
      indent: ol[1].length,
      ordered: true,
      start: Number(ol[2]),
      content: ol[3],
      markerWidth: ol[1].length + ol[2].length + 2,
    };
  }
  return null;
}

function isBlockStarter(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (!line.trim()) return true;
  if (parseFenceOpen(line)) return true;
  if (/^[ ]{0,3}#{1,6}(?:\s|$)/.test(line)) return true;
  if (isHorizontalRule(line)) return true;
  if (/^[ ]{0,3}>/.test(line)) return true;
  if (matchListStart(line)) return true;
  if (/^\s*<details(?:\s[^>]*)?>/i.test(line)) return true;
  if (/^\s*<!--/.test(line)) return true;
  if (line.includes('|') && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) return true;
  return false;
}

function extractUrlInParens(text: string, startIndex: number): { url: string; endIndex: number } | null {
  if (text[startIndex] !== '(') return null;
  let depth = 0;
  let i = startIndex + 1;

  // Skip leading whitespace
  while (i < text.length && /\s/.test(text[i])) i++;

  // Angle-bracketed destination: (<https://...>)
  if (text[i] === '<') {
    const closeAngle = text.indexOf('>', i + 1);
    if (closeAngle === -1) return null;
    const url = text.slice(i + 1, closeAngle);
    const closeParen = text.indexOf(')', closeAngle + 1);
    if (closeParen === -1) return null;
    return { url, endIndex: closeParen + 1 };
  }

  let urlEnd = -1;
  const urlStart = i;
  for (; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i++;
      continue;
    }
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      if (depth === 0) {
        if (urlEnd === -1) urlEnd = i;
        return { url: text.slice(urlStart, urlEnd).trim(), endIndex: i + 1 };
      }
      depth--;
    } else if (/\s/.test(ch) && urlEnd === -1) {
      urlEnd = i;
    }
  }
  return null;
}

function findClosingBracket(text: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      i++;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function stripInlineHtmlComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, '');
}

export function parseMarkdownInlines(
  rawInput: string,
  options: ParseMarkdownOptions = {},
  depth = 0,
): MarkdownInlineNode[] {
  const input = stripInlineHtmlComments(rawInput);
  if (!input) return [];
  if (depth >= MAX_INLINE_DEPTH) {
    return [{ type: 'text', text: decodeEntities(input) }];
  }

  const nodes: MarkdownInlineNode[] = [];
  let textBuf = '';
  let i = 0;

  const flushText = () => {
    if (textBuf) {
      nodes.push({ type: 'text', text: decodeEntities(textBuf) });
      textBuf = '';
    }
  };

  while (i < input.length) {
    const ch = input[i];

    // Newline -> explicit soft break (GitLab/GitHub GFM comment behavior)
    if (ch === '\n') {
      // Trim trailing two spaces (Markdown hard break)
      textBuf = textBuf.replace(/[ ]+$/, '');
      flushText();
      nodes.push({ type: 'break' });
      i++;
      continue;
    }

    // Backslash escape
    if (ch === '\\' && i + 1 < input.length && /[\\`*_{}[\]()#+\-.!~|<>]/.test(input[i + 1])) {
      textBuf += input[i + 1];
      i += 2;
      continue;
    }

    // Inline code span: `...` or ``...``
    if (ch === '`') {
      let ticks = 1;
      while (i + ticks < input.length && input[i + ticks] === '`') ticks++;
      const delim = '`'.repeat(ticks);
      let closeIdx = input.indexOf(delim, i + ticks);
      // Ensure closing delimiter has exact same tick count
      while (closeIdx !== -1) {
        const beforeOk = input[closeIdx - 1] !== '`';
        const afterOk = input[closeIdx + ticks] !== '`';
        if (beforeOk && afterOk) break;
        closeIdx = input.indexOf(delim, closeIdx + 1);
      }
      if (closeIdx !== -1) {
        let code = input.slice(i + ticks, closeIdx).replace(/\n/g, ' ');
        if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && /[^ ]/.test(code)) {
          code = code.slice(1, -1);
        }
        flushText();
        nodes.push({ type: 'code', code });
        i = closeIdx + ticks;
        continue;
      }
      textBuf += delim;
      i += ticks;
      continue;
    }

    // Image: ![alt](url)
    if (ch === '!' && input[i + 1] === '[') {
      const closeBracket = findClosingBracket(input, i + 1);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const extracted = extractUrlInParens(input, closeBracket + 1);
        if (extracted) {
          const alt = decodeEntities(input.slice(i + 2, closeBracket));
          const safeSrc = sanitizeMarkdownUrl(extracted.url, options.baseUrl);
          if (safeSrc) {
            flushText();
            nodes.push({ type: 'image', src: safeSrc, alt });
            i = extracted.endIndex;
            continue;
          }
        }
      }
    }

    // Link: [label](url)
    if (ch === '[') {
      const closeBracket = findClosingBracket(input, i);
      if (closeBracket !== -1 && input[closeBracket + 1] === '(') {
        const extracted = extractUrlInParens(input, closeBracket + 1);
        if (extracted) {
          const label = input.slice(i + 1, closeBracket);
          const safeHref = sanitizeMarkdownUrl(extracted.url, options.baseUrl);
          if (safeHref) {
            flushText();
            nodes.push({
              type: 'link',
              href: safeHref,
              children: parseMarkdownInlines(label, options, depth + 1),
            });
            i = extracted.endIndex;
            continue;
          }
        }
      }
    }

    // Inline HTML tags commonly found in GitLab/GitHub comments
    if (ch === '<') {
      const rest = input.slice(i);

      // <br> / <br/>
      const brMatch = rest.match(/^<br\s*\/?>/i);
      if (brMatch) {
        flushText();
        nodes.push({ type: 'break' });
        i += brMatch[0].length;
        continue;
      }

      // Angle-bracket autolink: <https://...>
      const autoAngle = rest.match(/^<(https?:\/\/[^\s>]+)>/i);
      if (autoAngle) {
        const safeHref = sanitizeMarkdownUrl(autoAngle[1], options.baseUrl);
        if (safeHref) {
          flushText();
          nodes.push({ type: 'link', href: safeHref, children: [{ type: 'text', text: autoAngle[1] }] });
          i += autoAngle[0].length;
          continue;
        }
      }

      // <a href="...">...</a>
      const anchorMatch = rest.match(/^<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (anchorMatch) {
        const safeHref = sanitizeMarkdownUrl(anchorMatch[1], options.baseUrl);
        flushText();
        if (safeHref) {
          nodes.push({
            type: 'link',
            href: safeHref,
            children: parseMarkdownInlines(anchorMatch[2], options, depth + 1),
          });
        } else {
          nodes.push(...parseMarkdownInlines(anchorMatch[2], options, depth + 1));
        }
        i += anchorMatch[0].length;
        continue;
      }

      // <img src="..." alt="...">
      const imgMatch = rest.match(/^<img\s+([^>]+?)\/?\s*>/i);
      if (imgMatch) {
        const attrs = imgMatch[1];
        const srcM = attrs.match(/src=["']([^"']+)["']/i);
        const altM = attrs.match(/alt=["']([^"']*)["']/i);
        if (srcM) {
          const safeSrc = sanitizeMarkdownUrl(srcM[1], options.baseUrl);
          if (safeSrc) {
            flushText();
            nodes.push({ type: 'image', src: safeSrc, alt: decodeEntities(altM?.[1] ?? '') });
            i += imgMatch[0].length;
            continue;
          }
        }
      }

      // <code>...</code> or <kbd>...</kbd>
      const codeTag = rest.match(/^<(code|kbd)>([\s\S]*?)<\/\1>/i);
      if (codeTag) {
        flushText();
        nodes.push({ type: 'code', code: decodeEntities(codeTag[2]) });
        i += codeTag[0].length;
        continue;
      }

      // <strong>/<b>, <em>/<i>, <del>/<s>, <sub>/<sup>
      const fmtTag = rest.match(/^<(strong|b|em|i|del|s|sub|sup)>([\s\S]*?)<\/\1>/i);
      if (fmtTag) {
        const tag = fmtTag[1].toLowerCase();
        const inner = parseMarkdownInlines(fmtTag[2], options, depth + 1);
        flushText();
        if (tag === 'strong' || tag === 'b') {
          nodes.push({ type: 'strong', children: inner });
        } else if (tag === 'em' || tag === 'i') {
          nodes.push({ type: 'em', children: inner });
        } else if (tag === 'del' || tag === 's') {
          nodes.push({ type: 'del', children: inner });
        } else {
          nodes.push(...inner);
        }
        i += fmtTag[0].length;
        continue;
      }
    }

    // Bold + italic: ***text***
    if (input.startsWith('***', i) && input[i + 3] && !/\s/.test(input[i + 3])) {
      const closeIdx = input.indexOf('***', i + 3);
      if (closeIdx !== -1 && closeIdx > i + 3) {
        flushText();
        nodes.push({
          type: 'strong',
          children: [
            {
              type: 'em',
              children: parseMarkdownInlines(input.slice(i + 3, closeIdx), options, depth + 1),
            },
          ],
        });
        i = closeIdx + 3;
        continue;
      }
    }

    // Bold: **text** or __text__ (word-boundary guarded for __)
    if (
      (input.startsWith('**', i) && input[i + 2] && !/\s/.test(input[i + 2])) ||
      (input.startsWith('__', i) &&
        input[i + 2] &&
        !/\s/.test(input[i + 2]) &&
        (i === 0 || !/\w/.test(input[i - 1])))
    ) {
      const delim = input.slice(i, i + 2);
      let searchFrom = i + 2;
      let closeIdx = -1;
      while (searchFrom < input.length) {
        const idx = input.indexOf(delim, searchFrom);
        if (idx === -1) break;
        const prevChar = input[idx - 1];
        const nextChar = input[idx + 2];
        const boundaryOk = delim === '**' || !nextChar || !/\w/.test(nextChar);
        if (prevChar && !/\s/.test(prevChar) && boundaryOk) {
          closeIdx = idx;
          break;
        }
        searchFrom = idx + 1;
      }
      if (closeIdx !== -1) {
        flushText();
        nodes.push({
          type: 'strong',
          children: parseMarkdownInlines(input.slice(i + 2, closeIdx), options, depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (input.startsWith('~~', i) && input[i + 2] && !/\s/.test(input[i + 2])) {
      const closeIdx = input.indexOf('~~', i + 2);
      if (closeIdx !== -1 && closeIdx > i + 2 && !/\s/.test(input[closeIdx - 1])) {
        flushText();
        nodes.push({
          type: 'del',
          children: parseMarkdownInlines(input.slice(i + 2, closeIdx), options, depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic: *text* or _text_ (word-boundary guarded for _ so snake_case_identifiers stay intact)
    if (
      (ch === '*' && input[i + 1] !== '*' && input[i + 1] && !/\s/.test(input[i + 1])) ||
      (ch === '_' &&
        input[i + 1] !== '_' &&
        input[i + 1] &&
        !/\s/.test(input[i + 1]) &&
        (i === 0 || !/\w/.test(input[i - 1])))
    ) {
      const delim = ch;
      let searchFrom = i + 1;
      let closeIdx = -1;
      while (searchFrom < input.length) {
        const idx = input.indexOf(delim, searchFrom);
        if (idx === -1) break;
        if (input[idx] === '\n') break;
        // Skip doubled delimiter inside
        if (input[idx + 1] === delim) {
          searchFrom = idx + 2;
          continue;
        }
        const prevChar = input[idx - 1];
        const nextChar = input[idx + 1];
        const boundaryOk = delim === '*' || !nextChar || !/\w/.test(nextChar);
        if (prevChar && !/\s/.test(prevChar) && boundaryOk) {
          closeIdx = idx;
          break;
        }
        searchFrom = idx + 1;
      }
      if (closeIdx !== -1 && !input.slice(i + 1, closeIdx).includes('\n')) {
        flushText();
        nodes.push({
          type: 'em',
          children: parseMarkdownInlines(input.slice(i + 1, closeIdx), options, depth + 1),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    // Bare autolink: https://... or http://...
    if (
      (input.startsWith('https://', i) || input.startsWith('http://', i)) &&
      (i === 0 || /[\s([{"']/.test(input[i - 1]))
    ) {
      const match = input.slice(i).match(/^https?:\/\/[^\s<>]+/i);
      if (match) {
        let raw = match[0];
        // Trim trailing sentence punctuation while preserving balanced parentheses
        while (raw.length > 0) {
          const last = raw[raw.length - 1];
          if (/[.,;:!?'"\]}]/.test(last)) {
            raw = raw.slice(0, -1);
          } else if (last === ')') {
            const opens = (raw.match(/\(/g) ?? []).length;
            const closes = (raw.match(/\)/g) ?? []).length;
            if (closes > opens) raw = raw.slice(0, -1);
            else break;
          } else {
            break;
          }
        }
        const safeHref = sanitizeMarkdownUrl(raw, options.baseUrl);
        if (safeHref) {
          flushText();
          nodes.push({ type: 'link', href: safeHref, children: [{ type: 'text', text: raw }] });
          i += raw.length;
          continue;
        }
      }
    }

    textBuf += ch;
    i++;
  }

  flushText();
  return nodes;
}

function parseBlocks(lines: string[], options: ParseMarkdownOptions, depth: number): MarkdownBlockNode[] {
  const blocks: MarkdownBlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Multi-line or single-line HTML comment: <!-- ... -->
    if (/^\s*<!--/.test(line)) {
      if (line.includes('-->')) {
        const remainder = line.replace(/<!--[\s\S]*?-->/g, '').trim();
        if (remainder) {
          blocks.push({ type: 'paragraph', children: parseMarkdownInlines(remainder, options) });
        }
        i++;
        continue;
      }
      i++;
      while (i < lines.length && !lines[i].includes('-->')) i++;
      if (i < lines.length) i++;
      continue;
    }

    // Fenced code block (``` or ~~~)
    const fence = parseFenceOpen(line);
    if (fence) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !isFenceClose(lines[i], fence.char, fence.count)) {
        const codeLine = fence.indent > 0 ? lines[i].replace(new RegExp(`^[ ]{1,${fence.indent}}`), '') : lines[i];
        codeLines.push(codeLine);
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      blocks.push({
        type: 'code_block',
        language: fence.lang,
        code: codeLines.join('\n'),
      });
      continue;
    }

    // Collapsible <details> block (common in GitLab/GitHub bot comments)
    if (/^\s*<details(?:\s[^>]*)?>/i.test(line) && depth < MAX_BLOCK_DEPTH) {
      const detailsLines: string[] = [];
      let nesting = 0;
      let firstLine = line.replace(/^\s*<details(?:\s[^>]*)?>/i, '');
      nesting = 1;

      if (/<\/details>/i.test(firstLine)) {
        const beforeClose = firstLine.replace(/<\/details>[\s\S]*$/i, '');
        detailsLines.push(beforeClose);
        i++;
      } else {
        if (firstLine.trim()) detailsLines.push(firstLine);
        i++;
        while (i < lines.length && nesting > 0) {
          const cur = lines[i];
          const opens = (cur.match(/<details(?:\s[^>]*)?>/gi) ?? []).length;
          const closes = (cur.match(/<\/details>/gi) ?? []).length;
          nesting += opens - closes;
          if (nesting <= 0) {
            const beforeClose = cur.replace(/<\/details>[\s\S]*$/i, '');
            if (beforeClose.trim()) detailsLines.push(beforeClose);
            i++;
            break;
          }
          detailsLines.push(cur);
          i++;
        }
      }

      const rawInner = detailsLines.join('\n');
      let summaryText = 'Details';
      let bodyText = rawInner;
      const summaryMatch = rawInner.match(/<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary>/i);
      if (summaryMatch) {
        summaryText = summaryMatch[1].trim() || 'Details';
        bodyText = rawInner.replace(/<summary(?:\s[^>]*)?>[\s\S]*?<\/summary>/i, '');
      }
      blocks.push({
        type: 'details',
        summary: parseMarkdownInlines(summaryText, options),
        children: parseBlocks(bodyText.split('\n'), options, depth + 1),
      });
      continue;
    }

    // Heading: # ... ######
    const headingMatch = line.match(/^[ ]{0,3}(#{1,6})(?:[ \t]+(.+?))?(?:[ \t]+#*)?[ \t]*$/);
    if (headingMatch && headingMatch[2]) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        children: parseMarkdownInlines(headingMatch[2].trim(), options),
      });
      i++;
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const rawHeaders = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1]);
      const colCount = Math.max(rawHeaders.length, alignments.length);
      const headers = Array.from({ length: colCount }, (_, c) =>
        parseMarkdownInlines(rawHeaders[c] ?? '', options),
      );
      const normalizedAligns: MarkdownTableAlign[] = Array.from(
        { length: colCount },
        (_, c) => alignments[c] ?? null,
      );
      i += 2;
      const rows: MarkdownInlineNode[][][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        if (parseFenceOpen(lines[i])) break;
        const cells = splitTableRow(lines[i]);
        rows.push(
          Array.from({ length: colCount }, (_, c) => parseMarkdownInlines(cells[c] ?? '', options)),
        );
        i++;
      }
      blocks.push({ type: 'table', headers, alignments: normalizedAligns, rows });
      continue;
    }

    // Blockquote: > ...
    if (/^[ ]{0,3}>/.test(line) && depth < MAX_BLOCK_DEPTH) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^[ ]{0,3}>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^[ ]{0,3}>[ ]?/, ''));
        i++;
      }
      blocks.push({
        type: 'blockquote',
        children: parseBlocks(quoteLines, options, depth + 1),
      });
      continue;
    }

    // Unordered or Ordered List (including GFM task list items & nested blocks)
    const listFirst = matchListStart(line);
    if (listFirst && depth < MAX_BLOCK_DEPTH) {
      const ordered = listFirst.ordered;
      const start = listFirst.start;
      const baseIndent = listFirst.indent;
      const items: MarkdownListItem[] = [];

      while (i < lines.length) {
        const curMatch = matchListStart(lines[i]);
        if (!curMatch || curMatch.indent !== baseIndent || curMatch.ordered !== ordered) break;

        let firstContent = curMatch.content;
        let checked: boolean | undefined;
        const taskMatch = firstContent.match(/^\[([ xX])\][ \t]+(.*)$/);
        if (taskMatch) {
          checked = taskMatch[1].toLowerCase() === 'x';
          firstContent = taskMatch[2];
        }

        const itemLines: string[] = [firstContent];
        const minContentIndent = curMatch.markerWidth;
        i++;

        while (i < lines.length) {
          const nextLine = lines[i];
          if (!nextLine.trim()) {
            // Look ahead to see if another indented line or sibling list item continues
            let look = i + 1;
            while (look < lines.length && !lines[look].trim()) look++;
            if (look < lines.length) {
              const nextIndent = nextLineIndent(lines[look]);
              const sibling = matchListStart(lines[look]);
              if (sibling && sibling.indent === baseIndent && sibling.ordered === ordered) {
                i = look;
                break;
              }
              if (nextIndent >= minContentIndent || nextIndent > baseIndent) {
                itemLines.push('');
                i++;
                continue;
              }
            }
            break;
          }

          const nextMatch = matchListStart(nextLine);
          if (nextMatch && nextMatch.indent <= baseIndent) break;

          const indent = nextLineIndent(nextLine);
          if (indent >= minContentIndent) {
            itemLines.push(nextLine.slice(minContentIndent));
            i++;
          } else if (indent > baseIndent) {
            itemLines.push(nextLine.slice(baseIndent + 2));
            i++;
          } else {
            // Lazy continuation line (only if not starting another block)
            if (isBlockStarter(lines, i)) break;
            itemLines.push(nextLine.trim());
            i++;
          }
        }

        items.push({
          checked,
          blocks: parseBlocks(itemLines, options, depth + 1),
        });
      }

      blocks.push({ type: 'list', ordered, start, items });
      continue;
    }

    // Paragraph: collect contiguous non-block-starter lines
    const paraLines: string[] = [line];
    i++;
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i]);
      i++;
    }
    const paraText = paraLines.join('\n').trim();
    if (paraText) {
      blocks.push({
        type: 'paragraph',
        children: parseMarkdownInlines(paraText, options),
      });
    }
  }

  return blocks;
}

function nextLineIndent(line: string): number {
  const m = line.match(/^([ ]*)/);
  return m ? m[1].length : 0;
}

/**
 * Parses GitHub/GitLab Flavored Markdown into a safe, framework-agnostic AST.
 * Shared across Desktop (React) and Mobile (React Native).
 */
export function parseMarkdown(markdown: string, options: ParseMarkdownOptions = {}): MarkdownBlockNode[] {
  if (!markdown) return [];
  const normalized = markdown.replace(/\r\n?/g, '\n');
  return parseBlocks(normalized.split('\n'), options, 0);
}
