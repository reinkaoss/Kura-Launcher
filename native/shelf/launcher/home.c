/* Opens the shelf when the console has been jailbroken, and again when a game was closed.
 *
 * It is the last entry in the list of an autoloader and stays until the console is switched off.
 * About once a second it looks what is open. It opens the shelf when all of this is true:
 *   - it has just started, or a game or an app that is not the console's own was open,
 *   - that one has ended, and so has every other. A game that waits behind the home screen has not,
 *   - none of the console's own apps is in front, like the browser or the disc player,
 *   - no app came or went for ten seconds,
 *   - the console is not going to sleep or off, and did not just wake up.
 * That happens once. Whoever then closes the shelf, or goes to the home screen, stays there.
 * Neither does it open for a game that has ended because the console went to sleep.
 *
 * For that it asks the console what is open and whether it stays on, and reads the names in
 * /mnt/sandbox. Before the first time it waits up to a minute for ShadowMountPlus to answer. When
 * it gives up, it says so on the screen. It keeps one small file of its own, FOLDER/home.txt, once
 * it was switched on or off. It closes nothing and changes nothing else.
 *
 * On 127.0.0.1 it answers one line at a time: "HOME1 ask" with "on", "HOME1 off" with "off" and
 * "HOME1 leave" with "bye". The last two end it. "off" is kept: started again, it ends at once.
 * If that could not be kept, the answer to it is "bye" too.
 * The shelf can start it too. Then "HOME1 on <shelf title id>" follows the program on the same
 * connection, which is answered with "on" and undoes an "off".
 *
 * Built by build.sh. SPDX-License-Identifier: GPL-3.0-or-later */

#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

typedef struct {
  uint32_t size;
  uint32_t user_id;
  uint32_t app_opt;
  uint64_t crash_report;
  uint32_t check_flag;
} launch_param;
_Static_assert(sizeof(launch_param) == 32, "the system reads 32 bytes");

/* The SDK exports these without prototypes. */
int sceUserServiceInitialize(void *);
int sceUserServiceGetForegroundUser(uint32_t *);
int sceLncUtilInitialize(void);
int sceLncUtilGetAppId(const char *title_id);
int sceLncUtilGetAppIdOfRunningBigApp(void);
int sceLncUtilSetAppFocus(int app_id, int flag);
int sceLncUtilLaunchApp(const char *title_id, const char *argv[], launch_param *);
int sceKernelSendNotificationRequest(int, void *, size_t, int);
int sceLncUtilGetAppTitleId(uint32_t app_id, char *title_id);
int sceKernelOpenEventFlag(intptr_t *flag, const char *name);
int sceKernelPollEventFlag(intptr_t flag, uint64_t bits, unsigned mode, uint64_t *found);

/* The tests have shorter seconds, and many consoles side by side. */
#ifndef SECOND
#define SECOND 1000
#define PORT 9167
#define MOUNTS_PORT 10101
#define FOLDER "/data/ps5-theme"
#endif

/* All in seconds. */
enum {
  CALM = 10,         /* without anything new before the shelf is opened: the next game that is
                        started from the home screen may only be seen after eight */
  AWAKE = 10,        /* since the console woke up */
  MOUNTS_COME = 60,  /* ShadowMountPlus, after the start */
  TOO_SHORT = 10,    /* open for less, the shelf may have crashed */
  HANDS_OVER = 20,   /* from the end of the shelf to the game that it has started */
  GIVES_UP = 60,     /* on a console that does not answer */
};
/* How often to try. After the start the shelf itself may not be mounted yet. While nobody is
 * logged in, one is refused after each CALM: that goes on for five minutes. */
enum { TRIES_AT_START = 10, TRIES = 3, TRIES_ALONE = 300 / CALM };
#define NOBODY_IS_LOGGED_IN ((int)0x8094000a)

static char shelf[16] = "PPSA91671";

/* These are as in launch.c, which is left as it is. */

static void notify(const char *text) {
  struct {
    char head[45];
    char message[3075];
  } req;
  memset(&req, 0, sizeof req);
  snprintf(req.message, sizeof req.message, "%s", text);
  sceKernelSendNotificationRequest(0, &req, sizeof req, 0);
}

