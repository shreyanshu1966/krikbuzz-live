import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// The bell in the header: a push notification when a wicket falls, even with the tab closed.
// The browser makes the subscription with its own push service; the server keeps the address
// and the worker sends to it (apps/worker/src/pusher.js). Hidden where the browser can't do push.
const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// The VAPID key comes as base64url text; pushManager wants the raw bytes.
function keyBytes(text) {
  const base64 = (text + '='.repeat((4 - (text.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function useWicketAlerts(matchId, session) {
  const [publicKey, setPublicKey] = useState(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const token = session?.token;

  useEffect(() => {
    if (!supported) return;
    api('/push/key').then((data) => setPublicKey(data.publicKey), () => setPublicKey(null));
  }, []);

  // Already on in this browser? Ask the server, since the subscription may belong to another fan.
  useEffect(() => {
    if (!publicKey || !token) return setOn(false);
    let stop = false;
    (async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) return;
      const { subscribed } = await api(`/matches/${matchId}/push?endpoint=${encodeURIComponent(subscription.endpoint)}`, { token });
      if (!stop) setOn(subscribed);
    })().catch(() => {});
    return () => { stop = true; };
  }, [publicKey, token, matchId]);

  async function turnOn() {
    if ((await Notification.requestPermission()) !== 'granted') {
      throw new Error('Alerts are blocked. Allow notifications for this site in your browser settings.');
    }
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    await api(`/matches/${matchId}/push`, { method: 'POST', body: subscription.toJSON(), token });
    return 'Wicket alerts on. We’ll tell you the moment one falls.';
  }

  async function turnOff() {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await api(`/matches/${matchId}/push`, { method: 'DELETE', body: { endpoint: subscription.endpoint }, token });
      await subscription.unsubscribe();
    }
    return 'Wicket alerts off.';
  }

  async function toggle() {
    setBusy(true);
    if (!on) setNote('Turning on wicket alerts…'); // the first time, the browser can take a few seconds
    try {
      setNote(await (on ? turnOff() : turnOn()));
      setOn(!on);
    } catch (error) {
      setNote(error.message || 'Couldn’t change wicket alerts. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return { available: supported && !!publicKey, on, busy, note, clearNote: () => setNote(''), toggle };
}

const BELL = <path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 20.5a2 2 0 004 0" />;

export function WicketAlerts({ matchId, session, onLogin }) {
  const alerts = useWicketAlerts(matchId, session);
  const timer = useRef();

  useEffect(() => {
    clearTimeout(timer.current);
    if (alerts.note) timer.current = setTimeout(alerts.clearNote, 5000);
    return () => clearTimeout(timer.current);
  }, [alerts.note]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!alerts.available) return null;
  return (
    <div className="alerts">
      <button
        className={`bell ${alerts.on ? 'on' : ''}`}
        aria-pressed={alerts.on}
        disabled={alerts.busy}
        onClick={session ? alerts.toggle : onLogin}
        title={session ? undefined : 'Log in to get wicket alerts'}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">{BELL}{!alerts.on && <path className="slash" d="M4 4l16 16" />}</svg>
        <span className="bell-label">Wicket alerts</span>
      </button>
      <p className="alerts-note" role="status">{alerts.note}</p>
    </div>
  );
}
