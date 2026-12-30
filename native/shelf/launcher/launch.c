/* Starts a game for the shelf, which may not do that itself.
 *
 * The shelf sends this program to the console's payload loader, then one line over the same
 * connection:  SHELF3 <shelf title id> <game title id> <after or quick>\n
 * It answers "ready\n", or "blind\n" when it cannot tell whether the shelf is open. The shelf says
 * "go\n", and closes itself, and the connection with it, once it hears "leave\n". Then the game
 * starts. Without a "go" nothing happens: the shelf has given up waiting. Nor does it when something
 * else was opened meanwhile, as a game that is started closes that.
 *
 * Told to be "quick", it asks the console for the game while the shelf is still in front. The console
 * then closes the shelf by itself and goes on to the game, without a start of our own in between.
 * Only for games that are installed: with one that ShadowMountPlus mounts from an image this has
 * frozen consoles on firmware 13.60 (its issue 184). Those start as ever, but by the function that
 * was seen to put a game in front by itself.
 * It never asks twice while a start may be under way, which has crashed consoles: only when the game
 * has not come some seconds after the shelf was gone, or after the console has refused it, all goes
 * on as with "after". A game that has its folder since then is on its way, and gets more time. Nothing
 * is started once another app has a new folder: that one is starting.
 * A game that came and has ended is only said so. To bring the shelf back then is for home.c, which
 * has seen the same: two of us would ask for it twice.
 *
 * What it saw goes to FOLDER/launch.log, where home.c has made that folder.
 *
 * Built by build.sh. SPDX-License-Identifier: GPL-3.0-or-later */

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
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
int sceLncUtilGetAppTitleId(uint32_t app, char *title);
int sceLncUtilSetAppFocus(int app_id, int flag);
int sceLncUtilLaunchApp(const char *title_id, const char *argv[], launch_param *);
int sceSystemServiceLaunchApp(const char *title_id, char **argv, launch_param *);
int sceKernelSendNotificationRequest(int, void *, size_t, int);
int sceKernelOpenEventFlag(intptr_t *flag, const char *name);
int sceKernelPollEventFlag(intptr_t flag, uint64_t bits, unsigned mode, uint64_t *found);

static void notify(const char *text) {
  struct {
    char head[45];
    char message[3075];
  } req;
  memset(&req, 0, sizeof req);
  snprintf(req.message, sizeof req.message, "%s", text);
  sceKernelSendNotificationRequest(0, &req, sizeof req, 0);
}

#ifndef FOLDER
#define FOLDER "/data/ps5-theme"
#endif

/* What it did and saw, with the time: some of that no test on a computer can tell. */
static void note(const char *format, ...) {
  static int begun;
  char text[200];
  struct timespec now = {0};
  struct stat log;
  struct tm day;
  clock_gettime(CLOCK_REALTIME, &now);
  size_t n = gmtime_r(&now.tv_sec, &day) ? strftime(text, sizeof text, "%H:%M:%S", &day) : 0;
  n += (size_t)snprintf(text + n, sizeof text - n, ".%03d ", (int)(now.tv_nsec / 1000000));
  va_list args;
  va_start(args, format);
  int more = vsnprintf(text + n, sizeof text - n - 1, format, args);
  va_end(args);
  if (more < 0) return;
  n += (size_t)more < sizeof text - n - 1 ? (size_t)more : sizeof text - n - 2;
  text[n++] = '\n';
  int anew = !begun++ && stat(FOLDER "/launch.log", &log) == 0 && log.st_size > 50000;
  int fd = open(FOLDER "/launch.log", O_WRONLY | O_CREAT | (anew ? O_TRUNC : O_APPEND), 0644);
  if (fd < 0) return;
  if (write(fd, text, n) < 0) begun = 1;
  close(fd);
}

/* Four capitals and five digits. */
static int is_title_id(const char *s) {
  if (strlen(s) != 9) return 0;
  for (int i = 0; i < 9; i++) {
    if (i < 4 ? (s[i] < 'A' || s[i] > 'Z') : (s[i] < '0' || s[i] > '9')) return 0;
  }
  return 1;
}

