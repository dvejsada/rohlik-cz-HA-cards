import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strings as deliveryStrings } from "../src/cards/delivery-card/strings";
import {
  formatAgo,
  formatCountdown,
  formatDistance,
  formatMinutes,
  formatMoney,
  formatRelativeDay,
} from "../src/core/format";
import { coreStrings, localize, withLanguage } from "../src/core/localize";
import { makeHass } from "./fixtures";

/** `Intl` separates number and unit with a (narrow) no-break space. */
const plain = (s: string): string => s.replace(/[\u00a0\u202f]/g, " ");

describe("German", () => {
  const hass = makeHass({ locale: { language: "de" } });
  const at = (iso: string): Date => new Date(iso);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-13T10:00:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts down with 'in' and the dative for days", () => {
    expect(plain(formatCountdown(hass, at("2026-09-13T10:12:00")))).toBe("in 12 Min.");
    expect(plain(formatCountdown(hass, at("2026-09-13T13:20:00")))).toBe("in 3 Std. 20 Min.");
    expect(formatCountdown(hass, at("2026-09-14T10:00:00"))).toBe("in 1 Tag");
    expect(formatCountdown(hass, at("2026-09-16T10:00:00"))).toBe("in 3 Tagen");
  });

  it("looks back with 'vor'", () => {
    expect(plain(formatAgo(hass, at("2026-09-13T09:56:00")))).toBe("vor 4 Min.");
    expect(plain(formatAgo(hass, at("2026-09-13T08:00:00")))).toBe("vor 2 Std.");
    expect(formatAgo(hass, at("2026-09-12T10:00:00"))).toBe("vor 1 Tag");
    expect(formatAgo(hass, at("2026-09-11T10:00:00"))).toBe("vor 2 Tagen");
  });

  it("formats durations, distances, money and days", () => {
    expect(plain(formatMinutes(hass, 80))).toBe("1 Std. 20 Min.");
    expect(plain(formatMinutes(hass, 12, true))).toBe("in 12 Min.");
    expect(plain(formatDistance(hass, 1420))).toBe("1,4 km");
    expect(plain(formatMoney(hass, 1486, "EUR"))).toBe("1.486,00 €");
    const days = { today: coreStrings.de.today, tomorrow: coreStrings.de.tomorrow };
    expect(formatRelativeDay(hass, at("2026-09-13T17:00:00"), days)).toBe("Heute 17:00");
    expect(formatRelativeDay(hass, at("2026-09-14T08:00:00"), days)).toBe("Morgen 08:00");
    expect(formatRelativeDay(hass, at("2026-09-15T08:00:00"), days)).toBe("Di., 15. Sept. 08:00");
  });

  it("picks German plurals", () => {
    expect(localize(hass, deliveryStrings, "stops_before", { count: 1 })).toBe("1 Stopp vor dir");
    expect(localize(hass, deliveryStrings, "stops_before", { count: 2 })).toBe("2 Stopps vor dir");
  });

  it("can be forced with the language option", () => {
    const forced = withLanguage(makeHass({ locale: { language: "en" } }), "de");
    expect(localize(forced, coreStrings, "tomorrow")).toBe("Morgen");
  });
});
