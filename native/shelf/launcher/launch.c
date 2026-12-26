/* Starts a game after the shelf has closed.
 *
 * The shelf sends this program to the console's payload loader, then one line
 * over the same connection:  SHELF1 <shelf title id> <game title id>\n
 * It answers "ready\n"; the shelf closes itself; the game starts.
 *
 * Built by build.sh. SPDX-License-Identifier: GPL-3.0-or-later */

#include <dirent.h>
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

/* The app's sandbox folder goes last, some seconds after the app itself. */
static int has_sandbox(const char *title_id) {
  DIR *dir = opendir("/mnt/sandbox");
  if (!dir) return 0;
  int found = 0;
  for (struct dirent *e; !found && (e = readdir(dir));) {
    found = strncmp(e->d_name, title_id, 9) == 0 && e->d_name[9] == '_';
  }
  closedir(dir);
  return found;
}

static const char *reason(uint32_t code) {
  switch (code) {
    case 0x80940031: return "it is not installed";
    case 0x80940033: return "ShadowMountPlus could not mount it; restart the console";
    case 0x80a40009: return "it needs its disc";
    case 0x80a40027: return "the wrong disc is in the drive";
    case 0x80a40028: return "the disc is still being read, try again";
    default: return "the console refused";
  }
}

int main(void) {
  signal(SIGPIPE, SIG_IGN);
  char line[64];
  size_t n = 0;
  while (n < sizeof line - 1 && read(STDIN_FILENO, line + n, 1) == 1 && line[n] != '\n') n++;
  line[n] = 0;
  char shelf[16], game[16];
  if (sscanf(line, "SHELF1 %15s %15s", shelf, game) != 2 || !is_title_id(shelf) ||
      !is_title_id(game)) {
    return 1;
  }

  sceUserServiceInitialize(0);
  sceLncUtilInitialize();
  if (write(STDOUT_FILENO, "ready\n", 6) != 6) return 1;

  /* Starting a mounted game while the shelf is still open can wedge the mount
   * service, so nothing is started until the shelf is gone. */
  int waited = 0;
  while ((is_running(shelf) || has_sandbox(shelf)) && waited++ < 300) usleep(100000);
  if (is_running(shelf)) {
    notify("The shelf did not close, so the game was not started.");
    return 1;
  }
  usleep(500000);

  launch_param param;
  memset(&param, 0, sizeof param);
  param.size = sizeof param;
  sceUserServiceGetForegroundUser(&param.user_id);

  const char *argv[] = {0};
  int result = sceLncUtilLaunchApp(game, argv, &param);
  if (result >= 0) return 0;

  /* An error can come back although the game is starting; asking twice would
   * send it to the background. */
  for (waited = 0; waited < 40; waited++) {
    if (is_running(game)) return 0;
    usleep(100000);
  }
  int second = sceSystemServiceLaunchApp(game, (char **)argv, &param);
  if (second >= 0) return 0;
  for (waited = 0; waited < 40; waited++) {
    if (is_running(game)) return 0;
    usleep(100000);
  }
  char text[160];
  snprintf(text, sizeof text, "%s did not start: %s (0x%08x)", game, reason((uint32_t)result),
           (unsigned)result);
  notify(text);
  /* Nothing is running now: back to the shelf rather than an empty home screen. */
  sceLncUtilLaunchApp(shelf, argv, &param);
  return 1;
}