/* Four capitals and five digits. */
static int is_title_id(const char *s) {
  if (strlen(s) != 9) return 0;
  for (int i = 0; i < 9; i++) {
    if (i < 4 ? (s[i] < 'A' || s[i] > 'Z') : (s[i] < '0' || s[i] > '9')) return 0;
  }
  return 1;
}

static int is_running(const char *title_id) { return sceLncUtilGetAppId(title_id) > 0; }

/* Started from the home screen, an app stays behind it until it is brought forward. */
static int in_front(int app) {
  if (app > 0) sceLncUtilSetAppFocus(app, 0);
  return app >= 0;
}

/* Whether the app is open, however that came about. Then all that is left is to show it. */
static int is_up(const char *title_id) {
  int app = sceLncUtilGetAppId(title_id);
  return app > 0 && in_front(app);
}

/* Whether something can be read, or the other end is gone, within `ms`. */
static int heard(int fd, int ms) {
  struct pollfd p = {.fd = fd, .events = POLLIN};
  return poll(&p, 1, ms) > 0;
}

/* One line without its end, or what there was of it when nothing came for `ms`. */
static void read_line(int fd, char *line, size_t size, int ms) {
  size_t n = 0;
  while (n < size - 1 && heard(fd, ms) && read(fd, line + n, 1) == 1 && line[n] != '\n') n++;
  line[n] = 0;
}

static const char *reason(uint32_t code) {
  switch (code) {
    case 0x80940031: return "it is not installed";
    case 0x80940033: return "the console is still busy, or ShadowMountPlus is not running";
    case 0x80a40009: return "it needs its disc";
    case 0x80a40027: return "the wrong disc is in the drive";
    case 0x80a40028: return "the disc is still being read, try again";
    default: return "the console refused";
  }
}

static int keep(const char *mode) {
  char text[32];
  int n = snprintf(text, sizeof text, "%s %s\n", mode, shelf);
  mkdir(FOLDER, 0755);
  int fd = open(FOLDER "/home.new", O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) return 0;
  int whole = write(fd, text, (size_t)n) == n;
  close(fd);
  return whole && rename(FOLDER "/home.new", FOLDER "/home.txt") == 0;
}

/* Whether it was switched off. The title ID of the shelf is in that file too. */
static int was_switched_off(void) {
  char text[32], mode[8], title[16];
  int fd = open(FOLDER "/home.txt", O_RDONLY);
  if (fd < 0) return 0;
  read_line(fd, text, sizeof text, 0);
  close(fd);
  if (sscanf(text, "%7s %15s", mode, title) != 2 || !is_title_id(title)) return 0;
  strcpy(shelf, title);
  return strcmp(mode, "off") == 0;
}

static int local(int port, struct sockaddr_in *to) {
  memset(to, 0, sizeof *to);
  to->sin_family = AF_INET;
  to->sin_port = htons((uint16_t)port);
  to->sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  return socket(AF_INET, SOCK_STREAM, 0);
}

static int reach(int port) {
  struct sockaddr_in to;
  int s = local(port, &to);
  if (s < 0 || connect(s, (struct sockaddr *)&to, sizeof to) == 0) return s;
  close(s);
  return -1;
}

static int listen_here(void) {
  struct sockaddr_in to;
  int s = local(PORT, &to), yes = 1;
  if (s < 0) return -1;
  setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof yes);
  /* Whoever called may be gone again, and accept() would wait for the next one. */
  fcntl(s, F_SETFL, O_NONBLOCK);
  if (bind(s, (struct sockaddr *)&to, sizeof to) == 0 && listen(s, 4) == 0) return s;
  close(s);
  return -1;
}

/* One that is running already leaves, as this may be a newer one. */
static int take_over(void) {
  for (int i = 0; i < 50; i++, usleep(100000)) {
    int s = listen_here();
    if (s >= 0) return s;
    int old = reach(PORT);
    if (old < 0) continue;
    char bye[8];
    if (write(old, "HOME1 leave\n", 12) == 12) read_line(old, bye, sizeof bye, 1000);
    close(old);
  }
  return -1;
}

