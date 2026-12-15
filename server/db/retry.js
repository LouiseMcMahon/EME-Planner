'use strict';
/* Aurora Serverless v2 with auto-pause to 0 answers the first request after a quiet spell with a "database is resuming" error and wakes up
 * a few seconds later. The request was not run, so it is safe to try it again. withResumeRetry waits (1, 2, 3, 4, then 5 s a time, about 30 s
 * in all, which is as long as API Gateway will wait anyway) and rethrows anything else straight away. */
const DELAYS = [1000, 2000, 3000, 4000, 5000, 5000, 5000, 5000];
const isResuming = e => !!e && (e.name === 'DatabaseResumingException' || /resuming/i.test(String(e.message)));
const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function withResumeRetry(fn, { delays = DELAYS, sleep = realSleep, onWait } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { return await fn(); } catch (e) {
      if (!isResuming(e) || attempt >= delays.length) throw e;
      if (onWait) onWait(attempt + 1);
      await sleep(delays[attempt]);
    }
  }
}
module.exports = { withResumeRetry, isResuming, DELAYS };
