#!/bin/sh
# Rebuilds launch.elf and home.elf with the PS5 payload SDK. Needs Docker, like `pnpm build:ps5`,
# unless the SDK is here. Both are committed so that building the app never depends on this step.
# With --check it only says whether they were made from launch.c and home.c as they are now.
set -eu
cd "$(dirname "$0")"
sdk=${PS5_PAYLOAD_SDK:-/opt/ps5-payload-sdk}
if [ ! -x "$sdk/bin/prospero-clang" ]; then
  image=${PROSPEROKIT_PS5_IMAGE:-ghcr.io/adamgoodapp/prosperokit-ps5-builder:v0.42-nightly-2026-10-20}
  exec docker run --rm --platform linux/amd64 -v "$PWD:/work" -w /work --entrypoint /bin/sh "$image" build.sh "$@"
fi
for name in launch home; do
  new=/tmp/$name.elf
  "$sdk/bin/prospero-clang" -std=c11 -Os -Wall -Wextra -Werror -Wl,--build-id=none \
    -o "$new" $name.c -lSceSystemService -lSceUserService
  "$sdk/bin/prospero-strip" "$new"
  if [ "${1:-}" = --check ]; then
    cmp "$new" $name.elf
  else
    cat "$new" > $name.elf
  fi
done
ls -l launch.elf home.elf
