import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import { sanitizeMarkdownUrl } from '@gitpulse/core';
import { Icon } from './Icon.js';

interface MarkdownBodyProps {
  content: string;
  baseUrl?: string;
  /** Collapse comments taller than collapsedHeight with a "Read more" button (default: true). */
  collapsible?: boolean;
  /** Maximum visible height in pixels when collapsed (default: 160). */
  collapsedHeight?: number;
}

const mdParser = new Marked({
  gfm: true,
  breaks: true,
});

function renderSafeMarkdownHtml(content: string, baseUrl?: string): string {
  if (!content || !content.trim()) return '';

  const rawHtml = mdParser.parse(content, { async: false }) as string;
  const cleanHtml = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'textarea', 'select', 'button'],
    FORBID_ATTR: ['style'],
  });

  if (typeof document === 'undefined') return cleanHtml;

  const tpl = document.createElement('template');
  tpl.innerHTML = cleanHtml;

  // Resolve and validate all links (including GitLab relative links/uploads)
  for (const anchor of Array.from(tpl.content.querySelectorAll('a'))) {
    const rawHref = anchor.getAttribute('href') ?? '';
    const safeHref = sanitizeMarkdownUrl(rawHref, baseUrl);
    if (safeHref) {
      anchor.setAttribute('href', safeHref);
      anchor.setAttribute('title', safeHref);
    } else {
      anchor.removeAttribute('href');
    }
  }

  // Resolve and validate all images
  for (const img of Array.from(tpl.content.querySelectorAll('img'))) {
    const rawSrc = img.getAttribute('src') ?? '';
    const safeSrc = sanitizeMarkdownUrl(rawSrc, baseUrl);
    if (safeSrc) {
      img.setAttribute('src', safeSrc);
      img.setAttribute('loading', 'lazy');
      if (!img.getAttribute('title')) {
        img.setAttribute('title', img.getAttribute('alt') || safeSrc);
      }
    } else {
      img.remove();
    }
  }

  // Keep only read-only checkboxes for GFM task lists
  for (const inp of Array.from(tpl.content.querySelectorAll('input'))) {
    if (inp.getAttribute('type') === 'checkbox') {
      inp.setAttribute('disabled', '');
      inp.setAttribute('tabindex', '-1');
      inp.classList.add('md-task-checkbox');
      inp.parentElement?.classList.add('md-task-item');
    } else {
      inp.remove();
    }
  }

  // Wrap tables so wide tables scroll horizontally without breaking the inspector pane
  for (const table of Array.from(tpl.content.querySelectorAll('table'))) {
    if (!table.parentElement?.classList.contains('md-table-wrap')) {
      const wrap = document.createElement('div');
      wrap.className = 'md-table-wrap';
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
  }

  return tpl.innerHTML;
}

export const MarkdownBody: React.FC<MarkdownBodyProps> = ({
  content,
  baseUrl,
  collapsible = true,
  collapsedHeight = 160,
}) => {
  const html = useMemo(() => renderSafeMarkdownHtml(content, baseUrl), [content, baseUrl]);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  // Reset expansion state if the comment text changes
  useEffect(() => {
    setExpanded(false);
  }, [html]);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!collapsible || !el) {
      setIsOverflowing(false);
      return;
    }

    const measure = () => {
      // Only consider overflowing when content meaningfully exceeds collapsedHeight (+28px buffer)
      setIsOverflowing(el.scrollHeight > collapsedHeight + 28);
    };

    measure();

    const onDetailsToggle = (ev: Event) => {
      const details = ev.target as HTMLDetailsElement | null;
      if (details && details.tagName === 'DETAILS' && details.open) {
        setExpanded(true);
      }
    };
    el.addEventListener('toggle', onDetailsToggle, true);

    if (typeof ResizeObserver === 'undefined') {
      return () => el.removeEventListener('toggle', onDetailsToggle, true);
    }
    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(el);
    return () => {
      el.removeEventListener('toggle', onDetailsToggle, true);
      observer.disconnect();
    };
  }, [html, collapsible, collapsedHeight]);

  if (!html) return null;

  const isCollapsed = collapsible && isOverflowing && !expanded;

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
    if (anchor) {
      const href = anchor.getAttribute('href');
      if (href) {
        e.preventDefault();
        void window.gitpulse.openExternal(href);
        return;
      }
    }

    const img = target.closest('img[src]') as HTMLImageElement | null;
    if (img && !target.closest('a[href]')) {
      const src = img.getAttribute('src');
      if (src) {
        void window.gitpulse.openExternal(src);
      }
    }
  };

  return (
    <div className="md-collapsible">
      <div
        className={`md-collapse-wrap ${isCollapsed ? 'is-collapsed' : ''}`}
        style={isCollapsed ? { maxHeight: collapsedHeight } : undefined}
      >
        <div
          ref={bodyRef}
          className="md-body"
          onClick={handleClick}
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {isCollapsed && <div className="md-collapse-fade" aria-hidden="true" />}
      </div>
      {collapsible && isOverflowing && (
        <button
          type="button"
          className="md-read-more-btn"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={12} />
          <span>{expanded ? 'Show less' : 'Read more'}</span>
        </button>
      )}
    </div>
  );
};