static long long clock_ms(void) {
  struct timespec now = {0};
  clock_gettime(CLOCK_MONOTONIC, &now);
  return now.tv_sec * 1000LL + now.tv_nsec / 1000000;
}

static int is_running(const char *title_id) { return sceLncUtilGetAppId(title_id) > 0; }

/* The shelf, and what was in front when it asked: the shelf too, whatever it is called. */
static int shelf_app, front_app;

static int is_other(int app) { return app > 0 && app != shelf_app && app != front_app; }

/* The folders in /mnt/sandbox of other apps than the two that this is about. An app that starts has
 * its folder first, seconds before it is open. The console's own come and go all the time. */
typedef struct {
  uint32_t names;
  int count;
} folders;

static const char *ours[2];
static folders at_first;
static int counted;

static int others(folders *seen) {
  DIR *dir = opendir("/mnt/sandbox");
  if (!dir) return 0;
  *seen = (folders){0};
  for (struct dirent *e; (e = readdir(dir));) {
    char title[10] = "";
    if (strlen(e->d_name) > 9 && e->d_name[9] == '_') memcpy(title, e->d_name, 9);
    if (!is_title_id(title) || strncmp(title, "NPXS", 4) == 0) continue;
    if (strcmp(title, ours[0]) == 0 || strcmp(title, ours[1]) == 0) continue;
    uint32_t hash = 2166136261u;
    for (const char *c = e->d_name; *c; c++) hash = (hash ^ (unsigned char)*c) * 16777619u;
    seen->names += hash;
    seen->count++;
  }
  closedir(dir);
  return 1;
}

/* One that was there before may be a game that waits behind the home screen, or what is left of
 * one: an empty folder stays. */
static int another_starts(void) {
  folders seen;
  return counted && others(&seen) && seen.names != at_first.names && seen.count >= at_first.count;
}

/* Whether something else is open or about to be, the shelf itself included. That may have been so
 * all along: a game started now would close it without asking. */
static int moved_on(const char *shelf) {
  return is_other(sceLncUtilGetAppIdOfRunningBigApp()) || is_other(sceLncUtilGetAppId(shelf)) ||
         another_starts();
}

/* Started from the home screen, an app stays behind it until it is brought forward. */
static int in_front(int app) {
  if (app > 0) sceLncUtilSetAppFocus(app, 0);
  return app >= 0;
}

/* Whether the game is open, however that came about. Then all that is left is to show it. */
static int is_up(const char *game) {
  int app = sceLncUtilGetAppId(game);
  return app > 0 && in_front(app);
}

/* The app's sandbox folder goes last, some seconds after the app itself. -1: cannot tell. */
static int has_sandbox(const char *title_id) {
  DIR *dir = opendir("/mnt/sandbox");
  if (!dir) return -1;
  int found = 0;
  for (struct dirent *e; !found && (e = readdir(dir));) {
    found = strncmp(e->d_name, title_id, 9) == 0 && e->d_name[9] == '_';
  }
  closedir(dir);
  return found;
}

/* Whether the console has the whole game itself, on its own drive or on an external one. What
 * something else mounts has a link in its folder instead. Not when that cannot be seen. */
static int is_installed(const char *game) {
  static const char *const DRIVES[] = {"/user", "/mnt/ext0/user", "/mnt/ext1/user"};
  static const char *const LINKS[] = {"mount.lnk", "mount_img.lnk"};
  char path[64];
  struct stat file;
  for (int i = 0; i < 2; i++) {
    snprintf(path, sizeof path, "/user/app/%s/%s", game, LINKS[i]);
    if (lstat(path, &file) == 0 || errno != ENOENT) return 0;
  }
  for (int i = 0; i < 3; i++) {
    snprintf(path, sizeof path, "%s/app/%s/app.pkg", DRIVES[i], game);
    if (lstat(path, &file) == 0 && S_ISREG(file.st_mode)) return 1;
  }
  return 0;
}

