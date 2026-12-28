import { describe, expect, it } from 'bun:test';
import {
  parseMarkdown,
  parseMarkdownInlines,
  sanitizeMarkdownUrl,
} from '../src/markdown/index.js';

describe('parseMarkdown (GFM)', () => {
  it('parses headings, paragraphs, horizontal rules, and inline formatting without breaking snake_case', () => {
    const md = [
      '## Review Summary',
      '',
      'Looks **good** overall! Check `my_var_name` and keep snake_case_identifier untouched.',
      'Also *italic*, ~~old~~, and ***both***.',
      '',
      '---',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({
      type: 'heading',
      level: 2,
      children: [{ type: 'text', text: 'Review Summary' }],
    });
    expect(blocks[1].type).toBe('paragraph');
    if (blocks[1].type === 'paragraph') {
      const textConcat = blocks[1].children
        .map((n) => (n.type === 'text' ? n.text : n.type === 'code' ? n.code : ''))
        .join('');
      expect(textConcat).toContain('snake_case_identifier');
      expect(blocks[1].children.some((n) => n.type === 'strong')).toBe(true);
      expect(blocks[1].children.some((n) => n.type === 'em')).toBe(true);
      expect(blocks[1].children.some((n) => n.type === 'del')).toBe(true);
      expect(blocks[1].children.some((n) => n.type === 'break')).toBe(true);
    }
    expect(blocks[2]).toEqual({ type: 'hr' });
  });

  it('parses fenced code blocks (including suggestion blocks) verbatim without stripping comments inside', () => {
    const md = [
      '```suggestion:-0+0',
      '<!-- keep inside code -->',
      'const x = 1;',
      '```',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toEqual([
      {
        type: 'code_block',
        language: 'suggestion:-0+0',
        code: '<!-- keep inside code -->\nconst x = 1;',
      },
    ]);
  });

  it('strips HTML comments outside code blocks and parses collapsible details/summary blocks', () => {
    const md = [
      '<!-- walkthrough_start -->',
      '<details>',
      '<summary><strong>Walkthrough</strong></summary>',
      '',
      '- Updated `RightInspector.tsx`',
      '- [x] Added copy button',
      '- [ ] Pending item',
      '</details>',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('details');
    if (blocks[0].type === 'details') {
      expect(blocks[0].summary).toEqual([
        { type: 'strong', children: [{ type: 'text', text: 'Walkthrough' }] },
      ]);
      expect(blocks[0].children).toHaveLength(1);
      const list = blocks[0].children[0];
      expect(list.type).toBe('list');
      if (list.type === 'list') {
        expect(list.items).toHaveLength(3);
        expect(list.items[0].checked).toBeUndefined();
        expect(list.items[1].checked).toBe(true);
        expect(list.items[2].checked).toBe(false);
      }
    }
  });

  it('parses GFM tables with alignments and escaped/code pipes', () => {
    const md = [
      '| File | Status | Coverage |',
      '| :--- | :---: | ---: |',
      '| `a | b` | **Pass** | 98% |',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('table');
    if (blocks[0].type === 'table') {
      expect(blocks[0].alignments).toEqual(['left', 'center', 'right']);
      expect(blocks[0].headers).toHaveLength(3);
      expect(blocks[0].rows).toHaveLength(1);
      expect(blocks[0].rows[0][0]).toEqual([{ type: 'code', code: 'a | b' }]);
    }
  });

  it('parses blockquotes and nested lists', () => {
    const md = [
      '> Quoted note',
      '> with second line',
      '',
      '1. First',
      '   - Nested bullet',
      '2. Second',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('blockquote');
    expect(blocks[1].type).toBe('list');
    if (blocks[1].type === 'list') {
      expect(blocks[1].ordered).toBe(true);
      expect(blocks[1].items).toHaveLength(2);
      expect(blocks[1].items[0].blocks.some((b) => b.type === 'list')).toBe(true);
    }
  });

  it('sanitizes URLs and resolves root-relative GitLab uploads against baseUrl', () => {
    expect(sanitizeMarkdownUrl('https://gitlab.com/org/repo/-/merge_requests/1')).toBe(
      'https://gitlab.com/org/repo/-/merge_requests/1',
    );
    expect(sanitizeMarkdownUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeMarkdownUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(
      sanitizeMarkdownUrl('/uploads/abc/img.png', 'https://gitlab.company.com/team/app/-/merge_requests/42'),
    ).toBe('https://gitlab.company.com/team/app/uploads/abc/img.png');
    expect(
      sanitizeMarkdownUrl('/team/app/-/issues/12', 'https://gitlab.company.com/team/app/-/merge_requests/42'),
    ).toBe('https://gitlab.company.com/team/app/-/issues/12');

    const inlines = parseMarkdownInlines(
      'See [docs](https://example.com/a_(b)) and https://gitlab.com/foo/bar. Bad [xss](javascript:alert(1)).',
    );
    const links = inlines.filter((n) => n.type === 'link');
    expect(links).toHaveLength(2);
    expect(links[0].href).toBe('https://example.com/a_(b)');
    expect(links[1].href).toBe('https://gitlab.com/foo/bar');
  });
});
