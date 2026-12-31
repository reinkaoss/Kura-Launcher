"""The cases for home.c. Run by run.py. A second of the program is a tenth of one here."""
import itertools
import os
import signal
import socket
import subprocess
import time
from pathlib import Path

import run

SHELF, GAME, OTHER = run.SHELF, run.GAME, run.OTHER
DISC, BROWSER, SYSTEM = "NPXS40140", "NPXS40008", "NPXS40000"  # The console's own.
OPENED = [f"start {SHELF}", "focus 900"]
BACK = f"link {SHELF}"


# Below those that the system hands out by itself, so that nobody else gets one before it is used.
PORTS = itertools.count(20000 + os.getpid() % 40 * 250)


def free_port() -> int:
    for port in PORTS:
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port


class Console(run.Console):
    """The home screen is in front, ShadowMountPlus answers, and nothing was switched on or off."""

    def __init__(self, helper, root):
        super().__init__(helper, root)
        self.close(SHELF)
        self.tidy()
        # Some of the console's own are always there.
        self.fill(SYSTEM)
        self.set("power", 1000)
        self.port, self.mounts = free_port(), socket.create_server(("127.0.0.1", 0))
        self.process = None

    def set(self, name: str, value):
        (self.root / "new-value").write_text(str(value))
        (self.root / "new-value").rename(self.root / name)

    def begin(self, ask: str = "", mounts: int | None = None) -> str:
        """The autoloader sends it, or the shelf, which asks for something and waits."""
        env = {**os.environ, "CONSOLE": str(self.root), "PORT": str(self.port)}
        env["MOUNTS"] = str(mounts or self.mounts.getsockname()[1])
        ours, its = socket.socketpair()
        self.process = subprocess.Popen([self.helper], stdin=its, stdout=its, env=env, cwd=self.root)
        self.every = [*getattr(self, "every", []), self.process]
        its.close()
        ours.sendall(ask.encode())
        if not ask:
            ours.shutdown(socket.SHUT_WR)
        ours.settimeout(8)
        said = ours.recv(8)
        # It lets go of the connection: an autoloader may wait for that.
        assert ours.recv(8) == b""
        ours.close()
        return said.decode()

    def ask(self, line: str) -> str:
        with socket.create_connection(("127.0.0.1", self.port), 3) as s:
            s.sendall(f"HOME1 {line}\n".encode())
            return s.recv(8).decode()

    def folder(self, title: str = GAME) -> Path:
        return self.root / "sandbox" / f"{title}_000"

    def fill(self, title: str = GAME):
        """What an open app sees of the console. The folder is there first, and empty."""
        self.folder(title).mkdir(exist_ok=True)
        (self.folder(title) / "app0").mkdir()

    def empty(self, title: str = GAME):
        (self.folder(title) / "app0").rmdir()

    def play(self, title: str = GAME):
        self.open(title)
        self.fill(title)

    def quit(self, title: str = GAME):
        self.close(title)
        self.empty(title)
        self.folder(title).rmdir()

    def log(self) -> list[str]:
        log = self.root / "log"
        return log.read_text().splitlines() if log.exists() else []

    def pause(self, title: str = GAME):
        """The PS button: the game waits behind the home screen, and may not be named any more."""
        (self.root / f"run-{title}").rename(self.root / f"behind-{title}")

    def end(self, title: str = GAME):
        (self.root / f"behind-{title}").unlink()
        self.empty(title)
        self.folder(title).rmdir()

    def opens(self, within: float = 6):
        """The shelf is opened once more, and nothing else happens."""
        before = len(self.log())
        end = time.monotonic() + within
        while len(self.log()) < before + 2 and time.monotonic() < end:
            time.sleep(0.02)
        assert self.log()[before:] == OPENED, self.log()

    def stays(self, seconds: float = 2):
        """Nothing at all happens."""
        before = self.log()
        time.sleep(seconds)
        assert self.log() == before, self.log()[len(before) :]
        assert self.process.poll() is None, "it has ended"

    def started(self):
        """It has opened the shelf, which stays open for a while."""
        self.begin()
        self.opens()
        time.sleep(1.5)

    def show(self, app: int | None = None):
        """An app has the screen, or the one that was opened last."""
        self.set("shell", 1)
        self.set("screen", app or self.apps)

    def ps(self, late: float = 0):
        """The PS button. The number of the home screen is another one after each sleep."""
        self.set("screen", 0x2007)
        self.left = time.monotonic()
        time.sleep(late)
        self.set("shell", 2)

    def until(self, lines: int, within: float = 40):
        """So much has happened. A busy computer may take a while for it."""
        end = time.monotonic() + within
        while len(self.log()) < lines and time.monotonic() < end:
            time.sleep(0.02)
        assert len(self.log()) >= lines, self.log()

    def closed_there(self, sign: int = 2, after: float = 0.3) -> float:
        """A game is closed on the home screen. How long after its last sign does the shelf come?"""
        self.close(SHELF)
        self.play()
        self.show()
        time.sleep(0.3)
        self.set("screen", 0x2007)
        self.set("shell", sign)
        time.sleep(after)
        self.close(GAME)
        self.empty()
        gone = time.monotonic()
        self.opens(2.5)
        return time.monotonic() - gone

    def told_to_stay(self):
        """By the shelf, which is in front."""
        self.open(SHELF)
        self.show()
        assert self.begin(f"HOME1 stay {SHELF}\n") == "\nstay\n"
        time.sleep(0.5)

    def listed(self):
        """It came from a list and has opened the shelf, which was closed again. It knows both signs."""
        self.set("screen", 0x2007)
        self.set("shell", 2)
        (self.root / "own").mkdir(exist_ok=True)
        (self.root / "own" / "home.txt").write_text(f"stay {SHELF}\n")
        self.begin()
        self.opens()
        time.sleep(1.5)
        self.close(SHELF)

    def chosen(self):
        """A game was played and left for the home screen, where the next one is chosen: the sign goes."""
        self.play()
        self.show()
        time.sleep(0.4)
        self.ps()
        time.sleep(0.4)
        self.set("shell", 1)
        time.sleep(0.15)

    def kept(self, name: str = "home.old.log") -> str:
        log = self.root / "own" / name
        return log.read_text() if log.exists() else ""

    def comes_back(self):
        """The running shelf is brought forward once, after a while, and nothing is started."""
        before = len(self.log())
        while len(self.log()) == before and time.monotonic() < self.left + 6:
            time.sleep(0.01)
        assert self.log()[before:] == [BACK], self.log()
        took = time.monotonic() - self.left
        assert took > 0.18, "too soon: the console may not have finished showing its home screen"
        assert took < 1.1, f"too late: that should be about three, not {took * 10:.0f}"

    def __del__(self):
        if self.process:
            self.process.kill()
            self.process.wait()
        self.mounts.close()


