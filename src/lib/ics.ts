// Export a reminder to the phone's calendar app (.ics). The calendar app then delivers the alarm
// reliably even when KD is closed — something a PWA alone cannot guarantee.
import { saveFile } from './backup';

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/[\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n');

export async function exportICS(o: { id: string; title: string; date: string; time: string | null; notes?: string }) {
  const [y, m, d] = o.date.split('-').map(Number);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KD//Personal//AR', 'BEGIN:VEVENT', `UID:${o.id}@kd.local`, `DTSTAMP:${stamp(new Date())}`];
  if (o.time) {
    const [h, mi] = o.time.split(':').map(Number);
    const start = new Date(y, m - 1, d, h, mi);
    const end = new Date(start.getTime() + 30 * 60000);
    lines.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`);
  } else {
    const p = (n: number) => String(n).padStart(2, '0');
    const nd = new Date(y, m - 1, d + 1);
    lines.push(`DTSTART;VALUE=DATE:${y}${p(m)}${p(d)}`, `DTEND;VALUE=DATE:${nd.getFullYear()}${p(nd.getMonth() + 1)}${p(nd.getDate())}`);
  }
  lines.push(`SUMMARY:${esc(o.title)}`);
  if (o.notes) lines.push(`DESCRIPTION:${esc(o.notes)}`);
  lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(o.title)}`, o.time ? 'TRIGGER:-PT10M' : 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR');
  await saveFile(`${o.title.slice(0, 30) || 'reminder'}.ics`, lines.join('\r\n'), 'text/calendar');
}
