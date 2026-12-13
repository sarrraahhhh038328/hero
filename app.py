"""HERo — демо-симуляция для урока.

Один процесс: FastAPI (страница + API + SSE) и Telegram-бот (aiogram 3, long polling).
Все данные в памяти. Если BOT_TOKEN пустой — режим DRY_RUN: Telegram не вызывается,
сообщения пишутся в лог. Это симуляция, устройства пока нет.
"""
import asyncio
import contextlib
import itertools
import json
import logging
import os
import re
import sys
import time
from collections import deque
from datetime import datetime
from pathlib import Path

import segno
import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

BASE = Path(__file__).resolve().parent
load_dotenv(BASE / ".env")

BOT_TOKEN = os.getenv("BOT_TOKEN", "").strip()
BOT_USERNAME = os.getenv("BOT_USERNAME", "hero_alert_demo_bot").strip().lstrip("@")
USER_NAME = os.getenv("USER_NAME", "Самара").strip() or "Самара"
try:
    ESCALATION_SEC = max(5, int(os.getenv("ESCALATION_SEC", "20")))
except ValueError:
    ESCALATION_SEC = 20
ASK_SEC = 10
PORT = int(os.getenv("PORT", "8000"))
DRY_RUN = not BOT_TOKEN
BOT_LINK = f"https://t.me/{BOT_USERNAME}?start=demo"

# Демо-координаты: КГТУ им. И. Раззакова, Бишкек, пр. Ч. Айтматова, 66
DEMO_LAT, DEMO_LON = 42.8446, 74.5869
DEMO_PLACE = "КГТУ им. Раззакова, Бишкек"


# ---------------------------------------------------------------- логи без токена
_TOKEN_RE = re.compile(r"\d{5,}:[A-Za-z0-9_-]{20,}")


def redact(text) -> str:
    s = str(text)
    if BOT_TOKEN:
        s = s.replace(BOT_TOKEN, "***")
    return _TOKEN_RE.sub("***", s)


class RedactFilter(logging.Filter):
    """Вычищает токен из любого сообщения и трейсбэка, кто бы его ни логировал."""

    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        if record.exc_info:
            msg += "\n" + logging.Formatter().formatException(record.exc_info)
            record.exc_info = None
            record.exc_text = None
        if record.stack_info:
            msg += "\n" + record.stack_info
            record.stack_info = None
        record.msg = redact(msg)
        record.args = None
        return True