def it_opens_the_shelf_once_after_the_jailbreak(c: Console):
    c.begin()
    c.opens()
    c.stays()


def that_takes_four_seconds(c: Console):
    c.begin()
    began = time.monotonic()
    c.opens(1.2)
    assert time.monotonic() - began > 0.29


def but_ten_more_when_a_game_may_be_starting(c: Console):
    """Chosen by the player just then: its folder is there some seconds before the game is seen."""
    c.folder().mkdir()
    c.begin()
    c.stays(0.9)
    c.opens()


def also_when_its_folder_comes_a_little_later(c: Console):
    c.begin()
    time.sleep(0.25)
    c.folder().mkdir()
    c.stays(0.9)
    c.opens()


def it_waits_for_the_app_that_was_used_for_the_jailbreak(c: Console):
    c.play(OTHER)
    c.begin()
    c.stays()
    c.quit(OTHER)
    c.opens()


def it_waits_for_a_page_of_the_browser(c: Console):
    """Seen on a real console: an app that is opened then stays behind it."""
    c.set("browser", "")
    c.begin(f"HOME1 stay {SHELF}\n")
    c.ask("leave")
    c.process.wait(3)
    c.begin()
    c.stays(0.6)
    time.sleep(2.4)
    told = ["notify Kura Launcher opens once the browser is closed."]
    assert c.log() == told, c.log()
    (c.root / "browser").unlink()
    c.until(len(told) + 1, 1.2)
    said = (c.root / "own" / "home.log").read_text()
    assert "from a list" in said and said.count("waits for the browser") == 1, said
    before = (c.root / "own" / "home.old.log").read_text()
    assert "sent by the shelf" in before, before


def also_for_one_that_is_opened_while_the_console_is_busy(c: Console):
    c.busy(1)
    c.begin()
    c.until(1)
    c.set("browser", "")
    c.stays(0.8)
    (c.root / "browser").unlink()
    c.opens(1.6)


def but_not_after_a_game(c: Console):
    c.started()
    c.set("browser", "")
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.opens()


def it_waits_until_someone_has_logged_in(c: Console):
    c.set("nobody", "")
    c.begin()
    # For longer than it would try to open the shelf.
    c.stays(13)
    (c.root / "nobody").unlink()
    c.opens()


def nor_does_it_give_up_when_it_is_refused_until_then(c: Console):
    c.started()
    c.set("unpicked", "")
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    # For longer than it would try to open the shelf.
    time.sleep(6)
    assert len(c.log()) > 5 and set(c.log()[2:]) == {OPENED[0]}, c.log()
    (c.root / "unpicked").unlink()
    c.opens()


def but_it_does_not_ask_all_night(c: Console):
    c.set("unpicked", "")
    c.begin()
    end = time.monotonic() + 50
    while len(c.log()) < 30 and time.monotonic() < end:
        time.sleep(0.1)
    c.stays(3)
    # Nothing is said about it.
    assert c.log() == [OPENED[0]] * 30
    (c.root / "unpicked").unlink()
    c.stays()
    c.play()
    time.sleep(0.5)
    c.quit()
    c.opens()


def it_waits_a_minute_for_the_mounts(c: Console):
    began = time.monotonic()
    c.begin(mounts=free_port())
    c.opens(12)
    assert 6 < time.monotonic() - began


def it_tries_again_while_the_shelf_is_not_mounted(c: Console):
    c.set("unmounted", "")
    c.begin()
    c.until(2)
    (c.root / "unmounted").unlink()
    tried = len(c.log())
    c.until(tried + 2)
    assert c.log()[-2:] == OPENED
    assert set(c.log()[:-2]) == {OPENED[0]}, c.log()
    c.stays()


def it_gives_up_with_a_reason(c: Console):
    c.started()
    c.set("unmounted", "")
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.until(11)
    tried = c.log()[2:]
    # At first it may only be busy: that is asked again each second, five times.
    assert tried[:8] == [OPENED[0]] * 8 and "ShadowMountPlus" in tried[8] and len(tried) == 9, tried
    c.stays()


def a_slow_start_is_not_taken_for_a_sleep(c: Console):
    c.started()
    c.set("absent", "")
    c.set("slow", 1100)
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.until(4)
    assert c.log()[2:] == [OPENED[0]] * 2, c.log()
    # Before the second one is through.
    (c.root / "absent").unlink()
    c.until(5)
    assert c.log()[-2:] == OPENED, c.log()


def when_it_comes_after_the_last_ask_it_is_still_shown(c: Console):
    """An error can come back although it is starting."""
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.busy(6)
    c.quit()
    c.until(2 + 6)
    time.sleep(0.2)
    c.open(SHELF)
    time.sleep(0.6)
    assert c.log()[-1] == f"focus {c.apps}", c.log()


