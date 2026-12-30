/* A pretend console for launch.c and home.c, kept in the folder $CONSOLE: `run-<title id>` holds
 * the app id of what is open, `sandbox/` stands for /mnt/sandbox, `refuse` makes games fail to
 * start and `log` lists what the helper did. For home.c an app that starts is open from then on,
 * `behind-<title id>` is an app that only waits behind the home screen, `ending-<title id>` one
 * that is in front but no longer found by its name, `unmounted` makes the
 * shelf fail to start as on a busy console, `absent` as one that is not there, `unpicked` has every start refused until someone has picked a profile,
 * `slow` holds the milliseconds that a start takes, `nobody` is there before anyone has logged in,
 * and `power` and `closing` hold the console's two signals. `replaces` has it answer one
 * start as it does while another app is open, and `service` is there once the other of the two
 * functions was used for one. `resting` becomes `closing` when it is
 * asked who has logged in, and `closing3` or `screen3` the one without a number at the third time.
 * So does `shell6` when it is asked for the sixth time which app is running. `blink` is a sign of a
 * sleep that is gone after one look. `screen` holds the app id of what is in front, `shell` is 2
 * while that is the console itself, and `user` who plays. `browser` is there while a page is open. `no-library` has the console without the one
 * that follows links, and `refused` has it refuse them. */
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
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

/* `<name>5` is `<name>4` from now on, and so on, until it is there. */
static void comes_closer(const char *name) {
  for (int i = 1; i < 20; i++) {
    char from[512], file[32];
    snprintf(file, sizeof file, "%s%d", name, i);
    snprintf(from, sizeof from, "%s", in(file));
    snprintf(file, sizeof file, i > 1 ? "%s%d" : "%s", name, i - 1);
    rename(from, in(file));
  }
}

int sceUserServiceInitialize(void *p) { return p != 0; }
int sceUserServiceGetForegroundUser(uint32_t *user) {
  char resting[512];
  snprintf(resting, sizeof resting, "%s", in("resting"));
  rename(resting, in("closing"));
  /* The second sign of the home screen may go at this very moment. */
  char last[512];
  snprintf(last, sizeof last, "%s", in("shell-at-last"));
  rename(last, in("shell"));
  comes_closer("closing");
  comes_closer("screen");
  if (access(in("nobody"), F_OK) == 0) return (int)0x80960009;
  int now = app_of("user");
  return *user = now > 0 ? (uint32_t)now : 1, 0;
}
int sceLncUtilInitialize(void) { return 0; }

int sceLncUtilGetAppId(const char *title) {
  char file[32];
  snprintf(file, sizeof file, "behind-%s", title);
  int app = app_of(file);
  if (app > 0) return app;
  snprintf(file, sizeof file, "run-%s", title);
  return app_of(file);
}

/* The title ID in the name of a file for an app that is in front. */
static const char *front(const char *file) {
  return strncmp(file, "run-", 4) == 0 ? file + 4 : strncmp(file, "ending-", 7) == 0 ? file + 7 : 0;
}

int sceLncUtilGetAppTitleId(uint32_t app, char *title) {
  DIR *dir = opendir(in(""));
  int found = -1;
  for (struct dirent *e; dir && (e = readdir(dir));) {
    const char *id = front(e->d_name);
    if (!id || app_of(e->d_name) != (int)app) continue;
    strcpy(title, id);
    found = 0;
  }
  if (dir) closedir(dir);
  return found;
}

/* Where home.c listens: $PORT, or what `port` says since. */
int console_port(void) {
  int port = app_of("port");
  return port > 0 ? port : atoi(getenv("PORT"));
}

static const char *const SIGNALS[] = {"SceSystemStateMgrInfo", "SceSystemStateMgrStatus",
                                      "SceShellCoreUtilAppFocus", "SceLncUtilSystemStatus"};
static const char *const SIGNAL_FILES[] = {"power", "closing", "screen", "shell"};

int sceKernelOpenEventFlag(intptr_t *flag, const char *name) {
  for (int i = 0; i < 4; i++) {
    if (strcmp(name, SIGNALS[i]) != 0 || access(in(SIGNAL_FILES[i]), F_OK) != 0) continue;
    *flag = 70 + i;
    return 0;
  }
  return (int)0x80020003;
}

int sceKernelPollEventFlag(intptr_t flag, uint64_t bits, unsigned mode, uint64_t *found) {
  if (flag < 70 || flag > 73 || bits != UINT64_MAX || mode != 2) abort();
  const char *file = SIGNAL_FILES[flag - 70];
  if (strcmp(file, "closing") == 0 && unlink(in("blink")) == 0) return *found = 0x40000, 0;
  int now = app_of(file);
  if (now <= 0) return (int)0x80020010;
  *found = (uint64_t)now;
  return 0;
}

int sceLncUtilGetAppIdOfRunningBigApp(void) {
  comes_closer("shell");
  /* Once it was asked for, a game may come up between any two looks. */
  if (access(in("log"), F_OK) == 0) {
    char late[512];
    snprintf(late, sizeof late, "%s", in("late"));
    rename(late, in("run-CUSA11111"));
  }
  int newest = (int)0x80940004;
  DIR *dir = opendir(in(""));
  for (struct dirent *e; dir && (e = readdir(dir));) {
    int app = front(e->d_name) ? app_of(e->d_name) : newest;
    if (app > newest) newest = app;
  }
  if (dir) closedir(dir);
  return newest;
}

static void put(const char *name, const char *value) {
  char new[512];
  snprintf(new, sizeof new, "%s", in("new"));
  FILE *f = fopen(new, "w");
  if (!f || fputs(value, f) < 0 || fclose(f) != 0 || rename(new, in(name)) != 0) abort();
}