def setup_logging() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", "%H:%M:%S"))
    handler.addFilter(RedactFilter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(logging.INFO)
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access", "aiogram"):
        lg = logging.getLogger(name)
        lg.handlers[:] = []
        lg.propagate = True


log = logging.getLogger("hero")


# ---------------------------------------------------------------- русские падежи имени
def _decline(name: str) -> tuple[str, str]:
    """(родительный, дательный): Самара → Самары, Самаре."""
    low = name.lower()
    if low.endswith("а") and len(name) > 1:
        stem = name[:-1]
        gen = stem + ("и" if stem[-1].lower() in "гкхжшщч" else "ы")
        return gen, stem + "е"
    if low.endswith("я") and len(name) > 1:
        stem = name[:-1]
        return stem + "и", stem + ("и" if stem[-1].lower() == "и" else "е")
    return name, name


USER_GEN, USER_DAT = _decline(USER_NAME)


def hms(ts: float) -> str:
    return datetime.fromtimestamp(ts).strftime("%H:%M:%S")


# ---------------------------------------------------------------- состояние
MODES = {"manual": "Только вручную", "ask": "Спросить меня", "auto": "Автоматически"}
EVENTS = {
    "hold": "Долгое нажатие",
    "jerk": "Рывок / падение",
    "rip": "Срыв крепления",
    "word": "Кодовое слово",
}
STEP_TITLES = {
    "created": "Создана",
    "sent": "Отправлена",
    "delivered": "Доставлена",
    "failed": "Не доставлена",
    "declined": "Не может",
    "timeout": "Нет ответа",
    "confirmed": "Подтверждена",
    "noanswer": "Никто не ответил",
}


class DeliveryError(Exception):
    pass


class Hub:
    def __init__(self) -> None:
        self.mode = "ask"
        self.hidden = False
        self.contacts: list[dict] = []
        self.ask: dict | None = None
        self.alert: dict | None = None
        self.device = {"state": "idle", "broken": False}
        self.log: deque = deque(maxlen=200)
        self.subs: set[asyncio.Queue] = set()
        self.bot = None
        self.bot_status = "dry_run" if DRY_RUN else "starting"
        self.bot_error = ""
        self._ask_task: asyncio.Task | None = None
        self._alert_task: asyncio.Task | None = None
        self._ids = itertools.count(1)
        self._fake_ids = itertools.count(1)

    # ---------- рассылка в браузеры
    def _push(self, event: str, data) -> None:
        for q in list(self.subs):
            try:
                q.put_nowait((event, data))
            except asyncio.QueueFull:
                self.subs.discard(q)

    def changed(self) -> None:
        self._push("state", self.snapshot())

    def device_cmd(self, cmd: str, **kw) -> None:
        self._push("device", {"cmd": cmd, **kw})

    def set_device(self, state: str) -> None:
        self.device["state"] = state
        if state == "ask":
            self.device_cmd("ask", seconds=ASK_SEC)
        elif state in ("alarm", "hidden"):
            self.device_cmd("alarm", hidden=state == "hidden")
        else:
            self.device_cmd(state)

    def note(self, text: str, kind: str = "info") -> None:
        self.log.appendleft({"ts": time.time(), "text": text, "kind": kind})
        log.info("[журнал] %s", text)

    def snapshot(self) -> dict:
        a = self.alert
        alert = None
        if a:
            cur = self.contact(a["current"]) if a["current"] is not None else None
            alert = {
                "id": a["id"],
                "reason": a["reason"],
                "status": a["status"],
                "status_text": a["status_text"],
                "hidden": a["hidden"],
                "created": hms(a["created"]),
                "waiting_for": cur["name"] if cur else None,
                "wait_deadline": a["wait_deadline"],
                "steps": [
                    {"kind": s["kind"], "title": STEP_TITLES[s["kind"]], "text": s["text"],
                     "contact": s["contact"], "time": hms(s["ts"])}
                    for s in a["steps"]
                ],
            }
        return {
            "now": time.time(),
            "user_name": USER_NAME,
            "mode": self.mode,
            "hidden": self.hidden,
            "dry_run": DRY_RUN,
            "bot": {"status": self.bot_status, "error": self.bot_error,
                    "username": BOT_USERNAME, "link": BOT_LINK},
            "escalation_sec": ESCALATION_SEC,
            "contacts": [
                {"order": i + 1, "name": c["name"], "username": c["username"], "fake": c["fake"]}
                for i, c in enumerate(self.contacts)
            ],
            "ask": ({"reason": self.ask["reason"], "deadline": self.ask["deadline"], "seconds": ASK_SEC}
                    if self.ask else None),
            "alert": alert,
            "device": dict(self.device),
            "log": [{"time": hms(e["ts"]), "text": e["text"], "kind": e["kind"]} for e in list(self.log)[:120]],
        }

    # ---------- контакты
    def contact(self, cid):
        return next((c for c in self.contacts if c["id"] == cid), None)

    def add_contact(self, cid, name: str, username: str | None = None, fake=False, fail=False) -> tuple[dict, bool]:
        c = self.contact(cid)
        if c:
            return c, False
        c = {"id": cid, "name": name or "Без имени", "username": username, "fake": fake, "fail": fail}
        self.contacts.append(c)
        self.note(f"Новый доверенный контакт №{len(self.contacts)}: {c['name']}" + (" (тестовый)" if fake else ""), "contact")
        self.changed()
        return c, True

    def remove_contact(self, cid) -> bool:
        c = self.contact(cid)
        if not c:
            return False
        self.contacts.remove(c)
        self.note(f"{c['name']} больше не доверенный контакт", "contact")
        a = self.alert
        if a and a["status"] == "active" and a["current"] == cid:
            a["queue"].put_nowait((cid, "gone"))
        self.changed()
        return True

    def clear_contacts(self) -> None:
        n = len(self.contacts)
        a = self.alert
        if a and a["status"] == "active" and a["current"] is not None:
            a["queue"].put_nowait((a["current"], "gone"))
        self.contacts.clear()
        self.note(f"Все контакты удалены ({n})", "contact")
        self.changed()

    # ---------- события устройства
    def alert_active(self) -> bool:
        return bool(self.alert and self.alert["status"] == "active")

    async def event(self, etype: str) -> None:
        if etype == "ok":
            return self.im_ok()
        if etype not in EVENTS:
            raise HTTPException(400, "type должен быть hold|jerk|rip|word|ok")
        label = EVENTS[etype]
        self.note(f"Событие: {label}", "event")
        if etype == "hold":
            self.device_cmd("longPress", ms=2000)
        if etype == "rip":
            self.device["broken"] = True
            self.device_cmd("breakMount")

        if self.alert_active():
            self.note("Тревога уже идёт — событие только записано в журнал")
        elif etype in ("hold", "word"):
            self._cancel_ask()
            self.start_alarm(label)
        elif self.ask:
            self.note("«Ты в порядке?» уже на экране — ждём ответа")
        elif self.mode == "manual":
            self.note(f"Режим «Только вручную»: {label.lower()} — только запись в журнал, тревога не отправляется")
        elif self.mode == "auto":
            self.start_alarm(f"{label} (режим «Автоматически»)")
        else:
            self.start_ask(label)
        self.changed()

    def start_ask(self, label: str) -> None:
        now = time.time()
        self.ask = {"reason": label, "started": now, "deadline": now + ASK_SEC}
        self.set_device("ask")
        self.note(f"«Ты в порядке?» — {ASK_SEC} с на ответ")
        self._ask_task = asyncio.create_task(self._ask_timer(self.ask))

    async def _ask_timer(self, ask: dict) -> None:
        await asyncio.sleep(ASK_SEC)
        if self.ask is not ask:
            return
        self.ask = None
        self.note(f"Нет ответа на «Ты в порядке?» за {ASK_SEC} с")
        self.start_alarm(f"{ask['reason']} — нет ответа на «Ты в порядке?»")
        self.changed()

    def _cancel_ask(self) -> None:
        if self._ask_task:
            self._ask_task.cancel()
            self._ask_task = None
        self.ask = None

    def im_ok(self) -> None:
        if self.ask:
            self._cancel_ask()
            self.set_device("idle")
            self.note("«Я в порядке» — ложная тревога отменена, ничего не отправлено", "ok")
        elif self.alert_active():
            self.note("«Я в порядке»: тревога уже отправлена контактам. Снять её можно кнопкой «Сброс»")
        else:
            self.note("«Я в порядке»: отменять нечего")
        self.changed()

    def set_mode(self, mode: str | None, hidden: bool | None) -> None:
        if mode is not None:
            if mode not in MODES:
                raise HTTPException(400, "mode должен быть manual|ask|auto")
            if mode != self.mode:
                self.mode = mode
                self.note(f"Режим: «{MODES[mode]}»")
        if hidden is not None and bool(hidden) != self.hidden:
            self.hidden = bool(hidden)
            self.note("Скрытая тревога: " + ("включена — устройство не светится" if self.hidden else "выключена"))
        self.changed()

    # ---------- тревога и эскалация
    def start_alarm(self, reason: str) -> None:
        now = time.time()
        a = {
            "id": next(self._ids), "reason": reason, "created": now, "hidden": self.hidden,
            "status": "active", "status_text": "Создана", "steps": [], "notified": [],
            "current": None, "wait_deadline": None, "queue": asyncio.Queue(),
        }
        self.alert = a
        self.step(a, "created", f"Причина: {reason}")
        self.set_device("hidden" if a["hidden"] else "alarm")
        self.note(f"🚨 Тревога: {reason}" + (" (скрытая)" if a["hidden"] else ""), "alarm")
        self._alert_task = asyncio.create_task(self._escalate(a))

    def step(self, a: dict, kind: str, text: str = "", contact: dict | None = None) -> None:
        a["steps"].append({"kind": kind, "text": text, "contact": contact["name"] if contact else None,
                           "ts": time.time()})
        self.changed()

    def _next_contact(self, a: dict):
        return next((c for c in self.contacts if c["id"] not in a["notified"]), None)

    async def _escalate(self, a: dict) -> None:
        try:
            while self.alert is a and a["status"] == "active":
                c = self._next_contact(a)
                if c is None:
                    break
                if not await self._notify(a, c):
                    continue
                if await self._wait_answer(a, c):
                    return
            if self.alert is not a or a["status"] != "active":
                return
            a["current"] = None
            a["wait_deadline"] = None
            if not a["notified"]:
                a["status"], a["status_text"] = "noanswer", "Никто не ответил: нет доверенных контактов"
                self.step(a, "noanswer", "Нет доверенных контактов")
            else:
                a["status"], a["status_text"] = "noanswer", "Никто не ответил"
                self.step(a, "noanswer", "Контакты закончились")
            self.note("Никто не ответил — контакты закончились", "alarm")
            self.changed()
        except asyncio.CancelledError:
            raise
        except Exception as e:  # эскалация не должна ронять сервер
            log.error("Ошибка эскалации: %s", redact(e))

    async def _notify(self, a: dict, c: dict) -> bool:
        a["notified"].append(c["id"])
        a["status_text"] = f"Отправляем: {c['name']}"
        self.step(a, "sent", "", c)
        text = (f"🚨 HERo (ДЕМО): {USER_DAT} нужна помощь.\n"
                f"Причина: {a['reason']}.\n"
                f"Время: {hms(a['created'])}.")
        if a["hidden"]:
            text += "\nСкрытая тревога: устройство не подаёт видимых сигналов."
        try:
            how = await self._send_alert(c, text, a["id"])
        except DeliveryError as e:
            reason = redact(e)
            self.step(a, "failed", reason, c)
            self.note(f"Не доставлена ({c['name']}): {reason}", "alarm")
            return False
        self.step(a, "delivered", "Telegram принял" if how == "telegram" else "имитация, без Telegram", c)
        return True

    async def _wait_answer(self, a: dict, c: dict) -> bool:
        """True — тревога подтверждена; False — идём к следующему."""
        deadline = time.time() + ESCALATION_SEC
        a["current"], a["wait_deadline"] = c["id"], deadline
        a["status_text"] = f"Ждём ответа: {c['name']}"
        self.changed()
        q: asyncio.Queue = a["queue"]
        while True:
            left = deadline - time.time()
            try:
                if left <= 0:
                    raise TimeoutError
                cid, ans = await asyncio.wait_for(q.get(), left)
            except (TimeoutError, asyncio.TimeoutError):
                self.step(a, "timeout", f"за {ESCALATION_SEC} с", c)
                self.note(f"{c['name']} не ответил(а) за {ESCALATION_SEC} с — передаём следующему")
                return False
            who = self.contact(cid) or {"name": "контакт", "id": cid}
            if ans == "go":
                await self.confirm(a, who)
                return True
            if ans == "gone" and cid == c["id"]:
                self.step(a, "declined", "вышел(ла) из контактов", c)
                return False
            if ans == "cant":
                self.step(a, "declined", "нажал(а) «Не могу»", who)
                self.note(f"{who['name']}: «Не могу» — передаём следующему" if cid == c["id"]
                          else f"{who['name']}: «Не могу»")
                if cid == c["id"]:
                    return False

    async def answer(self, alert_id: int, cid, ans: str) -> str:
        """Ответ контакта из Telegram (или тестовый). Возвращает текст для всплывашки."""
        a = self.alert
        if not a or a["id"] != alert_id:
            return "Эта тревога уже закрыта."
        if cid not in a["notified"]:
            return "Эта тревога пришла не вам."
        if a["status"] == "confirmed":
            return "Тревогу уже приняли."
        if a["status"] == "active":
            a["queue"].put_nowait((cid, ans))
        elif ans == "go":  # «Никто не ответил», но кто-то всё-таки идёт
            await self.confirm(a, self.contact(cid) or {"name": "контакт", "id": cid})
        if ans == "go":
            return "Спасибо, ответ принят."
        return "Понятно, передаём следующему контакту." if a["status"] == "active" else "Понятно."

    async def confirm(self, a: dict, who: dict) -> None:
        a["status"] = "confirmed"
        a["status_text"] = f"Подтверждена: {who['name']} идёт"
        a["current"], a["wait_deadline"] = None, None
        self.step(a, "confirmed", f"{who['name']} идёт", who)
        self.set_device("help")
        self.note(f"✅ Подтверждена: {who['name']} идёт на помощь", "ok")
        self.changed()
        others = [c for c in self.contacts if c["id"] != who["id"]]
        if others:
            asyncio.create_task(self._broadcast_text(others, f"✅ HERo (ДЕМО): тревогу принял(а) {who['name']}."))

    async def _broadcast_text(self, contacts: list[dict], text: str) -> None:
        for c in contacts:
            try:
                await self._send_text(c, text)
            except DeliveryError as e:
                self.note(f"Не доставлено ({c['name']}): {redact(e)}")
        self.changed()

    # ---------- транспорт: Telegram или имитация
    def _simulated(self, c: dict) -> bool:
        return c["fake"] or self.bot is None or self.bot_status != "online"

    async def _send_text(self, c: dict, text: str) -> str:
        if self._simulated(c):
            if c.get("fail"):
                raise DeliveryError("имитация ошибки: Forbidden: bot was blocked by the user")
            log.info("[DRY_RUN] → %s: %s", c["name"], text.replace("\n", " | "))
            return "sim"
        try:
            await self.bot.send_message(c["id"], text)
        except Exception as e:
            raise DeliveryError(_tg_reason(e)) from None
        return "telegram"

    async def _send_alert(self, c: dict, text: str, alert_id: int) -> str:
        how = await self._send_text(c, text)
        if how == "sim":
            log.info("[DRY_RUN] → %s: геопозиция %s, %s (демо-координаты) + кнопки «Иду на помощь» / «Не могу»",
                     c["name"], DEMO_LAT, DEMO_LON)
            return how
        from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup
        kb = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text="🏃 Иду на помощь", callback_data=f"a:{alert_id}:go"),
            InlineKeyboardButton(text="Не могу", callback_data=f"a:{alert_id}:cant"),
        ]])
        try:
            # sendVenue — та же точка на карте, но с подписью (у sendLocation подписи нет)
            await self.bot.send_venue(c["id"], DEMO_LAT, DEMO_LON, title="демо-координаты",
                                      address=DEMO_PLACE, reply_markup=kb)
        except Exception as e:
            self.note(f"Геопозиция для {c['name']} не ушла: {_tg_reason(e)}")
            with contextlib.suppress(Exception):
                await self.bot.send_message(c["id"], "Ответьте на тревогу:", reply_markup=kb)
        return how

    # ---------- сброс
    async def reset(self) -> None:
        self._cancel_ask()
        if self._alert_task:
            self._alert_task.cancel()
            self._alert_task = None
        a = self.alert
        if a and a["status"] in ("active", "noanswer"):
            got = [c for c in self.contacts if c["id"] in a["notified"]]
            if got:
                asyncio.create_task(self._broadcast_text(got, "HERo (ДЕМО): тревога снята — демонстрация сброшена."))
        self.alert = None
        self.device = {"state": "idle", "broken": False}
        self.device_cmd("reset")
        self.log.clear()
        self.note("Сброс: дежурный режим")
        self.changed()


