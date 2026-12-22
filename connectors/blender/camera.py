# SPDX-License-Identifier: Apache-2.0
"""Blender's view matrices as a Markup pose. Plain Python, no bpy."""

from math import atan, degrees, sqrt


def _unit(v):
    n = sqrt(sum(c * c for c in v)) or 1.0
    return [c / n for c in v]


def pose(view, window, distance=None):
    """`view` is world to camera and `window` is the projection, both as rows, as Blender gives them."""
    right, up, back = (list(view[r][:3]) for r in range(3))
    # A camera object can be scaled; its axes then are too.
    sizes = [sqrt(sum(c * c for c in axis)) or 1.0 for axis in (right, up, back)]
    offset = [view[r][3] / sizes[r] for r in range(3)]
    right, up, back = (_unit(a) for a in (right, up, back))
    position = [-(right[i] * offset[0] + up[i] * offset[1] + back[i] * offset[2]) for i in range(3)]

    out = {
        "position": position,
        "forward": [-c for c in back],
        "up": up,
        "aspect": window[1][1] / window[0][0],
    }
    if window[3][3] == 0:
        out["projection"] = "perspective"
        out["fov_deg"] = degrees(2 * atan(1 / window[1][1]))
        out["shift"] = [window[0][2], window[1][2]]
    else:
        out["projection"] = "parallel"
        out["height"] = 2 / window[1][1]
        out["shift"] = [-window[0][3], -window[1][3]]
    if distance:
        out["distance"] = distance
    return out