/* The return value says nothing about whether it worked. `stuck`: it does not. */
int sceLncUtilSetAppFocus(int app, int flag) {
  char id[16];
  snprintf(id, sizeof id, "%d", app);
  if (access(in("screen"), F_OK) == 0 && access(in("stuck"), F_OK) != 0) {
    put("shell", "1");
    put("screen", id);
  }
  did("focus", id);
  return flag;
}

static int start(const char *title);

/* The home screen, by its own library: that has to be loaded, and told to begin. */
static int loaded, begun;
int sceKernelLoadStartModule(const char *path, size_t size, const void *args, uint32_t flags,
                             const void *option, int *result) {
  if (strcmp(path, "/system_ex/common_ex/lib/libSceShellUIUtil.sprx") != 0) abort();
  if (size || args || flags || option || result) abort();
  if (access(in("no-library"), F_OK) == 0) return (int)0x80020002;
  return loaded = 77;
}
static int begin(void) { return begun = 1, 0; }
/* An app that runs comes back as it was, and any other is started. `stuck`: nothing happens. */
static int follow(const char *link, const uint32_t *who) {
  const char *play = "psgm:play?id=";
  int user = app_of("user");
  if (!begun || who[0] != 8 || who[1] != (user > 0 ? (uint32_t)user : 1)) abort();
  if (strncmp(link, play, strlen(play)) != 0) abort();
  const char *title = link + strlen(play);
  did("link", title);
  if (access(in("refused"), F_OK) == 0) return (int)0x80a30001;
  int app = sceLncUtilGetAppId(title);
  if (app <= 0) return start(title) < 0;
  char id[16];
  snprintf(id, sizeof id, "%d", app);
  if (access(in("stuck"), F_OK) == 0) return 0;
  put("shell", "1");
  put("screen", id);
  return 0;
}
intptr_t kernel_dynlib_dlsym(pid_t pid, uint32_t library, const char *name) {
  if (pid != -1 || !loaded || library != (uint32_t)loaded) abort();
  if (strcmp(name, "sceShellUIUtilInitialize") == 0) return (intptr_t)begin;
  return strcmp(name, "sceShellUIUtilLaunchByUri") == 0 ? (intptr_t)follow : 0;
}

static int start(const char *title) {
  did("start", title);
  int slow = app_of("slow");
  if (slow > 0) usleep((useconds_t)slow * 1000);
  /* Busy for as many starts as there are of these. */
  for (char file[] = "busy1"; file[4] <= '9'; file[4]++) {
    if (unlink(in(file)) == 0) return (int)0x80940033;
  }
  /* It closes what is open, and starts this then: the test does both. Seen on firmware 13.60. */
  if (unlink(in("replaces")) == 0) return (int)0x80940010;
  if (access(in("refuse"), F_OK) == 0 && strncmp(title, "CUSA", 4) == 0) return (int)0x80a40009;
  if (access(in("unmounted"), F_OK) == 0) return (int)0x80940033;
  if (access(in("absent"), F_OK) == 0) return (int)0x80940031;
  if (access(in("unpicked"), F_OK) == 0) return (int)0x8094000a;
  if (access(in("power"), F_OK) == 0) {
    char file[32];
    snprintf(file, sizeof file, "run-%s", title);
    FILE *f = fopen(in(file), "w");
    if (!f || fprintf(f, "900") != 3 || fclose(f) != 0) abort();
  }
  return 900;
}
int sceLncUtilLaunchApp(const char *title, const char *argv[], void *param) {
  return argv[0] || !param ? -1 : start(title);
}
int sceSystemServiceLaunchApp(const char *title, char **argv, void *param) {
  close(open(in("service"), O_WRONLY | O_CREAT, 0644));
  return argv[0] || !param ? -1 : start(title);
}

int sceKernelSendNotificationRequest(int device, void *request, size_t size, int blocking) {
  did("notify", (char *)request + 45);
  return device + blocking + (size != 3120);
}

/* The programs that run, as the system lists them: each entry begins with its size. */
int console_sysctl(const int *what, unsigned n, void *into, size_t *size, const void *new,
                   size_t new_size) {
  enum { ONE = 1088, NAME_AT = 447 };
  if (n != 4 || what[0] != 1 || what[1] != 14 || what[2] != 8 || new || new_size) abort();
  char *list = into;
  const char *names[] = {"SceShellCore", "SceShellUI", "SceNKWebProcess"};
  size_t whole = ONE * (access(in("browser"), F_OK) == 0 ? 3 : 2);
  if (list && *size < whole) return -1;
  *size = whole;
  if (list) memset(list, 0, whole);
  for (size_t at = 0; list && at < whole; at += ONE) {
    memcpy(list + at, &(int){ONE}, sizeof(int));
    strcpy(list + at + NAME_AT, names[at / ONE]);
  }
  return 0;
}

DIR *console_opendir(const char *path) {
  const char *apps = "/mnt/sandbox";
  if (strncmp(path, apps, strlen(apps)) != 0) return opendir(path);
  char ours[64];
  snprintf(ours, sizeof ours, "sandbox%s", path + strlen(apps));
  return opendir(in(ours));
}

/* `drives/` holds the folders of what is installed, and `locked` has nobody look into them. */
int console_lstat(const char *path, struct stat *file) {
  if (access(in("locked"), F_OK) == 0) return errno = EACCES, -1;
  char ours[128];
  snprintf(ours, sizeof ours, "drives%s", path);
  return lstat(in(ours), file);
}
