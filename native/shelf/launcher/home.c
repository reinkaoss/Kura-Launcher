/* Opens the shelf when the console has been jailbroken, and again when a game was closed.
 *
 * It is the last entry in the list of an autoloader and stays until the console is switched off.
 * About once a second it looks what is open, and five times a second when a game has just ended. While
 * one waits behind the home screen it asks more often whether that still runs. It opens the shelf when
 * all of this is true:
 *   - it has just started, or a game or an app that is not the console's own was open,
 *   - that one has ended, and so has every other. A game that waits behind the home screen has not,
 *   - none of the console's own apps is in front, like the disc player. The browser is no app, but
 *     a page of the home screen: after the start it waits for that to be closed too, as an app that
 *     is opened then stays behind it, unseen,
 *   - no app came or went for two seconds. For five after the start, and for ten before it tries
 *     again, when there is the folder of another game, which may take some seconds to start, and
 *     while the home screen itself says that an app starts. A console that is only busy is asked
 *     again each second, for five seconds,
 *   - the console is not going to sleep or off, and did not just wake up.
 * That happens once. Whoever then closes the shelf stays on the home screen. Neither does it open
 * for a game that has ended because the console went to sleep.
 *
 * Told to "stay", it also brings the shelf back after the PS button: once the home screen has been
 * in front for three seconds, when it is the shelf that was left, still runs, and is the only app
 * that is open. For that it does nothing but ask the home screen for the running shelf, by the link
 * that the tile of the shelf there uses, too. Whoever leaves the shelf again within six seconds stays
 * on the home screen. With a paused game it does nothing. A game that is started on the home screen
 * in those three seconds may not be seen yet: then the shelf is in front of it until it has started.
 *
 * For all that it asks the console what is open, what is in front and whether it stays on, reads
 * /mnt/sandbox and, before it opens the shelf, the names of the programs that run. Before the first
 * time it waits up to a minute for ShadowMountPlus to answer. When it gives up, it says so on the
 * screen. It keeps a small file of its own once it was told what to do, FOLDER/home.txt, and while it
 * is told to stay two more: FOLDER/home.log with what it saw, and home.old.log with what the one
 * before it did. It closes nothing and changes nothing else.
 *
 * On 127.0.0.1 it answers one line at a time. "HOME1 ask" is answered with what it does, "on" or
 * "stay". Either word instead of "ask" makes it do that, or is answered with "no" when that could
 * not be kept. "HOME1 off" with "off" and "HOME1 leave" with "bye" end it. "off" is kept: started
 * again, it ends at once. If that could not be kept, the answer to it is "bye" too.
 * The shelf can start it too. Then "HOME1 on <shelf title id>", or "stay", follows the program on
 * the same connection, which is answered with that word and undoes an "off".
 *
 * Built by build.sh. SPDX-License-Identifier: GPL-3.0-or-later */

#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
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
int sceLncUtilSetAppFocus(int app_id, int flag, int context);
int sceLncUtilLaunchApp(const char *title_id, const char *argv[], launch_param *);
int sceKernelSendNotificationRequest(int, void *, size_t, int);
int sceLncUtilGetAppTitleId(uint32_t app_id, char *title_id);
int sceKernelLoadStartModule(const char *, size_t, const void *, uint32_t, const void *, int *);
intptr_t kernel_dynlib_dlsym(pid_t pid, uint32_t library, const char *name);
int sceKernelOpenEventFlag(intptr_t *flag, const char *name);
int sceKernelPollEventFlag(intptr_t flag, uint64_t bits, unsigned mode, uint64_t *found);

/* From the system's <sys/sysctl.h>, which the computers that test this may not have. */
int sysctl(const int *what, unsigned parts, void *list, size_t *size, const void *, size_t);
enum { CTL_KERN = 1, KERN_PROC = 14, KERN_PROC_PROC = 8 };

/* The tests have shorter seconds, and many consoles side by side. */
#ifndef SECOND
#define SECOND 1000
#define PORT 9167
#define MOUNTS_PORT 10101
#define FOLDER "/data/ps5-theme"
#define MOST_LINES 500 /* in home.log, which begins anew after that */
#endif

/* Raised with every change of this program: the shelf replaces one that says less, or nothing.
 * `home.rs` has the same. */
#define VERSION "4"