def _tg_reason(e: Exception) -> str:
    msg = getattr(e, "message", None) or str(e) or type(e).__name__
    return redact(f"{type(e).__name__}: {msg}")[:200]


hub = Hub()


# ---------------------------------------------------------------- Telegram-бот
def build_dispatcher():
    from aiogram import Dispatcher, F, Router
    from aiogram.filters import Command, CommandStart
    from aiogram.types import CallbackQuery, Message

    router = Router()

    @router.message(CommandStart())
    async def on_start(m: Message):
        u = m.from_user
        c, new = hub.add_contact(m.chat.id, u.full_name if u else "Без имени", u.username if u else None)
        n = hub.contacts.index(c) + 1
        await m.answer(
            f"Вы доверенный контакт {USER_GEN} в демо HERo. Это учебная симуляция.\n\n"
            + (f"Ваш номер в очереди: {n}." if new else f"Вы уже в списке, ваш номер в очереди: {n}.")
            + "\n/stop — перестать быть доверенным контактом."
        )

    @router.message(Command("stop"))
    async def on_stop(m: Message):
        if hub.remove_contact(m.chat.id):
            await m.answer("Вы удалены из доверенных контактов демо HERo.")
        else:
            await m.answer("Вас нет в списке доверенных контактов. /start — добавиться.")

    @router.callback_query(F.data.startswith("a:"))
    async def on_answer(cb: CallbackQuery):
        try:
            _, aid, ans = cb.data.split(":")
            aid = int(aid)
            assert ans in ("go", "cant")
        except Exception:
            await cb.answer("Непонятная кнопка")
            return
        text = await hub.answer(aid, cb.message.chat.id if cb.message else cb.from_user.id, ans)
        await cb.answer(text)
        if cb.message and text.startswith(("Спасибо", "Понятно")):
            if ans == "cant" and text == "Понятно.":
                text = "nobody"
            with contextlib.suppress(Exception):
                await cb.message.edit_reply_markup(reply_markup=None)
            with contextlib.suppress(Exception):
                await cb.message.answer("Вы ответили: «Иду на помощь». Это учебная симуляция."
                                        if ans == "go" else "Вы ответили: «Не могу»."
                                        + ("" if text == "nobody" else " Тревога ушла следующему контакту."))

    @router.message()
    async def other(m: Message):
        await m.answer("Это демо-бот HERo (учебная симуляция).\n/start — стать доверенным контактом, /stop — выйти.")

    dp = Dispatcher()
    dp.include_router(router)
    return dp