def the_folder_of_the_game_before_may_go_meanwhile(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.busy(2)
    c.close(GAME)
    c.empty()
    c.until(3)
    began = time.monotonic()
    c.folder().rmdir()
    c.until(6)
    assert time.monotonic() - began < 0.9 and c.log()[2:] == [OPENED[0]] * 2 + OPENED, c.log()


def it_does_not_ask_again_when_the_home_screen_says_that_an_app_starts(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.3)
    c.ps()
    time.sleep(0.3)
    c.busy(9)
    c.close(GAME)
    c.empty()
    c.until(3)
    c.set("shell", 1)
    c.stays(0.7)


def a_film_after_a_game_counts_as_something_new(c: Console):
    c.started()
    c.folder(DISC).mkdir()
    for wait in (0.3, 0.33, 0.36):
        c.close(SHELF)
        c.play()
        c.show()
        time.sleep(0.3)
        c.ps()
        time.sleep(0.3)
        c.close(GAME)
        c.empty()
        time.sleep(0.05)
        c.open(DISC)
        (c.folder(DISC) / "app0").mkdir()
        c.show()
        c.stays(0.5)
        c.ps()
        time.sleep(wait)
        c.close(DISC)
        c.empty(DISC)
        c.stays(0.12)
        c.opens(1)
        time.sleep(1.5)


def a_shelf_that_comes_after_a_busy_answer_is_brought_forward(c: Console):
    """Its own start takes the second sign of the home screen away."""
    c.told_to_stay()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.4)
    c.ps()
    time.sleep(0.4)
    c.busy(9)
    c.quit()
    c.until(1)
    c.set("shell", 1)
    time.sleep(0.2)
    c.open(SHELF)
    time.sleep(3)
    assert c.log()[-1] == f"focus {c.apps}", c.log()


def and_so_is_one_that_comes_long_after_an_error(c: Console):
    c.told_to_stay()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.4)
    c.ps()
    time.sleep(0.4)
    c.set("absent", "")
    c.quit()
    c.until(1)
    time.sleep(0.55)
    c.open(SHELF)
    time.sleep(3)
    assert c.log()[-1] == f"focus {c.apps}", c.log()


def sent_by_the_shelf_it_knows_the_sign_before_the_first_game_ends(c: Console):
    """The next game is chosen while the first waits: the sign goes, and its folder tells nothing new."""
    c.told_to_stay()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.4)
    c.ps()
    time.sleep(0.6)
    c.set("shell", 1)
    c.folder(OTHER).mkdir()
    time.sleep(0.25)
    c.quit(GAME)
    c.stays(0.6)


def the_notice_about_the_browser_takes_ten_seconds_after_an_app_too(c: Console):
    """Then it looks five times a second."""
    c.play(OTHER)
    c.begin()
    time.sleep(0.5)
    c.set("browser", "")
    c.quit(OTHER)
    began = time.monotonic()
    c.until(1, 5)
    assert time.monotonic() - began > 0.9, c.log()


def the_log_before_a_restart_is_kept_when_the_shelf_sends_a_newer_one(c: Console):
    c.told_to_stay()
    c.show(5555)
    time.sleep(0.3)
    c.process.kill()
    c.process.wait()
    own = c.root / "own"
    assert "screen 15b3" in (own / "home.log").read_text()
    c.close(SHELF)
    c.set("screen", 0x2007)
    c.set("shell", 2)
    c.begin()
    c.opens()
    time.sleep(0.3)
    assert "screen 15b3" in (own / "home.old.log").read_text()
    c.begin(f"HOME1 stay {SHELF}\n")
    time.sleep(0.3)
    assert "screen 15b3" in (own / "home.old.log").read_text()
    said = (own / "home.log").read_text()
    assert "from a list" in said and "sent by the shelf" in said, said


def a_start_that_failed_keeps_the_ps_button_away_for_half_a_minute_only(c: Console):
    """launch.c waits that long for the shelf to close."""
    c.told_to_stay()
    assert c.ask("game") == "game\n"
    time.sleep(2.2)
    c.ps()
    c.stays(0.8)
    c.show()
    time.sleep(1)
    c.ps()
    c.comes_back()


def while_an_app_may_be_starting_a_busy_console_is_asked_once(c: Console):
    """The game is closed, the next one is chosen, and ten seconds later only the sign tells of it."""
    c.listed()
    c.chosen()
    c.busy(9)
    before = len(c.log())
    c.quit()
    c.until(before + 1, 3)
    time.sleep(0.75)
    assert c.log()[before:] == [f"start {SHELF}"], c.log()[before:]


def nor_is_the_shelf_asked_for_again_while_it_starts_itself(c: Console):
    """The console said that it is busy, and starts it all the same."""
    c.listed()
    c.chosen()
    c.busy(9)
    before = len(c.log())
    c.quit()
    c.until(before + 1, 3)
    time.sleep(0.3)
    c.open(SHELF)
    time.sleep(0.4)
    assert c.log()[before:].count(f"start {SHELF}") == 1, c.log()[before:]


def once_the_sign_is_back_it_waits_again(c: Console):
    """What was starting may only be seen a moment later."""
    c.listed()
    c.chosen()
    before = len(c.log())
    c.quit()
    time.sleep(0.4)
    assert len(c.log()) == before, c.log()[before:]
    c.set("shell", 2)
    back = time.monotonic()
    c.opens(2.5)
    assert time.monotonic() - back > 0.18, "at once"


def a_sign_that_goes_at_the_last_moment_keeps_the_shelf_away(c: Console):
    """The next game is chosen after the last look, and before the shelf is asked for."""
    c.listed()
    c.play()
    c.show()
    time.sleep(0.4)
    c.ps()
    time.sleep(0.4)
    c.set("shell-at-last", 1)
    before = len(c.log())
    c.quit()
    time.sleep(0.6)
    assert c.log()[before:] == [], c.log()[before:]
    assert not (c.root / "shell-at-last").exists(), "it never got that far"


def one_that_came_unseen_before_a_sleep_is_left_where_it_is(c: Console):
    c.told_to_stay()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.4)
    c.ps()
    time.sleep(0.4)
    c.busy(9)
    c.quit()
    c.until(1)
    c.set("power", 300)
    time.sleep(0.2)
    c.open(SHELF)
    time.sleep(0.3)
    c.set("power", 1000)
    time.sleep(2.5)
    assert not any("focus" in line for line in c.log()), c.log()


