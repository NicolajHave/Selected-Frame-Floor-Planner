"""
Wall screens in a steel frame: a digital screen, upright, set in a stainless
steel surround and hung straight on the wall. Three sizes, by the screen's
diagonal: 55", 65" and 75".

There is no drawing of these yet: the screen's own size is that of a 16:9
panel of its diagonal, and the surround (a 40 mm frame, 90 mm deep in all)
is taken from the photo of one in a shop. The wall is at +Y; the screen
faces the room at -Y. The model's bottom is the frame's bottom edge: the
catalog hangs it at its height above the floor.
"""

from common import box

FRAME = 40      # the steel surround, seen from the front
DEPTH = 90      # wall to the front of the frame
GLASS_BACK = 6  # the screen sits this far behind the frame's front edge

# Upright 16:9 panels: (width, height) of the picture, mm.
PANELS = {
    55: (685, 1218),
    65: (809, 1439),
    75: (934, 1660),
}


def size(inches):
    """Width, depth and height of the whole framed screen, mm."""
    w, h = PANELS[inches]
    return (w + 2 * FRAME, DEPTH, h + 2 * FRAME)


def wall_screen(inches):
    w, h = PANELS[inches]
    W, D, H = size(inches)
    wall = D / 2
    front = -D / 2
    # The surround: four steel sides, mitred in looks by a small bevel.
    box('frame.left', (FRAME, D, H), (-W / 2 + FRAME / 2, 0, H / 2), mat='steel', bevel=1.2)
    box('frame.right', (FRAME, D, H), (W / 2 - FRAME / 2, 0, H / 2), mat='steel', bevel=1.2)
    box('frame.bottom', (w, D, FRAME), (0, 0, FRAME / 2), mat='steel', bevel=1.2)
    box('frame.top', (w, D, FRAME), (0, 0, H - FRAME / 2), mat='steel', bevel=1.2)
    # The back box that carries the screen, a little smaller than the frame.
    box('back', (w + 8, D - GLASS_BACK - 6, h + 8), (0, wall - (D - GLASS_BACK - 6) / 2, H / 2), mat='steel_dark', bevel=0)
    # The screen itself, set just behind the frame's front edge.
    box('glass', (w, 4, h), (0, front + GLASS_BACK + 2, H / 2), mat='screen', bevel=0)
