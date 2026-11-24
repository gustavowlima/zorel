# Shared settings of the visual-check scripts (source it; see specs/029-canvas-parity/README.md).
# Where throwaway engine homes, profiles and captures go (never inside the repo).
export ZV_DIR="${ZV_DIR:-${TMPDIR:-/tmp}/zorel-visual}"
# The secret of the throwaway engine (it only listens on 127.0.0.1 and holds no real data).
export ZV_TOKEN="${ZV_TOKEN:-visualcheck0123456789abcdef0123456789abcdef0123456789ab}"
# Where the app's window goes (screen pixels, top-left) and its size: the frames are 1200x800. Pick a display that is
# not the one you work on (agent-desktop list-displays); the defaults suit a second display to the left of the main one.
export ZV_X="${ZV_X:--1720}"
export ZV_Y="${ZV_Y:-120}"
export ZV_REPO="${ZV_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)}"
mkdir -p "$ZV_DIR"