/* Who has the screen, by app ID. 0 when the console does not say. */
static uint32_t on_screen(void) {
  static intptr_t focus;
  static int known;
  uint64_t bits = 0;
  known = known || sceKernelOpenEventFlag(&focus, "SceShellCoreUtilAppFocus") >= 0;
  return known && sceKernelPollEventFlag(focus, UINT64_MAX, 2, &bits) >= 0 ? (uint32_t)bits : 0;
}

/* The answer to a start while another app is open: that is closed, and then the start goes on. */
#define REPLACES ((int)0x80940010)
/* In tenths of a second: for the console to close the shelf, and then for the game to come. Once there
 * is its folder it is on its way, and was seen four seconds later. */
enum { CLOSES = 50, COMES = 80, COMES_AT_MOST = 160 };

/* The app ID of a game that is open, or 0. `given` is what the console has answered to its start: it
 * may not be found by its name yet. */
static int open_as(const char *game, int given) {
  int app = sceLncUtilGetAppId(game);
  if (app > 0) return app;
  char title[64] = "";
  app = sceLncUtilGetAppIdOfRunningBigApp();
  if (app <= 0) return 0;
  return app == given || (sceLncUtilGetAppTitleId((uint32_t)app, title) == 0 &&
                          strncmp(title, game, sizeof title) == 0) ? app : 0;
}

/* The console may bring it forward by itself. After a second that is only done where it did not:
 * once asked for, the console says that it is in front whether or not it is. 0 when the game has ended
 * by then. One that was not seen at all may only be slow. */
static int show(const char *game, int given) {
  int came = 0;
  for (int i = 0; i < COMES && !(came = open_as(game, given)); i++) usleep(100000);
  usleep(1000000);
  int app = open_as(game, given);
  uint32_t seen = on_screen();
  if (!came && !app) {
    note("not found by its name");
    return in_front(given);
  }
  note("%x is open, %x is in front", (unsigned)app, seen);
  if (app && seen != (uint32_t)app) in_front(app);
  return app > 0;
}

/* Whether something can be read from the shelf, or it is gone, within `ms`. */
static int heard(int ms) {
  struct pollfd p = {.fd = STDIN_FILENO, .events = POLLIN};
  return poll(&p, 1, ms) > 0;
}

/* The system closes the connection when the shelf ends, however it ends. */
static int hung_up(void) {
  char c;
  return heard(0) && read(STDIN_FILENO, &c, 1) <= 0;
}

/* What the console says while it is still closing the app before, and takes back a moment later.
 * The makers of ORION saw that on real consoles: asked once a second, it soon starts the next. */
enum { BUSY = (int)0x80940033, BUSY_ASKS = 12 };

static const char *reason(int code) {
  switch ((uint32_t)code) {
    case 0x80940031: return "it is not installed";
    case 0x80940033: return "the console is still busy. Try again soon, or check ShadowMountPlus";
    case 0x80a40009: return "it needs its disc";
    case 0x80a40027: return "the wrong disc is in the drive";
    case 0x80a40028: return "the disc is still being read, try again";
    default: return "the console refused";
  }
}

typedef enum { STARTED, REFUSED, LEFT_ALONE, ENDED } outcome;

/* A game that was open and is not any more may start itself again. Otherwise that is said, and what
 * main() returns. The shelf is not started here: home.c does that when it is switched on. */
static int ended(const char *game, const char *shelf) {
  char text[64];
  note("it has ended");
  for (int i = 0; i < 30; i++, usleep(100000)) {
    /* What is open now may be this very game: that is for the second look to say. */
    int other = moved_on(shelf);
    if (open_as(game, 0) && show(game, 0)) return 0;
    if (other) break;
  }
  snprintf(text, sizeof text, "%s did not stay open.", game);
  notify(text);
  return 1;
}

/* Starts an app and shows it, unless something else is opened meanwhile. `said` is what the
 * console first and last answered. `quick`: by the other function from the first. `had`: whether
 * its folder was there before anything was asked for. A new one says that it is on its way. */
