"""Cameras as Blender sees them, to check ours against. Writes tests/fixtures/blender-cameras.json.

    blender --background --factory-startup --python tests/fixtures.blender.py
"""

import json
import random
import sys
from math import radians
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Vector

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root.parent / "connectors" / "blender"))
from camera import pose  # noqa: E402

random.seed(4)
scene = bpy.context.scene
data = bpy.data.cameras.new("Test")
camera = bpy.data.objects.new("Test", data)
scene.collection.objects.link(camera)
scene.camera = camera

CASES = [
    # name, type, lens or scale, shift, rotation, resolution
    ("eye level", "PERSP", 35, (0, 0), (90, 0, 20), (1600, 1000)),
    ("two-point, shifted up", "PERSP", 24, (0, 0.25), (90, 0, -35), (1600, 1000)),
    ("long lens, portrait", "PERSP", 120, (0.1, -0.05), (70, 0, 140), (900, 1400)),
    ("rolled", "PERSP", 50, (0, 0), (60, 25, 75), (1920, 1080)),
    ("plan", "ORTHO", 40, (0, 0), (0, 0, 0), (1600, 1000)),
    ("axonometric, shifted", "ORTHO", 30, (0.2, 0.1), (55, 0, 45), (1000, 1000)),
]

out = []
for name, kind, size, shift, turn, (w, h) in CASES:
    data.type = kind
    data.lens = size
    data.ortho_scale = size
    data.shift_x, data.shift_y = shift
    camera.rotation_euler = Euler([radians(a) for a in turn])
    camera.location = (12.4, -30.1, 1.7) if kind == "PERSP" else (3, 4, 60)
    scene.render.resolution_x, scene.render.resolution_y = w, h
    bpy.context.view_layer.update()
    window = camera.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=w, y=h)
    view = camera.matrix_world.inverted()
    points = []
    while len(points) < 12:
        p = camera.matrix_world @ Vector((random.uniform(-9, 9), random.uniform(-9, 9), -random.uniform(5, 60)))
        x, y, _ = world_to_camera_view(scene, camera, p)
        points.append({"world": list(p), "pixel": [x * w, (1 - y) * h]})
    out.append({"name": name, "size": [w, h], "pose": pose([list(r) for r in view], [list(r) for r in window]), "points": points})

(root / "fixtures").mkdir(exist_ok=True)
(root / "fixtures" / "blender-cameras.json").write_text(json.dumps({"blender": bpy.app.version_string, "cameras": out}, indent=1) + "\n")
