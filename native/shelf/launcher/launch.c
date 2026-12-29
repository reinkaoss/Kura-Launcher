/* Starts a game after the shelf has closed.
 *
 * The shelf sends this program to the console's payload loader, then one line
 * over the same connection:  SHELF2 <shelf title id> <game title id>\n
 * It answers "ready\n", or "blind\n" when it cannot tell whether the shelf is open.
 * The shelf says "go\n" and closes itself, and the connection with it; the game
 * starts. Without a "go" nothing happens: the shelf has given up waiting. Nor does it
 * when something else was opened meanwhile, as a game that is started closes that.
 *
 * Built by build.sh. SPDX-License-Identifier: GPL-3.0-or-later */

#include <dirent.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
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
int sceSystemServiceLaunchApp(const char *title_id, char **argv, launch_param *);
int sceKernelSendNotificationRequest(int, void *, size_t, int);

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

/* The shelf, and what was in front when it asked: the shelf too, whatever it is called. */
static int shelf_app, front_app;

static int is_other(int app) { return app > 0 && app != shelf_app && app != front_app; }

/* Whether something else is open, the shelf itself included. That may have been so all along:
 * a game started now would close it without asking. */
static int moved_on(const char *shelf) {
  return is_other(sceLncUtilGetAppIdOfRunningBigApp()) || is_other(sceLncUtilGetAppId(shelf));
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

typedef enum { STARTED, REFUSED, LEFT_ALONE } outcome;

/* Starts an app and shows it, unless something else is opened meanwhile. `said` is what the
 * console first and last answered. */
static outcome start(const char *title, const char *shelf, launch_param *param, int said[2]) {
  const char *argv[] = {0};
  said[0] = said[1] = sceLncUtilLaunchApp(title, argv, param);
  for (int busy = 0, others = 0; !in_front(said[1]);) {
    int again = said[1] == BUSY ? busy++ < BUSY_ASKS : others++ < 1;
    /* An error can come back although the app is starting; asking twice would send it to the
     * background. */
    for (int i = again && said[1] == BUSY ? 10 : 40; i > 0; i--, usleep(100000)) {
      if (is_up(title)) return STARTED;
    }
    /* What is open now may be this very app: that is for the second look to say. */
    int other = moved_on(shelf);
    if (is_up(title)) return STARTED;
    if (!again) return REFUSED;
    if (other) return LEFT_ALONE;
    said[1] = sceSystemServiceLaunchApp(title, (char **)argv, param);
  }
  return STARTED;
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
  char shelf[16], game[16];
  if (sscanf(line, "SHELF2 %15s %15s", shelf, game) != 2 || !is_title_id(shelf) ||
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

  /* Starting a mounted game while the shelf is still open can wedge the mount service, so
   * nothing is started until the shelf is gone: 30 seconds for the app, then 12 for its
   * folder, which ShadowMountPlus itself waits 10 for. */
  char text[200];
  for (int closed = 0, app = 300, folder = 120;; usleep(100000)) {
    closed = closed || hung_up();
    /* An app that plays music may have been open all along. */
    if (closed && !is_running(shelf) && is_up(game)) return 0;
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
  usleep(500000);

  launch_param param;
  memset(&param, 0, sizeof param);
  param.size = sizeof param;
  sceUserServiceGetForegroundUser(&param.user_id);

  if (moved_on(shelf)) return 1;
  int said[2], back[2];
  outcome end = start(game, shelf, &param, said);
  if (end != REFUSED) return end == LEFT_ALONE;

  char last[24] = "";
  if (said[1] != said[0]) snprintf(last, sizeof last, ", then 0x%08x", (unsigned)said[1]);
  /* When it was busy at first, the reason is what the console said after that. */
  snprintf(text, sizeof text, "%s did not start: %s (0x%08x%s)", game,
           reason(said[said[0] == BUSY]), (unsigned)said[0], last);
  notify(text);
  /* Back to the shelf rather than an empty home screen. */
  if (!moved_on(shelf)) start(shelf, shelf, &param, back);
  return 1;
}
