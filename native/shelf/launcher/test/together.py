"""launch.c and home.c beside each other on one pretend console, both with whole seconds.

After a game that ends at once, who asks for the shelf, and how often? Two that ask would ask twice
while a start is under way.
"""
import os
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import home
import run
from run import GAME, SHELF


class Console(home.Console):
    """The shelf is open and in front, and home.c was told to stay."""

    def __init__(self, programs: tuple[Path, Path], root: Path):
        super().__init__(programs[1], root)
        self.launch, self.starter = programs[0], None
        self.told_to_stay()
        (root / "sandbox" / f"{SHELF}_000").mkdir()
        time.sleep(2)

    def quick(self, after: float = 3):
        """The shelf asks for the game the quick way. The console closes the shelf and opens the game."""
        self.install()
        (self.root / "replaces").touch()
        assert self.ask("game") == "game\n"
        stays, self.helper = self.process, self.launch
        connection = run.Console.press(self, how="quick")
        self.starter, self.process = self.process, stays
        time.sleep(0.5)
        self.leave(connection)
        self.tidy()
        self.ps()
        time.sleep(after)
        self.play()
        self.show()

    def asked(self) -> int:
        """How often the shelf was asked for."""
        return self.log().count(f"start {SHELF}")


def after_a_game_that_ends_at_once_the_shelf_is_asked_for_once(c: Console):
    """By home.c, which has seen it end. The console says that it closes something first."""
    c.quick()
    time.sleep(0.9)
    (c.root / "replaces").touch()
    c.quit()
    c.ps()
    end = time.monotonic() + 12
    while not c.asked() and time.monotonic() < end:
        time.sleep(0.05)
    time.sleep(2.5)
    c.open(SHELF)
    c.show()
    time.sleep(3)
    assert c.asked() == 1, c.log()
    assert c.starter.wait(5) == 1 and f"notify {GAME} did not stay open." in c.log(), c.log()


def also_while_the_console_is_still_busy_with_that_game(c: Console):
    c.quick()
    time.sleep(0.9)
    c.set("slow", 900)
    c.busy(4)
    c.quit()
    c.ps()
    time.sleep(16)
    assert c.asked() == 5 and c.starter.wait(5) == 1, c.log()


def a_game_that_starts_itself_again_is_left_alone_by_both(c: Console):
    c.quick()
    time.sleep(0.5)
    c.close(GAME)
    time.sleep(1)
    c.open(GAME)
    c.show()
    time.sleep(7)
    assert c.asked() == 0 and c.starter.wait(5) == 0, c.log()


def gone_within_the_second(after: float):
    """home.c looks once a second, and has to see such a game whenever in that second it comes."""

    def case(c: Console):
        c.quick(after)
        time.sleep(0.4)
        c.quit()
        c.ps()
        end = time.monotonic() + 12
        while not c.asked() and time.monotonic() < end:
            time.sleep(0.05)
        time.sleep(3)
        assert c.asked() == 1, c.log()
        assert c.starter.wait(5) == 1 and f"notify {GAME} did not stay open." in c.log(), c.log()

    return case


a_game_that_is_gone_within_the_second_is_seen_too = gone_within_the_second(3)
whenever_in_that_second_it_comes = gone_within_the_second(3.25)
be_it_half_a_second_later = gone_within_the_second(3.5)
or_three_quarters = gone_within_the_second(3.75)


def main() -> int:
    cases = []
    for name, case in globals().items():
        if getattr(case, "__code__", None) and case.__code__.co_varnames[:1] == ("c",):
            # Those that were made by a function have its name for theirs.
            case.__name__ = name
            cases.append(case)
    with tempfile.TemporaryDirectory() as folder:
        seconds = ["-DSECOND=1000", "-DMOST_LINES=400"]
        programs = (
            run.build(Path(folder) / "launch", "launch.c", ['-DFOLDER="own"']),
            run.build(Path(folder) / "home", "home.c", [*home.FLAGS, *seconds]),
        )

        def attempt(case) -> str | None:
            return run.attempt(case, lambda root: Console(programs, root), Path(folder))

        with ThreadPoolExecutor(len(cases)) as pool:
            results = list(pool.map(attempt, cases))
    return run.report(cases, results)


if __name__ == "__main__":
    raise SystemExit(main())