async def run_bot() -> None:
    from aiogram import Bot
    from aiogram.exceptions import TelegramNetworkError, TelegramUnauthorizedError
    from aiogram.utils.token import TokenValidationError

    try:
        bot = Bot(BOT_TOKEN)
    except TokenValidationError:
        hub.bot_status, hub.bot_error = "error", "токен неверного формата"
        log.error("BOT_TOKEN неверного формата — бот не запущен, сервер работает")
        hub.changed()
        return
    dp = build_dispatcher()
    try:
        while True:
            try:
                me = await bot.get_me()
                break
            except TelegramUnauthorizedError:
                hub.bot_status, hub.bot_error = "error", "Telegram не принял токен (Unauthorized)"
                log.error("Telegram не принял BOT_TOKEN — бот не запущен, сервер работает")
                hub.changed()
                return
            except TelegramNetworkError as e:
                hub.bot_status, hub.bot_error = "error", "нет связи с Telegram, пробую снова…"
                log.warning("Нет связи с Telegram (%s), повтор через 10 с", redact(e))
                hub.changed()
                await asyncio.sleep(10)
        if me.username and me.username.lower() != BOT_USERNAME.lower():
            log.warning("BOT_USERNAME=%s, а токен от бота @%s — QR ведёт на BOT_USERNAME", BOT_USERNAME, me.username)
        hub.bot = bot
        hub.bot_status, hub.bot_error = "online", ""
        log.info("Бот @%s запущен (long polling)", me.username)
        hub.changed()
        await dp.start_polling(bot, handle_signals=False)
    except asyncio.CancelledError:
        raise
    except Exception as e:
        hub.bot_status, hub.bot_error = "error", _tg_reason(e)
        log.error("Бот остановился: %s", _tg_reason(e))
        hub.changed()
    finally:
        hub.bot = None
        with contextlib.suppress(Exception):
            await bot.session.close()


