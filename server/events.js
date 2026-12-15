'use strict';
/* Anonymous usage counting for the hosted site. Counts go out as CloudWatch metrics (embedded metric format on stdout, no SDK call); the dashboard in
 * infra/modules/monitoring reads them.
 *   createEvents({ db, secret, emit, now }) -> { record({ name, addr, ua }), countUsers(), purge(days) }
 * A visitor is a keyed hash (HMAC-SHA256) of the day, the address and the browser, so it changes every day and cannot be turned back into either.
 * The hash is kept only to tell a first visit today from a repeat (table visitor_days) and is deleted after two days. Addresses, browsers and accounts are never
 * stored or logged. emit(line) receives each metric line (stdout in Lambda). */
const crypto = require('crypto');
const { lt, count } = require('drizzle-orm');
const T = require('./db/schema.js');
const NAMESPACE = 'EmePlanner/Usage';
const DAY = 86400e3;

const dayOf = now => new Date(now).toISOString().slice(0, 10);
const visitorHash = (secret, day, addr, ua) => crypto.createHmac('sha256', secret).update(day + '|' + addr + '|' + ua).digest('hex');

// One CloudWatch metric as an embedded-metric-format log line. dim is the Event dimension; null for a metric with none.
function metricLine(metric, value, dim, now = Date.now()) {
  const line = { _aws: { Timestamp: now, CloudWatchMetrics: [{ Namespace: NAMESPACE, Dimensions: [dim ? ['Event'] : []], Metrics: [{ Name: metric, Unit: 'Count' }] }] }, [metric]: value };
  if (dim) line.Event = dim;
  return JSON.stringify(line);
}

function createEvents({ db, secret = '', emit = line => console.log(line), now = Date.now }) {
  return {
    // Counts one event. A visitor's first event of the day also counts as a new visitor today.
    async record({ name, addr, ua }) {
      if (!secret) throw new Error('counting visitors needs a secret');
      const t = now(), hash = visitorHash(secret, dayOf(t), String(addr || ''), String(ua || ''));
      const fresh = await db.insert(T.visitorDays).values({ day: dayOf(t), hash }).onConflictDoNothing().returning({ h: T.visitorDays.hash });
      emit(metricLine('Events', 1, name, t));
      if (fresh.length) emit(metricLine('Visitors', 1, null, t));
    },
    // Publishes how many accounts exist (the dashboard's Users line); run by the daily clean-up. Returns the number.
    async countUsers() {
      const n = (await db.select({ n: count() }).from(T.users))[0].n;
      emit(metricLine('Users', n, null, now()));
      return n;
    },
    // Forgets the hashes of days before today minus `days`; returns how many were removed.
    async purge(days = 2) {
      const gone = await db.delete(T.visitorDays).where(lt(T.visitorDays.day, dayOf(now() - days * DAY))).returning({ h: T.visitorDays.hash });
      return gone.length;
    },
  };
}
module.exports = { createEvents, visitorHash, metricLine, dayOf, NAMESPACE };
