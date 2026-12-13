const { readDoctorName } = require('../utils/consultDoctor');

test("the doctor's name is trimmed; none sent is null", () => {
  expect(readDoctorName('  Dr Lim   Huai Yang ')).toEqual({ value: 'Dr Lim Huai Yang' });
  for (const none of [undefined, null, '', '   ']) expect(readDoctorName(none)).toEqual({ value: null });
});

test('anything but short text is refused', () => {
  for (const bad of [5, ['Dr A'], { name: 'Dr A' }, 'x'.repeat(101)]) expect(readDoctorName(bad).error).toBeTruthy();
});
