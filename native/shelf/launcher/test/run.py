#!/usr/bin/env python3
"""Runs launch.c and home.c against a pretend console (console.c): what do they start, and when not?

Needs a C compiler. The cases of each run side by side; the longest takes half a minute.
"""
import os
import socket
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHELF, GAME, OTHER = "PPSA91671", "CUSA11111", "PPSA77777"
STARTED = [f"start {GAME}", "focus 900"]
GIVEN_UP = [f"notify Something else is open, so {GAME} was not started."]


class Console:
    """The shelf is open, in front, and has its sandbox folder."""

    def __init__(self, helper: Path, root: Path):
        self.helper, self.root, self.apps = helper, root, 100
        (root / "sandbox").mkdir(parents=True)
        (root / "sandbox" / f"{SHELF}_000").mkdir()
        self.open(SHELF)

    def open(self, title: str):
        """Every start of an app gets a number of its own."""
        self.apps += 1
        (self.root / "new").write_text(str(self.apps))
        (self.root / "new").rename(self.root / f"run-{title}")

    def close(self, title: str):
        (self.root / f"run-{title}").unlink()

    def tidy(self):
        (self.root / "sandbox" / f"{SHELF}_000").rmdir()

    def helper_runs(self):
        ours, its = socket.socketpair()
        env = {**os.environ, "CONSOLE": str(self.root)}
        self.process = subprocess.Popen([self.helper], stdin=its, stdout=its, env=env)
        its.close()
        ours.settimeout(8)
        return ours

    def press(self, game: str = GAME, go: bytes = b"go\n") -> socket.socket:
        ours = self.helper_runs()
        ours.sendall(f"SHELF2 {SHELF} {game}\n".encode())
        assert ours.recv(6) == b"ready\n"
        ours.sendall(go)
        return ours

    def leave(self, connection: socket.socket):
        """The shelf closes, and the connection with it."""
        self.close(SHELF)
        connection.close()

    def did(self) -> list[str]:
        self.process.wait(50)
        log = self.root / "log"
        return log.read_text().splitlines() if log.exists() else []


def the_game_starts_in_front_once_the_shelf_is_gone(c: Console):
    c.leave(c.press())
    time.sleep(2)
    assert not (c.root / "log").exists(), "its folder is still there"
    c.tidy()
    assert c.did() == STARTED


def a_folder_that_stays_delays_it_by_twelve_seconds(c: Console):
    c.leave(c.press())
    began = time.monotonic()
    assert c.did() == STARTED
    assert 11 < time.monotonic() - began < 16


def a_sandbox_that_cannot_be_read_delays_it_too(c: Console):
    c.tidy()
    (c.root / "sandbox").rmdir()
    c.leave(c.press())
    began = time.monotonic()
    assert c.did() == STARTED
    assert 11 < time.monotonic() - began < 16


def another_game_that_was_opened_is_left_alone(c: Console):
    c.leave(c.press())
    time.sleep(1)
    c.open(OTHER)
    time.sleep(1)
    c.tidy()
    assert c.did() == GIVEN_UP


def nothing_starts_when_the_shelf_was_opened_again(c: Console):
    c.leave(c.press())
    time.sleep(1)
    c.open(SHELF)
    time.sleep(1)
    c.close(SHELF)
    c.tidy()
    assert c.did() == GIVEN_UP


def a_refused_game_is_asked_for_twice_and_then_the_shelf_is_back(c: Console):
    (c.root / "refuse").touch()
    c.tidy()
    c.leave(c.press())
    assert c.did() == [
        f"start {GAME}",
        f"start {GAME}",
        f"notify {GAME} did not start: it needs its disc (0x80a40009)",
        f"start {SHELF}",
        "focus 900",
    ]


def after_a_refusal_what_was_opened_is_left_alone(c: Console):
    (c.root / "refuse").touch()
    c.tidy()
    c.leave(c.press())
    time.sleep(3)
    c.open(OTHER)
    assert c.did() == [f"start {GAME}"]


def a_refusal_that_starts_the_game_all_the_same_is_enough(c: Console):
    (c.root / "refuse").touch()
    c.tidy()
    c.leave(c.press())
    time.sleep(2)
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def the_same_game_opened_by_hand_is_enough(c: Console):
    c.leave(c.press())
    time.sleep(1)
    c.open(GAME)
    assert c.did() == [f"focus {c.apps}"]


def an_app_that_was_open_all_along_is_shown(c: Console):
    (c.root / f"run-{GAME}").write_text("7")
    c.leave(c.press())
    assert c.did() == ["focus 7"]


def nothing_starts_while_the_shelf_stays_open(c: Console):
    connection = c.press()
    assert c.did() == ["notify The shelf did not close, so the game was not started."]
    connection.close()


def nothing_starts_without_a_go(c: Console):
    c.leave(c.press(go=b""))
    c.tidy()
    assert c.did() == []


def nothing_starts_for_a_wrong_answer(c: Console):
    c.leave(c.press(go=b"no\n"))
    c.tidy()
    assert c.did() == []


def a_silent_connection_ends_it(c: Console):
    connection = c.helper_runs()
    assert c.process.wait(8) == 1 and c.did() == []
    connection.close()


def a_shelf_that_cannot_be_seen_is_said_so(c: Console):
    c.close(SHELF)
    c.tidy()
    connection = c.helper_runs()
    connection.sendall(f"SHELF2 {SHELF} {GAME}\n".encode())
    assert connection.recv(6) == b"blind\n" and c.did() == []


def only_title_ids_are_taken(c: Console):
    for line in (f"SHELF2 {SHELF} ../../x\n", f"SHELF1 {SHELF} {GAME}\n", "\n", "x" * 80):
        connection = c.helper_runs()
        connection.sendall(line.encode())
        assert c.process.wait(8) == 1 and c.did() == [], line
        connection.close()


def check(source: str, flags: list[str], names: dict, console=Console) -> int:
    cases = [f for name, f in names.items() if callable(f) and name[0] == name[0].lower()]
    cases = [f for f in cases if hasattr(f, "__code__") and f.__code__.co_varnames[:1] == ("c",)]
    with tempfile.TemporaryDirectory() as folder:
        helper = Path(folder) / "helper"
        subprocess.run(
            [os.environ.get("CC", "cc"), "-std=gnu11", "-Wall", "-Wextra", "-Werror", *flags]
            + ["-Dopendir=console_opendir", "-c", HERE.parent / source, "-o", f"{helper}.o"],
            check=True,
        )
        subprocess.run(
            [os.environ.get("CC", "cc"), "-std=gnu11", "-Wall", "-Wextra", "-Werror"]
            + ["-o", helper, HERE / "console.c", f"{helper}.o"],
            check=True,
        )

        def attempt(case) -> str | None:
            try:
                case(console(helper, Path(folder) / case.__name__))
            except Exception as e:  # noqa: BLE001: every case is reported
                log = Path(folder) / case.__name__ / "log"
                return f"{e!r}\n{log.read_text() if log.exists() else '(it did nothing)'}"
            return None

        with ThreadPoolExecutor(len(cases)) as pool:
            results = list(pool.map(attempt, cases))
    for case, wrong in zip(cases, results):
        print("FAILED" if wrong else "ok    ", case.__name__.replace("_", " "))
        if wrong:
            print("   ", wrong.replace("\n", "\n    "))
    print(f"{results.count(None)} of {len(cases)} passed")
    return int(any(results))


if __name__ == "__main__":
    import home

    # Both, or the one that is named.
    both = {"launch": lambda: check("launch.c", [], globals()), "home": home.main}
    sys.exit(max([both[name]() for name in sys.argv[1:] or both]))