/* 1 when it has to end, -1 when nothing can be heard there any more. */
static int answer(int listener) {
  int s = accept(listener, 0, 0);
  if (s < 0) return -1;
  char line[32];
  read_line(s, line, sizeof line, 500);
  int off = strcmp(line, "HOME1 off") == 0, leave = strcmp(line, "HOME1 leave") == 0;
  const char *say = strcmp(line, "HOME1 ask") == 0 ? "on\n" : "";
  if (off || leave) say = off && keep("off") ? "off\n" : "bye\n";
  int said = write(s, say, strlen(say)) >= 0;
  close(s);
  return said && (off || leave);
}

typedef enum { GOING_OFF, ASLEEP, WORKING, UNKNOWN } power;

static int flag(const char *name, intptr_t *handle, int *open, uint64_t *bits) {
  if (!*open) *open = sceKernelOpenEventFlag(handle, name) >= 0;
  return *open && sceKernelPollEventFlag(*handle, UINT64_MAX, 2, bits) >= 0;
}

static long long clock_ms(void) {
  struct timespec now = {0};
  clock_gettime(CLOCK_REALTIME, &now);
  return now.tv_sec * 1000LL + now.tv_nsec / 1000000;
}

/* The two signals that ShadowMountPlus goes by. The second one comes first, but not every
 * firmware has to have it. These of its bits say that a sleep, a restart or the end was asked for,
 * that the time until then runs, or that the home screen closes. 0x80000, which gives it more time,
 * is left out: it stays set in normal use. Only the beginning counts: a bit may still be there
 * after the console woke up. */
static power signals(void) {
  static intptr_t info, status;
  static int has_info, has_status, was_clear;
  uint64_t bits = 0;
  if (!flag("SceSystemStateMgrInfo", &info, &has_info, &bits)) return UNKNOWN;
  if ((bits & 0xffff) == 100) return GOING_OFF;
  if ((bits & 0xffff) != 1000) {
    was_clear = 0;
    return ASLEEP;
  }
  bits = 0;
  int closing = flag("SceSystemStateMgrStatus", &status, &has_status, &bits) && bits & 0x270700;
  was_clear = was_clear || !closing;
  return closing && was_clear ? ASLEEP : WORKING;
}

/* Since when the console is working, up to AWAKE. */
static int awake = AWAKE;

static power power_now(void) {
  power now = signals();
  if (now != WORKING) awake = 0;
  return now;
}

typedef enum { NOTHING, SHELF, OTHER, UNCLEAR } what;

static what open_now(char title[64]) {
  title[0] = 0;
  if (is_running(shelf)) return SHELF;
  int app = sceLncUtilGetAppIdOfRunningBigApp();
  if (app <= 0) return NOTHING;
  if (sceLncUtilGetAppTitleId((uint32_t)app, title) != 0) return UNCLEAR;
  title[63] = 0;
  /* It is closing. */
  if (strcmp(title, shelf) == 0) return SHELF;
  /* The home screen is no app here, but the console's browser and disc player are. */
  return is_title_id(title) && strncmp(title, "NPXS", 4) != 0 ? OTHER : UNCLEAR;
}

/* Whether anything is in the folder of an app, which holds what that app sees of the console. It
 * stays when the app has ended, but then it is empty: seen on firmware 13.60, a day later still.
 * One that cannot be read counts as an open app. */
static int in_use(const char *folder) {
  char path[300];
  snprintf(path, sizeof path, "/mnt/sandbox/%s", folder);
  DIR *dir = opendir(path);
  if (!dir) return 1;
  int found = 0;
  errno = 0;
  for (struct dirent *e; !found && (e = readdir(dir));) {
    found = strcmp(e->d_name, ".") != 0 && strcmp(e->d_name, "..") != 0;
  }
  found = found || errno;
  closedir(dir);
  return found;
}

typedef enum { UNKNOWN_APPS = -1, NO_APP, AN_APP } apps_open;

