const { referralDocumentHtml } = require('../src/components/doctors-consultation/ReferralDocument');
const { referralBatchDocumentHtml } = require('../src/components/doctors-consultation/ReferralDocument');
const referral = { referralDate: '2026-10-20', referralType: ['Dentist'], illness: '', duration: '', reason: '<script>alert(1)</script>', signature: [[[0, 0], [1, 1]]], signerName: 'day_account', doctorName: 'Doctor <One>', signedAt: '2026-10-20T10:00:00Z' };
test('print includes only selected and completed fields, the chosen doctor, and signature', () => {
  const html = referralDocumentHtml(referral, { english_name: 'Test Patient' }, 12);
  expect(html).toContain('Project Battambang');
  expect(html).toContain('Dentist');
  expect(html).not.toContain('Optometrist');
  expect(html).not.toContain('checkbox');
  expect(html).not.toContain('>Duration<');
  // The name under the signature is the doctor chosen in the pop-up, not the signing account.
  expect(html).toContain('Doctor &lt;One&gt;');
  expect(html).not.toContain('day_account');
  expect(html).toContain('<polyline');
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('<script>');
});
test('blank referral destinations and unsigned blocks are omitted', () => {
  const html = referralDocumentHtml({ ...referral, referralType: [], signature: null }, {}, 12);
  expect(html).not.toContain('Referred to');
  expect(html).not.toContain('<polyline');
});

test('batch shares individual markup and starts each subsequent referral on a new page', () => {
  const items = [
    { referral, patient: { english_name: 'First' }, visitId: 1 },
    { referral: { ...referral, signature: null }, patient: { english_name: 'Second' }, visitId: 2 },
  ];
  expect(referralBatchDocumentHtml([items[0]])).toBe(referralDocumentHtml(referral, items[0].patient, 1));
  const html = referralBatchDocumentHtml(items);
  expect(html.match(/<article>/g)).toHaveLength(2);
  expect(html).toContain('article + article { break-before: page');
  expect(html).toContain('Unsigned draft');
  expect(html.indexOf('First')).toBeLessThan(html.indexOf('Second'));
});

test('letterhead logo and a handwritten signature block are print-ready', () => {
  const withLogo = referralDocumentHtml(referral, { english_name: 'Test Patient' }, 12, { logoUrl: 'http://host:3001/btb-logo.png' });
  expect(withLogo).toContain('src="http://host:3001/btb-logo.png"');
  expect(withLogo).toContain('Dear Doctor');
  expect(withLogo).toContain('Doctor&#x27;s signature');
  expect(withLogo).toContain('2026-10-20');
  expect(referralDocumentHtml(referral, {}, 12)).not.toContain('<img');
  const unsigned = referralDocumentHtml({ ...referral, signature: null, signerName: null, doctorName: null, signedAt: null }, {}, 12);
  expect(unsigned).toContain('sign above by hand');
  // No doctor chosen (older referrals): the name line is left blank for writing by hand.
  expect(unsigned).not.toContain('Doctor &lt;One&gt;');
  expect(unsigned).toMatch(/<strong>Name<\/strong><span>\s*<\/span>/);
});

test('the letter names the hospital day, is dated the screening day, and lists at-risk card above HEF and NSSF', () => {
  const html = referralDocumentHtml(
    { ...referral, referralDate: '2026-12-16', referralType: ['Preah Ang Duong Hospital'] },
    { english_name: 'Test Patient', khmer_name: 'Khmer', address: 'Village' }, 12,
    { hef: { hasAtRiskCard: true, hasHef: false, hasNssf: null }, visitDate: '2026-12-12' },
  );
  expect(html).toContain('<span>Preah Ang Duong Hospital on 16 December 2026</span>');
  // The screening day dates the letter and says when the patient was assessed; the hospital day is separate.
  expect(html).toContain('Date: 2026-12-12');
  expect(html).toContain('screening clinic on 2026-12-12.');
  expect(html).not.toContain('2026-12-16');
  const order = ['At-risk card', '>HEF<', '>NSSF<'].map(label => html.indexOf(label));
  expect(order.every(index => index > 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(html).toMatch(/<strong>At-risk card<\/strong><span>Yes<\/span>/);
  expect(html).toMatch(/<strong>NSSF<\/strong><span>Not recorded<\/span>/);
  // Three columns in the patient box, the three cards starting their own last line; no address.
  expect(html).toContain('.patient { display: grid; grid-template-columns: 1.15fr 1fr 0.85fr;');
  expect(html).toContain('.patient .cards { grid-column-start: 1; }');
  expect(html).toContain('<div class="field cards"><strong>At-risk card</strong>');
  expect(html).not.toContain('Address');
  expect(html).not.toContain('Village');
  expect(html).toContain('.signature { width: 75mm; margin: 2mm 0 2mm; break-inside: avoid; }');
});

test('without a referral date the destinations are printed alone', () => {
  const html = referralDocumentHtml({ ...referral, referralDate: '' }, {}, 12);
  expect(html).toContain('<span>Dentist</span>');
  expect(html).not.toContain('Dentist on');
});

test('the closing and signature sit at the foot of a one-page-high letter', () => {
  const html = referralDocumentHtml(referral, { english_name: 'Test Patient' }, 12);
  // No page margin, so Chrome has no room for its own header (title, address) and footer (page
  // number, date); the letter's margins are padding on each page instead.
  expect(html).toContain('@page { size: A4; margin: 0; }');
  expect(html).toMatch(/article \{ padding: 12mm 16mm; [^}]*box-decoration-break: clone; \}/);
  expect(html).toContain('min-height: 296mm');
  expect(html).toContain('.closing { margin-top: auto; break-inside: avoid; }');
  expect(html).toMatch(/<div class="closing"><p>Yours sincerely,<\/p><div class="signature">/);
});

test('the patient box reads names and sex, then date of birth, then the cards; the opening is one sentence', () => {
  const html = referralDocumentHtml(referral, { english_name: 'Test Patient', khmer_name: 'ខ', sex: 'M', date_of_birth: '1961-03-05', address: 'Kbal Kor' }, 12, { visitDate: '2026-12-13' });
  const order = ['Patient name', 'Khmer name', '>Sex<', 'Date of birth', 'At-risk card'].map((label) => html.indexOf(label));
  expect(html).not.toContain('Kbal Kor');
  expect(order.every((index, i) => index > -1 && (i === 0 || index > order[i - 1]))).toBe(true);
  expect(html).toContain('<p class="greeting">Dear Doctor,</p>');
  expect(html).toMatch(/<p class="opening">\s*Thank you for assessing and managing this patient, seen at our screening clinic on 2026-12-13\.\s*<\/p>/);
  expect(html).not.toContain('I would be grateful');
});
