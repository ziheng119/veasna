// Partner NGO referral letters (components/seva/PartnerNgoReferralDocument.tsx, PrintPartnerNgoLetters.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('react-hot-toast', () => ({ __esModule: true, default: Object.assign(jest.fn(), { error: jest.fn() }) }));
jest.mock('../src/components/ui/button', () => ({ Button: props => require('react').createElement('button', props) }));
const toast = require('react-hot-toast').default;
const { partnerNgoLettersHtml } = require('../src/components/seva/PartnerNgoReferralDocument');
const PrintPartnerNgoLetters = require('../src/components/seva/PrintPartnerNgoLetters').default;
const { useUserStore } = require('../src/stores/useUserStore');
global.IS_REACT_ACT_ENVIRONMENT = true;

const row = (over = {}) => ({
  visitId: 7, patientId: 3, queueNo: 'A1', visitDate: '2026-12-13', referral: 'khmer_soviet', referralDate: null,
  diagnosis: 'Cataract both eye', englishName: 'Soo khom', khmerName: 'ប៉ាល សុខខំ', sex: 'F', dateOfBirth: '1949-12-13',
  dateOfBirthEstimated: false, phone: null, ...over,
});
const types = [
  { id: 'khmer_soviet', label: 'Khmer Soviet Hospital', listed: true, patients: [row(), row({ visitId: 8, englishName: 'Second <b>', diagnosis: '', referralDate: '2026-12-16', phone: '012 345 678' })] },
  { id: 'cataract_surgery', label: 'Cataract surgery', listed: true, patients: [] },
];

test('one letter per patient, in the order shown, signed off by CARIS Foundation with blanks to fill by hand', () => {
  const html = partnerNgoLettersHtml(types);
  expect(html.match(/<article>/g)).toHaveLength(2);
  expect(html).toContain('article + article { break-before: page');
  expect(html.indexOf('Soo khom')).toBeLessThan(html.indexOf('Second'));
  expect(html).toContain('ប៉ាល សុខខំ');
  // The referral type is where the patient goes; with a referral date it says the day.
  expect(html).toContain('<span>Khmer Soviet Hospital</span>');
  expect(html).toContain('<span>Khmer Soviet Hospital on 16 December 2026</span>');
  expect(html).toContain('Date: 2026-12-13');
  expect(html).toContain('referred by CARIS Foundation from our screening clinic on 2026-12-13.');
  expect(html).toContain('<h3>Diagnosis</h3><p>Cataract both eye</p>');
  expect(html.match(/<h3>Diagnosis<\/h3>/g)).toHaveLength(1);
  expect(html).toContain('<strong>Phone</strong><span>012 345 678</span>');
  expect(html).toMatch(/<strong>Organisation<\/strong><span>CARIS Foundation<\/span>/);
  expect(html).toMatch(/<strong>Name<\/strong><span>\s*<\/span>/);
  expect(html).not.toContain('Unsigned draft');
  // Patient text is escaped.
  expect(html).toContain('Second &lt;b&gt;');
  expect(html).not.toContain('<img');
});

test('an age-only birth date prints as the age, and the logo prints when given', () => {
  const html = partnerNgoLettersHtml([{ ...types[0], patients: [row({ dateOfBirth: '1964-01-01', dateOfBirthEstimated: true })] }], { logoUrl: 'http://host:3001/btb-logo.png' });
  expect(html).toMatch(/Age\s\d+, DOB\sunknown/);
  expect(html).not.toContain('1964-01-01');
  expect(html).toContain('src="http://host:3001/btb-logo.png"');
});

describe('Print referral letters button', () => {
  let renderer, popup;
  beforeEach(() => {
    popup = { closed: false, document: { images: [], open: jest.fn(), write: jest.fn(), close: jest.fn() }, close: jest.fn(), focus: jest.fn(), print: jest.fn() };
    global.window = { open: jest.fn(() => popup), location: { origin: 'http://host:3001' } };
  });
  afterEach(async () => {
    if (renderer) await act(async () => renderer.unmount());
    renderer = null; delete global.window; jest.clearAllMocks();
  });
  const render = async props => act(async () => { renderer = create(React.createElement(PrintPartnerNgoLetters, props)); });

  test('is hidden without the print permission', async () => {
    useUserStore.setState({ user: { id: 2, username: 'user', role: 'user', token: 't' } });
    await render({ types });
    expect(renderer.toJSON()).toBeNull();
  });

  test('prints every patient shown in one window', async () => {
    useUserStore.setState({ user: { id: 2, username: 'user', role: 'user', token: 't', permissions: ['print'] } });
    await render({ types });
    const button = renderer.root.findByType('button');
    expect(button.props.children.flat().join('')).toContain('Print referral letters (2)');
    await act(async () => button.props.onClick());
    expect(window.open).toHaveBeenCalledTimes(1);
    const html = popup.document.write.mock.calls[0][0];
    expect(html.match(/<article>/g)).toHaveLength(2);
    expect(html).toContain('src="http://host:3001/btb-logo.png"');
    expect(popup.print).toHaveBeenCalled();
  });

  test('is disabled with nobody to print, and says so if pressed', async () => {
    useUserStore.setState({ user: { id: 1, username: 'admin', role: 'admin', token: 't' } });
    await render({ types: [types[1]] });
    const button = renderer.root.findByType('button');
    expect(button.props.disabled).toBe(true);
    await act(async () => button.props.onClick());
    expect(window.open).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('No referrals to print.');
  });
});