/* Whether another app is open, by the folders of all of them. That goes for a paused game too,
 * which the console may not name any more once something else was opened over it. So this has no
 * time limit: whatever has a folder in use may be a game with something to lose. Of the console's
 * own only the disc player counts. Some of those always run: when none is seen, neither would a
 * game be. `seen` changes whenever a folder comes or goes: an app that starts has its folder first. */
static apps_open others_open(uint32_t *seen) {
  DIR *dir = opendir("/mnt/sandbox");
  if (!dir) return UNKNOWN_APPS;
  int others = 0, own = 0;
  errno = 0;
  for (struct dirent *e; (e = readdir(dir)); errno = 0) {
    uint32_t hash = 2166136261u;
    for (const char *c = e->d_name; *c; c++) hash = (hash ^ (unsigned char)*c) * 16777619u;
    *seen += hash;
    char title[10] = "";
    if (strlen(e->d_name) > 9 && e->d_name[9] == '_') memcpy(title, e->d_name, 9);
    if (!is_title_id(title) || strcmp(title, shelf) == 0) continue;
    if (strncmp(title, "NPXS", 4) == 0 && strcmp(title, "NPXS40140") != 0) {
      own = own || in_use(e->d_name);
    } else {
      others = others || is_running(title) || in_use(e->d_name);
    }
  }
  int whole = errno == 0;
  closedir(dir);
  return others ? AN_APP : own && whole ? NO_APP : UNKNOWN_APPS;
}

/* 0, or why not. 1: not now, as nobody is logged in yet or the console goes to sleep. */
static int open_shelf(void) {
  launch_param param;
  memset(&param, 0, sizeof param);
  param.size = sizeof param;
  if (sceUserServiceGetForegroundUser(&param.user_id) != 0 || param.user_id == 0 ||
      param.user_id == UINT32_MAX) {
    return 1;
  }
  const char *argv[] = {0};
  /* Each question to the console takes time, and so does the start. */
  if (power_now() != WORKING) return 1;
  int result = sceLncUtilLaunchApp(shelf, argv, &param);
  if (power_now() != WORKING) return result >= 0 ? 0 : 1;
  if (in_front(result)) return 0;
  if (result == NOBODY_IS_LOGGED_IN) return result;
  /* An error can come back although it is starting, see launch.c. */
  for (int i = 0; i < 40 && power_now() == WORKING; i++, usleep(SECOND * 100)) {
    if (is_up(shelf)) return 0;
  }
  /* What fails because of a sleep says nothing about the shelf. */
  return power_now() == WORKING ? result : 1;
}