# ---------------------------------------------------------------- веб
@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    task = None
    if DRY_RUN:
        log.warning("BOT_TOKEN пустой — режим DRY_RUN: нет токена, бот не запущен; сообщения пишутся в лог")
    else:
        task = asyncio.create_task(run_bot())
    hub.note("Демо запущено" + (" (DRY_RUN: нет токена, Telegram не вызывается)" if DRY_RUN else ""))
    log.info("Питч: http://localhost:%s  ·  Симуляция: http://localhost:%s/sim", PORT, PORT)
    yield
    if task:
        task.cancel()
        with contextlib.suppress(BaseException):
            await task


app = FastAPI(title="HERo demo", lifespan=lifespan, docs_url=None, redoc_url=None)
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")


@app.get("/")
async def pitch():
    """Питч-страница HERo."""
    return FileResponse(BASE / "pitch.html", headers={"Cache-Control": "no-store"})


@app.get("/sim")
async def sim():
    """Демо-симуляция: устройство, контакты, таймлайн тревоги."""
    return FileResponse(BASE / "sim.html", headers={"Cache-Control": "no-store"})


@app.get("/favicon.ico")
async def favicon():
    return FileResponse(BASE / "static" / "brand" / "favicon-32.png", media_type="image/png")


@app.get("/qr.svg")
async def qr():
    import io
    buf = io.BytesIO()
    segno.make(BOT_LINK, error="m").save(buf, kind="svg", scale=10, border=2, dark="#000", light="#fff")
    return Response(buf.getvalue(), media_type="image/svg+xml")


