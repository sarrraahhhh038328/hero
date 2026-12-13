"""Статическая версия HERo для GitHub Pages → папка _site/.
   /      — питч (pitch.html) с относительными путями;
   /sim/  — симуляция целиком в браузере (static/sim-offline.js вместо сервера и бота), QR и контакты скрыты.
Запуск: python3 tools/build_pages.py"""
import re, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "_site"


def must(s: str, old: str, new: str, count: int = 1) -> str:
    n = s.count(old)
    if n != count:
        sys.exit(f"build_pages: ожидалось {count}× «{old[:60]}», найдено {n}")
    return s.replace(old, new)


def main() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(ROOT / "static", OUT / "static")
    (OUT / ".nojekyll").write_text("")

    # ---------- питч ----------
    p = (ROOT / "pitch.html").read_text(encoding="utf-8")
    p = p.replace('"/static/', '"static/').replace('href="/sim"', 'href="sim/"')
    p = must(p, "Нажмите кнопку на устройстве в симуляции — и тревога придёт вам в Telegram.",
             "Нажмите кнопку на устройстве в симуляции. В онлайн-версии тревога имитируется, живая тревога в Telegram — на демо.")
    (OUT / "index.html").write_text(p, encoding="utf-8")

    # ---------- симуляция без сервера ----------
    s = (ROOT / "sim.html").read_text(encoding="utf-8")
    s = must(s, '<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="../">')
    s = s.replace('"/static/', '"static/').replace('href="/"', 'href="./"')
    s = must(s, '<script src="static/three.min.js"></script>',
             '<script src="static/sim-offline.js"></script>\n<script src="static/three.min.js"></script>')
    s = must(s, "</style>", """
/* онлайн-версия: без бота, QR и списка контактов */
.right .top,#clearBtn{display:none!important}
.pages-note{margin:0 0 14px;padding:12px 18px;border-radius:14px;background:rgba(255,179,71,.12);border:1px solid rgba(255,179,71,.45);font-size:18px;font-weight:600}
.pages-note small{display:block;font-weight:500;opacity:.75;font-size:14px;margin-top:2px}
</style>""")
    s = must(s, "  <main>", """  <div class="pages-note" role="note">Онлайн-версия без бота. Живая тревога в Telegram — только на демо.
    <small>Здесь отправка контактам имитируется: «Контакт 1» не отвечает, «Контакт 2» идёт на помощь.</small></div>
  <main>""")
    # QR не нужен (бота нет); блок контактов остаётся в разметке скрытым — в него пишет render()
    s = must(s, '<img src="/qr.svg" alt="QR-код бота">', "")
    (OUT / "sim").mkdir()
    (OUT / "sim" / "index.html").write_text(s, encoding="utf-8")

    # ---------- проверки: никаких абсолютных путей к серверу ----------
    bad = []
    for f in OUT.rglob("*"):
        if f.suffix in (".html", ".css", ".js") and f.name != "three.min.js":
            # без строк-комментариев; '/api/…' в sim перехватывает sim-offline.js
            t = "\n".join(l for l in f.read_text(encoding="utf-8").splitlines() if not l.lstrip().startswith(("*", "//", "/*")))
            for m in re.finditer(r"""(?:src|href)=["']/(?!/)|url\(['"]?/(?!/)|["']/(?:static|sim|qr)\b""", t):
                bad.append(f"{f.relative_to(OUT)}: …{t[max(0, m.start() - 30):m.end() + 30]}…")
    if bad:
        sys.exit("build_pages: абсолютные пути:\n" + "\n".join(bad))
    print(f"build_pages: готово → {OUT}")


if __name__ == "__main__":
    main()