def nor_one_that_came_during_a_sleep_that_it_did_not_see(c: Console):
    """The console stopped this program for longer than ten seconds."""
    c.told_to_stay()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.4)
    c.ps()
    time.sleep(0.4)
    c.set("absent", "")
    c.quit()
    c.until(1)
    # It looks for the shelf for four seconds after it has asked: the stop comes after that.
    time.sleep(0.8)
    c.process.send_signal(signal.SIGSTOP)
    time.sleep(0.2)
    c.open(SHELF)
    time.sleep(1.3)
    c.process.send_signal(signal.SIGCONT)
    time.sleep(2.5)
    assert not any("focus" in line for line in c.log()), c.log()


def a_long_log_is_not_gone_on_with(c: Console):
    """One that takes the place of another goes on in its log, but not for ever."""
    c.told_to_stay()
    with (c.root / "own" / "home.log").open("a") as log:
        log.write("x" * 61000 + "\n")
    c.begin(f"HOME1 stay {SHELF}\n")
    time.sleep(0.4)
    assert len(c.kept()) > 61000 and 0 < len(c.kept("home.log")) < 2000, len(c.kept("home.log"))


def told_to_stay_later_it_keeps_the_log_before_a_restart_too(c: Console):
    c.told_to_stay()
    c.show(5555)
    time.sleep(0.3)
    assert "screen 15b3" in c.kept("home.log")
    assert c.ask("on") == "on\n"
    c.process.kill()
    c.process.wait()
    c.show(6666)
    c.begin()
    time.sleep(0.2)
    assert c.ask("stay") == "stay\n"
    time.sleep(0.3)
    assert "screen 15b3" in c.kept(), c.kept("home.log")


def and_when_two_lists_start_it(c: Console):
    c.told_to_stay()
    c.show(5555)
    time.sleep(0.3)
    c.process.kill()
    c.process.wait()
    c.show(6666)
    c.begin()
    time.sleep(0.3)
    first = c.process
    c.begin()
    time.sleep(0.3)
    first.wait(3)
    assert "screen 15b3" in c.kept(), c.kept("home.log")


def it_comes_back_after_a_game(c: Console):
    c.started()
    for game in (GAME, OTHER):
        c.close(SHELF)
        c.play(game)
        c.stays()
        c.quit(game)
        c.opens()
        time.sleep(1.5)


def a_closed_shelf_stays_closed(c: Console):
    c.started()
    c.close(SHELF)
    c.stays(3)


