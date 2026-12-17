const limaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const monthLabel = new Intl.DateTimeFormat("es-PE", { month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat("es-PE", { dateStyle: "full", timeZone: "UTC" });

export function isAgendaDay(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function todayInLima(now = new Date()) {
  return limaDate.format(now);
}

export function formatAgendaDay(day: string) {
  return dayLabel.format(new Date(day));
}

export function agendaMonth(day: string) {
  const start = new Date(day.slice(0, 7) + "-01");
  const previous = new Date(start);
  previous.setUTCMonth(start.getUTCMonth() - 1);
  const next = new Date(start);
  next.setUTCMonth(start.getUTCMonth() + 1);
  const last = new Date(next.getTime() - 86_400_000);
  return {
    start: start.toISOString().slice(0, 10),
    end: last.toISOString().slice(0, 10),
    previous: previous.toISOString().slice(0, 10),
    next: next.toISOString().slice(0, 10),
    label: monthLabel.format(start),
    offset: (start.getUTCDay() + 6) % 7,
    length: last.getUTCDate(),
  };
}
