"""
Front hang: an arm that hooks onto the slotted sidehang bar of a wall unit
and reaches into the room, so garments hang facing the customer.

There is no drawing of it yet: it is modelled after the photo of one in a
shop. The origin is where it meets the bar: the middle of the bar's front
face, at the bar's centre height. The wall is at +Y, the room at -Y.
"""

from common import box

ID = 'front-hang'

REACH = 320     # from the bar's front face into the room
ARM_W = 12      # across
ARM_H = 26      # the arm is a flat bar on edge
PLATE_W = 44    # the plate that sits against the bar
BAR_H = 40      # the sidehang bar it hooks over
BAR_D = 40


def build():
    # The plate against the bar's front, and the lip that hooks over its top.
    box('plate', (PLATE_W, 4, BAR_H + 24), (0, -2, -6), mat='steel', bevel=0.8)
    box('lip', (PLATE_W, BAR_D + 4, 4), (0, BAR_D / 2 - 2, BAR_H / 2 + 2), mat='steel', bevel=0.8)
    box('lip.back', (PLATE_W, 4, 14), (0, BAR_D + 2, BAR_H / 2 - 5), mat='steel', bevel=0.8)
    # The arm, level, with an upturned end so hangers stay on.
    box('arm', (ARM_W, REACH, ARM_H), (0, -4 - REACH / 2, -4), mat='steel', bevel=0.8)
    box('arm.end', (ARM_W, 6, ARM_H + 16), (0, -4 - REACH + 3, 4), mat='steel', bevel=0.8)
    # The notches the hangers sit in, as dark marks along its top.
    n = 7
    for i in range(n):
        y = -40 - i * (REACH - 80) / (n - 1)
        box(f'notch{i}', (ARM_W - 2, 5, 2), (0, y, -4 + ARM_H / 2 + 0.5), mat='steel_dark', bevel=0)
