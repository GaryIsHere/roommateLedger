const UTC8 = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function fenToYuan(fen) {
  return (fen / 100).toFixed(2);
}

function yuanToFen(yuan) {
  return Math.round(yuan * 100);
}

function getDayOfWeek(ts) {
  const d = new Date(ts + UTC8);
  const day = d.getUTCDay(); // 0=Sun
  return day === 0 ? 6 : day - 1; // 0=Mon, 6=Sun
}

// Given a UTC+8 date string, determine which calendar month the date's week
// actually belongs to — using midpoint (Thursday noon UTC+8), not the literal
// calendar date. Returns { year, month } where month is 0-indexed.
function getEffectiveCalendar(localDateStr) {
  const inputTs = new Date(localDateStr + 'T00:00:00+08:00').getTime();
  const dow = getDayOfWeek(inputTs);
  const monday = inputTs - dow * DAY_MS;
  const mid = new Date(monday + 3.5 * DAY_MS + UTC8);
  return {
    year: mid.getUTCFullYear(),
    month: mid.getUTCMonth()
  };
}

function findFirstWeekMonday(calStart, belongs) {
  const dow = getDayOfWeek(calStart);
  let monday = calStart - dow * DAY_MS;
  while (!belongs(monday)) {
    monday += 7 * DAY_MS;
  }
  return monday;
}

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

function buildPeriodBoundary(periodType, localDateStr) {
  if (!localDateStr) {
    const now = new Date();
    localDateStr = now.getFullYear() + '-' +
      String(now.getMonth() + 1).padStart(2, '0') + '-' +
      String(now.getDate()).padStart(2, '0');
  }

  const tz = '+08:00';
  let start, end;

  switch (periodType) {
    case 'day': {
      const d = new Date(localDateStr + 'T00:00:00' + tz);
      start = d.getTime();
      end = new Date(localDateStr + 'T23:59:59.999' + tz).getTime();
      break;
    }

    case 'week': {
      const d = new Date(localDateStr + 'T00:00:00' + tz);
      const dow = d.getDay();
      const mondayOffset = dow === 0 ? -6 : 1 - dow;
      const monday = new Date(d.getTime() + mondayOffset * DAY_MS);
      start = new Date(monday.getFullYear() + '-' +
        String(monday.getMonth() + 1).padStart(2, '0') + '-' +
        String(monday.getDate()).padStart(2, '0') + 'T00:00:00' + tz).getTime();
      end = start + 7 * DAY_MS - 1;
      break;
    }

    case 'month': {
      const cal = getEffectiveCalendar(localDateStr);
      const calMonth = cal.month;
      const mStr = String(calMonth + 1).padStart(2, '0');
      const calStart = new Date(cal.year + '-' + mStr + '-01T00:00:00' + tz).getTime();
      const nextM = calMonth === 11 ? 1 : calMonth + 2;
      const nextY = calMonth === 11 ? cal.year + 1 : cal.year;
      const calEnd = new Date(nextY + '-' + String(nextM).padStart(2, '0') + '-01T00:00:00' + tz).getTime() - 1;

      start = findFirstWeekMonday(calStart, (monday) =>
        new Date(monday + 3.5 * DAY_MS + UTC8).getUTCMonth() === calMonth
      );
      end = findLastWeekSunday(calEnd, (monday) =>
        new Date(monday + 3.5 * DAY_MS + UTC8).getUTCMonth() === calMonth
      );
      break;
    }

    case 'quarter': {
      const cal = getEffectiveCalendar(localDateStr);
      const calYear = cal.year;
      const calQuarter = Math.floor(cal.month / 3);
      const qStartMonth = calQuarter * 3 + 1;
      const calStart = new Date(calYear + '-' + String(qStartMonth).padStart(2, '0') + '-01T00:00:00' + tz).getTime();
      const qEndMonth = calQuarter * 3 + 3;
      const endNextM = qEndMonth === 12 ? 1 : qEndMonth + 1;
      const endNextY = qEndMonth === 12 ? calYear + 1 : calYear;
      const calEnd = new Date(endNextY + '-' + String(endNextM).padStart(2, '0') + '-01T00:00:00' + tz).getTime() - 1;

      function belongs(monday) {
        const mid = new Date(monday + 3.5 * DAY_MS + UTC8);
        return mid.getUTCFullYear() === calYear &&
          Math.floor(mid.getUTCMonth() / 3) === calQuarter;
      }
      start = findFirstWeekMonday(calStart, belongs);
      end = findLastWeekSunday(calEnd, belongs);
      break;
    }

    case 'year': {
      const cal = getEffectiveCalendar(localDateStr);
      const calYear = cal.year;
      const calStart = new Date(calYear + '-01-01T00:00:00' + tz).getTime();
      const calEnd = new Date((calYear + 1) + '-01-01T00:00:00' + tz).getTime() - 1;

      function belongs(monday) {
        return new Date(monday + 3.5 * DAY_MS + UTC8).getUTCFullYear() === calYear;
      }
      start = findFirstWeekMonday(calStart, belongs);
      end = findLastWeekSunday(calEnd, belongs);
      break;
    }

    default:
      throw new Error('未知周期类型: ' + periodType);
  }

  return { start, end };
}

function formatPeriodLabel(periodType, start, end) {
  // Use period midpoint to derive correct calendar label (not start, which may
  // fall in a different month/quarter/year due to week alignment).
  const mid = end ? start + Math.floor((end - start) / 2) : start;
  const d = new Date(mid + UTC8);

  switch (periodType) {
    case 'day': {
      return d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日';
    }
    case 'week': {
      const s = new Date(start + UTC8);
      const e = new Date(start + 6 * DAY_MS + UTC8);
      return (s.getUTCMonth() + 1) + '/' + s.getUTCDate() + '–' +
             (e.getUTCMonth() + 1) + '/' + e.getUTCDate();
    }
    case 'month': {
      return d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月';
    }
    case 'quarter': {
      return d.getUTCFullYear() + '年Q' + (Math.floor(d.getUTCMonth() / 3) + 1);
    }
    case 'year': {
      return d.getUTCFullYear() + '年';
    }
    default:
      return '';
  }
}

function formatPeriodRange(periodType, start, end) {
  if (periodType === 'day') return '';
  const s = new Date(start + UTC8);
  // Use day-start to avoid midnight crossover when end is 23:59:59.999
  const eDays = Math.floor((end + UTC8) / DAY_MS);
  const e = new Date(eDays * DAY_MS);
  return (s.getUTCMonth() + 1) + '/' + s.getUTCDate() + ' – ' +
         (e.getUTCMonth() + 1) + '/' + e.getUTCDate();
}

function isOngoing(periodEnd) {
  return periodEnd >= Date.now();
}

function formatAmount(fen, symbol = '¥') {
  const yuan = (Math.abs(fen) / 100).toFixed(2);
  const parts = yuan.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (fen < 0 ? '-' : '') + symbol + parts.join('.');
}

module.exports = {
  fenToYuan, yuanToFen,
  buildPeriodBoundary, formatPeriodLabel, formatPeriodRange,
  isOngoing, formatAmount
};
