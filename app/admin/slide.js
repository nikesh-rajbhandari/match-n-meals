// Date links carry 'day-next' or 'day-prev' (their date after or before the shown one); a day's hours, strip or bills
// wrapped in <ViewTransition key={…} {...SLIDE}> slide that way. No imports: client and server components share it.
export const dayType = (to, from) => [to > from ? 'day-next' : 'day-prev'];
export const SLIDE = { enter: { 'day-next': 'slide-from-right', 'day-prev': 'slide-from-left', default: 'none' },
  exit: { 'day-next': 'slide-to-left', 'day-prev': 'slide-to-right', default: 'none' } };
