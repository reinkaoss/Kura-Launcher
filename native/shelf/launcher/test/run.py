#!/usr/bin/env python3
"""Runs launch.c and home.c against a pretend console (console.c): what do they start, and when not?

Needs a C compiler. The cases of each run side by side; the longest takes three quarters of a minute.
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

    def busy(self, starts: int):
        for i in range(1, starts + 1):
            (self.root / f"busy{i}").touch()

    def helper_runs(self):
        ours, its = socket.socketpair()
        env = {**os.environ, "CONSOLE": str(self.root)}
        self.process = subprocess.Popen([self.helper], stdin=its, stdout=its, env=env, cwd=self.root)
        self.every = [*getattr(self, "every", []), self.process]
        its.close()
        ours.settimeout(8)
        return ours

    def press(self, game: str = GAME, go: bytes = b"go\n", how: str = "after") -> socket.socket:
        ours = self.helper_runs()
        ours.sendall(f"SHELF3 {SHELF} {game} {how}\n".encode())
        assert ours.recv(6) == b"ready\n"
        ours.sendall(go)
        if how == "after" and go == b"go\n":
            assert ours.recv(6) == b"leave\n"
        return ours

    def install(self, *files: str, drive: str = "user"):
        """The game is installed, or has other files in its folder."""
        folder = self.root / "drives" / drive / "app" / GAME
        folder.mkdir(parents=True)
        for name in files or ("app.json", "app.pkg", "app.xml"):
            (folder / name).touch()

    def swaps(self) -> socket.socket:
        """The console was asked for the game, and the shelf is still open."""
        (self.root / "replaces").touch()
        ours = self.press(how="quick")
        end = time.monotonic() + 5
        while not (self.root / "log").exists() and time.monotonic() < end:
            time.sleep(0.01)
        assert self.log() == [f"start {GAME}"]
        return ours

    def log(self) -> list[str]:
        log = self.root / "log"
        return log.read_text().splitlines() if log.exists() else []

    def leave(self, connection: socket.socket):
        """The shelf closes, and the connection with it."""
        self.close(SHELF)
        connection.close()

    def did(self) -> list[str]:
        self.process.wait(50)
        return self.log()


def the_game_starts_in_front_once_the_shelf_is_gone(c: Console):
    c.leave(c.press())
    time.sleep(2)
    assert not (c.root / "log").exists(), "its folder is still there"
    c.tidy()
    assert c.did() == STARTED


def an_installed_game_takes_the_place_of_the_shelf(c: Console):
    for drive in ("user", "mnt/ext1/user"):
        if drive != "user":
            (c.root / "log").unlink()
            (c.root / "drives").rename(c.root / "before")
            c.close(GAME)
            c.open(SHELF)
        c.install(drive=drive)
        connection = c.swaps()
        time.sleep(0.5)
        c.leave(connection)
        time.sleep(0.7)
        c.open(GAME)
        # Its folder is still there: nothing waits for that. Nor is anything asked for again.
        assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def it_is_not_brought_forward_when_the_console_has_done_that(c: Console):
    c.install()
    c.leave(c.swaps())
    c.open(GAME)
    (c.root / "screen").write_text(str(c.apps))
    assert c.did() == [f"start {GAME}"]


def but_not_one_that_is_mounted_or_cannot_be_found(c: Console):
    def waits(why: str):
        connection = c.press(how="quick")
        assert connection.recv(6) == b"leave\n", why
        assert not c.log(), f"{why}: the shelf is still open"
        connection.close()
        c.process.kill()
        c.process.wait()

    waits("nothing there")
    for files in (["app.pkg", "mount.lnk"], ["app.pkg", "mount_img.lnk"], ["app.json"]):
        c.install(*files)
        waits(files[-1])
        (c.root / "drives").rename(c.root / f"without {files[-1]}")
    c.install()
    package = c.root / "drives" / "user" / "app" / GAME / "app.pkg"
    package.rename(c.root / "elsewhere.pkg")
    package.symlink_to(c.root / "elsewhere.pkg")
    waits("only a link to one")
    package.unlink()
    package.touch()
    (c.root / "locked").touch()
    waits("cannot be seen")


def that_one_starts_by_the_other_function(c: Console):
    c.tidy()
    c.leave(c.press())
    assert c.did() == STARTED and not (c.root / "service").exists()
    c.close(GAME) if (c.root / f"run-{GAME}").exists() else None
    (c.root / "log").unlink()
    c.open(SHELF)
    connection = c.press(how="quick")
    assert connection.recv(6) == b"leave\n"
    c.leave(connection)
    time.sleep(1)
    c.open(GAME)
    assert c.did() == [STARTED[0], f"focus {c.apps}"] and (c.root / "service").exists()


def nor_over_something_else(c: Console):
    c.install()
    c.open(OTHER)
    connection = c.press(how="quick")
    assert connection.recv(6) == b"leave\n" and not c.log()


def a_shelf_that_stays_open_is_told_to_close(c: Console):
    c.install()
    c.tidy()
    connection = c.swaps()
    connection.settimeout(12)
    began = time.monotonic()
    assert connection.recv(6) == b"leave\n"
    assert 4 < time.monotonic() - began < 9
    time.sleep(0.5)
    assert c.log() == [f"start {GAME}"], "it asks once"
    c.leave(connection)
    # The console may still be on its way.
    time.sleep(5)
    assert c.log() == [f"start {GAME}"], "it asks once"
    assert c.did()[:2] == [f"start {GAME}"] * 2


def a_game_that_does_not_come_is_started_as_ever(c: Console):
    c.install()
    c.tidy()
    c.leave(c.swaps())
    began = time.monotonic()
    while len(c.log()) < 2 and time.monotonic() < began + 15:
        time.sleep(0.02)
    assert 7 < time.monotonic() - began < 15
    c.open(GAME)
    assert c.did() == [f"start {GAME}"] * 2 + [f"focus {c.apps}"]


def one_that_is_slow_to_come_is_not_asked_for_again(c: Console):
    c.install()
    c.tidy()
    c.leave(c.swaps())
    time.sleep(4)
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def nor_one_whose_folder_is_there_already(c: Console):
    c.install()
    c.tidy()
    c.leave(c.swaps())
    time.sleep(5)
    (c.root / "sandbox" / f"{GAME}_000").mkdir()
    time.sleep(6)
    assert c.log() == [f"start {GAME}"]
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def a_console_that_closes_something_for_it_gets_more_time(c: Console):
    c.tidy()
    (c.root / "replaces").touch()
    c.leave(c.press())
    time.sleep(6)
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def but_not_over_what_came_instead(c: Console):
    c.install()
    c.tidy()
    c.leave(c.swaps())
    time.sleep(0.5)
    c.open(OTHER)
    assert c.did() == [f"start {GAME}"] + GIVEN_UP


def another_answer_than_that_and_the_shelf_closes_first(c: Console):
    c.install()
    c.tidy()
    c.busy(1)
    connection = c.press(how="quick")
    assert connection.recv(6) == b"leave\n"
    assert c.log() == [f"start {GAME}"]
    c.leave(connection)
    assert c.did()[:2] == [f"start {GAME}"] * 2


def after_a_refusal_it_may_still_come_by_itself(c: Console):
    c.install()
    c.tidy()
    (c.root / "refuse").touch()
    connection = c.press(how="quick")
    assert connection.recv(6) == b"leave\n"
    c.leave(connection)
    time.sleep(2)
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def and_is_not_asked_for_again_too_soon(c: Console):
    c.install()
    c.tidy()
    for sign, least in ("busy1", 0.9), ("refuse", 3.8):
        (c.root / sign).touch()
        connection = c.press(how="quick")
        assert connection.recv(6) == b"leave\n"
        began = time.monotonic()
        c.leave(connection)
        while len(c.log()) < 2 and time.monotonic() < began + 9:
            time.sleep(0.02)
        assert least < time.monotonic() - began < least + 3, sign
        c.process.kill()
        c.process.wait()
        (c.root / "log").unlink()
        c.open(SHELF)


def it_is_not_asked_for_over_what_was_opened_just_before(c: Console):
    c.install()
    c.tidy()
    connection = c.helper_runs()
    connection.sendall(f"SHELF3 {SHELF} {GAME} quick\n".encode())
    assert connection.recv(6) == b"ready\n"
    c.close(SHELF)
    c.open(OTHER)
    connection.sendall(b"go\n")
    assert connection.recv(6) == b"leave\n"
    connection.close()
    assert c.did() == GIVEN_UP


def a_game_that_ends_at_once_is_said_and_the_shelf_is_left_to_the_other_helper(c: Console):
    """home.c has seen the same game end. Two that ask for the shelf would ask twice."""
    c.install()
    c.tidy()
    c.leave(c.swaps())
    c.open(GAME)
    time.sleep(0.5)
    c.close(GAME)
    assert c.did() == [f"start {GAME}", f"notify {GAME} did not stay open."]
    assert c.process.returncode == 1


def one_that_starts_itself_again_is_no_failure(c: Console):
    c.install()
    c.tidy()
    c.leave(c.swaps())
    c.open(GAME)
    time.sleep(0.5)
    c.close(GAME)
    time.sleep(1.5)
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"] and c.process.returncode == 0


def another_game_that_is_only_starting_is_left_alone(c: Console):
    """Its folder is there seconds before it is open."""
    c.leave(c.press())
    time.sleep(1)
    (c.root / "sandbox" / f"{OTHER}_000").mkdir()
    assert c.did() == GIVEN_UP


def nor_is_the_shelf_started_over_one(c: Console):
    c.tidy()
    (c.root / "refuse").touch()
    c.leave(c.press())
    time.sleep(6)
    (c.root / "sandbox" / f"{OTHER}_000").mkdir()
    assert [line.split()[0] for line in c.did()] == ["start", "start", "notify"]


def a_folder_that_was_there_before_is_no_game_that_starts(c: Console):
    """What is left of a game that was played, or one that waits behind the home screen."""
    (c.root / "sandbox" / f"{OTHER}_000").mkdir()
    c.tidy()
    c.leave(c.press())
    assert c.did() == STARTED


def a_refused_game_that_has_its_folder_since_then_is_on_its_way(c: Console):
    c.tidy()
    (c.root / "refuse").touch()
    c.leave(c.press())
    time.sleep(3)
    (c.root / "sandbox" / f"{GAME}_000").mkdir()
    time.sleep(4)
    assert c.log() == [f"start {GAME}"]
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def but_an_old_folder_of_it_does_not_make_the_player_wait(c: Console):
    (c.root / "sandbox" / f"{GAME}_000").mkdir()
    c.tidy()
    (c.root / "refuse").touch()
    began = time.monotonic()
    c.leave(c.press())
    assert [line.split()[0] for line in c.did()][:3] == ["start", "start", "notify"]
    assert time.monotonic() - began < 14


def a_folder_that_was_waited_for_in_vain_is_not_waited_for_again(c: Console):
    """The console refuses, the folder of the game comes all the same, and the game does not."""
    c.tidy()
    (c.root / "refuse").touch()
    began = time.monotonic()
    c.leave(c.press())
    time.sleep(1)
    (c.root / "sandbox" / f"{GAME}_000").mkdir()
    assert [line.split()[0] for line in c.did()][:3] == ["start", "start", "notify"]
    assert time.monotonic() - began < 27


def a_game_that_was_played_before_and_takes_nine_seconds_is_asked_for_once(c: Console):
    """The console has taken the request. Its folder from the last time says nothing against that."""
    c.install()
    (c.root / "sandbox" / f"{GAME}_000").mkdir()
    c.tidy()
    c.leave(c.swaps())
    time.sleep(9)
    c.open(GAME)
    assert [line.split()[0] for line in c.did()].count("start") == 1, c.log()


def one_that_does_not_get_its_name_is_shown_and_left_alone(c: Console):
    c.tidy()
    connection = c.press(how="quick")
    assert connection.recv(6) == b"leave\n"
    c.leave(connection)
    assert c.did() == STARTED


def one_that_is_mounted_may_get_its_name_later(c: Console):
    c.tidy()
    connection = c.press(how="quick")
    assert connection.recv(6) == b"leave\n"
    c.leave(connection)
    time.sleep(3)
    c.open(GAME)
    assert c.did() == [f"start {GAME}", f"focus {c.apps}"]


def it_writes_down_what_it_saw_where_there_is_a_folder_for_it(c: Console):
    c.tidy()
    c.leave(c.press())
    c.did()
    assert not (c.root / "own").exists()
    (c.root / "own").mkdir()
    (c.root / "own" / "launch.log").write_text("old\n" * 20000)
    c.close(GAME) if (c.root / f"run-{GAME}").exists() else None
    c.open(SHELF)
    c.leave(c.press())
    c.did()
    said = (c.root / "own" / "launch.log").read_text()
    assert f"{GAME}: after, mounted, the shelf is in front" in said and "it is open" in said
    assert "old" not in said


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


def a_busy_console_is_asked_again_each_second(c: Console):
    c.busy(4)
    c.tidy()
    c.leave(c.press())
    began = time.monotonic()
    assert c.did() == [f"start {GAME}"] * 4 + STARTED
    assert 4 < time.monotonic() - began < 7


def a_game_that_comes_up_while_it_is_busy_is_enough(c: Console):
    c.busy(9)
    c.tidy()
    c.leave(c.press())
    time.sleep(2)
    c.open(GAME)
    asked = c.did()
    assert asked.pop() == f"focus {c.apps}"
    assert 1 <= len(asked) <= 3 and set(asked) == {f"start {GAME}"}


def a_game_that_comes_up_between_two_looks_is_shown(c: Console):
    c.busy(9)
    c.tidy()
    (c.root / "late").write_text("150")
    c.leave(c.press())
    assert c.did() == [f"start {GAME}", "focus 150"]


def what_was_opened_while_it_is_busy_is_left_alone(c: Console):
    c.busy(9)
    c.tidy()
    c.leave(c.press())
    time.sleep(2)
    c.open(OTHER)
    asked = c.did()
    assert 1 <= len(asked) <= 3 and set(asked) == {f"start {GAME}"}


def a_console_that_stays_busy_is_not_asked_for_ever(c: Console):
    (c.root / "unmounted").touch()
    c.tidy()
    c.leave(c.press())
    asked = c.did()
    why = "the console is still busy. Try again soon, or check ShadowMountPlus (0x80940033)"
    assert asked[:14] == [f"start {GAME}"] * 13 + [f"notify {GAME} did not start: {why}"]
    assert asked[14:] == [f"start {SHELF}"] * 13


def the_reason_is_the_one_after_it_was_busy(c: Console):
    c.busy(2)
    (c.root / "refuse").touch()
    c.tidy()
    c.leave(c.press())
    why = "it needs its disc (0x80940033, then 0x80a40009)"
    assert c.did() == [f"start {GAME}"] * 4 + [
        f"notify {GAME} did not start: {why}",
        f"start {SHELF}",
        "focus 900",
    ]


def the_way_back_waits_for_a_busy_console_too(c: Console):
    (c.root / "refuse").touch()
    c.tidy()
    c.leave(c.press())
    time.sleep(6)
    c.busy(2)
    assert c.did()[3:] == [f"start {SHELF}"] * 3 + ["focus 900"]


def after_a_refusal_what_was_opened_is_left_alone(c: Console):
    (c.root / "refuse").touch()
    c.tidy()
    c.leave(c.press())
    time.sleep(3)
    c.open(OTHER)
    assert c.did() == [f"start {GAME}"]


def what_is_opened_last_does_not_hide_the_reason(c: Console):
    (c.root / "refuse").touch()
    c.tidy()
    c.leave(c.press())
    time.sleep(6.5)
    c.open(OTHER)
    why = "it needs its disc (0x80a40009)"
    assert c.did() == [f"start {GAME}"] * 2 + [f"notify {GAME} did not start: {why}"]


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
    assert c.did() == ["notify Kura Launcher did not close, so the game was not started."]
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
    connection.sendall(f"SHELF3 {SHELF} {GAME} after\n".encode())
    assert connection.recv(6) == b"blind\n" and c.did() == []


def only_title_ids_are_taken(c: Console):
    for line in (f"SHELF3 {SHELF} ../../x after\n", f"SHELF2 {SHELF} {GAME}\n", "\n", "x" * 80):
        connection = c.helper_runs()
        connection.sendall(line.encode())
        assert c.process.wait(8) == 1 and c.did() == [], line
        connection.close()


def build(helper: Path, source: str, flags: list[str]) -> Path:
    cc = [os.environ.get("CC", "cc"), "-std=gnu11", "-Wall", "-Wextra", "-Werror"]
    subprocess.run(
        [*cc, *flags, "-include", "sys/stat.h", "-Dlstat=console_lstat", "-Dopendir=console_opendir"]
        + ["-c", HERE.parent / source, "-o", f"{helper}.o"],
        check=True,
    )
    subprocess.run([*cc, "-o", helper, HERE / "console.c", f"{helper}.o"], check=True)
    return helper


def attempt(case, console, folder: Path) -> str | None:
    """What went wrong, if anything. Whatever it has started ends with it."""
    made = None
    try:
        made = console(folder / case.__name__)
        case(made)
    except Exception as e:  # noqa: BLE001: every case is reported
        log = folder / case.__name__ / "log"
        return f"{e!r}\n{log.read_text() if log.exists() else '(it did nothing)'}"
    finally:
        for process in getattr(made, "every", []):
            if process.poll() is None:
                process.kill()
                process.wait()
    return None


def report(cases: list, results: list) -> int:
    for case, wrong in zip(cases, results):
        print("FAILED" if wrong else "ok    ", case.__name__.replace("_", " "))
        if wrong:
            print("   ", wrong.replace("\n", "\n    "))
    print(f"{results.count(None)} of {len(cases)} passed")
    return int(any(results))


def check(source: str, flags: list[str], names: dict, console=Console) -> int:
    cases = [f for name, f in names.items() if callable(f) and name[0] == name[0].lower()]
    cases = [f for f in cases if hasattr(f, "__code__") and f.__code__.co_varnames[:1] == ("c",)]
    with tempfile.TemporaryDirectory() as folder:
        helper = build(Path(folder) / "helper", source, flags)
        with ThreadPoolExecutor(len(cases)) as pool:
            made = lambda root: console(helper, root)  # noqa: E731
            results = list(pool.map(lambda case: attempt(case, made, Path(folder)), cases))
    return report(cases, results)


if __name__ == "__main__":
    import home
    import together

    # All of them, or those that are named.
    all_of_them = {
        "launch": lambda: check("launch.c", ['-DFOLDER="own"'], globals()),
        "home": home.main,
        "together": together.main,
    }
    sys.exit(max([all_of_them[name]() for name in sys.argv[1:] or all_of_them]))