static outcome start(const char *title, const char *shelf, launch_param *param, int said[2],
                     int quick, int had) {
  const char *argv[] = {0};
  said[0] = said[1] = quick ? sceSystemServiceLaunchApp(title, (char **)argv, param)
                            : sceLncUtilLaunchApp(title, argv, param);
  note("the console said %x to that, %x is in front", (unsigned)said[1], on_screen());
  if (quick && said[1] >= 0) return show(title, said[1]) ? STARTED : ENDED;
  for (int busy = 0, others = 0; !in_front(said[1]);) {
    int again = said[1] == BUSY ? busy++ < BUSY_ASKS : others++ < 1;
    /* An error can come back although the app is starting; asking twice would send it to the
     * background. */
    int least = said[1] == REPLACES ? COMES : again && said[1] == BUSY ? 10 : 40, i = 0;
    for (; i < least || (i < COMES_AT_MOST && !had && has_sandbox(title) == 1); i++, usleep(100000)) {
      if (is_up(title)) return STARTED;
    }
    /* Waited for in vain all that time, its folder is no sign of a start any more. */
    had = had || i >= COMES_AT_MOST;
    /* What is open now may be this very app: that is for the second look to say. */
    int other = moved_on(shelf);
    if (is_up(title)) return STARTED;
    if (!again) return REFUSED;
    if (other) return LEFT_ALONE;
    said[1] = sceSystemServiceLaunchApp(title, (char **)argv, param);
  }
  return STARTED;
}

/* Until when a game may come that the console has refused at first, see start(). */
static long long may_come;

/* Asks for the game while the shelf is open. 1: the console is on its way to it. */
static int ask_for(const char *game, const char *shelf, launch_param *param) {
  const char *argv[] = {0};
  note("asks for it while the shelf is open");
  /* To look for its files may have taken a while, and this closes whatever is open now. */
  if (hung_up() || sceLncUtilGetAppId(shelf) != shelf_app ||
      sceLncUtilGetAppIdOfRunningBigApp() != shelf_app) {
    note("not asked: that has changed");
    return 0;
  }
  int said = sceLncUtilLaunchApp(game, argv, param);
  note("the console said %x", (unsigned)said);
  if (said >= 0 || said == REPLACES) return 1;
  may_come = clock_ms() + (said == BUSY ? 1000 : 4000);
  return 0;
}

/* Waits for the game that was asked for. Only looks: bringing it forward now is not for us. -1 when
 * it came and has ended. The console has taken that request, so any folder of the game gives it the
 * longer time: asked for again too soon, it would be started twice. */
static int comes(const char *game, const char *shelf) {
  note("the shelf is closed");
  for (int i = 0, others = 0; others < 10; i++, usleep(100000)) {
    if (i >= COMES && (i >= COMES_AT_MOST || has_sandbox(game) != 1)) break;
    if (open_as(game, 0)) return show(game, 0) ? 1 : -1;
    others = moved_on(shelf) ? others + 1 : 0;
  }
  note("the game did not come");
  return 0;
}

