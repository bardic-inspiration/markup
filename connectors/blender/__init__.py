# SPDX-License-Identifier: Apache-2.0
"""Markup for Blender: the viewport camera drives Markup's, and the model can be sent across."""

import os
import tempfile
from pathlib import Path

import bpy

from .camera import pose
from .link import Link, NotRunning

bl_info = {
    "name": "Markup",
    "author": "Markup contributors",
    "version": (0, 1, 0),
    "blender": (4, 0, 0),
    "location": "3D Viewport > Sidebar > Markup",
    "description": "Sketch over your viewport in Markup",
    "category": "3D View",
}

# Blender's world as it is. The glTF exporter writes these same units, so camera and model agree.
CONVENTION = {"up": "Z", "handedness": "right", "scale": 1}


class State:
    link = None
    handler = None
    #: Last matrices sent, per viewport. A viewport that changes becomes the one Markup follows.
    seen = {}
    sending = False
    message = ""


def rows(m):
    return [[float(v) for v in row] for row in m]


def camera_of(context):
    space, region3d = context.space_data, context.region_data
    view, window = rows(region3d.view_matrix), rows(region3d.window_matrix)
    kind = region3d.view_perspective
    raw = {"view_matrix": view, "window_matrix": window, "view_perspective": kind, "lens": space.lens}
    if kind == "CAMERA" and space.camera:
        data = space.camera.data
        raw["camera"] = {
            "name": space.camera.name,
            "lens": data.lens,
            "sensor_width": data.sensor_width,
            "sensor_height": data.sensor_height,
            "sensor_fit": data.sensor_fit,
            "shift": [data.shift_x, data.shift_y],
        }
    distance = None if kind == "CAMERA" else region3d.view_distance
    return {**pose(view, window, distance), "scene": context.scene.name, "raw": raw}


def on_draw():
    """Runs whenever a viewport redraws, which is exactly when its camera may have moved."""
    context, link = bpy.context, State.link
    if not link or not link.open or not context.region_data:
        return
    r = context.region_data
    now = (tuple(map(tuple, r.view_matrix)), tuple(map(tuple, r.window_matrix)))
    key = r.as_pointer()
    if State.seen.get(key) != now:
        State.seen[key] = now
        link.pose(camera_of(context))


def redraw():
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == "VIEW_3D":
                area.tag_redraw()


def watch():
    """Threads can't touch the interface, so check on them now and then."""
    link = State.link
    if not link:
        return None
    if link.problem and link.problem != State.message:
        State.message = link.problem
        redraw()
    if not link.open:
        disconnect(keep_message=True)
        return None
    if State.sending is None:  # Set by the answer to a model.
        State.sending = False
        redraw()
    return 0.4


def connect():
    State.link = Link("Blender", CONVENTION)
    State.seen.clear()
    State.message = ""
    State.handler = bpy.types.SpaceView3D.draw_handler_add(on_draw, (), "WINDOW", "POST_PIXEL")
    bpy.app.timers.register(watch, first_interval=0.4, persistent=True)
    redraw()


def disconnect(keep_message=False):
    if State.handler:
        bpy.types.SpaceView3D.draw_handler_remove(State.handler, "WINDOW")
    if State.link:
        State.link.close()
    State.link = State.handler = None
    State.sending = False
    if not keep_message:
        State.message = ""
    redraw()


class MARKUP_OT_connect(bpy.types.Operator):
    bl_idname = "markup.connect"
    bl_label = "Connect to Markup"
    bl_description = "Let Markup's camera follow this viewport"

    def execute(self, context):
        if State.link:
            disconnect()
            return {"FINISHED"}
        try:
            connect()
        except NotRunning as e:
            self.report({"ERROR"}, str(e))
            return {"CANCELLED"}
        return {"FINISHED"}


class MARKUP_OT_send_model(bpy.types.Operator):
    bl_idname = "markup.send_model"
    bl_label = "Send model"
    bl_description = "Show everything visible in this scene in Markup. Sending again replaces it"

    @classmethod
    def poll(cls, context):
        return bool(State.link and State.link.open and not State.sending)

    def execute(self, context):
        name = Path(bpy.data.filepath).stem or context.scene.name
        handle, path = tempfile.mkstemp(prefix="markup-", suffix=".glb")
        os.close(handle)
        try:
            bpy.ops.export_scene.gltf(
                filepath=path,
                export_format="GLB",
                use_visible=True,
                use_active_scene=True,
                export_apply=True,
                export_yup=True,
                export_materials="NONE",
                export_animations=False,
            )
        except RuntimeError as e:
            os.unlink(path)
            self.report({"ERROR"}, f"The model could not be exported: {e}")
            return {"CANCELLED"}

        link = State.link

        def done(error):
            os.unlink(path)
            if error:
                link.problem = error
            State.sending = None

        State.sending = True
        State.message = ""
        link.request({"type": "model", "path": path, "name": name}, done)
        return {"FINISHED"}


class MARKUP_PT_panel(bpy.types.Panel):
    bl_label = "Markup"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Markup"

    def draw(self, context):
        column = self.layout.column()
        on = bool(State.link)
        column.operator("markup.connect", text="Disconnect" if on else "Connect", depress=on)
        row = column.row()
        row.enabled = on and not State.sending
        row.operator("markup.send_model", text="Sending…" if State.sending else "Send model")
        if State.message:
            column.label(text=State.message, icon="INFO")


CLASSES = (MARKUP_OT_connect, MARKUP_OT_send_model, MARKUP_PT_panel)


def register():
    for c in CLASSES:
        bpy.utils.register_class(c)


def unregister():
    disconnect()
    for c in reversed(CLASSES):
        bpy.utils.unregister_class(c)
