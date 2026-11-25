# Shared settings of the visual-check scripts (source it; see specs/029-canvas-parity/README.md).
# Where throwaway engine homes, profiles and captures go (never inside the repo).
export ZV_DIR="${ZV_DIR:-${TMPDIR:-/tmp}/zorel-visual}"
# The secret of the throwaway engine (it only listens on 127.0.0.1 and holds no real data).
export ZV_TOKEN="${ZV_TOKEN:-visualcheck0123456789abcdef0123456789abcdef0123456789ab}"
# Where the app's window goes (screen pixels, top-left) and its size: the frames are 1200x800. The defaults put it on
# the main display (1440x900 at 0,0; agent-desktop list-displays); set ZV_X/ZV_Y to use another display. A window point
# is a frame pixel, so a click at ZV_X+x, ZV_Y+y hits the frame's (x, y); captures of a Retina display are 2x.
export ZV_X="${ZV_X:-120}"
export ZV_Y="${ZV_Y:-50}"
export ZV_REPO="${ZV_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)}"
mkdir -p "$ZV_DIR"
