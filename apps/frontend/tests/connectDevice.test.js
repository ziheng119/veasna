// The "Connect another device" page (lib/connectDevice.ts, components/connect/ConnectDevice.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
const { detectDevice, connectLinks, MAC_PRIVACY_SETTINGS_URL } = require('../src/lib/connectDevice');
const { DeviceSteps } = require('../src/components/connect/ConnectDevice');
global.IS_REACT_ACT_ENVIRONMENT = true;

const UA = {
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
};

test('recognises the kind of device, including an iPad that asks for the desktop site', () => {
  expect(detectDevice(UA.macChrome)).toBe('mac');
  expect(detectDevice(UA.macSafari, 0)).toBe('mac');
  expect(detectDevice(UA.macSafari, 5)).toBe('ios');
  expect(detectDevice(UA.windows)).toBe('windows');
  expect(detectDevice(UA.iphone, 5)).toBe('ios');
  expect(detectDevice(UA.android, 5)).toBe('android');
  expect(detectDevice('curl/8.0')).toBeNull();
});

const page = { protocol: 'http:', hostname: 'veasna.local', port: '3001' };

test('links lead with the host name, with its IP as the fallback, on the port this page uses', () => {
  expect(connectLinks(page, { name: 'veasna.local', addresses: ['192.168.68.50'] })).toEqual({
    primary: 'http://veasna.local:3001', fallbacks: ['http://192.168.68.50:3001'],
  });
  // MDNS_NAME turned off: the IP is the link.
  expect(connectLinks(page, { name: null, addresses: ['192.168.68.50', '10.0.0.4'] })).toEqual({
    primary: 'http://192.168.68.50:3001', fallbacks: ['http://10.0.0.4:3001'],
  });
  // The host didn't answer, or the online demo: this page's own address.
  expect(connectLinks({ protocol: 'https:', hostname: 'demo.example', port: '' }, null)).toEqual({
    primary: 'https://demo.example', fallbacks: [],
  });
});

const render = (element) => { let tree; act(() => { tree = create(element); }); return tree; };
const settingsLinks = (tree) => tree.root.findAll((node) => node.type === 'a' && node.props.href === MAC_PRIVACY_SETTINGS_URL);
const text = (node) => node.children.flatMap((child) => (typeof child === 'string' ? [child] : text(child))).join('');

test('the Mac steps offer the settings button only when the page is open on a Mac', () => {
  const onMac = render(React.createElement(DeviceSteps, { kind: 'mac', onMac: true }));
  expect(settingsLinks(onMac)).toHaveLength(1);
  expect(text(onMac.root)).toContain('click Local Network');

  // Read on a Windows laptop or a phone, the link would do nothing: the written steps stay.
  const elsewhere = render(React.createElement(DeviceSteps, { kind: 'mac', onMac: false }));
  expect(settingsLinks(elsewhere)).toHaveLength(0);
  expect(text(elsewhere.root)).toContain('click Local Network');
});

test('Android devices are pointed at the IP link', () => {
  const tree = render(React.createElement(DeviceSteps, { kind: 'android', onMac: false }));
  expect(text(tree.root)).toContain('Use the IP link');
});
