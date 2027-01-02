import { describe, expect, it } from "vitest";
import { getHolidayGreeting } from "./holiday-greetings";

describe("getHolidayGreeting", () => {
  it("uses the selected country's national holiday calendar", () => {
    expect(getHolidayGreeting("TG", new Date("2027-04-27T12:00:00Z"))?.title).toBe(
      "Bonne fête de l’Indépendance du Togo !",
    );
    expect(getHolidayGreeting("BJ", new Date("2027-08-01T12:00:00Z"))?.title).toBe(
      "Bonne fête de l’Indépendance du Bénin !",
    );
    expect(getHolidayGreeting("TG", new Date("2027-08-01T12:00:00Z"))).toBeNull();
  });

  it("recognizes movable Christian holidays using the local calendar year", () => {
    expect(getHolidayGreeting("BJ", new Date("2027-03-29T12:00:00Z"))?.title).toBe(
      "Bon lundi de Pâques !",
    );
    expect(getHolidayGreeting("TG", new Date("2028-04-17T12:00:00Z"))?.title).toBe(
      "Bon lundi de Pâques !",
    );
  });

  it("does not display a greeting without a supported country or on an ordinary day", () => {
    expect(getHolidayGreeting(null, new Date("2027-01-01T12:00:00Z"))).toBeNull();
    expect(getHolidayGreeting("TG", new Date("2027-02-02T12:00:00Z"))).toBeNull();
  });

  it("recognizes lunar holidays and flags their locally variable dates", () => {
    expect(getHolidayGreeting("TG", new Date("2027-03-09T12:00:00Z"))).toMatchObject({
      title: "Bonne fête de l’Aïd el-Fitr !",
      note: expect.stringContaining("peut varier"),
    });
    expect(getHolidayGreeting("BJ", new Date("2027-05-16T12:00:00Z"))?.title).toBe(
      "Bonne fête de l’Aïd el-Adha !",
    );
  });

  it("uses West African local dates near UTC midnight", () => {
    expect(getHolidayGreeting("TG", new Date("2027-01-13T00:30:00Z"))?.title).toBe(
      "Bonne fête de la Libération !",
    );
    expect(getHolidayGreeting("BJ", new Date("2026-12-31T23:30:00Z"))?.title).toBe(
      "Bonne année !",
    );
  });
});
