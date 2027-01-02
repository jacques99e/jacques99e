export type HolidayCountryCode = "TG" | "BJ";

export interface HolidayGreeting {
  title: string;
  message: string;
  note?: string;
}

interface DateParts {
  year: number;
  month: number;
  day: number;
}

const TIME_ZONES: Record<HolidayCountryCode, string> = {
  TG: "Africa/Lome",
  BJ: "Africa/Porto-Novo",
};

const SHARED_FIXED_HOLIDAYS: Record<string, HolidayGreeting> = {
  "1-1": {
    title: "Bonne année !",
    message: "Wazo Digital vous souhaite une année prospère et pleine de réussite.",
  },
  "5-1": {
    title: "Bonne fête du Travail !",
    message: "Nous vous souhaitons une belle journée et beaucoup de réussite dans vos activités.",
  },
  "8-15": {
    title: "Bonne fête de l’Assomption !",
    message: "Wazo Digital vous souhaite une belle journée de célébration.",
  },
  "11-1": {
    title: "Bonne fête de la Toussaint !",
    message: "Wazo Digital vous souhaite une belle journée.",
  },
  "12-25": {
    title: "Joyeux Noël !",
    message: "Wazo Digital vous souhaite de belles fêtes de fin d’année.",
  },
};

const COUNTRY_FIXED_HOLIDAYS: Record<
  HolidayCountryCode,
  Record<string, HolidayGreeting>
> = {
  TG: {
    "1-13": {
      title: "Bonne fête de la Libération !",
      message: "Wazo Digital vous souhaite une belle journée de célébration.",
    },
    "4-27": {
      title: "Bonne fête de l’Indépendance du Togo !",
      message: "Wazo Digital vous souhaite une belle fête nationale.",
    },
    "6-21": {
      title: "Bonne fête des Martyrs !",
      message: "Wazo Digital vous souhaite une belle journée de commémoration.",
    },
  },
  BJ: {
    "1-10": {
      title: "Bonne fête des religions traditionnelles !",
      message: "Wazo Digital vous souhaite une belle célébration.",
    },
    "8-1": {
      title: "Bonne fête de l’Indépendance du Bénin !",
      message: "Wazo Digital vous souhaite une belle fête nationale.",
    },
  },
};

function gregorianDateParts(date: Date, timeZone: string): DateParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
}

function shiftedDate({ year, month, day }: DateParts, days: number): DateParts {
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function easterSunday(year: number): DateParts {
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
  const value = h + l - 7 * m + 114;
  return { year, month: Math.floor(value / 31), day: (value % 31) + 1 };
}

function christianHoliday(
  date: DateParts,
): HolidayGreeting | null {
  const easter = easterSunday(date.year);
  const movableHolidays: Array<[DateParts, HolidayGreeting]> = [
    [
      easter,
      {
        title: "Joyeuses fêtes de Pâques !",
        message: "Wazo Digital vous souhaite une belle fête de Pâques.",
      },
    ],
    [
      shiftedDate(easter, 1),
      {
        title: "Bon lundi de Pâques !",
        message: "Wazo Digital vous souhaite une belle journée de fête.",
      },
    ],
    [
      shiftedDate(easter, 39),
      {
        title: "Bonne fête de l’Ascension !",
        message: "Wazo Digital vous souhaite une belle journée de célébration.",
      },
    ],
    [
      shiftedDate(easter, 50),
      {
        title: "Bonne fête de Pentecôte !",
        message: "Wazo Digital vous souhaite une belle journée de célébration.",
      },
    ],
  ];

  return (
    movableHolidays.find(
      ([holiday]) => holiday.month === date.month && holiday.day === date.day,
    )?.[1] ?? null
  );
}

function islamicHoliday(
  date: Date,
  timeZone: string,
): HolidayGreeting | null {
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-nu-latn", {
    timeZone,
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, Number(value)]),
  );
  if (values.month === 10 && values.day === 1) {
    return {
      title: "Bonne fête de l’Aïd el-Fitr !",
      message: "Wazo Digital vous souhaite une belle fête.",
      note: "La date est calculée selon le calendrier islamique et peut varier d’un jour selon l’observation locale.",
    };
  }
  if (values.month === 12 && values.day === 10) {
    return {
      title: "Bonne fête de l’Aïd el-Adha !",
      message: "Wazo Digital vous souhaite une belle fête.",
      note: "La date est calculée selon le calendrier islamique et peut varier d’un jour selon l’observation locale.",
    };
  }
  return null;
}

export function getHolidayGreeting(
  countryCode: HolidayCountryCode | null | undefined,
  date: Date = new Date(),
): HolidayGreeting | null {
  if (!countryCode || Number.isNaN(date.getTime())) return null;

  const timeZone = TIME_ZONES[countryCode];
  const localDate = gregorianDateParts(date, timeZone);
  const key = `${localDate.month}-${localDate.day}`;

  return (
    SHARED_FIXED_HOLIDAYS[key] ??
    COUNTRY_FIXED_HOLIDAYS[countryCode][key] ??
    christianHoliday(localDate) ??
    islamicHoliday(date, timeZone)
  );
}