def a_game_behind_the_home_screen_is_never_closed(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.pause()
    c.stays(3)
    c.end()
    c.opens()


def nor_when_it_has_no_folder(c: Console):
    c.started()
    c.close(SHELF)
    c.open(GAME)
    time.sleep(0.5)
    c.pause()
    c.stays(3)


def nor_one_from_before_it_was_there(c: Console):
    c.play()
    c.pause()
    c.begin()
    c.stays(3)
    c.end()
    c.opens()


def nor_one_that_another_app_was_opened_after(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.pause()
    c.play(OTHER)
    time.sleep(0.5)
    c.quit(OTHER)
    c.stays(3)
    c.end()
    c.opens()


def it_does_not_open_over_the_apps_of_the_console(c: Console):
    c.play(DISC)
    c.begin()
    c.stays(3)
    c.quit(DISC)
    c.opens()
    time.sleep(1.5)
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.play(DISC)
    c.stays(3)
    c.quit(DISC)
    c.opens()


def nor_when_one_of_those_was_paused(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.play(BROWSER)
    time.sleep(0.5)
    c.pause(BROWSER)
    c.stays(3)
    c.end(BROWSER)
    c.opens()


def nor_over_a_film_that_was_paused_before(c: Console):
    c.play(DISC)
    c.pause(DISC)
    c.begin()
    c.stays(3)
    c.end(DISC)
    c.opens()


def it_does_not_open_when_it_cannot_see_what_is_open(c: Console):
    (c.root / "sandbox").rename(c.root / "elsewhere")
    c.begin()
    assert c.process.wait(12) == 1
    assert len(c.log()) == 1 and "does not say what is open" in c.log()[0]


def the_end_of_the_shelf_is_not_the_end_of_an_app(c: Console):
    c.started()
    # The console no longer finds it by its name, but still has it in front.
    (c.root / f"run-{SHELF}").rename(c.root / f"ending-{SHELF}")
    time.sleep(0.5)
    (c.root / f"ending-{SHELF}").unlink()
    c.stays(3)


def another_game_that_starts_meanwhile_is_left_alone(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    time.sleep(0.1)
    # Its folder is there well before the game itself is seen.
    c.folder(OTHER).mkdir()
    c.stays(0.9)
    c.open(OTHER)
    c.fill(OTHER)
    c.stays()
    c.quit(OTHER)
    c.opens()


def it_opens_soon_after_a_game(c: Console):
    c.started()
    c.close(SHELF)
    for left_over in (False, True):
        c.play()
        time.sleep(0.5)
        began = time.monotonic()
        c.close(GAME)
        c.empty()
        if not left_over:
            c.folder().rmdir()
        c.opens(0.8)
        assert time.monotonic() - began > 0.19
        time.sleep(1.5)
        c.close(SHELF)


def and_sooner_still_after_one_that_was_closed_on_the_home_screen(c: Console):
    c.started()
    # The console takes one to six seconds to close it. One that waited there for long goes too.
    took = [c.closed_there(after=after) for after in (0.2, 0.6, 2) if not time.sleep(1.5)]
    assert min(took) > 0.18, took
    # A busy computer may be late once.
    assert sorted(took)[1] < 0.45, took


def not_that_soon_while_an_app_starts(c: Console):
    c.started()
    assert c.closed_there(sign=1) > 0.19


def nor_when_one_begins_to_start_a_little_later(c: Console):
    """The second sign of the home screen goes, and there is nothing else to see of it yet."""
    c.started()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.3)
    c.ps()
    time.sleep(0.3)
    c.close(GAME)
    c.empty()
    time.sleep(0.04)
    c.set("shell", 1)
    began = time.monotonic()
    c.opens(2.5)
    assert time.monotonic() - began > 0.19


def a_game_that_starts_itself_again_is_left_alone(c: Console):
    """It is gone for a moment, and keeps the screen."""
    c.started()
    c.close(SHELF)
    c.play()
    c.show()
    time.sleep(0.5)
    c.quit()
    c.stays(0.6)
    c.play()
    c.show()
    c.stays(1)


def a_busy_console_is_asked_again_each_second(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.busy(3)
    c.quit()
    began = time.monotonic()
    c.until(7)
    assert c.log()[2:] == OPENED[:1] * 3 + OPENED, c.log()
    assert 0.4 < time.monotonic() - began < 1.5


def but_not_over_what_was_opened_meanwhile(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.busy(5)
    c.quit()
    c.until(3)
    # Its folder is there first, and empty.
    c.folder(OTHER).mkdir()
    c.stays(0.8)
    c.play(OTHER)
    c.stays()
    assert c.log()[2:] == OPENED[:1], c.log()


def but_not_before_one_whose_folder_came_as_the_other_went(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.close(GAME)
    c.empty()
    c.folder().rename(c.folder(OTHER))
    c.stays(0.7)
    c.open(OTHER)
    c.fill(OTHER)
    c.stays()
    c.quit(OTHER)
    c.opens()


def the_folder_of_the_game_goes_first(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.close(GAME)
    c.stays(1.5)
    c.empty()
    c.folder().rmdir()
    c.opens()


def nothing_opens_over_what_has_the_screen(c: Console):
    c.show(4321)
    c.begin()
    c.stays(3)
    c.ps()
    c.opens()


def an_empty_folder_is_left_over(c: Console):
    """Seen on firmware 13.60: it was still there, and empty, on the day after the game had ended."""
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.close(GAME)
    c.empty()
    c.opens()


def a_paused_game_that_only_its_folder_tells_of_is_never_closed(c: Console):
    """Seen on firmware 10.20: once an app that lay over the game has closed, it is not named any more."""
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.pause()
    c.play(OTHER)
    time.sleep(0.5)
    c.quit(OTHER)
    (c.root / f"behind-{GAME}").unlink()
    # For far longer than anything here waits.
    c.stays(6)
    c.empty()
    c.opens()


def nor_one_whose_folder_cannot_be_read(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.close(GAME)
    c.empty()
    c.folder().chmod(0)
    c.stays(4)
    c.folder().chmod(0o700)
    c.opens()


def it_does_not_open_when_it_sees_none_of_the_apps_that_always_run(c: Console):
    c.empty(SYSTEM)
    c.begin()
    assert c.process.wait(12) == 1
    assert len(c.log()) == 1 and "does not say what is open" in c.log()[0]


def nothing_opens_during_a_sleep_or_for_what_it_has_ended(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.set("power", 300)
    time.sleep(0.3)
    c.quit()
    c.stays(1)
    c.set("power", 500)
    c.stays(1)
    # It can be asked, and switched off, all the while.
    assert c.ask("ask") == "on\n"
    c.set("power", 1000)
    dropped = 0
    for _ in range(8):
        try:
            assert c.ask("ask") == "on\n"
        except ConnectionResetError:
            # Awake again it listens anew, which drops whoever asks in that moment, once.
            dropped += 1
        c.stays(0.1)
    assert dropped < 2
    c.stays(3)
    assert c.ask("ask") == "on\n"
    c.play()
    time.sleep(0.5)
    c.quit()
    c.opens()


def nor_for_what_ended_in_a_sleep_that_it_did_not_see(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.process.send_signal(signal.SIGSTOP)
    c.quit()
    time.sleep(1.5)
    c.process.send_signal(signal.SIGCONT)
    c.stays(4)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.opens()


def a_game_that_outlives_the_sleep_still_counts(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.pause()
    c.set("power", 300)
    time.sleep(0.5)
    c.set("power", 1000)
    c.stays(3)
    c.end()
    c.opens()


def the_first_short_sign_of_a_sleep_is_enough(c: Console):
    c.started()
    c.close(SHELF)
    # Looking once a second would find some of them.
    for _ in range(3):
        c.play()
        time.sleep(0.5)
        c.quit()
        time.sleep(0.1)
        c.set("closing", 0x40000)
        time.sleep(0.04)
        c.set("closing", 0x80004)
        c.stays(3)
    # What is left of it is there in normal use too.
    c.play()
    time.sleep(0.5)
    c.quit()
    c.opens()


def so_is_one_that_comes_just_before_the_start(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.set("resting", 0x200000)
    c.quit()
    c.stays(3)
    assert (c.root / "closing").exists(), "it did not get that far"


def a_shelf_that_starts_into_a_sleep_is_not_brought_forward(c: Console):
    c.started()
    c.set("slow", 500)
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.until(3)
    c.set("closing", 0x40000)
    time.sleep(1)
    c.set("power", 300)
    c.stays(0.5)
    c.set("power", 1000)
    c.stays(3)
    assert c.log()[2:] == OPENED[:1]


def a_sleep_during_the_last_try_is_no_failure(c: Console):
    c.started()
    c.set("absent", "")
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.until(5)
    c.set("power", 300)
    c.stays()
    assert c.log()[2:] == OPENED[:1] * 3


def a_signal_that_is_still_there_after_the_sleep_is_an_old_one(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.set("closing", 0x200000)
    time.sleep(0.3)
    c.set("power", 300)
    time.sleep(0.5)
    c.set("power", 1000)
    time.sleep(2.5)
    c.quit()
    c.opens()


def there_are_never_two(c: Console):
    c.started()
    old = c.process
    c.set("power", 300)
    time.sleep(0.3)
    c.set("power", 1000)
    assert c.begin(f"HOME1 on {SHELF}\n") == "\non\n"
    assert old.wait(4) == 0
    c.stays(1)
    assert c.ask("off") == "off\n" and c.process.wait(3) == 0


def without_its_port_it_makes_way_for_another(c: Console):
    c.started()
    with socket.create_server(("127.0.0.1", 0)) as another:
        c.set("power", 300)
        time.sleep(0.3)
        c.set("port", another.getsockname()[1])
        c.set("power", 1000)
        assert c.process.wait(3) == 0


def nothing_opens_while_the_home_screen_closes(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.set("closing", 0x200000)
    time.sleep(0.3)
    c.quit()
    c.stays(2)


def it_ends_when_the_console_goes_off(c: Console):
    c.started()
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.set("power", 100)
    assert c.process.wait(2) == 0 and c.log() == OPENED


def it_ends_where_it_cannot_see_that(c: Console):
    (c.root / "power").unlink()
    c.begin()
    assert c.process.wait(12) == 1
    assert len(c.log()) == 1 and "does not say when it goes to sleep" in c.log()[0]


def a_shelf_that_crashes_twice_is_left_alone(c: Console):
    c.begin()
    c.opens()
    c.close(SHELF)
    time.sleep(7)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.opens()
    c.close(SHELF)
    time.sleep(7)
    assert "twice" in c.log()[-1], c.log()
    c.play()
    time.sleep(0.5)
    c.quit()
    c.stays(3)


def a_sleep_soon_after_it_was_opened_is_no_crash(c: Console):
    c.begin()
    for _ in range(2):
        c.opens()
        time.sleep(0.3)
        c.set("power", 300)
        time.sleep(0.3)
        c.close(SHELF)
        c.set("power", 1000)
        c.stays(3.5)
        c.play()
        time.sleep(0.5)
        c.quit()
    c.opens()


def opened_by_hand_it_comes_back_again(c: Console):
    c.begin()
    for _ in range(2):
        c.opens()
        c.close(SHELF)
        time.sleep(7)
        c.play()
        time.sleep(0.5)
        c.quit()
    c.stays(2)
    c.open(SHELF)
    time.sleep(1.5)
    c.close(SHELF)
    c.play()
    time.sleep(0.5)
    c.quit()
    c.opens()


def a_game_that_is_started_at_once_is_no_crash(c: Console):
    c.begin()
    for _ in range(3):
        c.opens()
        c.close(SHELF)
        time.sleep(0.5)
        c.play()
        time.sleep(0.5)
        c.quit()
    c.opens()


def told_to_stay_it_comes_back_after_the_ps_button(c: Console):
    c.told_to_stay()
    for _ in range(2):
        c.ps()
        c.comes_back()
        # For longer than it takes to be left again on purpose.
        c.stays(2.5)


def also_when_the_second_sign_of_the_home_screen_comes_later(c: Console):
    c.told_to_stay()
    c.ps(late=0.2)
    c.comes_back()


def only_when_it_was_told_to(c: Console):
    c.open(SHELF)
    c.show()
    assert c.begin(f"HOME1 on {SHELF}\n") == "\non\n"
    time.sleep(0.5)
    c.ps()
    c.stays(3)
    assert not (c.root / "own" / "home.log").exists()


def left_again_at_once_it_stays_behind(c: Console):
    c.told_to_stay()
    c.ps()
    c.comes_back()
    time.sleep(0.3)
    c.ps()
    c.stays(3)
    # Opened again by the player, it comes back again, also when it is left at once.
    c.show()
    time.sleep(0.4)
    c.ps()
    c.comes_back()


def left_again_nine_seconds_later_it_comes_back(c: Console):
    """On a console it stayed behind then, which nobody had asked for."""
    c.told_to_stay()
    for _ in range(3):
        c.ps()
        c.comes_back()
        time.sleep(0.9)


def a_shelf_that_is_closed_does_not_come_back(c: Console):
    c.told_to_stay()
    c.ps()
    time.sleep(0.05)
    c.close(SHELF)
    c.stays(3)


def nor_does_one_that_was_opened_anew_meanwhile(c: Console):
    c.told_to_stay()
    c.ps()
    time.sleep(0.05)
    c.open(SHELF)
    c.stays(3)


def it_does_not_come_back_over_a_paused_game(c: Console):
    c.told_to_stay()
    # The console names neither, as after something else was opened over the game.
    c.fill(GAME)
    time.sleep(0.3)
    c.ps()
    c.stays(3)
    # Its folder may stay, and is empty then.
    c.empty(GAME)
    c.show()
    time.sleep(0.4)
    c.ps()
    c.comes_back()


def nor_over_one_that_only_its_name_tells_of(c: Console):
    c.told_to_stay()
    c.folder().mkdir()
    c.set(f"behind-{GAME}", 55)
    time.sleep(0.3)
    c.ps()
    c.stays(3)


def nor_over_a_paused_film(c: Console):
    c.told_to_stay()
    c.fill(DISC)
    time.sleep(0.3)
    c.ps()
    c.stays(3)


def nor_when_it_cannot_see_what_is_open(c: Console):
    c.told_to_stay()
    (c.root / "sandbox").rename(c.root / "elsewhere")
    c.ps()
    c.stays(3)


def nor_when_the_console_does_not_say_what_is_in_front(c: Console):
    c.told_to_stay()
    (c.root / "screen").unlink()
    c.stays(3)
    # That was no sign of the player coming back either.
    c.ps()
    c.stays(3)


def nor_while_something_else_is_in_front(c: Console):
    c.told_to_stay()
    c.show(4321)
    c.stays(2)
    # To leave that is not to leave the shelf.
    c.ps()
    c.stays(3)


def nor_over_an_app_that_the_console_itself_works_with(c: Console):
    c.told_to_stay()
    c.set("screen", 4321)
    c.set("shell", 2)
    c.stays(3)


def nor_when_another_app_is_named_that_has_no_folder(c: Console):
    c.told_to_stay()
    c.set(f"run-{OTHER}", 5000)
    time.sleep(0.3)
    c.ps()
    c.stays(3)


def nor_when_something_came_to_the_front_at_the_last_moment(c: Console):
    c.told_to_stay()
    c.set("screen3", 4321)
    c.ps()
    c.stays(3)
    assert (c.root / "screen").read_text() == "4321"


def nor_when_an_app_began_to_start_at_the_last_moment(c: Console):
    c.told_to_stay()
    # It is asked twice in each second of these.
    c.set("shell6", 1)
    c.ps()
    c.stays(3)
    assert (c.root / "shell").read_text() == "1"


def nor_long_after_a_sleep_that_did_not_come(c: Console):
    c.told_to_stay()
    # Seen in one look only. When that is the one that is taken once a second, it ends the wait by
    # itself, so there is more than one try.
    c.set("closing", 1)
    for _ in range(3):
        c.ps()
        time.sleep(0.05)
        c.set("blink", "")
        c.stays(2.2)
        assert not (c.root / "blink").exists()
        c.show()
        time.sleep(0.4)


def nor_when_a_sleep_began_at_the_last_moment(c: Console):
    c.told_to_stay()
    c.set("closing3", 0x200)
    c.ps()
    c.stays(3)
    assert (c.root / "closing").exists()


def nor_when_a_game_was_chosen_on_the_home_screen(c: Console):
    c.told_to_stay()
    c.ps()
    time.sleep(0.05)
    # The first that is seen of it: the console works for an app again, and its folder is there.
    c.set("shell", 1)
    c.stays(3)
    c.show()
    time.sleep(0.4)
    c.ps()
    time.sleep(0.05)
    c.folder(OTHER).mkdir()
    c.stays(3)


def nor_when_a_game_was_chosen_without_the_home_screen(c: Console):
    """In the Control Centre: its folder is there as soon as the home screen shows."""
    c.told_to_stay()
    c.ps()
    c.folder(OTHER).mkdir()
    c.stays(3)


def nor_into_a_sleep(c: Console):
    c.told_to_stay()
    c.ps()
    time.sleep(0.05)
    c.set("closing", 0x200)
    c.stays(1)
    c.set("power", 300)
    c.stays(1)
    (c.root / "closing").unlink()
    c.set("power", 1000)
    # The console shows its home screen after that, and the shelf is where it was.
    c.stays(4)
    c.show()
    time.sleep(0.4)
    c.ps()
    c.comes_back()


def nor_for_someone_else(c: Console):
    c.told_to_stay()
    c.ps()
    time.sleep(0.05)
    c.set("user", 2)
    c.stays(3)
    # Back with the first one, it is as before.
    c.set("user", 1)
    c.show()
    time.sleep(0.4)
    c.ps()
    c.comes_back()


def nor_for_someone_who_took_over_before_the_home_screen_shows_that(c: Console):
    c.told_to_stay()
    c.set("user", 2)
    time.sleep(0.4)
    c.ps()
    c.stays(3)
    # Opened by them, it is theirs.
    c.open(SHELF)
    c.show()
    time.sleep(0.4)
    c.ps()
    c.comes_back()
    # Also when the console gives it the number of the one before.
    c.close(SHELF)
    time.sleep(0.4)
    c.set("user", 1)
    c.apps -= 1
    c.open(SHELF)
    c.show()
    time.sleep(0.4)
    c.ps()
    c.comes_back()


def it_says_so_when_it_does_not_come_back(c: Console):
    c.told_to_stay()
    c.set("stuck", "")
    said = 0
    for _ in range(3):
        before = len(c.log())
        c.ps()
        time.sleep(2)
        said += len(c.log()) - before
        c.show()
        time.sleep(0.4)
    # Twice, and never again.
    assert c.log()[:2] == [BACK] * 2 and len(c.log()) == 3, c.log()
    assert "does not come back" in c.log()[2] and said == 3


def it_says_so_too_on_a_console_that_cannot_do_that(c: Console):
    c.told_to_stay()
    for reason, asked in ("no-library", []), ("refused", [BACK]):
        c.set(reason, "")
        before = len(c.log())
        c.ps()
        time.sleep(2)
        assert c.log()[before : before + 1] == asked, c.log()
        (c.root / reason).unlink()
        c.show()
        time.sleep(0.4)
    assert "does not come back" in c.log()[-1] and len(c.log()) == 2, c.log()
    written = (c.root / "own" / "home.log").read_text()
    assert "refused that: 80020002" in written and "refused that: 80a30001" in written


def it_says_how_new_it_is(c: Console):
    c.told_to_stay()
    source = (Path(run.__file__).parent.parent / "home.c").read_text()
    assert f'#define VERSION "{c.ask("version").strip()}"\n' in source
    assert c.ask("ask") == "stay\n"


def it_keeps_out_of_the_way_of_a_game_that_is_started_from_the_shelf(c: Console):
    c.told_to_stay()
    assert c.ask("game") == "game\n"
    # The shelf still runs for a while, and the home screen shows. Asked for now, it would be
    # opened again, and the game would not start.
    c.ps()
    c.stays(1)
    c.close(SHELF)
    c.play()
    c.show()
    c.stays(1)
    # That goes for this one start only, however soon the game is closed.
    c.quit()
    c.ps()
    c.opens()
    time.sleep(0.4)
    c.ps()
    c.comes_back()


def a_game_that_did_not_start_is_forgotten(c: Console):
    c.told_to_stay()
    assert c.ask("game") == "game\n"
    c.stays(4)
    c.ps()
    c.comes_back()


def once_that_it_does_not_come_back_is_forgotten(c: Console):
    c.told_to_stay()
    for _ in range(2):
        c.set("stuck", "")
        c.ps()
        c.until(len(c.log()) + 1)
        time.sleep(0.8)
        (c.root / "stuck").unlink()
        c.show()
        time.sleep(0.4)
        c.ps()
        c.comes_back()
        c.stays(2.5)


def it_opens_after_a_game_and_comes_back_too(c: Console):
    c.told_to_stay()
    c.close(SHELF)
    c.play()
    c.show()
    c.stays()
    c.quit()
    c.ps()
    c.opens()
    time.sleep(0.4)
    c.ps()
    c.comes_back()


def it_can_be_told_later_and_that_is_kept(c: Console):
    c.open(SHELF)
    c.show()
    c.begin()
    time.sleep(0.5)
    assert c.ask("ask") == "on\n"
    assert c.ask("stay") == "stay\n" and c.ask("ask") == "stay\n"
    time.sleep(0.4)
    c.ps()
    c.comes_back()
    c.process.kill()
    c.process.wait()
    # The autoloader sends it again after the next jailbreak.
    c.begin()
    assert c.ask("ask") == "stay\n"
    assert c.ask("on") == "on\n" and c.ask("ask") == "on\n"
    c.show()
    time.sleep(0.4)
    c.ps()
    c.stays(3)


def it_says_when_that_cannot_be_kept(c: Console):
    c.open(SHELF)
    c.show()
    (c.root / "own").write_text("in the way")
    c.begin()
    assert c.ask("stay") == "no\n" and c.ask("ask") == "on\n"
    time.sleep(0.4)
    c.ps()
    c.stays(3)


def it_writes_down_what_it_saw_but_not_for_ever(c: Console):
    c.told_to_stay()
    c.ps()
    c.comes_back()
    time.sleep(0.4)
    own = c.root / "own"
    lines = (own / "home.log").read_text().splitlines()
    assert any(line.endswith("brings it back") for line in lines), lines
    assert any(line.endswith("it is back") for line in lines), lines
    assert sorted(p.name for p in own.iterdir()) == ["home.log", "home.txt"]
    # Each app that comes to the front is something new.
    for app in range(5000, 5080):
        c.show(app)
        time.sleep(0.11)
    end = time.monotonic() + 5
    while f"screen {5079:x} " not in (own / "home.log").read_text() and time.monotonic() < end:
        time.sleep(0.05)
    lines = (own / "home.log").read_text().splitlines()
    assert 0 < len(lines) <= 40, len(lines)
    assert f"screen {5079:x} " in lines[-1], "the newest are kept"
    c.process.kill()
    c.process.wait()
    c.begin()
    time.sleep(0.5)
    text = (own / "home.log").read_text()
    assert f"screen {5078:x} " not in text, "it begins anew with each start"


def the_shelf_switches_it_on(c: Console):
    c.open(SHELF)
    # On a line of its own, whatever the system has written before.
    assert c.begin(f"HOME1 on {SHELF}\n") == "\non\n"
    c.stays(1)
    assert c.ask("ask") == "on\n"
    c.close(SHELF)
    c.play()
    c.stays()
    c.quit()
    c.opens()


def switched_off_it_ends_and_stays_off(c: Console):
    c.started()
    assert c.ask("off") == "off\n" and c.process.wait(3) == 0
    c.close(SHELF)
    # The autoloader sends it again after the next jailbreak.
    assert c.begin() == "" and c.process.wait(5) == 0 and c.log() == OPENED
    c.open(SHELF)
    assert c.begin(f"HOME1 on {SHELF}\n") == "\non\n" and c.ask("ask") == "on\n"
    assert sorted(p.name for p in (c.root / "own").iterdir()) == ["home.txt"]


def it_says_when_off_cannot_be_kept(c: Console):
    c.started()
    (c.root / "own").write_text("in the way")
    assert c.ask("off") == "bye\n" and c.process.wait(3) == 0


def only_a_connection_is_listened_to(c: Console):
    env = {**os.environ, "CONSOLE": str(c.root), "PORT": str(c.port), "MOUNTS": "1"}
    out, into = os.pipe()
    os.write(into, b"HOME1 on ABCD12345\n")
    c.process = subprocess.Popen([c.helper], stdin=out, env=env, cwd=c.root)
    os.close(out)
    time.sleep(1)
    assert c.ask("ask") == "on\n" and not (c.root / "own").exists()
    os.close(into)


def another_title_id_is_kept(c: Console):
    c.open("ABCD12345")
    assert c.begin("HOME1 on ABCD12345\n") == "\non\n"
    c.process.kill()
    c.process.wait()
    c.close("ABCD12345")
    c.begin()
    end = time.monotonic() + 6
    while not c.log() and time.monotonic() < end:
        time.sleep(0.05)
    assert c.log()[0] == "start ABCD12345"


def a_newer_one_takes_over(c: Console):
    c.started()
    old, c.process = c.process, None
    c.begin()
    assert old.wait(3) == 0 and c.ask("ask") == "on\n"
    c.stays()


def a_caller_that_is_gone_does_not_stop_it(c: Console):
    c.started()
    for _ in range(20):
        with socket.socket() as s:
            # Before it connects: a Mac refuses it once the other end has hung up.
            s.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\1\0\0\0\0\0\0\0")
            s.settimeout(3)
            s.connect(("127.0.0.1", c.port))
    assert c.ask("ask") == "on\n"
    c.set("power", 100)
    assert c.process.wait(3) == 0


def other_questions_change_nothing(c: Console):
    c.started()
    for line in ("on PPSA00000", "x" * 80, "", "OFF"):
        try:
            assert c.ask(line) == "", line
        except ConnectionResetError:
            pass
    c.stays(1)
    assert c.ask("ask") == "on\n" and not (c.root / "own").exists()


FLAGS = ["-include", "stdlib.h", '-DFOLDER="own"', "-Dsysctl=console_sysctl"]
FLAGS += ["-DPORT=({ int console_port(void); console_port(); })"]
FLAGS += ['-DMOUNTS_PORT=atoi(getenv("MOUNTS"))']


def main() -> int:
    # Its seconds are ten times shorter here.
    return run.check("home.c", [*FLAGS, "-DSECOND=100", "-DMOST_LINES=40"], globals(), Console)
