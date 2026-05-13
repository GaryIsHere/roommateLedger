function fenToYuan(fen) {
  return (fen / 100).toFixed(2);
}

function yuanToFen(yuan) {
  return Math.round(yuan * 100);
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
      const dayOfWeek = d.getDay();
      const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const monday = new Date(d.getTime() + mondayOffset * 24 * 60 * 60 * 1000);
      start = new Date(monday.getFullYear() + '-' +
        String(monday.getMonth() + 1).padStart(2, '0') + '-' +
        String(monday.getDate()).padStart(2, '0') + 'T00:00:00' + tz).getTime();
      end = start + 7 * 24 * 60 * 60 * 1000 - 1;
      break;
    }
    case 'month': {
      const parts = localDateStr.split('-');
      const y = parseInt(parts[0]);
      const m = parseInt(parts[1]);
      const mStr = String(m).padStart(2, '0');
      start = new Date(y + '-' + mStr + '-01T00:00:00' + tz).getTime();
      const lastDay = new Date(y, m, 0).getDate();
      end = new Date(y + '-' + mStr + '-' + String(lastDay).padStart(2, '0') + 'T23:59:59.999' + tz).getTime();
      break;
    }
    case 'quarter': {
      const parts = localDateStr.split('-');
      const y = parseInt(parts[0]);
      const m = parseInt(parts[1]);
      const q = Math.floor((m - 1) / 3);
      const qStart = String(q * 3 + 1).padStart(2, '0');
      start = new Date(y + '-' + qStart + '-01T00:00:00' + tz).getTime();
      const qEndMonth = q * 3 + 3;
      const lastDay = new Date(y, qEndMonth, 0).getDate();
      end = new Date(y + '-' + String(qEndMonth).padStart(2, '0') + '-' + String(lastDay).padStart(2, '0') + 'T23:59:59.999' + tz).getTime();
      break;
    }
    case 'year': {
      const y = localDateStr.split('-')[0];
      start = new Date(y + '-01-01T00:00:00' + tz).getTime();
      end = new Date(y + '-12-31T23:59:59.999' + tz).getTime();
      break;
    }
    default:
      throw new Error('未知周期类型: ' + periodType);
  }

  return { start, end };
}

function formatPeriodLabel(periodType, start) {
  const tz = '+08:00';
  switch (periodType) {
    case 'day': {
      const d = new Date(start);
      const local = new Date(d.getTime() + 8 * 60 * 60 * 1000);
      return local.getUTCFullYear() + '年' + (local.getUTCMonth() + 1) + '月' + local.getUTCDate() + '日';
    }
    case 'week': {
      const d = new Date(start);
      const local = new Date(d.getTime() + 8 * 60 * 60 * 1000);
      const endLocal = new Date(start + 6 * 24 * 60 * 60 * 1000 + 8 * 60 * 60 * 1000);
      return local.getUTCMonth() + 1 + '/' + local.getUTCDate() + '–' + (endLocal.getUTCMonth() + 1) + '/' + endLocal.getUTCDate();
    }
    case 'month': {
      const d = new Date(start + 8 * 60 * 60 * 1000);
      return d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月';
    }
    case 'quarter': {
      const d = new Date(start + 8 * 60 * 60 * 1000);
      const q = Math.floor(d.getUTCMonth() / 3) + 1;
      return d.getUTCFullYear() + '年Q' + q;
    }
    case 'year': {
      const d = new Date(start + 8 * 60 * 60 * 1000);
      return d.getUTCFullYear() + '年';
    }
    default:
      return '';
  }
}

function isOngoing(periodEnd) {
  return periodEnd >= Date.now();
}

function formatAmount(fen) {
  const yuan = (Math.abs(fen) / 100).toFixed(2);
  const parts = yuan.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (fen < 0 ? '-' : '') + '¥' + parts.join('.');
}

module.exports = { fenToYuan, yuanToFen, buildPeriodBoundary, formatPeriodLabel, isOngoing, formatAmount };
