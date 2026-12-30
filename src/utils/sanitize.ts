import DOMPurify from 'dompurify';

const ALLOWED_TAGS = ['p', 'b', 'i', 'strong', 'em', 'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'code'];
const ALLOWED_ATTR = ['class'];

export function sanitizeHtmlString(rawHtml: string): string {
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: false,
  });
}

export function safeSetElementHtml(el: HTMLElement, rawHtml: string): void {
  const maybeSetHtml = (el as HTMLElement & { setHTML?: (html: string, opts?: unknown) => void }).setHTML;
  if (typeof maybeSetHtml === 'function') {
    maybeSetHtml.call(el, rawHtml, {
      sanitizer: {
        elements: ALLOWED_TAGS,
        attributes: ALLOWED_ATTR,
      },
    });
    return;
  }
  el.innerHTML = sanitizeHtmlString(rawHtml);
}
