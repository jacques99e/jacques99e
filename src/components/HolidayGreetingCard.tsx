"use client";

import { useEffect, useState } from "react";
import {
  getHolidayGreeting,
  type HolidayCountryCode,
  type HolidayGreeting,
} from "@/lib/holiday-greetings";

export function HolidayGreetingCard({
  countryCode,
}: {
  countryCode: HolidayCountryCode | null;
}) {
  const [greeting, setGreeting] = useState<HolidayGreeting | null>(null);

  useEffect(() => {
    const refreshGreeting = () => {
      setGreeting(getHolidayGreeting(countryCode));
    };

    refreshGreeting();
    window.addEventListener("focus", refreshGreeting);
    return () => window.removeEventListener("focus", refreshGreeting);
  }, [countryCode]);

  if (!greeting) return null;

  return (
    <section
      role="status"
      className="rounded-2xl border border-[#FF6F00]/20 bg-gradient-to-r from-orange-50 to-white p-4 shadow-sm"
    >
      <h2 className="text-sm font-bold text-wazo-green">{greeting.title}</h2>
      <p className="mt-1 text-sm text-slate-700">{greeting.message}</p>
      {greeting.note ? (
        <p className="mt-2 text-xs text-slate-500">{greeting.note}</p>
      ) : null}
    </section>
  );
}
