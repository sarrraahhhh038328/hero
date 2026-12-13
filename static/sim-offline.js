/* HERo — симуляция без сервера (для GitHub Pages).
 * Подключается перед основным скриптом sim.html и подменяет fetch('/api/…') и EventSource('/api/events'):
 * та же логика, что в app.py (режимы, «Ты в порядке?» 10 с, тревога, эскалация, «Иду на помощь»),
 * но вместо Telegram — имитация: два условных доверенных контакта, первый не отвечает, второй идёт на помощь.
 * Никаких запросов в сеть не делается. */
(function () {
'use strict';
const ASK_SEC = 10, ESC_SEC = 8;
const MODES = { manual: 'Только вручную', ask: 'Спросить меня', auto: 'Автоматически' };
const EVENTS = { hold: 'Долгое нажатие', jerk: 'Рывок / падение', rip: 'Срыв крепления', word: 'Кодовое слово' };
const TITLES = { created: 'Создана', sent: 'Отправлена', delivered: 'Доставлена', failed: 'Не доставлена', declined: 'Не может',
  timeout: 'Нет ответа', confirmed: 'Подтверждена', noanswer: 'Никто не ответил' };
/* условные контакты: в онлайн-версии их нельзя добавить, поэтому они фиксированные и на странице скрыты */
const CONTACTS = [{ id: 1, name: 'Контакт 1', answer: 'none' }, { id: 2, name: 'Контакт 2', answer: 'go', after: 4 }];

const now = () => Date.now() / 1000;
const hms = ts => new Date(ts * 1000).toTimeString().slice(0, 8);
const H = { mode: 'ask', hidden: false, ask: null, alert: null, device: { state: 'idle', broken: false }, log: [], timers: [], ids: 1 };
const subs = new Set();
const push = (type, data) => subs.forEach(es => es._emit(type, data));

function snapshot() {
  const a = H.alert;
  return {
    now: now(), user_name: '', mode: H.mode, hidden: H.hidden, dry_run: true,
    bot: { status: 'pages', error: '', username: '', link: '' }, escalation_sec: ESC_SEC,
    contacts: [],
    ask: H.ask ? { reason: H.ask.reason, deadline: H.ask.deadline, seconds: ASK_SEC } : null,
    alert: a ? {
      id: a.id, reason: a.reason, status: a.status, status_text: a.status_text, hidden: a.hidden, created: hms(a.created),
      waiting_for: a.current ? a.current.name : null, wait_deadline: a.wait_deadline,
      steps: a.steps.map(s => ({ kind: s.kind, title: TITLES[s.kind], text: s.text, contact: s.contact, time: hms(s.ts) })),
    } : null,
    device: Object.assign({}, H.device),
    log: H.log.slice(0, 120).map(e => ({ time: hms(e.ts), text: e.text, kind: e.kind })),
  };
}
const changed = () => push('state', snapshot());
const devCmd = (cmd, kw) => push('device', Object.assign({ cmd }, kw || {}));
function setDevice(st) {
  H.device.state = st;
  if (st === 'ask') devCmd('ask', { seconds: ASK_SEC });
  else if (st === 'alarm' || st === 'hidden') devCmd('alarm', { hidden: st === 'hidden' });
  else devCmd(st);
}
const note = (text, kind) => H.log.unshift({ ts: now(), text, kind: kind || 'info' });
const later = (sec, fn) => { const t = setTimeout(fn, sec * 1000); H.timers.push(t); return t; };
const clearTimers = () => { H.timers.forEach(clearTimeout); H.timers = []; };
const alertActive = () => !!(H.alert && H.alert.status === 'active');

function event(type) {
  if (type === 'ok') return imOk();
  const label = EVENTS[type]; if (!label) return;
  note('Событие: ' + label, 'event');
  if (type === 'hold') devCmd('longPress', { ms: 2000 });
  if (type === 'rip') { H.device.broken = true; devCmd('breakMount'); }
  if (alertActive()) note('Тревога уже идёт — событие только записано в журнал');
  else if (type === 'hold' || type === 'word') { cancelAsk(); startAlarm(label); }
  else if (H.ask) note('«Ты в порядке?» уже на экране — ждём ответа');
  else if (H.mode === 'manual') note(`Режим «Только вручную»: ${label.toLowerCase()} — только запись в журнал, тревога не отправляется`);
  else if (H.mode === 'auto') startAlarm(`${label} (режим «Автоматически»)`);
  else startAsk(label);
  changed();
}
function startAsk(label) {
  const t = now(), ask = { reason: label, deadline: t + ASK_SEC };
  H.ask = ask; setDevice('ask'); note(`«Ты в порядке?» — ${ASK_SEC} с на ответ`);
  ask.timer = later(ASK_SEC, () => {
    if (H.ask !== ask) return;
    H.ask = null; note(`Нет ответа на «Ты в порядке?» за ${ASK_SEC} с`);
    startAlarm(`${label} — нет ответа на «Ты в порядке?»`); changed();
  });
}
function cancelAsk() { if (H.ask && H.ask.timer) clearTimeout(H.ask.timer); H.ask = null; }
function imOk() {
  if (H.ask) { cancelAsk(); setDevice('idle'); note('«Я в порядке» — ложная тревога отменена, ничего не отправлено', 'ok'); }
  else if (alertActive()) note('«Я в порядке»: тревога уже отправлена контактам. Снять её можно кнопкой «Сброс»');
  else note('«Я в порядке»: отменять нечего');
  changed();
}
function setMode(b) {
  if (b.mode != null && MODES[b.mode] && b.mode !== H.mode) { H.mode = b.mode; note(`Режим: «${MODES[b.mode]}»`); }
  if (b.hidden != null && !!b.hidden !== H.hidden) { H.hidden = !!b.hidden; note('Скрытая тревога: ' + (H.hidden ? 'включена — устройство не светится' : 'выключена')); }
  changed();
}
const step = (a, kind, text, c) => { a.steps.push({ kind, text: text || '', contact: c ? c.name : null, ts: now() }); changed(); };

/* тревога: имитация отправки по очереди контактов */
function startAlarm(reason) {
  const a = { id: H.ids++, reason, created: now(), hidden: H.hidden, status: 'active', status_text: 'Создана', steps: [], current: null, wait_deadline: null };
  H.alert = a;
  step(a, 'created', 'Причина: ' + reason);
  setDevice(a.hidden ? 'hidden' : 'alarm');
  note('🚨 Тревога: ' + reason + (a.hidden ? ' (скрытая)' : ''), 'alarm');
  later(.6, () => escalate(a, 0));
}
function escalate(a, i) {
  if (H.alert !== a || a.status !== 'active') return;
  const c = CONTACTS[i];
  if (!c) {
    a.current = null; a.wait_deadline = null; a.status = 'noanswer'; a.status_text = 'Никто не ответил';
    step(a, 'noanswer', 'Контакты закончились'); note('Никто не ответил — контакты закончились', 'alarm'); return changed();
  }
  a.status_text = 'Отправляем: ' + c.name; step(a, 'sent', '', c);
  later(.8, () => {
    if (H.alert !== a || a.status !== 'active') return;
    step(a, 'delivered', 'имитация, без Telegram', c);
    a.current = c; a.wait_deadline = now() + ESC_SEC; a.status_text = 'Ждём ответа: ' + c.name; changed();
    if (c.answer === 'go') later(c.after, () => { if (H.alert === a && a.status === 'active') confirm(a, c); });
    else later(ESC_SEC, () => {
      if (H.alert !== a || a.status !== 'active') return;
      step(a, 'timeout', `за ${ESC_SEC} с`, c); note(`${c.name} не ответил(а) за ${ESC_SEC} с — передаём следующему`);
      escalate(a, i + 1);
    });
  });
}
function confirm(a, c) {
  a.status = 'confirmed'; a.status_text = `Подтверждена: ${c.name} идёт`; a.current = null; a.wait_deadline = null;
  step(a, 'confirmed', c.name + ' идёт', c); setDevice('help'); note(`✅ Подтверждена: ${c.name} идёт на помощь`, 'ok'); changed();
}
function reset() {
  cancelAsk(); clearTimers();
  H.alert = null; H.device = { state: 'idle', broken: false }; devCmd('reset');
  H.log = []; note('Сброс: дежурный режим'); changed();
}

/* ---------- подмена EventSource и fetch ---------- */
const isApi = u => /\/api\//.test(String(u));
const RealES = window.EventSource;
function FakeES(url) {
  if (!/\/api\/events/.test(String(url))) return new RealES(url);
  const L = {};
  const es = {
    readyState: 1, onopen: null, onerror: null, onmessage: null, close() { subs.delete(es); },
    addEventListener(t, f) { (L[t] = L[t] || []).push(f); },
    removeEventListener(t, f) { L[t] = (L[t] || []).filter(x => x !== f); },
    _emit(t, d) { const ev = { type: t, data: JSON.stringify(d) }; (L[t] || []).forEach(f => f(ev)); },
  };
  subs.add(es);
  setTimeout(() => { if (es.onopen) es.onopen({}); es._emit('state', snapshot()); }, 0);
  return es;
}
window.EventSource = FakeES;
const realFetch = window.fetch ? window.fetch.bind(window) : null;
window.fetch = function (url, opt) {
  if (!isApi(url)) return realFetch(url, opt);
  let body = {}; try { body = JSON.parse((opt && opt.body) || '{}'); } catch (e) { /* пусто */ }
  const path = String(url).replace(/^.*\/api\//, '');
  if (path === 'event') event(body.type);
  else if (path === 'mode') setMode(body);
  else if (path === 'reset') reset();
  else if (path === 'contacts/clear') note('В онлайн-версии контактов нет — удалять нечего'), changed();
  const res = { ok: true, status: 200, text: async () => '{}', json: async () => (path === 'state' ? snapshot() : {}) };
  return Promise.resolve(res);
};
note('Онлайн-версия: тревога имитируется, в Telegram ничего не уходит');
})();
