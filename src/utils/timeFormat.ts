import { Timestamp } from 'firebase/firestore';

export type Meridiem = 'AM' | 'PM';

export interface Time12Parts {
  date: string;
  hour12: number;
  minute: number;
  meridiem: Meridiem;
}

export function formatTime12h(hour24: number, minute: number): string {
  const safeHour = ((Number(hour24) % 24) + 24) % 24;
  const safeMinute = Math.min(59, Math.max(0, Number(minute) || 0));
  const meridiem: Meridiem = safeHour >= 12 ? 'PM' : 'AM';
  const hour12 = safeHour % 12 === 0 ? 12 : safeHour % 12;
  const mm = String(safeMinute).padStart(2, '0');
  return `${hour12}:${mm} ${meridiem}`;
}

export function formatDateTime12h(value: string): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (/\b(AM|PM)\b/i.test(trimmed)) {
    return trimmed.replace('T', ' · ');
  }

  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}):(\d{2})/);
  if (isoMatch) {
    const [, datePart, hStr, mStr] = isoMatch;
    return `${datePart} · ${formatTime12h(Number(hStr), Number(mStr))}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} · ${formatTime12h(parsed.getHours(), parsed.getMinutes())}`;
  }

  return trimmed;
}

export function formatTimestamp12h(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  const date = ts.toDate();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${monthNames[date.getMonth()]} ${date.getDate()} · ${formatTime12h(date.getHours(), date.getMinutes())}`;
}

export function parseDateTimeParts12h(isoLike: string): Time12Parts {
  const fallbackDate = new Date().toISOString().slice(0, 10);
  const match = (isoLike || '').trim().match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}):(\d{2})/);
  if (!match) {
    return { date: fallbackDate, hour12: 12, minute: 0, meridiem: 'PM' };
  }
  const [, date, hStr, mStr] = match;
  const hour24 = Number(hStr);
  const minute = Number(mStr);
  const meridiem: Meridiem = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return { date, hour12, minute, meridiem };
}

export function buildIsoLikeFrom12h(
  date: string,
  hour12: number,
  minute: number,
  meridiem: Meridiem
): string {
  const cleanDate = date || new Date().toISOString().slice(0, 10);
  let hour24 = Number(hour12) % 12;
  if (meridiem === 'PM') hour24 += 12;
  const hh = String(hour24).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, Number(minute) || 0))).padStart(2, '0');
  return `${cleanDate}T${hh}:${mm}`;
}

export function formatSingle12hValue(hour12: number, minute: number, meridiem: Meridiem): string {
  const mm = String(Math.min(59, Math.max(0, Number(minute) || 0))).padStart(2, '0');
  return `${hour12}:${mm} ${meridiem}`;
}

export function parseSingle12hValue(value: string): {
  hour12: number;
  minute: number;
  meridiem: Meridiem;
} {
  const match = (value || '').trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (match) {
    const h = Math.min(12, Math.max(1, Number(match[1])));
    const m = Math.min(59, Math.max(0, Number(match[2])));
    const mer: Meridiem = match[3].toUpperCase() === 'AM' ? 'AM' : 'PM';
    return { hour12: h, minute: m, meridiem: mer };
  }
  return { hour12: 3, minute: 0, meridiem: 'PM' };
}

export function parseTimeWindow12h(windowStr: string): {
  startHour: number;
  startMinute: number;
  startMeridiem: Meridiem;
  endHour: number;
  endMinute: number;
  endMeridiem: Meridiem;
} {
  const parts = (windowStr || '').split(/\s*-\s*/);
  const start = parseSingle12hValue(parts[0] || '3:00 PM');
  const end = parseSingle12hValue(parts[1] || '6:00 PM');
  return {
    startHour: start.hour12,
    startMinute: start.minute,
    startMeridiem: start.meridiem,
    endHour: end.hour12,
    endMinute: end.minute,
    endMeridiem: end.meridiem,
  };
}
