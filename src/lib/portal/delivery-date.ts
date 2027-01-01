/**
 * Vroegste leverdatum in de klantomgeving: 4 werkdagen na vandaag.
 * Zaterdag, zondag en Nederlandse feestdagen tellen niet mee.
 * Werkt in de browser en op de server met dezelfde uitkomst.
 */

export const MIN_WORKING_DAYS = 4;

function iso(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Paaszondag (berekening van Meeus/Jones/Butcher). */
function easter(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

/** Nederlandse feestdagen waarop niet geleverd wordt. */
export function dutchHolidays(year: number) {
  const easterSunday = easter(year);
  const kingsDay = new Date(year, 3, 27);
  if (kingsDay.getDay() === 0) kingsDay.setDate(26);
  return new Set(
    [
      new Date(year, 0, 1), // Nieuwjaarsdag
      addDays(easterSunday, 1), // Tweede paasdag
      kingsDay, // Koningsdag
      addDays(easterSunday, 39), // Hemelvaartsdag
      addDays(easterSunday, 50), // Tweede pinksterdag
      new Date(year, 11, 25), // Eerste kerstdag
      new Date(year, 11, 26), // Tweede kerstdag
    ].map(iso),
  );
}

export function isWorkingDay(date: Date) {
  const day = date.getDay();
  if (day === 0 || day === 6) return false;
  return !dutchHolidays(date.getFullYear()).has(iso(date));
}

/** De vroegste leverdatum (JJJJ-MM-DD) vanaf een datum, standaard vandaag. */
export function earliestDeliveryDate(from: Date = new Date()) {
  let date = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let counted = 0;
  while (counted < MIN_WORKING_DAYS) {
    date = addDays(date, 1);
    if (isWorkingDay(date)) counted += 1;
  }
  return iso(date);
}

/** Mag deze datum (JJJJ-MM-DD) als leverdatum? */
export function isAllowedDeliveryDate(value: string, from: Date = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return value >= earliestDeliveryDate(from) && isWorkingDay(date);
}
