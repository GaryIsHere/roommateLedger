const UTC8 = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function utc8DayStart(date) {
  const d = new Date(date);
  const localTs = d.getTime();
  const days = Math.floor((localTs + UTC8) / DAY_MS);
  return days * DAY_MS - UTC8;
}

function utc8DayEnd(date) {
  return utc8DayStart(date) + DAY_MS - 1;
}

function getDayOfWeek(ts) {
  const localDays = Math.floor((ts + UTC8) / DAY_MS);
  const day = localDays % 7;
  return day === 0 ? 6 : day - 1; // 0=Mon, 6=Sun
}

// Find the Monday of the first week whose midpoint satisfies belongs(monday).
// Starts from the week containing calStart, advances forward.
function findFirstWeekMonday(calStart, belongs) {
  const dow = getDayOfWeek(calStart);
  let monday = calStart - dow * DAY_MS;
  while (!belongs(monday)) {
    monday += 7 * DAY_MS;
  }
  return monday;
}

// Find the Sunday (23:59:59.999) of the last week whose midpoint satisfies belongs(monday).
// Starts from the week containing calEnd, moves backward.
function findLastWeekSunday(calEnd, belongs) {
  // Normalize to UTC+8 day start so midpoint lands on Thursday noon,
  // not shifted by calEnd's time-of-day (calEnd is typically 23:59:59.999).
  const localDays = Math.floor((calEnd + UTC8) / DAY_MS);
  const calEndDay = localDays * DAY_MS - UTC8;
  const dow = getDayOfWeek(calEndDay);
  let monday = calEndDay - dow * DAY_MS;
  while (!belongs(monday)) {
    monday -= 7 * DAY_MS;
  }
  return monday + 7 * DAY_MS - 1;
}

function getPeriodBoundary(periodType, date) {
  date = date || new Date();
  const ts = typeof date === 'number' ? date : date.getTime();

  // Effective calendar year/month via midpoint (Thursday noon UTC+8).
  // Day and week don't need this — they work from the raw timestamp directly.
  const dow = getDayOfWeek(ts);
  const monday = ts - dow * DAY_MS;
  const effDate = new Date(monday + 3.5 * DAY_MS + UTC8);
  const effYear = effDate.getUTCFullYear();
  const effMonth = effDate.getUTCMonth();

  let start, end;

  switch (periodType) {
    case 'day':
      start = utc8DayStart(ts);
      end = utc8DayEnd(ts);
      break;

    case 'week': {
      const localDays = Math.floor((ts + UTC8) / DAY_MS);
      const dow = localDays % 7;
      const dayOfWeek = dow === 0 ? 6 : dow - 1;
      const mondayDays = localDays - dayOfWeek;
      start = mondayDays * DAY_MS - UTC8;
      end = start + 7 * DAY_MS - 1;
      break;
    }

    case 'month': {
      const calStart = Date.UTC(effYear, effMonth, 1, -8, 0, 0, 0);
      const calEnd = Date.UTC(effYear, effMonth + 1, 0, 23 - 8, 59, 59, 999);
      start = findFirstWeekMonday(calStart, (monday) =>
        new Date(monday + 3.5 * DAY_MS + UTC8).getUTCMonth() === effMonth
      );
      end = findLastWeekSunday(calEnd, (monday) =>
        new Date(monday + 3.5 * DAY_MS + UTC8).getUTCMonth() === effMonth
      );
      break;
    }

    case 'quarter': {
      const calQuarter = Math.floor(effMonth / 3);
      const calStart = Date.UTC(effYear, calQuarter * 3, 1, -8, 0, 0, 0);
      const calEnd = Date.UTC(effYear, (calQuarter + 1) * 3, 0, 23 - 8, 59, 59, 999);
      function belongs(monday) {
        const mid = new Date(monday + 3.5 * DAY_MS + UTC8);
        return mid.getUTCFullYear() === effYear &&
          Math.floor(mid.getUTCMonth() / 3) === calQuarter;
      }
      start = findFirstWeekMonday(calStart, belongs);
      end = findLastWeekSunday(calEnd, belongs);
      break;
    }

    case 'year': {
      const calStart = Date.UTC(effYear, 0, 1, -8, 0, 0, 0);
      const calEnd = Date.UTC(effYear, 11, 31, 23 - 8, 59, 59, 999);
      function belongs(monday) {
        return new Date(monday + 3.5 * DAY_MS + UTC8).getUTCFullYear() === effYear;
      }
      start = findFirstWeekMonday(calStart, belongs);
      end = findLastWeekSunday(calEnd, belongs);
      break;
    }

    default:
      throw { code: 5000, message: '未知周期类型: ' + periodType };
  }

  return { start, end };
}

function getSubPeriods(periodType, parentStart, parentEnd) {
  const subs = [];

  switch (periodType) {
    case 'year': {
      const mid = parentStart + Math.floor((parentEnd - parentStart) / 2);
      const d = new Date(mid + UTC8);
      const calYear = d.getUTCFullYear();
      for (let q = 0; q < 4; q++) {
        const qDate = new Date(Date.UTC(calYear, q * 3, 15, -8, 0, 0, 0));
        const { start: qStart, end: qEnd } = getPeriodBoundary('quarter', qDate);
        if (qEnd >= parentStart && qStart <= parentEnd) {
          subs.push({ type: 'quarter', start: Math.max(qStart, parentStart), end: Math.min(qEnd, parentEnd) });
        }
      }
      break;
    }

    case 'quarter': {
      const mid = parentStart + Math.floor((parentEnd - parentStart) / 2);
      const d = new Date(mid + UTC8);
      const calYear = d.getUTCFullYear();
      const startMonth = Math.floor(d.getUTCMonth() / 3) * 3;
      for (let m = startMonth; m < startMonth + 3; m++) {
        const mDate = new Date(Date.UTC(calYear, m, 15, -8, 0, 0, 0));
        const { start: mStart, end: mEnd } = getPeriodBoundary('month', mDate);
        if (mEnd >= parentStart && mStart <= parentEnd) {
          subs.push({ type: 'month', start: Math.max(mStart, parentStart), end: Math.min(mEnd, parentEnd) });
        }
      }
      break;
    }

    case 'month': {
      let weekStart = parentStart;
      while (weekStart <= parentEnd) {
        const weekEnd = weekStart + 7 * DAY_MS - 1;
        subs.push({ type: 'week', start: weekStart, end: Math.min(weekEnd, parentEnd) });
        weekStart = weekEnd + 1;
      }
      break;
    }

    case 'week': {
      let dayStart = parentStart;
      while (dayStart <= parentEnd) {
        const dayEnd = utc8DayEnd(dayStart);
        subs.push({ type: 'day', start: dayStart, end: dayEnd });
        dayStart = dayEnd + 1;
      }
      break;
    }

    case 'day':
      break;
  }

  return subs;
}

function getPeriodLevel(periodType) {
  const map = { day: 0, week: 1, month: 2, quarter: 3, year: 4 };
  return map[periodType] !== undefined ? map[periodType] : -1;
}

module.exports = { getPeriodBoundary, getSubPeriods, getPeriodLevel, UTC8 };
