const UTC8 = 8 * 60 * 60 * 1000;

function utc8DayStart(date) {
  const d = new Date(date);
  const localTs = d.getTime();
  const days = Math.floor((localTs + UTC8) / (24 * 60 * 60 * 1000));
  return days * 24 * 60 * 60 * 1000 - UTC8;
}

function utc8DayEnd(date) {
  return utc8DayStart(date) + 24 * 60 * 60 * 1000 - 1;
}

function getDayOfWeek(ts) {
  const localDays = Math.floor((ts + UTC8) / (24 * 60 * 60 * 1000));
  const day = localDays % 7;
  return day === 0 ? 6 : day - 1; // 0=Mon, 6=Sun
}

function getPeriodBoundary(periodType, date) {
  date = date || new Date();
  const ts = typeof date === 'number' ? date : date.getTime();
  const localDays = Math.floor((ts + UTC8) / (24 * 60 * 60 * 1000));
  const dayOfWeek = getDayOfWeek(ts);

  let start, end;

  switch (periodType) {
    case 'day':
      start = utc8DayStart(ts);
      end = utc8DayEnd(ts);
      break;

    case 'week': {
      const mondayDays = localDays - dayOfWeek;
      start = mondayDays * 24 * 60 * 60 * 1000 - UTC8;
      end = start + 7 * 24 * 60 * 60 * 1000 - 1;
      break;
    }

    case 'month': {
      const d = new Date(ts + UTC8);
      const year = d.getUTCFullYear();
      const month = d.getUTCMonth();
      const monthStartLocal = Date.UTC(year, month, 1, -8, 0, 0, 0);
      const monthEndLocal = Date.UTC(year, month + 1, 0, 23 - 8, 59, 59, 999);
      start = monthStartLocal;
      end = monthEndLocal;
      break;
    }

    case 'quarter': {
      const d = new Date(ts + UTC8);
      const year = d.getUTCFullYear();
      const quarter = Math.floor(d.getUTCMonth() / 3);
      const qStartLocal = Date.UTC(year, quarter * 3, 1, -8, 0, 0, 0);
      const qEndLocal = Date.UTC(year, (quarter + 1) * 3, 0, 23 - 8, 59, 59, 999);
      start = qStartLocal;
      end = qEndLocal;
      break;
    }

    case 'year': {
      const d = new Date(ts + UTC8);
      const year = d.getUTCFullYear();
      start = Date.UTC(year, 0, 1, -8, 0, 0, 0);
      end = Date.UTC(year, 11, 31, 23 - 8, 59, 59, 999);
      break;
    }

    default:
      throw { code: 5000, message: '未知周期类型: ' + periodType };
  }

  return { start, end };
}

function getSubPeriods(periodType, parentStart, parentEnd) {
  const subs = [];
  let cursor = parentStart;

  switch (periodType) {
    case 'year': {
      for (let q = 0; q < 4; q++) {
        const d = new Date(parentStart + UTC8 + q * 3 * 30 * 24 * 60 * 60 * 1000);
        const year = d.getUTCFullYear();
        const quarter = Math.floor(d.getUTCMonth() / 3);
        const qStart = Date.UTC(year, quarter * 3, 1, -8, 0, 0, 0);
        const qEnd = Date.UTC(year, (quarter + 1) * 3, 0, 23 - 8, 59, 59, 999);
        subs.push({ type: 'quarter', start: Math.max(qStart, parentStart), end: Math.min(qEnd, parentEnd) });
      }
      break;
    }

    case 'quarter': {
      const d = new Date(parentStart + UTC8);
      const year = d.getUTCFullYear();
      const startMonth = d.getUTCMonth();
      for (let m = startMonth; m < startMonth + 3; m++) {
        const mStart = Date.UTC(year, m, 1, -8, 0, 0, 0);
        const mEnd = Date.UTC(year, m + 1, 0, 23 - 8, 59, 59, 999);
        subs.push({ type: 'month', start: Math.max(mStart, parentStart), end: Math.min(mEnd, parentEnd) });
      }
      break;
    }

    case 'month': {
      const wStart = parentStart;
      const d = new Date(wStart + UTC8);
      const dow = getDayOfWeek(wStart);
      let weekStart = wStart - dow * 24 * 60 * 60 * 1000;
      if (weekStart < wStart) weekStart = wStart;

      while (weekStart <= parentEnd) {
        const weekEnd = weekStart + 7 * 24 * 60 * 60 * 1000 - 1;
        const effectiveEnd = Math.min(weekEnd, parentEnd);

        let belongsToThisMonth = true;
        if (effectiveEnd > parentEnd || weekStart < parentStart) {
          const weekMid = weekStart + 3.5 * 24 * 60 * 60 * 1000;
          const midLocal = weekMid + UTC8;
          const midMonth = new Date(midLocal).getUTCMonth();
          const parentMonth = new Date(parentStart + UTC8).getUTCMonth();
          if (midMonth !== parentMonth) belongsToThisMonth = false;
        }

        if (belongsToThisMonth && effectiveEnd >= weekStart) {
          subs.push({ type: 'week', start: weekStart, end: effectiveEnd });
        }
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