/* All in seconds. */
enum {
  ENDED = 2,         /* without anything new before the shelf is opened after a game. An installed one that
                        is started next was seen after three to four seconds on a real console, so this
                        may not get shorter before it is known when that was chosen. It also gives one
                        that starts itself again the second that ShadowMountPlus needs for that */
  AT_START = 5,      /* the same when ShadowMountPlus answers for the first time. Kraken Mount may
                        answer in its place, so this has to be long enough for it by itself */
  CALM = 10,         /* the same before each further try, and once there is the folder of another game:
                        the game itself was seen up to four seconds later */
  AWAKE = 10,        /* since the console woke up */
  MOUNTS_COME = 60,  /* ShadowMountPlus, after the start */
  TOO_SHORT = 10,    /* open for less, the shelf may have crashed */
  CLEARS = 10,       /* what a game leaves behind when it has ended: looked for more often until then */
  WAITS = 30,        /* behind the home screen: from then on it is asked less often whether it still runs */
  HANDS_OVER = 60,   /* from the end of the shelf to the game that it has started: in launch.c up to 16
                        for that to come by itself, 12 for the folder of the shelf, 16 after a refusal
                        and 13 while it is busy */
  MAKES_WAY = 35,    /* for the shelf to close once it has said that it starts a game: launch.c waits 30
                        for that. A start that failed with the shelf still open keeps the return after the
                        PS button away that long */
  GIVES_UP = 60,     /* on a console that does not answer */
  LEFT = 3,          /* on the home screen before the shelf is brought back. Its second sign may come
                        later than the first, and an app that is closed there runs a little longer */
  AGAIN = 6,         /* left again within that, it stays behind */
  COMES = 5,         /* back to the front, after that was asked for */
  BROWSES = 10,      /* with a page of the browser open after the start, before it says so */
};
/* How often to try. After the start the shelf itself may not be mounted yet. While nobody is
 * logged in, one is refused after each CALM: that goes on for five minutes. */
enum { TRIES_AT_START = 10, TRIES = 3, TRIES_ALONE = 300 / CALM };
#define NOBODY_IS_LOGGED_IN ((int)0x8094000a)
/* The console is still closing the app before. It takes that back a moment later, see launch.c. At
 * the first try it is asked so many times more, a second apart. */
#define BUSY ((int)0x80940033)
enum { BUSY_ASKS = 5 };

static char shelf[16] = "PPSA91671";

/* What it was told to do. "stay": also bring the shelf back after the PS button. */
static int stays;
static const char *doing(void) { return stays ? "stay" : "on"; }
/* For how long the shelf stays away, as it has said that it closes for a game. */
static int makes_way;
static int is_mode(const char *word) { return !strcmp(word, "on") || !strcmp(word, "stay"); }

/* These are as in launch.c. */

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
  if (app > 0) sceLncUtilSetAppFocus(app, 0, 0);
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
  stays = strcmp(mode, "stay") == 0;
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
static int replaced;

