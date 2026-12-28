/* A pretend console for launch.c, kept in the folder $CONSOLE: `run-<title id>` holds the
 * app id of what is open, `sandbox/` stands for /mnt/sandbox, `refuse` makes games fail to
 * start and `log` lists what the helper did. */
#include <dirent.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static const char *in(const char *name) {
  static char path[1024];
  snprintf(path, sizeof path, "%s/%s", getenv("CONSOLE"), name);
  return path;
}

static int app_of(const char *file) {
  int app = (int)0x80940004;
  FILE *f = fopen(in(file), "r");
  if (!f) return app;
  if (fscanf(f, "%d", &app) != 1) app = (int)0x80940004;
  fclose(f);
  return app;
}

static void did(const char *what, const char *to) {
  char line[256];
  int n = snprintf(line, sizeof line, "%s %s\n", what, to);
  int fd = open(in("log"), O_WRONLY | O_APPEND | O_CREAT, 0644);
  if (fd < 0 || write(fd, line, (size_t)n) != n) abort();
  close(fd);
}

int sceUserServiceInitialize(void *p) { return p != 0; }
int sceUserServiceGetForegroundUser(uint32_t *user) { return *user = 1, 0; }
int sceLncUtilInitialize(void) { return 0; }

int sceLncUtilGetAppId(const char *title) {
  char file[32];
  snprintf(file, sizeof file, "run-%s", title);
  return app_of(file);
}

int sceLncUtilGetAppIdOfRunningBigApp(void) {
  /* Once it was asked for, a game may come up between any two looks. */
  if (access(in("log"), F_OK) == 0) {
    char late[512];
    snprintf(late, sizeof late, "%s", in("late"));
    rename(late, in("run-CUSA11111"));
  }
  int newest = (int)0x80940004;
  DIR *dir = opendir(in(""));
  for (struct dirent *e; dir && (e = readdir(dir));) {
    int app = strncmp(e->d_name, "run-", 4) == 0 ? app_of(e->d_name) : newest;
    if (app > newest) newest = app;
  }
  if (dir) closedir(dir);
  return newest;
}

int sceLncUtilSetAppFocus(int app, int flag) {
  char id[16];
  snprintf(id, sizeof id, "%d", app);
  did("focus", id);
  return flag;
}

static int start(const char *title) {
  did("start", title);
  /* Busy for as many starts as there are of these. */
  for (char file[] = "busy1"; file[4] <= '9'; file[4]++) {
    if (unlink(in(file)) == 0) return (int)0x80940033;
  }
  if (access(in("refuse"), F_OK) == 0 && strncmp(title, "CUSA", 4) == 0) return (int)0x80a40009;
  if (access(in("unmounted"), F_OK) == 0) return (int)0x80940033;
  return 900;
}
int sceLncUtilLaunchApp(const char *title, const char *argv[], void *param) {
  return argv[0] || !param ? -1 : start(title);
}
int sceSystemServiceLaunchApp(const char *title, char **argv, void *param) {
  return argv[0] || !param ? -1 : start(title);
}

int sceKernelSendNotificationRequest(int device, void *request, size_t size, int blocking) {
  did("notify", (char *)request + 45);
  return device + blocking + (size != 3120);
}

DIR *console_opendir(const char *path) {
  return opendir(strcmp(path, "/mnt/sandbox") == 0 ? in("sandbox") : path);
}
