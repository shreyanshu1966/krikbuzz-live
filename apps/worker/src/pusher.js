import { describeBall } from '@krikbuzz/engine';
import { forgetPushEndpoint, getPushSubscriptions } from '@krikbuzz/store';

// Sends a push notification to every browser that asked for wicket alerts on this match.
//
// It runs beside the loop that bowls balls and is never waited on, so a slow push service
// can't hold up the live feed. Each message lives for 60 seconds at the push service: a
// wicket alert that arrives later than that is old news, so it is dropped instead.
export function createPusher({ db, send, matchId, log = console, atOnce = 20 }) {
  let sending = 0;

  // What the fan sees, made only from the ball and the score after it.
  function message(ball, score) {
    const innings = score.innings[ball.innings - 1];
    const overs = `${Math.floor(innings.legalBalls / 6)}.${innings.legalBalls % 6}`;
    return {
      title: `Wicket! ${innings.battingTeam} ${innings.runs}/${innings.wickets}`,
      body: `${describeBall(ball)}, after ${overs} overs.`,
      tag: `wicket-${matchId}`, // a newer wicket replaces the last one instead of piling up
      url: '/',
    };
  }

  async function sendAll(subscriptions, payload) {
    const queue = [...subscriptions];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          await send(next, payload, { TTL: 60, urgency: 'high' });
        } catch (error) {
          // 404 and 410 mean the fan turned alerts off or the browser is gone: forget it.
          if (error.statusCode === 404 || error.statusCode === 410) await forgetPushEndpoint(db, next.endpoint);
          else log.warn(`Push failed (${error.statusCode ?? error.message})`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(atOnce, queue.length) }, worker));
  }

  // Called for every new ball; does nothing unless it is a wicket.
  function ball(newBall, score) {
    if (!newBall.wicketType) return;
    sending++;
    const payload = JSON.stringify(message(newBall, score));
    getPushSubscriptions(db, matchId)
      .then((subscriptions) => sendAll(subscriptions, payload))
      .catch((error) => log.error('Wicket alerts failed:', error.message))
      .finally(() => sending--);
  }

  return { ball, busy: () => sending > 0, message };
}
