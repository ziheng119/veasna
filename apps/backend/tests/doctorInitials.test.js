const { readDoctorInitials } = require('../utils/doctorInitials');

test('initials are trimmed and upper-cased; none sent is null', () => {
  expect(readDoctorInitials(' lhy ')).toEqual({ value: 'LHY' });
  expect(readDoctorInitials('j.-p.  m')).toEqual({ value: 'J.-P. M' });
  expect(readDoctorInitials('សុ')).toEqual({ value: 'សុ' });
  for (const none of [undefined, null, '', '   ']) expect(readDoctorInitials(none)).toEqual({ value: null });
});

test('anything but short letters is refused', () => {
  for (const bad of ['12', '<b>', '.AB', 'ABCDEFGHIJK', 5, ['AB']]) expect(readDoctorInitials(bad).error).toBeTruthy();
});
