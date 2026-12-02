// The letter that comes on every fresh sheet. The first line is the date,
// filled in on the visitor's own clock.

const BODY = [
  'Dear upstairs neighbour,',
  '',
  'I know about the treadmill. I have known about the treadmill since March. I know you run at twenty to six every morning, that you favour the incline, and that on Thursdays you give up after nine minutes. I am not proud of how much I know.',
  '',
  'This is the eleventh draft. In the first I was gracious. In the fourth I quoted the lease. By the seventh there was a spreadsheet.',
  '',
  'I will never send it. You sound happy up there, and I hope your knees hold out.',
  '',
  'Yours, from below,',
  'Flat 2',
].join('\n');

export function dateLine(date: Date | null): string {
  if (!date) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function letterText(date: Date | null): string {
  return `${dateLine(date)}\n\n${BODY}`;
}