async def _json(request: Request) -> dict:
    try:
        data = await request.json()
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


@app.get("/api/state")
async def api_state():
    return hub.snapshot()


@app.post("/api/event")
async def api_event(request: Request):
    data = await _json(request)
    await hub.event(str(data.get("type", "")).strip().lower())
    return hub.snapshot()


@app.post("/api/mode")
async def api_mode(request: Request):
    data = await _json(request)
    hidden = data.get("hidden")
    hub.set_mode(data.get("mode"), None if hidden is None else bool(hidden))
    return hub.snapshot()


@app.post("/api/reset")
async def api_reset():
    await hub.reset()
    return hub.snapshot()


@app.post("/api/contacts/clear")
async def api_contacts_clear():
    hub.clear_contacts()
    return hub.snapshot()


# --- для проверки без телефона: тестовые контакты и их ответы (в Telegram не уходят)
@app.post("/api/demo/contact")
async def api_demo_contact(request: Request):
    data = await _json(request)
    n = next(hub._fake_ids)
    hub.add_contact(f"test-{n}", str(data.get("name") or f"Тест {n}")[:40], fake=True, fail=bool(data.get("fail")))
    return hub.snapshot()


@app.post("/api/demo/answer")
async def api_demo_answer(request: Request):
    data = await _json(request)
    ans = data.get("answer")
    if ans not in ("go", "cant"):
        raise HTTPException(400, "answer должен быть go|cant")
    try:
        c = hub.contacts[int(data.get("order", 0)) - 1]
    except (ValueError, IndexError):
        raise HTTPException(404, "нет контакта с таким номером") from None
    if not hub.alert:
        raise HTTPException(409, "тревоги нет")
    return {"result": await hub.answer(hub.alert["id"], c["id"], ans), "state": hub.snapshot()}


@app.get("/api/events")
async def api_events(request: Request):
    q: asyncio.Queue = asyncio.Queue(maxsize=200)
    hub.subs.add(q)

    async def gen():
        try:
            yield _sse("state", hub.snapshot())
            while True:
                try:
                    ev, data = await asyncio.wait_for(q.get(), 15)
                except (TimeoutError, asyncio.TimeoutError):
                    if await request.is_disconnected():
                        break
                    yield ": ping\n\n"
                    continue
                yield _sse(ev, data)
        finally:
            hub.subs.discard(q)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def _sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


if __name__ == "__main__":
    setup_logging()
    uvicorn.run(app, host=os.getenv("HOST", "127.0.0.1"), port=PORT, log_config=None,
                timeout_graceful_shutdown=2)
