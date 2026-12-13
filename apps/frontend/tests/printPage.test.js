// Printouts leave no page margin, so Chrome has no room for its own header (title, address) and
// footer (page number, date); the margin is padding repeated on every printed page instead.
const { printPageCss } = require('../src/lib/printPage');
const fs = require('fs');
const path = require('path');

test('the page has no margin and the content gets it as padding on every page', () => {
  const css = printPageCss('A4 portrait', '14mm', 'body');
  expect(css).toContain('@page { size: A4 portrait; margin: 0; }');
  expect(css).toContain('body { padding: 14mm; -webkit-box-decoration-break: clone; box-decoration-break: clone; }');
});

test('every printout uses it, and none sets its own page margin', () => {
  const dir = path.join(__dirname, '../src/components');
  for (const file of ['doctors-consultation/ReferralDocument.tsx', 'analytics/referralListDocument.tsx', 'analytics/analyticsReportDocument.tsx']) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    expect(source).toContain('${printPageCss(');
    expect(source).not.toMatch(/@page \{[^}]*margin: (?!0)/);
  }
});
