/**
 * Conversion of the JSON values sent by the API.
 *
 * Rules: keys are matched without taking the case into account, unknown keys are ignored,
 * a missing or null value gives the default value (getters never fail).
 *
 * @internal Not part of the public API of the library.
 * @module
 */

import { CALENDAR_TIMEZONE } from "./configuration.ts";

/** A JSON object whose keys are lower-cased. */
export type Fields = Record<string, unknown>;

/** True for a plain JSON object (not an array, not null). */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The fields of a JSON object, keys lower-cased (the first occurrence wins). */
export function fields(value: unknown): Fields {
  const result: Fields = {};
  if (!isObject(value)) {
    return result;
  }
  for (const [key, item] of Object.entries(value)) {
    const lower = key.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(result, lower)) {
      result[lower] = item;
    }
  }
  return result;
}

/** Value of the first of the given keys present in `f` (case-insensitive), or undefined. */
export function read(f: Fields, ...names: string[]): unknown {
  for (const name of names) {
    const key = name.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(f, key)) {
      return f[key];
    }
  }
  return undefined;
}

export function toStr(value: unknown, fallback = ""): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return fallback;
}

export function toNullableInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value.trim()))) {
    return Math.trunc(Number(value.trim()));
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  return null;
}

export function toInt(value: unknown, fallback = 0): number {
  return toNullableInt(value) ?? fallback;
}

/** Booleans may arrive as true/false, 1/0 or "Yes"/"No". */
export function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (["yes", "true", "1", "y", "on"].includes(v)) {
      return true;
    }
    if (["no", "false", "0", "n", "off", ""].includes(v)) {
      return false;
    }
  }
  return fallback;
}

/** Upper-cased, trimmed string ("" when missing). */
export function toCode(value: unknown): string {
  return toStr(value).trim().toUpperCase();
}

/** Offsets of the time zone abbreviations PHP may write (format "T"), in minutes. */
const ZONES: Record<string, number> = {
  Z: 0,
  UT: 0,
  UTC: 0,
  GMT: 0,
  WET: 0,
  WEST: 60,
  CET: 60,
  CEST: 120,
  MET: 60,
  MEST: 120,
  EET: 120,
  EEST: 180,
};

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?\s*(.*)$/;

/**
 * An instant, as written by the API ("2026-11-29 10:00:00 CET"). Null when empty or invalid.
 *
 * The time zone can be an abbreviation (CET, CEST, UTC…), an offset (+01:00, +0100, +01)
 * or "Europe/Paris"; without time zone, Paris time is assumed (time zone of the API).
 */
export function toDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  }
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  const text = value.trim();
  const m = DATE_TIME.exec(text);
  if (m === null) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : new Date(parsed);
  }

  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [hour, minute, second] = [Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)];
  const ms = m[7] !== undefined ? Math.trunc(Number(`0.${m[7]}`) * 1000) : 0;
  const wall = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  if (Number.isNaN(wall)) {
    return null;
  }

  const zone = (m[8] ?? "").trim();
  const offset = zoneOffset(zone, wall);
  if (offset === undefined) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : new Date(parsed);
  }
  return new Date(wall - offset * 60_000);
}

/** Offset of a time zone in minutes, for the given wall-clock time; undefined when unknown. */
function zoneOffset(zone: string, wall: number): number | undefined {
  if (zone === "") {
    return timeZoneOffset(CALENDAR_TIMEZONE, wall);
  }
  const upper = zone.toUpperCase();
  if (Object.prototype.hasOwnProperty.call(ZONES, upper)) {
    return ZONES[upper];
  }
  const numeric = /^(?:UTC|GMT)?([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(zone);
  if (numeric !== null) {
    const minutes = Number(numeric[2]) * 60 + Number(numeric[3] ?? 0);
    return numeric[1] === "-" ? -minutes : minutes;
  }
  if (zone.includes("/")) {
    return timeZoneOffset(zone, wall);
  }
  return undefined;
}

/**
 * Offset (minutes) of an IANA time zone for a wall-clock time expressed as a UTC timestamp.
 * Uses Intl (available in Node, Deno, Bun and the edge runtimes).
 */
function timeZoneOffset(timeZone: string, wall: number): number | undefined {
  try {
    // Two passes: the offset at the guessed instant, then at the corrected instant (DST changes)
    let offset = offsetAt(timeZone, wall);
    offset = offsetAt(timeZone, wall - offset * 60_000);
    return offset;
  } catch {
    return undefined;
  }
}

function offsetAt(timeZone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return Math.round((local - Math.floor(instant / 1000) * 1000) / 60_000);
}

/**
 * A calendar day ("2026-12-31"), as a "YYYY-MM-DD" string. Null when empty or invalid.
 * An instant is converted to its day in Paris time.
 */
export function toCalendarDay(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  const text = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (m !== null) {
    const check = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (check.getUTCFullYear() === Number(m[1]) && check.getUTCMonth() === Number(m[2]) - 1 && check.getUTCDate() === Number(m[3])) {
      return `${m[1]}-${m[2]}-${m[3]}`;
    }
    return null;
  }
  const date = toDate(text);
  if (date === null) {
    return null;
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: CALENDAR_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