int main(void) {
  signal(SIGPIPE, SIG_IGN);
  char line[64];
  size_t n = 0;
  while (n < sizeof line - 1 && heard(5000) && read(STDIN_FILENO, line + n, 1) == 1 &&
         line[n] != '\n') {
    n++;
  }
  line[n] = 0;
  char shelf[16], game[16], how[8];
  if (sscanf(line, "SHELF3 %15s %15s %7s", shelf, game, how) != 3 || !is_title_id(shelf) ||
      !is_title_id(game)) {
    return 1;
  }

  sceUserServiceInitialize(0);
  sceLncUtilInitialize();
  /* The shelf is open now: it is on the other end. When neither sign of that can be
   * seen, neither can its end. */
  shelf_app = sceLncUtilGetAppId(shelf);
  front_app = sceLncUtilGetAppIdOfRunningBigApp();
  if (shelf_app <= 0 && has_sandbox(shelf) != 1) {
    write(STDOUT_FILENO, "blind\n", 6);
    return 1;
  }
  if (write(STDOUT_FILENO, "ready\n", 6) != 6) return 1;
  char go[3];
  for (n = 0; n < sizeof go; n++) {
    if (!heard(5000) || read(STDIN_FILENO, go + n, 1) != 1) return 1;
  }
  if (memcmp(go, "go\n", 3) != 0) return 1;

  launch_param param;
  memset(&param, 0, sizeof param);
  param.size = sizeof param;
  sceUserServiceGetForegroundUser(&param.user_id);

  int quick = strcmp(how, "quick") == 0;
  ours[0] = shelf;
  ours[1] = game;
  counted = others(&at_first);
  int had = has_sandbox(game) == 1;
  int installed = is_installed(game), front = shelf_app > 0 && front_app == shelf_app;
  note("%s: %s, %s, the shelf is %s", game, how, installed ? "installed" : "mounted",
       front ? "in front" : "not in front");
  int asked = quick && installed && front && !is_running(game) &&
              ask_for(game, shelf, &param);

  /* Starting a mounted game while the shelf is still open can wedge the mount service, so
   * nothing is started until the shelf is gone: 30 seconds for the app, then 12 for its
   * folder, which ShadowMountPlus itself waits 10 for. */
  char text[200];
  for (int closed = 0, told = 0, app = 300, folder = 120;; usleep(100000)) {
    /* After it was asked, the console closes the shelf by itself. */
    if (!told && (!asked || app <= 300 - CLOSES)) {
      told = 1;
      if (write(STDOUT_FILENO, "leave\n", 6) != 6) note("nobody hears that it may close");
    }
    closed = closed || hung_up();
    if (asked && closed && !is_running(shelf)) {
      int came = comes(game, shelf);
      if (came > 0) return 0;
      if (came < 0) return ended(game, shelf);
      asked = 0;
    }
    /* An app that plays music may have been open all along. It may not be found by its name yet. */
    if (closed && !is_running(shelf) && open_as(game, 0)) {
      return show(game, 0) ? 0 : ended(game, shelf);
    }
    if (closed && moved_on(shelf)) {
      snprintf(text, sizeof text, "Something else is open, so %s was not started.", game);
      notify(text);
      return 1;
    }
    if (!closed || is_running(shelf)) {
      if (app-- > 0) continue;
      notify("Kura Launcher did not close, so the game was not started.");
      return 1;
    }
    if (has_sandbox(shelf) == 0 || folder-- <= 0) break;
  }
  /* That is for the end of its mounts, which an installed game has nothing to do with. */
  usleep(installed ? 100000 : 500000);
  for (long long least = may_come, most = may_come ? may_come + 12000 : 0;
       clock_ms() < least || (clock_ms() < most && !had && has_sandbox(game) == 1); usleep(100000)) {
    if (open_as(game, 0)) return show(game, 0) ? 0 : ended(game, shelf);
  }

  if (moved_on(shelf)) return 1;
  int said[2] = {0}, back[2];
  static const char *const ENDS[] = {"it is open", "refused", "something else was opened",
                                     "it is not open"};
  note("starts %s%s", game, quick ? " by the other function" : "");
  outcome end = start(game, shelf, &param, said, quick, had);
  note("the console said %x, then %x: %s", (unsigned)said[0], (unsigned)said[1], ENDS[end]);
  if (end == STARTED || end == LEFT_ALONE) return end == LEFT_ALONE;
  if (end == ENDED) return ended(game, shelf);

  char last[24] = "";
  if (said[1] != said[0]) snprintf(last, sizeof last, ", then 0x%08x", (unsigned)said[1]);
  /* When it was busy at first, the reason is what the console said after that. */
  snprintf(text, sizeof text, "%s did not start: %s (0x%08x%s)", game,
           reason(said[said[0] == BUSY]), (unsigned)said[0], last);
  notify(text);
  /* Back to the shelf rather than an empty home screen. home.c has not seen a game, so it does not. */
  if (!moved_on(shelf)) start(shelf, shelf, &param, back, 0, has_sandbox(shelf) == 1);
  return 1;
}