int main(void) {
  signal(SIGPIPE, SIG_IGN);
  char line[32] = "", title[16];
  struct stat in;
  /* Only a loader's connection has something to say. What else is there may never let go. */
  if (fstat(STDIN_FILENO, &in) == 0 && S_ISSOCK(in.st_mode)) {
    read_line(STDIN_FILENO, line, sizeof line, 2000);
  }
  int asked = sscanf(line, "HOME1 on %15s", title) == 1 && is_title_id(title);
  if (asked) {
    strcpy(shelf, title);
    keep("on");
  } else if (was_switched_off()) {
    return 0;
  }
  int listener = take_over();
  if (listener < 0) return 1;
  /* What the system wrote there before may not have ended its line. */
  if (asked && write(STDOUT_FILENO, "\non\n", 4) != 4) return 1;
  /* Whoever has sent this program may wait for the end of the connection. */
  int null = open("/dev/null", O_RDWR);
  for (int fd = 0; null >= 0 && fd < 3; fd++) dup2(null, fd);
  if (null > 2) close(null);

  sceUserServiceInitialize(0);
  sceLncUtilInitialize();

  /* Whether to open the shelf, and what has to end before that: the last app that was in front,
   * and the last one of the console's own. `first` until the shelf was open once: then it may take
   * a while before it can be, and what was used for the jailbreak may be open. */
  int first = !asked, due = first, tries = TRIES_AT_START, alone = 0;
  char left[16] = "", paused[16] = "";
  int calm = 0, unknown = 0, blind = 0, mounts = 0;
  uint32_t apps = 0;
  /* How long the shelf is open. When it was opened from here: since when it is gone, and how
   * often in a row it went too soon. */
  int up = 0, ours = 0, gone = 0, crashes = 0;

  for (long long last = clock_ms(), tick;; last = tick) {
    /* Without a listener this only waits. The first sign of a sleep may be gone within a second. */
    int called = 0;
    for (int i = 0; i < 10 && !(called = heard(listener, SECOND / 10)); i++) power_now();
    tick = clock_ms();
    /* The console stopped this program meanwhile, so it has slept. */
    if (tick - last > 10 * SECOND) awake = calm = ours = 0;
    if (called) {
      int end = answer(listener);
      if (end > 0) return 0;
      if (end == 0) continue;
      close(listener);
      listener = -1;
      usleep(SECOND * 1000);
    }
    power now = power_now();
    if (now == GOING_OFF) return 0;
    if (now == UNKNOWN && ++unknown == GIVES_UP) {
      notify("The shelf does not open by itself: this console does not say when it goes to sleep.");
      return 1;
    }
    if (now != WORKING) {
      /* A shelf that was open until then has not crashed. */
      calm = ours = 0;
      if (up > 0) crashes = 0;
      continue;
    }
    unknown = 0;
    if (awake == 0 && listener >= 0) {
      /* It may look open and not be, after that. */
      close(listener);
      listener = -1;
    }
    if (listener < 0 && (listener = listen_here()) < 0) {
      /* Another one has taken over, and two would get in each other's way. */
      if (reach(PORT) >= 0) return 0;
    }
    if (awake < AWAKE) {
      /* What the sleep itself has ended was not closed by anyone. */
      if (++awake == AWAKE && !first && !is_running(left)) due = 0;
      continue;
    }

    char front[64];
    what is = open_now(front);
    if (is == SHELF) {
      first = due = gone = 0;
      if (up < TOO_SHORT && ++up == TOO_SHORT) ours = crashes = 0;
      continue;
    }
    up = 0;
    if (is == OTHER) {
      /* The shelf was only open for a moment because a game was started from it. */
      if (ours) ours = crashes = 0;
      strcpy(left, front);
      due = crashes < 2;
      tries = first ? TRIES_AT_START : TRIES;
      alone = 0;
      calm = 0;
      continue;
    }
    if (is == UNCLEAR) {
      if (is_title_id(front)) strcpy(paused, front);
      calm = 0;
      continue;
    }
    if (ours && ++gone == HANDS_OVER) {
      ours = 0;
      if (++crashes == 2) {
        notify("The shelf closed at once, twice. It opens by itself again once you have opened it.");
      }
    }
    if (!due) continue;

    /* It may only wait behind the home screen: opening the shelf would close it. */
    if ((left[0] && is_running(left)) || (paused[0] && is_running(paused))) {
      calm = 0;
      continue;
    }
    if (first && mounts < MOUNTS_COME) {
      int s = reach(MOUNTS_PORT);
      if (s >= 0) close(s);
      mounts = s >= 0 ? MOUNTS_COME : mounts + 1;
      continue;
    }
    /* Neither may anything else that was open before, or that was never seen in front. */
    uint32_t seen = 0;
    apps_open others = others_open(&seen);
    if (others == UNKNOWN_APPS && ++blind == GIVES_UP) {
      notify("The shelf does not open by itself: this console does not say what is open.");
      return 1;
    }
    if (others != UNKNOWN_APPS) blind = 0;
    if (others != NO_APP || seen != apps) {
      apps = seen;
      calm = 0;
      continue;
    }
    if (++calm < CALM) continue;

    calm = 0;
    int result = open_shelf();
    /* A slow start is no sleep: for that it has looked at the signals itself. */
    tick = clock_ms();
    if (result == 1) continue;
    if (result == 0) {
      first = due = gone = 0;
      ours = 1;
    } else if (result == NOBODY_IS_LOGGED_IN) {
      /* There is nobody to tell either. */
      if (++alone == TRIES_ALONE) first = due = 0;
    } else if (--tries <= 0) {
      first = due = 0;
      char text[160];
      snprintf(text, sizeof text, "The shelf did not open: %s (0x%08x)", reason((uint32_t)result),
               (unsigned)result);
      notify(text);
    }
  }
}
