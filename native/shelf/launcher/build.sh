#!/bin/sh
# Rebuilds launch.elf with the PS5 payload SDK. Needs Docker, like `pnpm build:ps5`.
# launch.elf is committed so that building the app never depends on this step.
set -eu
cd "$(dirname "$0")"
image=${PROSPEROKIT_PS5_IMAGE:-ghcr.io/adamgoodapp/prosperokit-ps5-builder:v0.42-nightly-2026-10-20}
docker run --rm --platform linux/amd64 -v "$PWD:/work" -w /work --entrypoint /bin/sh "$image" -c '
  sdk=${PS5_PAYLOAD_SDK:-/opt/ps5-payload-sdk}
  "$sdk/bin/prospero-clang" -std=c11 -Os -Wall -Wextra -Werror -Wl,--build-id=none \
    -o launch.elf launch.c -lSceSystemService -lSceUserService &&
  "$sdk/bin/prospero-strip" launch.elf'
ls -l launch.elf