static int take_over(void) {
  for (int i = 0; i < 50; i++, usleep(100000)) {
    int s = listen_here();
    if (s >= 0) return s;
    int old = reach(PORT);
    if (old < 0) continue;
    replaced = 1;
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
  char line[32], say[8] = "";
  read_line(s, line, sizeof line, 500);
  const char *word = strncmp(line, "HOME1 ", 6) == 0 ? line + 6 : "";
  int off = strcmp(word, "off") == 0, leave = strcmp(word, "leave") == 0, told = is_mode(word);
  if (told && keep(word)) stays = strcmp(word, "stay") == 0;
  else if (told) word = "no";
  if (off || leave) word = off && keep("off") ? "off" : "bye";
  else if (strcmp(word, "ask") == 0) word = doing();
  else if (strcmp(word, "version") == 0) word = VERSION;
  else if (strcmp(word, "game") == 0) makes_way = MAKES_WAY;
  else if (!told) word = 0;
  if (word) snprintf(say, sizeof say, "%s\n", word);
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

/* Bit 1 of the second signal, which ShadowMountPlus calls a play command over HDMI: only for home.log. */
static int bit1;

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
  bit1 = bit1 || bits & 1;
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

/* Who has the screen, by the app ID that the console itself goes by. 0 when it does not say. The
 * Control Centre, which a short press of the PS button opens, leaves that as it is. */
static uint32_t on_screen(void) {
  static intptr_t focus;
  static int has_focus;
  uint64_t bits = 0;
  return flag("SceShellCoreUtilAppFocus", &focus, &has_focus, &bits) ? (uint32_t)bits : 0;
}

/* All that the console shows of its own, like the home screen and its settings. The rest of the
 * number is another one after each sleep. */
static int is_home(uint32_t app) { return (app & 0x1fff) == 7; }

/* A second sign of that, up to two seconds later. It goes as soon as an app is started. */
static int has_shell; /* whether this console has it at all */

static int shell_works(void) {
  static intptr_t status;
  static int has_status;
  uint64_t bits = 0;
  int works = flag("SceLncUtilSystemStatus", &status, &has_status, &bits) && bits & 2;
  has_shell = has_shell || works;
  return works;
}

/* Where the console does not say, that is left to the folders. */
static int an_app_shows(void) {
  uint32_t screen = on_screen();
  return screen && !is_home(screen);
}

/* What it saw and did, for whoever wants to know why the shelf came back, or did not. */
static void note(const char *format, ...) {
  static int lines, begun;
  int anew = lines >= MOST_LINES;
  if (anew) lines = 0;
  lines++;
  if (!begun) {
    /* home.old.log is for the time before a restart. One that has taken the place of another goes on
     * in the same log, unless that is long already. */
    struct stat log;
    begun = 1;
    if (!replaced || stat(FOLDER "/home.log", &log) != 0 || log.st_size >= 60000) {
      rename(FOLDER "/home.log", FOLDER "/home.old.log");
    }
  }
  char text[256];
  long long ms = clock_ms();
  time_t now = (time_t)(ms / 1000);
  struct tm day;
  size_t n = gmtime_r(&now, &day) ? strftime(text, sizeof text, "%H:%M:%S", &day) : 0;
  n += (size_t)snprintf(text + n, sizeof text - n, ".%03d ", (int)(ms % 1000));
  va_list args;
  va_start(args, format);
  int more = vsnprintf(text + n, sizeof text - n - 1, format, args);
  va_end(args);
  if (more < 0) return;
  n += (size_t)more < sizeof text - n - 1 ? (size_t)more : sizeof text - n - 2;
  text[n++] = '\n';
  mkdir(FOLDER, 0755);
  int fd = open(FOLDER "/home.log", O_WRONLY | O_CREAT | (anew ? O_TRUNC : O_APPEND), 0644);
  if (fd < 0) return;
  if (write(fd, text, n) != (ssize_t)n) lines = MOST_LINES;
  close(fd);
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
 * game be. An app that starts has its folder first, still empty: `all` changes whenever a folder
 * comes or goes, and `games` when that is not one of the console's own. */
typedef struct {
  uint32_t all, games;
  int count; /* of those in `games` */
} folders;

static apps_open others_open(folders *seen) {
  DIR *dir = opendir("/mnt/sandbox");
  if (!dir) return UNKNOWN_APPS;
  int others = 0, own = 0;
  *seen = (folders){0};
  errno = 0;
  for (struct dirent *e; (e = readdir(dir)); errno = 0) {
    uint32_t hash = 2166136261u;
    for (const char *c = e->d_name; *c; c++) hash = (hash ^ (unsigned char)*c) * 16777619u;
    seen->all += hash;
    char title[10] = "";
    if (strlen(e->d_name) > 9 && e->d_name[9] == '_') memcpy(title, e->d_name, 9);
    if (!is_title_id(title) || strcmp(title, shelf) == 0) continue;
    if (strncmp(title, "NPXS", 4) == 0 && strcmp(title, "NPXS40140") != 0) {
      own = own || in_use(e->d_name);
    } else {
      seen->games += hash;
      seen->count++;
      others = others || is_running(title) || in_use(e->d_name);
    }
  }
  int whole = errno == 0;
  closedir(dir);
  return others ? AN_APP : own && whole ? NO_APP : UNKNOWN_APPS;
}

/* Whether a page of the browser is open: that has a program of its own as long as it is. Payload
 * Manager and the autoloader go by the same. A list that cannot be read says that none is. */
static int browser_is_open(void) {
  enum { NAME_AT = 447 }; /* `ki_comm` of the system's `kinfo_proc`, which begins with its size */
  static const char NAME[] = "SceNKWebProcess";
  int all[] = {CTL_KERN, KERN_PROC, KERN_PROC_PROC, 0}, found = 0;
  size_t size = 0;
  if (sysctl(all, 4, 0, &size, 0, 0) != 0 || size == 0) return 0;
  /* Some more may have been started since. */
  size += size / 4;
  char *list = malloc(size);
  if (list && sysctl(all, 4, list, &size, 0, 0) == 0) {
    int one = 0;
    for (size_t at = 0; !found && at + NAME_AT + sizeof NAME <= size; at += (size_t)one) {
      memcpy(&one, list + at, sizeof one);
      if (one < NAME_AT + (int)sizeof NAME) break;
      found = memcmp(list + at + NAME_AT, NAME, sizeof NAME) == 0;
    }
  }
  free(list);
  return found;
}

/* The return after the PS button. */
static struct {
  int left;      /* the app ID of the shelf that had the screen last. 0: whatever has it now is where
                    the player wants to be */
  int app;       /* that of the shelf that `user` has opened */
  uint32_t user;
  int away;      /* how long the home screen is there instead */
  uint32_t games; /* the folders of others while the shelf was still in front */
  int front;     /* how long the shelf has the screen since it was brought back */
  int asked;     /* since when it was asked to come back */
  int failed;    /* how often in a row it did not */
} back = {.front = AGAIN};

/* Asks the home screen for the shelf, as its own tile there does: a running app comes back as it
 * was left. With sceLncUtilSetAppFocus the console only says that it is in front, and the home
 * screen stays on the TV: seen on firmware 13.60. An app that has ended would be started, and that
 * closes a paused game, so this is only for one that runs while nothing else is open. The library
 * is the console's own. It is loaded into this program alone, and only looked up in. */
static int ask_for_it(void) {
  static int (*follow)(const char *link, void *who);
  struct {
    uint32_t size, user_id;
  } who = {sizeof who, back.user};
  if (!follow) {
    int library =
        sceKernelLoadStartModule("/system_ex/common_ex/lib/libSceShellUIUtil.sprx", 0, 0, 0, 0, 0);
    if (library < 0) return library;
    intptr_t first = kernel_dynlib_dlsym(-1, (uint32_t)library, "sceShellUIUtilInitialize");
    intptr_t then = kernel_dynlib_dlsym(-1, (uint32_t)library, "sceShellUIUtilLaunchByUri");
    /* What is not there is 0 or an error. */
    if (first <= 0 || then <= 0) return -1;
    ((int (*)(void))first)();
    follow = (int (*)(const char *, void *))then;
  }
  char link[32];
  snprintf(link, sizeof link, "psgm:play?id=%s", shelf);
  return follow(link, &who);
}

static void stay_there(void) { back.left = back.away = back.asked = 0; }

/* Why the player stays on the home screen, or 0. All that is not certain is a reason. */
static const char *why_not(int app, uint32_t screen) {
  uint32_t user = 0;
  folders seen;
  if (!is_home(screen)) return "something else is in front";
  if (app != back.left) return "it was closed";
  if (makes_way) return "it starts a game";
  if (back.front < AGAIN) return "it was left again";
  if (back.failed >= 2) return "that does not work here";
  if (sceUserServiceGetForegroundUser(&user) != 0 || user != back.user) return "someone else plays";
  if (back.away >= LEFT && !shell_works()) return "an app starts";
  if (others_open(&seen) != NO_APP) return "another app is open";
  if (seen.games != back.games) return "an app came or went";
  int big = sceLncUtilGetAppIdOfRunningBigApp();
  return big > 0 && big != app ? "another app was named" : 0;
}

/* Once a second while the shelf is open: brings it back when the PS button was pressed in it. */
static void after_the_ps_button(void) {
  int app = sceLncUtilGetAppId(shelf);
  uint32_t screen = on_screen();
  if (makes_way) makes_way--;
  if (app > 0 && screen == (uint32_t)app) {
    /* Opened by the player, it may be left at once. */
    if (back.left != app) back.front = back.asked ? 0 : AGAIN;
    if (back.asked) note("it is back");
    if (back.asked) back.failed = 0;
    if (back.front < AGAIN) back.front++;
    stay_there();
    /* Someone else can take over with another controller, before the home screen shows that. */
    uint32_t user = 0;
    if (sceUserServiceGetForegroundUser(&user) != 0) return;
    if (back.app != app) back.user = user;
    back.app = app;
    if (user == back.user) back.left = app;
    folders seen;
    others_open(&seen);
    back.games = seen.games;
    return;
  }
  if (back.asked && ++back.asked > COMES) {
    back.asked = 0;
    note("it did not come back");
    if (++back.failed == 2) notify("Kura Launcher does not come back after the PS button here.");
  }
  if (!back.left) return;
  const char *why = why_not(app, screen);
  if (!why && (++back.away < LEFT || (back.away == LEFT && !shell_works()))) return;
  /* Written before it is done: should the console stop there, it is the last thing that is seen. */
  if (!why) note("brings it back");
  /* To ask all of that took time. */
  if (!why && power_now() != WORKING) why = "the console goes to sleep";
  if (!why && (on_screen() != screen || !shell_works() || sceLncUtilGetAppId(shelf) != app)) {
    why = "that has changed";
  }
  int refused = why ? 0 : ask_for_it();
  if (refused) note("the console refused that: %x", (unsigned)refused);
  stay_there();
  back.asked = !why;
  if (why) note("not brought back: %s", why);
}

/* Writes down what the console says, whenever that is something new. */
static void watch(const char *game) {
  static char last[160];
  char now[160], title[64] = "";
  int big = sceLncUtilGetAppIdOfRunningBigApp();
  if (big > 0 && sceLncUtilGetAppTitleId((uint32_t)big, title) != 0) title[0] = 0;
  title[63] = 0;
  folders seen;
  apps_open others = others_open(&seen);
  snprintf(now, sizeof now, "screen %x shell %d bit1 %d big %x %s shelf %x game %s %x others %d",
           on_screen(), shell_works(), bit1, (unsigned)big, title, (unsigned)sceLncUtilGetAppId(shelf), game,
           game[0] ? (unsigned)sceLncUtilGetAppId(game) : 0, others);
  if (strcmp(now, last) != 0) note("%s", now);
  strcpy(last, now);
  bit1 = 0;
}

/* Whether there is the folder of one that was not there before. */
static int is_new(const folders *seen, const folders *before) {
  return seen->games != before->games && seen->count >= before->count;
}

/* 0, or why not. 1: not now, as nobody is logged in yet, something else was opened or the console
 * goes to sleep. `before` are the folders that there are, and `first` as in main(). `worked`: the
 * second sign of the home screen was there when main() looked. */
static int open_shelf(int asks, const folders *before, int first, int worked) {
  launch_param param;
  memset(&param, 0, sizeof param);
  param.size = sizeof param;
  if (sceUserServiceGetForegroundUser(&param.user_id) != 0 || param.user_id == 0 ||
      param.user_id == UINT32_MAX) {
    return 1;
  }
  const char *argv[] = {0};
  /* Each question to the console takes time, and so does the start. */
  if (an_app_shows() || power_now() != WORKING) return 1;
  /* Gone since then, an app was chosen just now. */
  int shell = shell_works();
  if (worked && !shell) return 1;
  for (;;) {
    long long began = clock_ms();
    int result = sceLncUtilLaunchApp(shelf, argv, &param);
    /* What is in front is only worth something before that is set from here. */
    if (stays) {
      note("asked for the shelf: %x after %d ms, screen %x", (unsigned)result,
           (int)(clock_ms() - began), on_screen());
    }
    if (power_now() != WORKING) return result >= 0 ? 0 : 1;
    if (in_front(result)) return 0;
    if (result == NOBODY_IS_LOGGED_IN) return result;
    /* An error can come back although it is starting, see launch.c. */
    for (int i = result == BUSY && asks > 0 ? 10 : 40; i > 0 && power_now() == WORKING; i--) {
      if (is_up(shelf)) return 0;
      usleep(SECOND * 100);
    }
    /* What fails because of a sleep says nothing about the shelf. */
    if (power_now() != WORKING) return 1;
    if (result != BUSY || asks-- <= 0) return result;
    /* Something else may have been opened meanwhile, and this would close it. A game that starts has
     * its folder first, and then the console is busy too. */
    folders seen;
    int other = sceLncUtilGetAppIdOfRunningBigApp() > 0 || an_app_shows();
    /* What is open now may be the shelf. */
    if (is_up(shelf)) return 0;
    if (other || (shell && !shell_works()) || (first && browser_is_open())) return 1;
    /* The folder of the one before may go meanwhile. */
    if (others_open(&seen) != NO_APP || is_new(&seen, before)) return 1;
  }
}

int main(void) {
  signal(SIGPIPE, SIG_IGN);
  char line[32] = "", word[8], title[16];
  struct stat in;
  /* Only a loader's connection has something to say. What else is there may never let go. */
  if (fstat(STDIN_FILENO, &in) == 0 && S_ISSOCK(in.st_mode)) {
    read_line(STDIN_FILENO, line, sizeof line, 2000);
  }
  int asked = sscanf(line, "HOME1 %7s %15s", word, title) == 2 && is_mode(word) && is_title_id(title);
  if (asked) {
    strcpy(shelf, title);
    stays = strcmp(word, "stay") == 0;
    keep(word);
  } else if (was_switched_off()) {
    return 0;
  }
  int listener = take_over();
  if (listener < 0) return 1;
  /* What the system wrote there before may not have ended its line. */
  if (asked) {
    int n = snprintf(line, sizeof line, "\n%s\n", word);
    if (write(STDOUT_FILENO, line, (size_t)n) != n) return 1;
  }
  /* Whoever has sent this program may wait for the end of the connection. */
  int null = open("/dev/null", O_RDWR);
  for (int fd = 0; null >= 0 && fd < 3; fd++) dup2(null, fd);
  if (null > 2) close(null);

  sceUserServiceInitialize(0);
  sceLncUtilInitialize();

  /* Whether to open the shelf, and what has to end before that: the last app that was in front,
   * and the last one of the console's own. `first` until the shelf was open once: then it may take
   * a while before it can be, and what was used for the jailbreak may be open. */
  if (stays) note("version " VERSION ", %s", asked ? "sent by the shelf" : "from a list");
  int first = !asked, due = first, tries = TRIES_AT_START, alone = 0, slow = 0;
  int browsed = 0; /* for how long the browser has kept it from that, in tenths of a second */
  char left[16] = "", paused[16] = "";
  int calm = 0 /* in tenths of a second */, unknown = 0, blind = 0, mounts = 0;
  uint32_t apps = 0;
  folders before = {0};
  /* `runs` while the last app does. In tenths of a second: how long it waits behind the home screen,
   * where it may be closed any moment, how long this has waited, and how long it goes on to look sooner
   * than usual once that has ended. That is `quick`, and only where nothing below counts seconds by its
   * rounds. */
  int runs = 0, behind = 0, waited, clears = 0, quick = 0;
  int shell = 0; /* the second sign of the home screen at the last look */
  int wanted = 0; /* the shelf was asked for and was not seen: it may have come unseen */
  int told = 0; /* that it waits for the browser */
  /* For how long, in tenths of a second, the game may still come that the shelf has closed for. One
   * that ends within a second is left to this program by launch.c, so it may not come and go unseen. */
  int handed = 0;
  /* How long the shelf is open. When it was opened from here: since when it is gone, and how
   * often in a row it went too soon. */
  int up = 0, ours = 0, gone = 0, crashes = 0;

  for (long long last = clock_ms(), tick;; last = tick) {
    /* Without a listener this only waits. The first sign of a sleep may be gone within a second. */
    int called = 0, wait = quick ? 2 : 10;
    for (waited = 0; waited < wait && !(called = heard(listener, SECOND / 10)); waited++) {
      power_now();
      if (handed && sceLncUtilGetAppIdOfRunningBigApp() > 0) wait = 0;
      if (!runs) continue;
      behind = is_home(on_screen()) ? behind + 1 : 0;
      /* So that the sign is known before this game ends. */
      if (behind) shell_works();
      if (behind == 0 || (behind > 10 * WAITS && waited % 5)) continue;
      if (!is_running(left)) wait = 0;
    }
    tick = clock_ms();
    quick = runs = 0;
    /* The console stopped this program meanwhile, so it has slept. */
    if (tick - last > 10 * SECOND) {
      awake = calm = ours = wanted = handed = 0;
      stay_there();
    }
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
      notify("Kura Launcher does not open by itself: this console does not say when it goes to sleep.");
      return 1;
    }
    if (now != WORKING) {
      /* A shelf that was open until then has not crashed. */
      calm = ours = wanted = handed = 0;
      stay_there();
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
      /* Nor is anything finished that was begun before it. */
      calm = wanted = handed = 0;
      stay_there();
      continue;
    }

    char front[64];
    what is = open_now(front);
    if (stays) watch(left);
    if (stays && is == SHELF) after_the_ps_button();
    else stay_there();
    /* The shelf has said that it starts a game, and is gone. */
    handed = is != NOTHING ? 0 : makes_way ? 10 * HANDS_OVER : handed > waited ? handed - waited : 0;
    /* The next one may have the same number. */
    if (is == NOTHING || is == OTHER) back.app = makes_way = 0;
    if (is == SHELF) {
      /* The console may have refused it and started it all the same: then it is behind the home
       * screen, and nobody else brings it forward. */
      if (wanted && is_home(on_screen())) is_up(shelf);
      wanted = 0;
      first = due = gone = 0;
      if (up < TOO_SHORT && ++up == TOO_SHORT) ours = crashes = 0;
      continue;
    }
    up = 0;
    if (is == OTHER) {
      /* The shelf was only open for a moment because a game was started from it. */
      if (ours) ours = crashes = 0;
      strcpy(left, front);
      wanted = 0;
      due = crashes < 2;
      tries = first ? TRIES_AT_START : TRIES;
      slow = 0;
      /* What is there now is not the next one. */
      others_open(&before);
      /* Its end is something new, even when all looks as it did before it. */
      apps = 0;
      alone = 0;
      calm = 0;
      runs = due && is_running(left);
      clears = 10 * CLEARS;
      continue;
    }
    if (is == UNCLEAR) {
      if (is_title_id(front)) strcpy(paused, front);
      apps = 0;
      calm = 0;
      continue;
    }
    if (ours && ++gone == HANDS_OVER) {
      ours = 0;
      if (++crashes == 2) {
        notify("Kura Launcher closed at once, twice. It opens by itself again once you have opened it.");
      }
    }
    if (!due) continue;

    /* It may only wait behind the home screen: opening the shelf would close it. */
    runs = left[0] && is_running(left);
    if (runs || (paused[0] && is_running(paused))) {
      apps = 0;
      calm = 0;
      clears = 10 * CLEARS;
      continue;
    }
    if (first && mounts < MOUNTS_COME) {
      int s = reach(MOUNTS_PORT);
      if (s < 0) {
        mounts++;
        continue;
      }
      close(s);
      if (stays) note("ShadowMountPlus answers");
      mounts = MOUNTS_COME;
    }
    /* Neither may anything else that was open before, or that was never seen in front. */
    folders seen = before;
    apps_open others = others_open(&seen);
    if (others == UNKNOWN_APPS && ++blind == GIVES_UP) {
      notify("Kura Launcher does not open by itself: this console does not say what is open.");
      return 1;
    }
    if (others != UNKNOWN_APPS) blind = 0;
    if (is_new(&seen, &before)) slow = 1;
    before = seen;
    int browses = first && browser_is_open();
    if (stays && browses != (browsed > 0)) {
      note(browses ? "waits for the browser" : "the browser is closed");
    }
    browsed = browses ? browsed + (waited ? waited : 1) : 0;
    told = told && browses;
    if (browsed >= 10 * BROWSES && !told) {
      told = 1;
      notify("Kura Launcher opens once the browser is closed.");
    }
    if (others != NO_APP || seen.all != apps || an_app_shows() || browses) {
      apps = seen.all;
      calm = 0;
      clears -= waited;
      quick = clears > 0 && others != UNKNOWN_APPS;
      continue;
    }
    /* It goes when an app starts, in most cases once there is the folder of that, and is back once
     * that is there. Either is something new. */
    int works = shell_works();
    if (calm == 0) shell = works;
    calm = shell != works ? 0 : calm + waited;
    shell = works;
    int enough = slow || (has_shell && !works) ? CALM : first ? AT_START : ENDED;
    if (calm < 10 * enough) {
      quick = !slow;
      continue;
    }

    calm = 0;
    if (stays) note("opens it, after %d%s", enough, browser_is_open() ? ", behind the browser?" : "");
    /* After the start it may not be mounted yet, which takes longer than being busy does. While an
     * app may be starting, a busy console is not asked again. */
    int result = open_shelf(enough == CALM ? 0 : first ? 1 : BUSY_ASKS, &before, first, works);
    if (stays && result == 1) note("not now");
    /* A slow start is no sleep: for that it has looked at the signals itself. */
    tick = clock_ms();
    slow = wanted = result != 0;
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
      snprintf(text, sizeof text, "Kura Launcher did not open: %s (0x%08x)", reason((uint32_t)result),
               (unsigned)result);
      notify(text);
    }
  }
}
