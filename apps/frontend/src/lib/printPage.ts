/**
 * Page CSS for a printed document without the browser's own header (title and address) and footer
 * (page number and date). Chrome prints those in the page margins, so the page gets no margin and
 * `page` (the element holding each page's content) gets the same space as padding instead, repeated
 * on every printed page when its content runs over.
 */
export function printPageCss(size: string, margin: string, page: string): string {
  return `@page { size: ${size}; margin: 0; }
      ${page} { padding: ${margin}; -webkit-box-decoration-break: clone; box-decoration-break: clone; }`;
}
