// Profile display facts: the QHP dataset leaves some fields blank, and the
// NPI feed records gender "Other" for organisations (and leaves it blank
// for 64 records). A profile must OMIT a field it does not know instead of
// printing "Not Available" — never invent a value, and never present a
// non-answer as if it were one. These helpers are pure so the smoke test
// can pin the rule: only Female/Male is a real gender value, and only the
// three known accepting states produce a label.
export function displayGender(gender: string | null | undefined): 'Female' | 'Male' | null {
  return gender === 'Female' || gender === 'Male' ? gender : null;
}

export function acceptingLabel(accepting: string | null | undefined): string | null {
  if (accepting === 'accepting') return 'Yes';
  if (accepting === 'accepting in some locations') return 'Yes, at some locations';
  if (accepting === 'not accepting') return 'No';
  return null;
}
