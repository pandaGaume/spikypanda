"""
HELIOS lunar base: a procedural model of the base shown in
figures/helios-autonomous-habitat-status.fr.webp.

Run inside Blender (5.0 tested), in a new file:
    exec(compile(open(path).read(), path, "exec"))
or  blender --python build_helios_base.py

Everything is built from code, in metres, with no external asset. The scene is
an illustration: sizes and positions are read off the picture, not off an
engineering drawing. Re-running the script replaces what it built before
(objects tagged with the custom property "helios").

Layout (x to the east, y to the north, the terrace at z = 0):
    solar field      north-west        habitat modules + greenhouse dome   west
    control building centre            ECLSS deck (CO2, Sabatier, electrolysis) east
    storage tanks    south of centre   Shackleton rim                      north-east

Two levels of detail, from the same layout:
    low   few polygons: coarse terrain, round parts with few sides, no fittings,
          no ladders, no dome struts. For real-time use.
    high  the same base with the equipment detailed: flanges and bolts, nozzles,
          insulation bands, thermowells, the cell stack of the electrolyser, the
          blower of the CO2 column, access platforms, valves, a compressor skid.
Choose it with the variable HELIOS_DETAIL set before exec, the environment
variable of the same name, or `blender --python build_helios_base.py -- low`.
"""

import math
import os
import random
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector, noise

SEED = 11
TAG = "helios"


def _detail():
    if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 1:
        return sys.argv[sys.argv.index("--") + 1]
    return globals().get("HELIOS_DETAIL") or os.environ.get("HELIOS_DETAIL") or "high"


DETAIL = str(_detail()).lower()
HIGH = DETAIL != "low"


def S(n):
    """Number of sides of a round part at the current level of detail."""
    return n if HIGH else max(5, int(n * 0.4))

# --------------------------------------------------------------------------
# geometry helpers
# --------------------------------------------------------------------------


def smoothstep(a, b, x):
    if a == b:
        return 0.0 if x < a else 1.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def purge():
    scene = bpy.context.scene
    names = sorted(o.name for o in scene.objects)
    if names == ["Camera", "Cube", "Light"]:  # the untouched startup scene
        for o in list(scene.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    for o in [o for o in bpy.data.objects if o.get(TAG)]:
        bpy.data.objects.remove(o, do_unlink=True)
    for c in [c for c in bpy.data.collections if c.name.startswith("HELIOS_")]:
        bpy.data.collections.remove(c)
    for block in (bpy.data.meshes, bpy.data.curves, bpy.data.lights, bpy.data.cameras):
        for d in [d for d in block if d.users == 0]:
            block.remove(d)


def collection(name):
    full = "HELIOS_" + name
    coll = bpy.data.collections.get(full)
    if coll is None:
        coll = bpy.data.collections.new(full)
        bpy.context.scene.collection.children.link(coll)
    return coll


def finish(name, bm, mat, coll, smooth=False, loc=(0, 0, 0), yaw=0.0):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
        if hasattr(mesh, "set_sharp_from_angle"):
            mesh.set_sharp_from_angle(angle=math.radians(40))
    ob = bpy.data.objects.new(name, mesh)
    ob[TAG] = True
    ob.location = loc
    ob.rotation_euler = (0, 0, yaw)
    if mat is not None:
        mesh.materials.append(mat)
    coll.objects.link(ob)
    return ob


def add_box(bm, size, loc, rot=(0, 0, 0)):
    m = Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=m)


def add_cyl(bm, radius, depth, loc, rot=(0, 0, 0), seg=24, radius2=None):
    m = Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4()
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=S(seg), radius1=radius, radius2=radius if radius2 is None else radius2, depth=depth, matrix=m
    )


def add_sphere(bm, radius, loc, scale=(1, 1, 1), seg=24):
    m = Matrix.Translation(Vector(loc)) @ Matrix.Diagonal((*scale, 1.0))
    bmesh.ops.create_uvsphere(bm, u_segments=S(seg), v_segments=max(3, S(seg) // 2), radius=radius, matrix=m)


def add_pipe(bm, p0, p1, radius, seg=10):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    if d.length < 1e-6:
        return
    m = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=max(4, S(seg)), radius1=radius, radius2=radius, depth=d.length, matrix=m)


def add_run(bm, points, radius, seg=10):
    """A pipe through several points, with a ball at each elbow."""
    for a, b in zip(points, points[1:]):
        add_pipe(bm, a, b, radius, seg)
    if HIGH:
        for p in points[1:-1]:
            add_sphere(bm, radius * 1.15, p, seg=10)


def add_flange(bm, center, axis, radius, bolts=8):
    """A pipe flange facing `axis`, with its circle of bolts."""
    c = Vector(center)
    q = Vector(axis).normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=radius * 1.5, radius2=radius * 1.5, depth=0.08, matrix=Matrix.Translation(c) @ q)
    for k in range(bolts):
        a = k * 2 * math.pi / bolts
        p = c + q @ Vector((math.cos(a) * radius * 1.28, math.sin(a) * radius * 1.28, 0.0))
        bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=radius * 0.1, radius2=radius * 0.1, depth=0.16, matrix=Matrix.Translation(p) @ q)


def add_valve(body, wheel, at, along=(1, 0, 0), size=0.2):
    """A gate valve on a line running `along`: body, bonnet and handwheel."""
    p = Vector(at)
    a = Vector(along).normalized()
    add_pipe(body, p - a * size * 1.6, p + a * size * 1.6, size * 1.25, seg=12)
    add_flange(body, p - a * size * 1.6, -a, size, bolts=6)
    add_flange(body, p + a * size * 1.6, a, size, bolts=6)
    add_pipe(body, p, p + Vector((0, 0, size * 3.2)), size * 0.45, seg=8)
    add_cyl(wheel, size * 1.7, 0.04, p + Vector((0, 0, size * 3.3)), seg=16)
    add_cyl(wheel, size * 0.3, 0.12, p + Vector((0, 0, size * 3.3)), seg=8)


def add_ladder(bm, foot, height, facing=(0, -1), width=0.55):
    if not HIGH:
        return
    fx, fy = facing
    sx, sy = -fy, fx  # sideways
    x, y, z = foot
    for s in (-1, 1):
        add_pipe(bm, (x + s * sx * width / 2, y + s * sy * width / 2, z), (x + s * sx * width / 2, y + s * sy * width / 2, z + height), 0.035, seg=6)
    for k in range(1, int(height / 0.35)):
        zz = z + k * 0.35
        add_pipe(bm, (x - sx * width / 2, y - sy * width / 2, zz), (x + sx * width / 2, y + sy * width / 2, zz), 0.022, seg=5)


def add_railing(bm, corners, z, height=1.1, step=3.0):
    if not HIGH:
        step = 1e9  # one post per corner
    n = len(corners)
    for i in range(n):
        a, b = Vector((*corners[i], z)), Vector((*corners[(i + 1) % n], z))
        count = max(1, round((b - a).length / step))
        for k in range(count):
            p = a.lerp(b, k / count)
            add_box(bm, (0.08, 0.08, height), (p.x, p.y, z + height / 2))
        for h in (height * 0.5, height):
            add_pipe(bm, a + Vector((0, 0, h)), b + Vector((0, 0, h)), 0.04, seg=6)


def box(name, size, loc, mat, coll, rot=(0, 0, 0)):
    bm = bmesh.new()
    add_box(bm, size, (0, 0, 0), rot)
    return finish(name, bm, mat, coll, loc=loc)


def label(text, loc, size, mat, coll, yaw=0.0):
    curve = bpy.data.curves.new("Label_" + text, type="FONT")
    curve.body = text
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = 0.02
    ob = bpy.data.objects.new("Label_" + text, curve)
    ob[TAG] = True
    ob.location = loc
    ob.rotation_euler = (math.pi / 2, 0, yaw)
    if hasattr(ob, "visible_shadow"):
        ob.visible_shadow = False  # a flat label in front of a round hull would shadow it and read double
    curve.materials.append(mat)
    coll.objects.link(ob)
    return ob


def to_world(origin, yaw, local):
    return Vector(origin) + Matrix.Rotation(yaw, 4, "Z") @ Vector(local)


# --------------------------------------------------------------------------
# materials
# --------------------------------------------------------------------------


def material(name, color, metallic=0.0, roughness=0.5, emission=None, strength=0.0, alpha=1.0):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        bpy.data.materials.remove(mat)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    if alpha < 1.0:
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
        else:
            mat.blend_method = "BLEND"
    mat.diffuse_color = (*color, alpha)
    return mat


def _bsdf(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def hull_material(name, color, panel=1.6):
    """Painted metal with panel seams and uneven wear."""
    mat = material(name, color, metallic=0.55, roughness=0.42)
    nt = mat.node_tree
    bsdf = _bsdf(mat)
    try:
        coord = nt.nodes.new("ShaderNodeTexCoord")
        brick = nt.nodes.new("ShaderNodeTexBrick")
        brick.inputs["Scale"].default_value = 1.0 / panel
        brick.inputs["Mortar Size"].default_value = 0.012
        brick.inputs["Color1"].default_value = (1, 1, 1, 1)
        brick.inputs["Color2"].default_value = (1, 1, 1, 1)
        brick.inputs["Mortar"].default_value = (0, 0, 0, 1)
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.35
        wear = nt.nodes.new("ShaderNodeTexNoise")
        wear.inputs["Scale"].default_value = 0.9
        wear.inputs["Detail"].default_value = 6.0
        rough = nt.nodes.new("ShaderNodeMapRange")
        rough.inputs["To Min"].default_value = 0.3
        rough.inputs["To Max"].default_value = 0.62
        nt.links.new(coord.outputs["Object"], brick.inputs["Vector"])
        nt.links.new(coord.outputs["Object"], wear.inputs["Vector"])
        nt.links.new(brick.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        nt.links.new(wear.outputs[0], rough.inputs["Value"])
        nt.links.new(rough.outputs[0], bsdf.inputs["Roughness"])
    except Exception as exc:  # node names differ between versions: keep the plain material
        print("hull material left plain:", exc)
    return mat


def grid_material(name, cell, line, scale, metallic, roughness):
    """A dark panel divided by thin lines: solar cells, radiator fins."""
    mat = material(name, cell, metallic=metallic, roughness=roughness)
    nt = mat.node_tree
    try:
        coord = nt.nodes.new("ShaderNodeTexCoord")
        brick = nt.nodes.new("ShaderNodeTexBrick")
        brick.offset = 0.0
        brick.inputs["Scale"].default_value = scale
        brick.inputs["Brick Width"].default_value = 0.5
        brick.inputs["Row Height"].default_value = 0.5
        brick.inputs["Mortar Size"].default_value = 0.025
        brick.inputs["Color1"].default_value = (*cell, 1)
        brick.inputs["Color2"].default_value = (cell[0] * 1.5, cell[1] * 1.5, cell[2] * 1.3, 1)
        brick.inputs["Mortar"].default_value = (*line, 1)
        nt.links.new(coord.outputs["Object"], brick.inputs["Vector"])
        nt.links.new(brick.outputs["Color"], _bsdf(mat).inputs["Base Color"])
    except Exception as exc:
        print("grid material left plain:", exc)
    return mat


def regolith_material(name="Regolith", dark=(0.045, 0.045, 0.05), light=(0.36, 0.36, 0.37), tracks=None):
    """Regolith. With `tracks` (the image of paint_tracks), the wheel ruts are part of the soil."""
    mat = material(name, (0.16, 0.16, 0.17), roughness=0.95)
    nt = mat.node_tree
    bsdf = _bsdf(mat)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    big = nt.nodes.new("ShaderNodeTexNoise")
    big.inputs["Scale"].default_value = 0.11
    big.inputs["Detail"].default_value = 9.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*dark, 1)
    ramp.color_ramp.elements[1].color = (*light, 1)
    grain = nt.nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 2.2
    grain.inputs["Detail"].default_value = 12.0
    pocks = nt.nodes.new("ShaderNodeTexVoronoi")
    pocks.inputs["Scale"].default_value = 0.45
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 1.0
    for n in (big, grain, pocks):
        nt.links.new(coord.outputs["Object"], n.inputs["Vector"])
    nt.links.new(big.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(grain.outputs[0], add.inputs[0])
    nt.links.new(pocks.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    if tracks is not None:
        x0, x1, y0, y1 = TRACK_BOX
        mapping = nt.nodes.new("ShaderNodeMapping")  # metres on the ground -> 0..1 over the image
        mapping.inputs["Scale"].default_value = (1.0 / (x1 - x0), 1.0 / (y1 - y0), 1.0)
        mapping.inputs["Location"].default_value = (-x0 / (x1 - x0), -y0 / (y1 - y0), 0.0)
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = tracks
        tex.extension = "CLIP"
        tex.interpolation = "Cubic"
        fade = nt.nodes.new("ShaderNodeMath")  # 1 away from a rut, 0.5 at its centre
        fade.operation = "MULTIPLY_ADD"
        fade.inputs[1].default_value = -0.5
        fade.inputs[2].default_value = 1.0
        darken = nt.nodes.new("ShaderNodeVectorMath")
        darken.operation = "SCALE"
        press = nt.nodes.new("ShaderNodeBump")  # the wheel pressed the soil in
        press.invert = True
        press.inputs["Strength"].default_value = 1.0
        press.inputs["Distance"].default_value = 0.15
        nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], fade.inputs[0])
        nt.links.new(ramp.outputs["Color"], darken.inputs[0])
        nt.links.new(fade.outputs[0], darken.inputs["Scale"])
        nt.links.new(darken.outputs[0], bsdf.inputs["Base Color"])
        nt.links.new(tex.outputs["Color"], press.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], press.inputs["Normal"])
        nt.links.new(press.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def earth_material():
    mat = material("Earth", (0.05, 0.15, 0.5), emission=(0.1, 0.28, 0.85), strength=1.2)
    nt = mat.node_tree
    try:
        clouds = nt.nodes.new("ShaderNodeTexNoise")
        clouds.inputs["Scale"].default_value = 3.5
        clouds.inputs["Detail"].default_value = 8.0
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.45
        ramp.color_ramp.elements[0].color = (0.03, 0.16, 0.6, 1)
        ramp.color_ramp.elements[1].position = 0.62
        ramp.color_ramp.elements[1].color = (0.85, 0.9, 0.95, 1)
        nt.links.new(clouds.outputs[0], ramp.inputs[0])
        nt.links.new(ramp.outputs["Color"], _bsdf(mat).inputs["Emission Color"])
        nt.links.new(ramp.outputs["Color"], _bsdf(mat).inputs["Base Color"])
    except Exception as exc:
        print("earth material left plain:", exc)
    return mat


# --------------------------------------------------------------------------
# terrain
# --------------------------------------------------------------------------

FLAT_C = (-5.0, 8.0)
FLAT_R = (140.0, 95.0)
CRATER_C = (215.0, 250.0)
CRATER_R = 180.0
TX0, TX1, TY0, TY1 = -300.0, 420.0, -170.0, 470.0
TSTEP = 2.0 if HIGH else 8.0  # size of a terrain cell, in metres
POCKS = []  # small impact craters: (x, y, radius, depth)


def terrace(x, y):
    """Below 1 on the terrace, above 1 away from it."""
    return math.hypot((x - FLAT_C[0]) / FLAT_R[0], (y - FLAT_C[1]) / FLAT_R[1])


def ground_z(x, y):
    """Height of the regolith: a flat terrace, hills around it, the crater to the north-east."""
    d = terrace(x, y)
    out = smoothstep(1.0, 1.45, d)

    hills = noise.fractal(Vector((x * 0.006, y * 0.006, 3.1)), 1.0, 2.0, 5) * 14.0
    rough = noise.fractal(Vector((x * 0.05, y * 0.05, 7.7)), 1.0, 2.1, 4) * 1.6
    fine = noise.noise(Vector((x * 0.12, y * 0.12, 1.3))) * 0.05

    ridge = 70.0 * smoothstep(110.0, 300.0, y) * smoothstep(120.0, -60.0, x)
    ridge *= 0.75 + 0.25 * noise.noise(Vector((x * 0.015, y * 0.015, 9.0)))
    front = -6.0 * smoothstep(-70.0, -150.0, y)  # the ground falls away toward the viewer

    r = math.hypot(x - CRATER_C[0], y - CRATER_C[1])
    bowl = -95.0 * smoothstep(CRATER_R, CRATER_R * 0.35, r)
    rim = 16.0 * math.exp(-(((r - CRATER_R) / 26.0) ** 2))

    z = out * (hills + rough + ridge + front) + fine
    z += (bowl + rim) * smoothstep(0.9, 1.3, d)
    for px, py, pr, pd in POCKS:
        dx = x - px
        if abs(dx) > pr * 1.7:
            continue
        dy = y - py
        if abs(dy) > pr * 1.7:
            continue
        q = math.hypot(dx, dy) / pr
        if q < 1.0:
            z -= pd * (1.0 - q * q)
        z += pd * 0.22 * math.exp(-(((q - 1.0) / 0.28) ** 2))
    return z


def mesh_z(x, y):
    """Height of the terrain mesh under (x, y): the grid, interpolated."""
    fx, fy = (x - TX0) / TSTEP, (y - TY0) / TSTEP
    i, j = math.floor(fx), math.floor(fy)
    u, v = fx - i, fy - j
    xa, ya = TX0 + i * TSTEP, TY0 + j * TSTEP
    z00, z10 = ground_z(xa, ya), ground_z(xa + TSTEP, ya)
    z01, z11 = ground_z(xa, ya + TSTEP), ground_z(xa + TSTEP, ya + TSTEP)
    return (z00 * (1 - u) + z10 * u) * (1 - v) + (z01 * (1 - u) + z11 * u) * v


def make_pocks(rng):
    POCKS.clear()
    while len(POCKS) < 46:
        x, y = rng.uniform(-240, 330), rng.uniform(-150, 330)
        d = terrace(x, y)
        if d < 1.02:
            continue
        r = rng.uniform(5.0, 15.0) * (1.0 if d > 1.3 else 0.7)
        POCKS.append((x, y, r, r * rng.uniform(0.14, 0.22)))
    # a few shallow ones on the edge of the terrace, where nothing is built
    for x, y, r in ((-70.0, -48.0, 6.0), (78.0, -46.0, 7.5), (104.0, -4.0, 5.0), (-104.0, -22.0, 5.5), (30.0, -68.0, 4.5)):
        POCKS.append((x, y, r, r * 0.12))


def build_terrain(coll, mat):
    nx, ny = int((TX1 - TX0) / TSTEP) + 1, int((TY1 - TY0) / TSTEP) + 1
    bm = bmesh.new()
    rows = []
    for j in range(ny):
        y = TY0 + j * TSTEP
        rows.append([bm.verts.new((TX0 + i * TSTEP, y, ground_z(TX0 + i * TSTEP, y))) for i in range(nx)])
    for j in range(ny - 1):
        a, b = rows[j], rows[j + 1]
        for i in range(nx - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    return finish("Terrain", bm, mat, coll, smooth=True)


def add_rock(bm, rng, x, y, size, subdiv=2):
    centre = Vector((x, y, mesh_z(x, y) + size * 0.22))
    m = (
        Matrix.Translation(centre)
        @ Euler((rng.uniform(0, 3), rng.uniform(0, 3), rng.uniform(0, 3))).to_matrix().to_4x4()
        @ Matrix.Diagonal((size * rng.uniform(0.8, 1.4), size * rng.uniform(0.8, 1.3), size * rng.uniform(0.5, 0.85), 1.0))
    )
    res = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0, matrix=m)
    seed = Vector((rng.uniform(0, 50), rng.uniform(0, 50), rng.uniform(0, 50)))
    for v in res["verts"]:
        n = noise.fractal(v.co * (1.3 / max(size, 0.5)) + seed, 1.0, 2.0, 3)
        v.co += (v.co - centre).normalized() * n * size * 0.28


def build_rocks(coll, mat, rng):
    bm = bmesh.new()
    placed = 0
    while placed < (300 if HIGH else 70):
        x, y = rng.uniform(-260, 330), rng.uniform(-160, 330)
        if terrace(x, y) < 0.84:
            continue
        size = rng.uniform(0.3, 1.3) * (1.8 if (y < -60 and rng.random() < 0.2) else 1.0)
        add_rock(bm, rng, x, y, size if HIGH else size * 1.6, subdiv=2 if HIGH else 1)
        placed += 1
    if HIGH:
        for _ in range(90):  # pebbles on the terrace itself
            x, y = rng.uniform(-110, 110), rng.uniform(-60, 70)
            if terrace(x, y) < 0.95:
                add_rock(bm, rng, x, y, rng.uniform(0.08, 0.28), subdiv=1)
    finish("Rocks", bm, mat, coll, smooth=HIGH)
    bm = bmesh.new()  # the boulders of the foreground
    for x, y, s in (
        (-58.0, -50.0, 4.2), (-50.0, -56.0, 2.6), (-64.0, -44.0, 2.0), (-30.0, -60.0, 3.0), (-22.0, -63.0, 1.6),
        (2.0, -64.0, 1.4), (58.0, -52.0, 4.6), (66.0, -47.0, 2.4), (50.0, -58.0, 2.0), (80.0, -40.0, 3.2), (24.0, -61.0, 2.2),
    ):
        add_rock(bm, rng, x, y, s, subdiv=3 if HIGH else 1)
    finish("Boulders", bm, mat, coll, smooth=HIGH)


def spline(points, step=1.0):
    pts = [Vector((p[0], p[1])) for p in points]
    pts = [pts[0]] + pts + [pts[-1]]
    out = []
    for k in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[k - 1], pts[k], pts[k + 1], pts[k + 2]
        n = max(2, int((p2 - p1).length / step))
        for s in range(n):
            t = s / n
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-2])
    return out


TRACK_BOX = (-125.0, 125.0, -80.0, 35.0)  # x0, x1, y0, y1 of the painted area, in metres
TRACK_RES = 0.06  # metres per pixel


def paint_tracks(paths, gauge=3.2, width=0.6):
    """
    The wheel ruts, as an image laid over the terrace: 1 where a wheel pressed the regolith.

    The ruts belong to the ground. They are not a mesh: the regolith material reads
    this image to darken the soil and to press it in (see regolith_material).
    """
    x0, x1, y0, y1 = TRACK_BOX
    w, h = int((x1 - x0) / TRACK_RES), int((y1 - y0) / TRACK_RES)
    mask = np.zeros((h, w), np.float32)
    edge = width / 2 + 0.12  # the rut fades out over this half-width: a soft edge, no staircase
    rad = int(edge / TRACK_RES) + 2
    oy, ox = np.mgrid[-rad : rad + 1, -rad : rad + 1]
    for points in paths:
        pts = spline(points, step=0.05)
        for k, p in enumerate(pts):
            t = pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]
            if t.length < 1e-9:
                continue
            n = Vector((-t.y, t.x)).normalized()
            for side in (-1, 1):
                c = p + n * side * gauge / 2
                px, py = (c.x - x0) / TRACK_RES, (c.y - y0) / TRACK_RES
                ix, iy = int(px), int(py)
                if ix < rad or iy < rad or ix >= w - rad or iy >= h - rad:
                    continue
                d = np.hypot(ox + ix - px, oy + iy - py) * TRACK_RES
                patch = 0.5 * (1.0 + np.cos(np.pi * np.clip(d / edge, 0.0, 1.0)))
                view = mask[iy - rad : iy + rad + 1, ix - rad : ix + rad + 1]
                np.maximum(view, patch, out=view)
    img = bpy.data.images.get("RoverTracks")
    if img is not None:
        bpy.data.images.remove(img)
    img = bpy.data.images.new("RoverTracks", w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    rgba = np.empty((h, w, 4), np.float32)
    rgba[..., 0:3] = mask[..., None]
    rgba[..., 3] = 1.0
    img.pixels.foreach_set(rgba.ravel())
    img.pack()  # kept inside the .blend
    return img


# --------------------------------------------------------------------------
# the base
# --------------------------------------------------------------------------


def build():
    t_start = time.time()
    rng = random.Random(SEED)
    purge()
    make_pocks(rng)

    M = {
        "hull": hull_material("Hull", (0.72, 0.72, 0.70)),
        "hull_dark": hull_material("HullDark", (0.30, 0.31, 0.33), panel=1.1),
        "frame": material("Frame", (0.20, 0.20, 0.22), metallic=0.8, roughness=0.45),
        "bright": material("BrightSteel", (0.62, 0.63, 0.65), metallic=0.95, roughness=0.25),
        "copper": material("Copper", (0.72, 0.36, 0.16), metallic=1.0, roughness=0.3),
        "beacon_off": material("HandwheelRed", (0.55, 0.06, 0.04), metallic=0.3, roughness=0.5),
        "yellow": material("SafetyYellow", (0.85, 0.52, 0.04), metallic=0.3, roughness=0.5),
        "pad": material("Pad", (0.24, 0.24, 0.25), metallic=0.4, roughness=0.75),
        "solar": grid_material("SolarCell", (0.015, 0.03, 0.14), (0.45, 0.47, 0.5), 0.5, 0.9, 0.2),
        "radiator": grid_material("Radiator", (0.04, 0.05, 0.08), (0.25, 0.27, 0.3), 1.0, 0.7, 0.3),
        "glass": material("DomeGlass", (0.75, 0.88, 0.95), metallic=0.2, roughness=0.04, alpha=0.2),
        "window": material("Window", (0.05, 0.1, 0.2), emission=(0.35, 0.65, 1.0), strength=1.4),
        "warm": material("WarmLight", (1.0, 0.75, 0.4), emission=(1.0, 0.68, 0.32), strength=9.0),
        "beacon": material("Beacon", (1.0, 0.1, 0.05), emission=(1.0, 0.08, 0.04), strength=25.0),
        "plants": material("Plants", (0.05, 0.24, 0.05), roughness=0.9, emission=(0.08, 0.35, 0.06), strength=0.05),
        "soil": material("Soil", (0.10, 0.07, 0.05), roughness=0.95),
        "tire": material("Tire", (0.03, 0.03, 0.03), roughness=0.9),
        "text": material("LabelInk", (0.04, 0.04, 0.05), roughness=0.6),
        "text_light": material("LabelLight", (0.9, 0.9, 0.9), emission=(1, 1, 1), strength=0.6),
        "band_ch4": material("BandCH4", (0.80, 0.33, 0.08), roughness=0.5),
        "band_h2": material("BandH2", (0.10, 0.32, 0.80), roughness=0.5),
        "band_o2": material("BandO2", (0.16, 0.62, 0.18), roughness=0.5),
        "band_h2o": material("BandH2O", (0.10, 0.50, 0.90), roughness=0.5),
        "earth": earth_material(),
    }
    # the paths the rovers drove: the ruts are painted into the soil, not modelled
    tracks = paint_tracks(
        [
            [(96, 18), (86, 12), (76, -6), (74, -24), (62, -34), (46, -34), (30, -32), (10, -30), (-8, -34), (-30, -34), (-56, -30), (-80, -22)],
            [(46, -34), (40, -42), (26, -52), (8, -60), (-10, -70)],
            [(74, -24), (84, -30), (100, -30), (116, -22)],
            [(-80, -22), (-96, -6), (-104, 12), (-112, 26)],
            [(10, -30), (6, -24), (8, -20)],
        ]
    )
    regolith = regolith_material(tracks=tracks)
    rock = regolith_material("Rock")

    c_site = collection("Site")
    c_hab = collection("Habitat")
    c_green = collection("Greenhouse")
    c_ctrl = collection("Control")
    c_eclss = collection("ECLSS")
    c_store = collection("Storage")
    c_power = collection("Power")
    c_comms = collection("Comms")
    c_mob = collection("Mobility")
    c_label = collection("Labels")
    c_light = collection("Lighting")

    build_terrain(c_site, regolith)
    build_rocks(c_site, rock, rng)
    print("terrain in %.1f s" % (time.time() - t_start))
    lamps = []  # (x, y, z) of warm practical lights

    def vessel_h(name, center, radius, length, coll, yaw=0.0):
        """Horizontal vessel along its local x, with dished ends, straps and nozzles."""
        bm = bmesh.new()
        add_cyl(bm, radius, length, (0, 0, 0), rot=(0, math.pi / 2, 0), seg=40)
        for sx in (-1, 1):
            add_sphere(bm, radius, (sx * length / 2, 0, 0), scale=(0.45, 1, 1), seg=40)
        finish(name, bm, M["hull"], coll, smooth=True, loc=center, yaw=yaw)
        if not HIGH:
            return
        bm = bmesh.new()
        for k in (-1, 1):
            add_cyl(bm, radius + 0.05, 0.25, (k * length * 0.43, 0, 0), rot=(0, math.pi / 2, 0), seg=40)
        for k in (-0.22, 0.18):
            add_cyl(bm, 0.28, 0.7, (k * length, 0, radius + 0.25), seg=12)
            add_cyl(bm, 0.4, 0.08, (k * length, 0, radius + 0.6), seg=12)
        finish(name + "_Fittings", bm, M["frame"], coll, smooth=True, loc=center, yaw=yaw)

    def vessel_v(name, base, radius, height, coll):
        """Vertical vessel standing at `base`; returns the height of its top above `base`."""
        zb = radius * 0.4
        bm = bmesh.new()
        add_cyl(bm, radius, height, (0, 0, height / 2 + zb), seg=40)
        for z in (zb, height + zb):
            add_sphere(bm, radius, (0, 0, z), scale=(1, 1, 0.45), seg=40)
        finish(name, bm, M["hull"], coll, smooth=True, loc=base)
        top = height + zb + radius * 0.45
        if not HIGH:
            return top
        bm = bmesh.new()
        add_cyl(bm, radius * 0.85, zb + 0.1, (0, 0, (zb + 0.1) / 2), seg=24)
        add_cyl(bm, 0.25, 0.7, (0, 0, top + 0.2), seg=12)
        add_cyl(bm, 0.36, 0.08, (0, 0, top + 0.55), seg=12)
        add_cyl(bm, radius + 0.04, 0.18, (0, 0, zb + height * 0.2), seg=40)
        finish(name + "_Fittings", bm, M["frame"], coll, smooth=True, loc=base)
        return top

    def deck(name, center, size, top, coll):
        cx, cy = center
        sx, sy = size
        box(name, (sx, sy, 0.3), (cx, cy, top - 0.15), M["pad"], coll)
        bm = bmesh.new()
        nx, ny = max(2, round(sx / 6) + 1), max(2, round(sy / 6) + 1)
        for i in range(nx):
            for j in range(ny):
                x = cx - sx / 2 + 0.4 + i * (sx - 0.8) / (nx - 1)
                y = cy - sy / 2 + 0.4 + j * (sy - 0.8) / (ny - 1)
                add_box(bm, (0.25, 0.25, top - 0.3), (x, y, (top - 0.3) / 2))
                add_box(bm, (0.7, 0.7, 0.08), (x, y, 0.04))
        for y in (cy - sy / 2 + 0.1, cy + sy / 2 - 0.1):
            add_box(bm, (sx, 0.14, 0.35), (cx, y, top - 0.45))
        finish(name + "_Structure", bm, M["frame"], coll)

    # ---- habitat modules (pressurised cylinders on cradles) --------------
    def module(name, center, length, radius=2.6, yaw=0.0, airlock=False, text=None):
        origin = (center[0], center[1], 0.0)
        zc = radius + 0.9
        vessel_h(name, (center[0], center[1], zc), radius, length, c_hab, yaw=yaw)
        bm = bmesh.new()
        for k in range(-1, 2):
            add_cyl(bm, radius + 0.08, 0.35, (k * length / 3.2, 0, zc), rot=(0, math.pi / 2, 0), seg=40)
        finish(name + "_Rings", bm, M["yellow"], c_hab, smooth=True, loc=origin, yaw=yaw)
        bm = bmesh.new()
        for k in (-1, 1):
            add_box(bm, (0.5, radius * 1.7, 0.9), (k * length / 3.0, 0, 0.45))
            add_box(bm, (0.9, radius * 1.9, 0.12), (k * length / 3.0, 0, 0.06))
            add_cyl(bm, radius * 0.42, 0.2, (k * (length / 2 + radius * 0.45), 0, zc), rot=(0, math.pi / 2, 0), seg=20)
        finish(name + "_Cradle", bm, M["frame"], c_hab, loc=origin, yaw=yaw)
        if HIGH:
            bm = bmesh.new()
            for k in range(-2, 3):
                for side in (-1, 1):
                    add_cyl(bm, 0.3, 0.12, (k * length / 6.5 + length / 13, side * radius * 0.845, zc + radius * 0.55), rot=(side * math.radians(57), 0, 0), seg=14)
            finish(name + "_Portholes", bm, M["window"], c_hab, loc=origin, yaw=yaw)
        if airlock:
            xe = length / 2 + radius * 0.45
            bm = bmesh.new()
            add_box(bm, (2.6, 3.4, 3.6), (xe + 0.9, 0, zc - 0.4))
            finish(name + "_Airlock", bm, M["hull"], c_hab, loc=origin, yaw=yaw)
            bm = bmesh.new()
            add_box(bm, (0.12, 1.4, 2.3), (xe + 2.26, 0, zc - 0.9))
            finish(name + "_Door", bm, M["warm"], c_hab, loc=origin, yaw=yaw)
            bm = bmesh.new()
            add_box(bm, (1.6, 2.6, 0.2), (xe + 3.0, 0, zc - 2.15))
            for s in range(7):
                add_box(bm, (0.42, 2.2, 0.2), (xe + 4.0 + s * 0.42, 0, zc - 2.3 - s * 0.26))
            for side in (-1, 1) if HIGH else ():
                add_pipe(bm, (xe + 2.3, side * 1.25, zc - 1.0), (xe + 3.8, side * 1.25, zc - 1.0), 0.04, seg=6)
                add_pipe(bm, (xe + 3.8, side * 1.25, zc - 1.0), (xe + 6.8, side * 1.25, zc - 2.9), 0.04, seg=6)
                add_pipe(bm, (xe + 3.8, side * 1.25, zc - 2.05), (xe + 3.8, side * 1.25, zc - 1.0), 0.04, seg=6)
            finish(name + "_Stairs", bm, M["frame"], c_hab, loc=origin, yaw=yaw)
            lamps.append(tuple(to_world(origin, yaw, (xe + 5.2, 2.6, 2.6))))
        if text:
            label(text, to_world(origin, yaw, (0, -radius - 0.03, zc - 0.15)), radius * 0.42, M["text"], c_label, yaw=yaw)
        return origin

    hab_yaw = math.radians(-16)
    hab_len, hab_r = 17.0, 2.9
    hab_origin = module("HAB-1", (-12.0, -13.0), hab_len, radius=hab_r, yaw=hab_yaw, airlock=True, text="HAB-1")
    module("HAB-2", (-45.0, -3.0), 12.0, radius=2.4, yaw=math.radians(8))
    module("HAB-3", (-33.0, -17.0), 10.0, radius=2.2, yaw=math.radians(-10))
    module("Link_Dome_CTRL", (-6.0, 11.5), 15.0, radius=1.9)
    module("Link_Dome_North", (-16.0, 24.0), 14.0, radius=1.8, yaw=math.radians(35))
    bm = bmesh.new()  # short tunnels between the modules and the dome
    for a, b in (((-39.5, -2.2, 3.3), (-35.5, 1.5, 3.0)), ((-29.0, -15.5, 3.1), (-27.5, -3.5, 3.0)), ((-19.5, -10.5, 3.6), (-21.5, -1.5, 3.0))):
        add_pipe(bm, a, b, 1.25, seg=20)
    finish("Hab_Tunnels", bm, M["hull"], c_hab, smooth=True)
    lamps += [(-22.0, -20.5, 2.6), (-40.0, -23.0, 2.6), (-53.0, -10.0, 2.6)]

    # ---- geodesic domes --------------------------------------------------
    def dome(name, center, radius, subdiv=3):
        cx, cy = center
        base_h = 1.8
        bm = bmesh.new()
        add_cyl(bm, radius + 0.25, base_h, (0, 0, base_h / 2), seg=48)
        finish(name + "_Base", bm, M["hull"], c_green, smooth=True, loc=(cx, cy, 0))
        bm = bmesh.new()
        add_cyl(bm, radius + 0.35, 0.3, (0, 0, base_h - 0.25), seg=48)  # below the top of the base, so only its edge shows
        finish(name + "_Ring", bm, M["yellow"], c_green, smooth=True, loc=(cx, cy, 0))
        bm = bmesh.new()
        add_cyl(bm, radius - 0.1, 0.06, (0, 0, base_h + 0.03), seg=48)
        finish(name + "_Floor", bm, M["pad"], c_green, loc=(cx, cy, 0))
        if not HIGH:
            subdiv = 2
        for suffix, mat in (("_Glass", M["glass"]), ("_Struts", M["frame"])) if HIGH else (("_Glass", M["glass"]),):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.05 * radius], context="VERTS")
            ob = finish(name + suffix, bm, mat, c_green, loc=(cx, cy, base_h))
            if suffix == "_Struts":
                wire = ob.modifiers.new("Struts", "WIREFRAME")
                wire.thickness = 0.13
                wire.use_replace = True
        beds, crops = bmesh.new(), bmesh.new()
        local = random.Random(int(radius * 100))
        for ring, count in ((0.62, 8), (0.3, 4)):
            for k in range(count):
                a = k * 2 * math.pi / count + ring
                bx, by = math.cos(a) * radius * ring, math.sin(a) * radius * ring
                add_box(beds, (radius * 0.34, radius * 0.16, 0.7), (bx, by, 0.35), rot=(0, 0, a + math.pi / 2))
                if not HIGH:  # a green block stands for the crop
                    add_box(crops, (radius * 0.3, radius * 0.13, 0.9), (bx, by, 1.15), rot=(0, 0, a + math.pi / 2))
                for _ in range(9 if HIGH else 0):
                    u, v = local.uniform(-0.15, 0.15) * radius, local.uniform(-0.06, 0.06) * radius
                    px = bx + u * math.cos(a + math.pi / 2) - v * math.sin(a + math.pi / 2)
                    py = by + u * math.sin(a + math.pi / 2) + v * math.cos(a + math.pi / 2)
                    s = local.uniform(0.3, 0.6)
                    m = Matrix.Translation((px, py, 0.7 + s * 0.6)) @ Matrix.Diagonal((s, s, s * 1.3, 1.0))
                    bmesh.ops.create_icosphere(crops, subdivisions=1, radius=1.0, matrix=m)
        finish(name + "_Beds", beds, M["soil"], c_green, loc=(cx, cy, base_h))
        finish(name + "_Crops", crops, M["plants"], c_green, smooth=HIGH, loc=(cx, cy, base_h))
        lamps.append((cx, cy, base_h + radius * 0.55))
        lamps.append((cx + radius * 0.4, cy - radius * 0.4, base_h + radius * 0.35))

    dome("Greenhouse", (-27.0, 6.0), 10.0)
    dome("Dome_North", (3.0, 33.0), 7.5, subdiv=2)

    # ---- control building ------------------------------------------------
    cx, cy, top = 17.0, 11.0, 1.2
    deck("CTRL_Deck", (cx, cy), (24.0, 14.0), top, c_ctrl)
    box("CTRL_Building", (19.0, 10.0, 5.0), (cx, cy + 0.5, top + 2.5), M["hull"], c_ctrl)
    box("CTRL_Roof", (19.6, 10.6, 0.3), (cx, cy + 0.5, top + 5.15), M["hull_dark"], c_ctrl)
    box("CTRL_RoofUnit_A", (5.0, 3.0, 1.2), (cx - 4.0, cy + 1.0, top + 5.9), M["hull_dark"], c_ctrl)
    box("CTRL_RoofUnit_B", (3.0, 2.5, 0.9), (cx + 4.5, cy + 2.0, top + 5.75), M["hull_dark"], c_ctrl)
    bm = bmesh.new()
    for k in range(5):  # south windows
        add_box(bm, (2.3, 0.1, 2.0), (cx - 7.3 + k * 2.75, cy - 4.52, top + 2.9))
    for k in range(3):  # west windows
        add_box(bm, (0.1, 2.3, 2.0), (cx - 9.52, cy - 2.4 + k * 2.9, top + 2.9))
    finish("CTRL_Windows", bm, M["window"], c_ctrl)
    bm = bmesh.new()
    for k in range(5):  # frames and mullions
        x = cx - 7.3 + k * 2.75
        add_box(bm, (2.5, 0.16, 0.12), (x, cy - 4.53, top + 3.95))
        add_box(bm, (2.5, 0.16, 0.12), (x, cy - 4.53, top + 1.85))
        add_box(bm, (0.08, 0.16, 2.0), (x, cy - 4.55, top + 2.9))
    add_box(bm, (1.3, 0.14, 2.3), (cx + 8.4, cy - 4.53, top + 1.15))  # door
    add_pipe(bm, (cx + 7.0, cy + 3.0, top + 5.3), (cx + 7.0, cy + 3.0, top + 9.0), 0.05, seg=6)
    add_pipe(bm, (cx - 8.0, cy + 4.0, top + 5.3), (cx - 8.0, cy + 4.0, top + 7.5), 0.05, seg=6)
    add_cyl(bm, 0.7, 0.25, (cx + 1.0, cy + 3.2, top + 5.6), rot=(math.radians(50), 0, 0.5), seg=16, radius2=0.1)
    finish("CTRL_Trim", bm, M["frame"], c_ctrl)
    bm = bmesh.new()
    add_railing(bm, [(cx - 12, cy - 7), (cx + 12, cy - 7), (cx + 12, cy + 7), (cx - 12, cy + 7)], top)
    for s in range(4):
        add_box(bm, (2.4, 0.45, 0.22), (cx - 3.0, cy - 7.3 - s * 0.45, top - 0.15 - s * 0.3))
    finish("CTRL_Railing", bm, M["yellow"], c_ctrl)
    label("CTRL", (cx + 5.6, cy - 4.57, top + 3.0), 1.5, M["text"], c_label)
    lamps += [(cx - 3.0, cy - 9.8, 2.4), (cx + 12.5, cy - 7.5, 3.4), (cx - 12.5, cy - 7.5, 3.4)]

    # ---- ECLSS deck: CO2 capture, Sabatier reactor, electrolysis ---------
    ex, ey, etop = 50.0, 1.0, 1.4
    deck("ECLSS_Deck", (ex, ey), (40.0, 20.0), etop, c_eclss)
    co2_top = etop + vessel_v("ECLSS_CO2_Capture_C-301", (ex - 15.0, ey + 2.5, etop), 2.4, 6.5, c_eclss)
    vessel_h("ECLSS_Sabatier_R-601", (ex - 4.5, ey - 3.0, etop + 3.3), 2.7, 9.5, c_eclss)
    vessel_h("ECLSS_Electrolysis_E-201", (ex + 9.0, ey - 4.0, etop + 3.0), 2.4, 8.0, c_eclss)
    for k, x in enumerate((ex - 9.0, ex - 3.5, ex + 3.0)):
        vessel_v(f"ECLSS_Vessel_{k + 1}", (x, ey + 4.5, etop), 1.5, 4.2, c_eclss)
    bm = bmesh.new()
    for x in (ex - 8.0, ex - 1.0, ex + 6.0, ex + 12.0):  # saddles under the horizontal vessels
        add_box(bm, (0.6, 4.0, 1.2), (x, ey - 3.5, etop + 0.6))
    for x, y, s in ((ex + 15.5, ey + 3.0, 2.6), (ex + 12.0, ey + 5.0, 2.0), (ex - 17.0, ey - 5.5, 2.2), (ex + 16.5, ey - 6.5, 1.8), (ex + 8.0, ey + 5.5, 1.5)):
        add_box(bm, (s, s * 0.8, s * 0.9), (x, y, etop + s * 0.45))
    finish("ECLSS_Skids", bm, M["hull_dark"], c_eclss)
    bm = bmesh.new()  # radiators at the north edge
    for k in range(4):
        add_box(bm, (5.6, 0.18, 6.0), (ex - 8.5 + k * 6.6, ey + 9.2, etop + 3.6), rot=(math.radians(-22), 0, 0))
    finish("ECLSS_Radiators", bm, M["radiator"], c_eclss)
    bm = bmesh.new()
    for k in range(4):
        x = ex - 8.5 + k * 6.6
        for dx in (-2.9, 2.9):
            add_box(bm, (0.14, 0.3, 6.2), (x + dx, ey + 9.2, etop + 3.6), rot=(math.radians(-22), 0, 0))
        add_pipe(bm, (x, ey + 10.4, etop), (x, ey + 9.6, etop + 2.6), 0.1)
    add_ladder(bm, (ex - 15.0 + 2.44 * 0.66, ey + 2.5 - 2.44 * 0.75, etop), co2_top - etop - 0.8, facing=(0.66, -0.75))
    for x in (ex - 12.0, ex + 2.0, ex + 14.0):  # pipe rack along the south edge of the deck
        add_box(bm, (0.2, 0.2, 1.5), (x, ey - 8.6, etop + 0.75))
        add_box(bm, (0.2, 1.4, 0.15), (x, ey - 8.6, etop + 1.5))
    finish("ECLSS_Steel", bm, M["frame"], c_eclss)
    bm = bmesh.new()  # process piping
    zr = etop + 6.0
    add_run(bm, [(ex - 15.0, ey + 2.5, co2_top + 0.5), (ex - 15.0, ey + 4.5, co2_top + 0.5), (ex - 9.0, ey + 4.5, zr), (ex + 3.0, ey + 4.5, zr)], 0.18)
    add_run(bm, [(ex - 6.6, ey - 3.0, etop + 6.6), (ex - 6.6, ey + 4.5, etop + 6.6), (ex - 6.6, ey + 4.5, zr)], 0.16)
    add_run(bm, [(ex - 2.8, ey - 3.0, etop + 6.6), (ex - 2.8, ey - 3.0, etop + 7.4), (ex + 7.2, ey - 4.0, etop + 7.4), (ex + 7.2, ey - 4.0, etop + 6.0)], 0.16)
    add_run(bm, [(ex + 10.4, ey - 4.0, etop + 6.0), (ex + 10.4, ey - 4.0, etop + 6.8), (ex + 15.5, ey + 3.0, etop + 6.8), (ex + 15.5, ey + 3.0, etop + 2.4)], 0.14)
    for dy, r in ((-0.4, 0.14), (0.0, 0.11), (0.4, 0.11)):
        add_pipe(bm, (ex - 19.0, ey - 8.6 + dy, etop + 1.7), (ex + 19.0, ey - 8.6 + dy, etop + 1.7), r)
    add_run(bm, [(ex - 19.5, ey - 9.5, 0.5), (ex - 19.5, ey - 8.6, 0.5), (ex - 19.0, ey - 8.6, etop + 1.7)], 0.14)
    finish("ECLSS_Piping", bm, M["yellow"], c_eclss, smooth=True)
    bm = bmesh.new()
    add_railing(bm, [(ex - 20, ey - 10), (ex + 20, ey - 10), (ex + 20, ey + 10), (ex - 20, ey + 10)], etop)
    for s in range(5):
        add_box(bm, (2.4, 0.45, 0.2), (ex - 16.0, ey - 10.3 - s * 0.45, etop - 0.15 - s * 0.27))
    finish("ECLSS_Railing", bm, M["yellow"], c_eclss)
    box("ECLSS_Sign", (15.0, 0.12, 1.3), (ex + 6.0, ey - 10.1, 0.7), M["hull_dark"], c_eclss)
    label("CO2", (ex - 15.6, ey + 0.05, etop + 4.6), 1.3, M["text"], c_label)
    label("SABATIER", (ex - 4.5, ey - 5.76, etop + 3.4), 1.15, M["text"], c_label)
    label("ELECTROLYSE", (ex + 9.0, ey - 6.46, etop + 3.1), 0.85, M["text"], c_label)  # Blender's built-in font has no É
    label("ECLSS - HELIOS", (ex + 6.0, ey - 10.2, 0.7), 0.95, M["text_light"], c_label)
    lamps += [(ex - 20.5, ey - 11.0, 3.4), (ex, ey - 11.0, 3.4), (ex + 20.5, ey - 11.0, 3.4), (ex + 20.5, ey + 10.5, 3.4), (ex - 10.0, ey + 0.5, etop + 5.6)]

    # ---- storage tanks ---------------------------------------------------
    sx0, sy, stop = 14.0, -17.0, 0.8
    deck("Storage_Deck", (sx0 + 9.0, sy), (24.0, 7.0), stop, c_store)
    steel = bmesh.new()
    tops = []
    for k, (name, band) in enumerate((("CH4", "band_ch4"), ("H2", "band_h2"), ("O2", "band_o2"), ("H2O", "band_h2o"))):
        x = sx0 + k * 6.0
        tops.append(stop + vessel_v("Storage_" + name, (x, sy, stop), 1.9, 5.0, c_store))
        bm = bmesh.new()
        add_cyl(bm, 1.94, 1.1, (0, 0, 0), seg=40)
        finish("Storage_" + name + "_Band", bm, M[band], c_store, smooth=True, loc=(x, sy, stop + 5.0))
        label(name, (x, sy - 1.93, stop + 3.1), 0.95, M["text"], c_label)
        add_ladder(steel, (x + 1.5, sy - 1.3, stop), 5.6, facing=(0.75, -0.66))
        for dx in (-2.4, 2.4):  # the cage
            for dy in (-2.4, 2.4):
                add_box(steel, (0.14, 0.14, 6.6), (x + dx, sy + dy, stop + 3.3))
    add_box(steel, (22.9, 0.14, 0.14), (sx0 + 9.0, sy - 2.4, stop + 6.6))
    add_box(steel, (22.9, 0.14, 0.14), (sx0 + 9.0, sy + 2.4, stop + 6.6))
    finish("Storage_Steel", steel, M["frame"], c_store)
    bm = bmesh.new()
    add_railing(bm, [(sx0 - 3, sy - 3.5), (sx0 + 21, sy - 3.5), (sx0 + 21, sy + 3.5), (sx0 - 3, sy + 3.5)], stop, height=1.0)
    finish("Storage_Railing", bm, M["yellow"], c_store)
    bm = bmesh.new()  # manifold above the tanks, then lines to the habitat and the ECLSS deck
    zm = stop + 7.4
    add_pipe(bm, (sx0, sy + 1.6, zm), (sx0 + 18.0, sy + 1.6, zm), 0.16)
    for k in range(4):
        add_run(bm, [(sx0 + k * 6.0, sy, tops[k] + 0.3), (sx0 + k * 6.0, sy, zm), (sx0 + k * 6.0, sy + 1.6, zm)], 0.11)
    add_run(bm, [(sx0 + 18.0, sy + 1.6, zm), (sx0 + 21.5, sy + 1.6, zm), (sx0 + 21.5, sy + 1.6, 0.5), (ex - 19.5, ey - 9.5, 0.5)], 0.15)
    airlock_foot = to_world(hab_origin, hab_yaw, (hab_len / 2 + hab_r * 0.45 + 1.0, -2.2, 0.5))
    add_run(bm, [(sx0, sy + 1.6, zm), (sx0 - 3.5, sy + 1.6, zm), (sx0 - 3.5, sy + 1.6, 0.5), tuple(airlock_foot)], 0.15)
    finish("Storage_Piping", bm, M["yellow"], c_store, smooth=True)
    lamps += [(sx0 - 4.0, sy - 4.5, 2.8), (sx0 + 22.0, sy - 4.5, 2.8)]

    # ---- equipment details (high level only) -----------------------------
    if HIGH:
        steel, bright, copper, yellow, wheel = (bmesh.new() for _ in range(5))

        # C-301, the CO2 capture column: two access platforms, a vent, and the
        # blower that pulls cabin air through the beds
        colx, coly = ex - 15.0, ey + 2.5
        for zp in (etop + 2.4, etop + 6.4):
            add_cyl(steel, 3.4, 0.06, (colx, coly, zp), seg=28)
            ring = [(colx + math.cos(k * math.pi / 6) * 3.35, coly + math.sin(k * math.pi / 6) * 3.35) for k in range(12)]
            add_railing(yellow, ring, zp, height=1.0)
        add_pipe(steel, (colx, coly, co2_top + 0.5), (colx, coly, co2_top + 1.5), 0.2)
        add_flange(steel, (colx, coly, co2_top + 1.5), (0, 0, 1), 0.2)
        bx, by = ex - 18.2, ey - 2.2
        add_box(steel, (1.7, 2.6, 0.2), (bx, by - 0.5, etop + 0.1))
        add_cyl(bright, 0.9, 0.5, (bx, by, etop + 1.15), rot=(math.pi / 2, 0, 0), seg=28)  # fan housing
        add_cyl(steel, 0.45, 1.1, (bx, by - 0.95, etop + 1.15), rot=(math.pi / 2, 0, 0), seg=18)  # motor
        for k in range(6):
            add_cyl(steel, 0.52, 0.04, (bx, by - 0.55 - k * 0.16, etop + 1.15), rot=(math.pi / 2, 0, 0), seg=18)  # cooling fins
        add_run(bright, [(bx + 0.5, by, etop + 1.9), (bx + 0.5, by, etop + 2.6), (bx + 1.2, by + 2.6, etop + 2.6)], 0.3)
        add_flange(bright, (bx + 0.5, by, etop + 1.9), (0, 0, 1), 0.3)

        # R-601, the Sabatier reactor: bolted heads, axial nozzles, insulation
        # bands, thermowells along the bed, and the two coolant lines
        rc = Vector((ex - 4.5, ey - 3.0, etop + 3.3))
        rr, rl = 2.7, 9.5
        for sgn in (-1, 1):
            xh = rc.x + sgn * rl / 2
            add_cyl(steel, rr + 0.14, 0.16, (xh, rc.y, rc.z), rot=(0, math.pi / 2, 0), seg=44)
            for k in range(28):
                a = k * 2 * math.pi / 28
                add_cyl(steel, 0.05, 0.32, (xh, rc.y + math.cos(a) * (rr + 0.07), rc.z + math.sin(a) * (rr + 0.07)), rot=(0, math.pi / 2, 0), seg=6)
            tip = rc.x + sgn * (rl / 2 + rr * 0.45)
            add_pipe(bright, (tip - sgn * 0.2, rc.y, rc.z), (tip + sgn * 0.9, rc.y, rc.z), 0.3, seg=16)
            add_flange(bright, (tip + sgn * 0.9, rc.y, rc.z), (sgn, 0, 0), 0.3, bolts=10)
        for k in range(9):
            add_cyl(steel, rr + 0.03, 0.07, (rc.x - rl / 2 + 0.7 + k * (rl - 1.4) / 8, rc.y, rc.z), rot=(0, math.pi / 2, 0), seg=44)
        for k in range(6):
            xt = rc.x - 3.5 + k * 1.4
            add_pipe(bright, (xt, rc.y - 0.7, rc.z + rr - 0.15), (xt, rc.y - 0.7, rc.z + rr + 0.55), 0.04, seg=8)
            add_box(steel, (0.2, 0.2, 0.24), (xt, rc.y - 0.7, rc.z + rr + 0.65))
        for dz in (-1.1, 1.1):
            ys = rc.y - math.sqrt(rr * rr - dz * dz) - 0.12
            add_pipe(copper, (rc.x - rl / 2 + 0.5, ys, rc.z + dz), (rc.x + rl / 2 - 0.5, ys, rc.z + dz), 0.07, seg=10)
            for k in range(5):
                add_box(steel, (0.12, 0.2, 0.16), (rc.x - 3.6 + k * 1.8, ys + 0.06, rc.z + dz))
        add_run(copper, [(rc.x + rl / 2 - 0.5, rc.y - 2.59, rc.z - 1.1), (rc.x + rl / 2 - 0.5, rc.y - 3.4, rc.z - 1.1), (rc.x + rl / 2 - 0.5, rc.y - 3.4, etop + 0.3)], 0.07)
        add_run(copper, [(rc.x - rl / 2 + 0.5, rc.y - 2.59, rc.z + 1.1), (rc.x - rl / 2 + 0.5, rc.y - 3.4, rc.z + 1.1), (rc.x - rl / 2 + 0.5, rc.y - 3.4, etop + 0.3)], 0.07)

        # E-201, the electrolyser: the cell stack between its end plates, tie
        # rods, bus bars to the rectifier, and the two gas separators
        stx, sty, stz = ex + 6.0, ey + 1.0, etop + 1.45
        add_box(steel, (4.8, 2.3, 0.3), (stx + 2.0, sty, etop + 0.15))
        for xe_ in (stx, stx + 4.0):
            add_box(steel, (0.28, 2.0, 2.0), (xe_, sty, stz))
        for k in range(30):
            add_box(bright if k % 2 else steel, (0.085, 1.7, 1.7), (stx + 0.22 + k * 0.1228, sty, stz))
        for dy in (-0.9, 0.9):
            for dz in (-0.9, 0.9):
                add_pipe(bright, (stx - 0.3, sty + dy, stz + dz), (stx + 4.3, sty + dy, stz + dz), 0.04, seg=8)
        add_box(copper, (4.3, 0.14, 0.22), (stx + 2.0, sty - 1.2, stz + 0.6))
        add_box(copper, (4.3, 0.14, 0.22), (stx + 2.0, sty - 1.2, stz - 0.2))
        add_box(steel, (1.2, 0.9, 2.2), (stx - 1.6, sty - 0.3, etop + 1.1))  # rectifier cabinet
        add_box(copper, (1.3, 0.14, 0.22), (stx - 0.75, sty - 1.2, stz + 0.6))
        add_box(copper, (1.3, 0.14, 0.22), (stx - 0.75, sty - 1.2, stz - 0.2))
        for k, name in enumerate(("H2", "O2")):
            vessel_v("ECLSS_E-201_Separator_" + name, (stx + 5.6, sty - 0.6 + k * 1.5, etop), 0.5, 1.7, c_eclss)
            add_run(bright, [(stx + 4.15, sty - 0.5 + k, stz + 0.7), (stx + 4.9, sty - 0.6 + k * 1.5, stz + 0.7), (stx + 5.6, sty - 0.6 + k * 1.5, etop + 2.9)], 0.07)
        add_run(bright, [(stx + 2.0, sty - 1.0, etop + 0.5), (stx + 2.0, sty - 2.4, etop + 0.5), (stx + 3.0, sty - 2.6, etop + 2.2)], 0.1)

        # K-401, the CO2 compressor: motor, casing and discharge on one skid
        kx, ky = ex + 16.6, ey - 2.0
        add_box(steel, (3.6, 1.5, 0.25), (kx, ky, etop + 0.125))
        add_cyl(steel, 0.5, 1.5, (kx - 0.85, ky, etop + 0.9), rot=(0, math.pi / 2, 0), seg=20)
        for k in range(7):
            add_cyl(steel, 0.57, 0.04, (kx - 1.4 + k * 0.18, ky, etop + 0.9), rot=(0, math.pi / 2, 0), seg=20)
        add_cyl(bright, 0.66, 1.0, (kx + 0.85, ky, etop + 0.95), rot=(0, math.pi / 2, 0), seg=24)
        add_pipe(bright, (kx + 0.05, ky, etop + 0.9), (kx + 0.4, ky, etop + 0.9), 0.14, seg=12)
        add_pipe(bright, (kx + 0.85, ky, etop + 1.5), (kx + 0.85, ky, etop + 2.3), 0.16, seg=12)
        add_flange(bright, (kx + 0.85, ky, etop + 2.3), (0, 0, 1), 0.16)
        add_pipe(bright, (kx + 1.35, ky, etop + 0.95), (kx + 2.2, ky, etop + 0.95), 0.2, seg=12)
        add_flange(bright, (kx + 2.2, ky, etop + 0.95), (1, 0, 0), 0.2)

        # valves on the pipe rack and on the storage manifold, a cable tray, gauges
        for x in (ex - 8.0, ex + 6.0, ex + 16.0):
            add_valve(bright, wheel, (x, ey - 9.0, etop + 1.7), along=(1, 0, 0), size=0.16)
        zm = stop + 7.4
        for k in range(4):
            add_valve(bright, wheel, (sx0 + k * 6.0 + 2.6, sy + 1.6, zm), along=(1, 0, 0), size=0.17)
        add_box(steel, (36.0, 0.5, 0.1), (ex, ey + 7.3, etop + 2.3))
        for k in range(7):
            add_box(steel, (0.12, 0.12, 2.3), (ex - 18.0 + k * 6.0, ey + 7.3, etop + 1.15))
        for k in range(3):
            add_pipe(steel, (ex - 18.0, ey + 7.15 + k * 0.15, etop + 2.4), (ex + 18.0, ey + 7.15 + k * 0.15, etop + 2.4), 0.035, seg=6)

        # storage tanks: a manway, a level gauge and a relief valve each
        for k in range(4):
            x = sx0 + k * 6.0
            add_flange(steel, (x, sy - 1.95, stop + 1.55), (0, -1, 0), 0.34, bolts=12)
            add_pipe(bright, (x - 1.45, sy - 1.3, stop + 1.2), (x - 1.45, sy - 1.3, stop + 5.0), 0.045, seg=8)
            for zb_ in (stop + 1.3, stop + 4.9):
                add_pipe(steel, (x - 1.45, sy - 1.3, zb_), (x - 1.3, sy - 1.15, zb_), 0.035, seg=6)
            add_pipe(bright, (x + 0.7, sy, tops[k] - 0.25), (x + 0.7, sy, tops[k] + 0.5), 0.08, seg=10)
            add_box(steel, (0.3, 0.22, 0.3), (x + 0.7, sy, tops[k] + 0.6))

        finish("Detail_Steel", steel, M["frame"], c_eclss, smooth=True)
        finish("Detail_BrightSteel", bright, M["bright"], c_eclss, smooth=True)
        finish("Detail_Copper", copper, M["copper"], c_eclss, smooth=True)
        finish("Detail_Railings", yellow, M["yellow"], c_eclss)
        finish("Detail_Handwheels", wheel, M["beacon_off"], c_eclss, smooth=True)

    # ---- solar field -----------------------------------------------------
    cells, frames = bmesh.new(), bmesh.new()
    tilt = math.radians(32)
    for row in range(4):
        for col in range(9):
            x, y = -100.0 + col * 8.6, 30.0 + row * 9.5
            add_box(cells, (7.8, 4.2, 0.08), (x, y, 2.6), rot=(tilt, 0, 0))
            add_box(frames, (0.18, 0.18, 2.6), (x - 2.6, y, 1.3))
            add_box(frames, (0.18, 0.18, 2.6), (x + 2.6, y, 1.3))
            add_box(frames, (7.9, 0.12, 0.12), (x, y, 2.5), rot=(tilt, 0, 0))
    finish("Solar_Cells", cells, M["solar"], c_power)
    finish("Solar_Frames", frames, M["frame"], c_power)
    bm = bmesh.new()
    for k in range(4):
        add_box(bm, (3.2, 2.2, 2.4), (-22.0 + k * 3.8, 36.0, 1.2))
    finish("Power_Batteries", bm, M["hull_dark"], c_power)
    lamps += [(-60.0, 24.0, 2.6), (-24.0, 31.0, 2.8), (-88.0, 24.0, 2.6)]

    # ---- communications --------------------------------------------------
    def dish(name, at, radius, yaw, tilt_deg):
        big = radius * 1.6
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=32 if HIGH else 10, v_segments=24 if HIGH else 10, radius=big)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > -big * 0.78], context="VERTS")
        for v in bm.verts:
            v.co.z += big
        ob = finish(name, bm, M["hull"], c_comms, smooth=True, loc=at)
        ob.rotation_euler = (math.radians(tilt_deg), 0, yaw)
        if HIGH:
            solid = ob.modifiers.new("Shell", "SOLIDIFY")
            solid.thickness = 0.06
        bm = bmesh.new()
        add_pipe(bm, (0, 0, 0), (0, 0, radius * 0.75), 0.04, seg=6)
        add_sphere(bm, 0.14, (0, 0, radius * 0.75), seg=8)
        add_pipe(bm, (0, 0, 0), (0, 0, -0.7), 0.1, seg=8)
        feed = finish(name + "_Feed", bm, M["frame"], c_comms, loc=at)
        feed.rotation_euler = ob.rotation_euler

    def tower(name, base, height, with_dish=True):
        bx, by = base
        bm = bmesh.new()
        for sxk in (-1, 1):
            for syk in (-1, 1):
                add_pipe(bm, (bx + sxk * 1.4, by + syk * 1.4, 0), (bx + sxk * 0.35, by + syk * 0.35, height), 0.09, seg=6)
        levels = 8 if HIGH else 3
        prev = None
        for k in range(levels + 1):
            t = k / levels
            w = 1.4 * (1 - t) + 0.35 * t
            zz = height * t
            pts = [(bx - w, by - w, zz), (bx + w, by - w, zz), (bx + w, by + w, zz), (bx - w, by + w, zz)]
            for i in range(4):
                add_pipe(bm, pts[i], pts[(i + 1) % 4], 0.05, seg=6)
                if prev is not None and HIGH:
                    add_pipe(bm, prev[i], pts[(i + 1) % 4], 0.035, seg=5)
            prev = pts
        add_pipe(bm, (bx, by, height), (bx, by, height + 3.0), 0.06, seg=6)
        add_box(bm, (2.4, 2.4, 0.1), (bx, by, height * 0.62))
        finish(name, bm, M["frame"], c_comms)
        bm = bmesh.new()
        add_sphere(bm, 0.28, (bx, by, height + 3.1), seg=12)
        finish(name + "_Beacon", bm, M["beacon"], c_comms)
        if with_dish:
            dish(name + "_Dish", (bx + 0.9, by - 1.5, height * 0.74), 1.6, math.radians(25), 68)
            dish(name + "_Dish_Small", (bx - 1.2, by - 1.0, height * 0.55), 0.9, math.radians(-40), 80)

    tower("Comms_Tower", (-9.0, 27.0), 24.0)
    tower("Comms_Mast_West", (-106.0, 26.0), 13.0, with_dish=False)

    # weather and environment station, south-west, inside the picture
    wx, wy = -17.0, -27.0
    wz = mesh_z(wx, wy)
    bm = bmesh.new()
    add_cyl(bm, 1.6, 0.9, (wx, wy, wz + 0.45), seg=8)
    add_box(bm, (1.6, 1.2, 1.4), (wx, wy, wz + 1.6))
    add_pipe(bm, (wx, wy, wz + 2.3), (wx, wy, wz + 7.0), 0.1)
    add_sphere(bm, 0.9, (wx, wy, wz + 7.4), scale=(1, 1, 0.65), seg=18)
    add_pipe(bm, (wx + 2.6, wy + 0.8, wz), (wx + 2.6, wy + 0.8, wz + 4.4), 0.05, seg=6)
    add_box(bm, (0.9, 0.05, 0.25), (wx + 2.6, wy + 0.8, wz + 4.4))
    add_pipe(bm, (wx - 1.9, wy, wz + 0.9), (wx - 1.9, wy, wz + 3.0), 0.06, seg=6)
    finish("Site_WeatherStation", bm, M["hull"], c_comms, smooth=True)
    bm = bmesh.new()
    add_box(bm, (2.6, 1.7, 0.07), (wx - 1.9, wy, wz + 3.1), rot=(math.radians(-30), 0, math.radians(20)))
    finish("Site_WeatherStation_Panel", bm, M["solar"], c_comms)

    # ---- rovers ----------------------------------------------------------
    def rover(name, at, yaw):
        x, y = at
        origin = (x, y, mesh_z(x, y))
        body, dark, glass, wheels, lights, cage = (bmesh.new() for _ in range(6))
        add_box(body, (6.0, 2.5, 0.7), (0, 0, 1.55))
        add_box(body, (2.6, 2.3, 1.5), (1.3, 0, 2.65))
        add_box(body, (2.4, 2.1, 0.8), (-1.6, 0, 2.3))
        add_box(dark, (2.0, 1.2, 0.5), (-1.7, 0, 2.95))
        add_box(dark, (6.2, 0.25, 0.25), (0, 1.2, 1.3))
        add_box(dark, (6.2, 0.25, 0.25), (0, -1.2, 1.3))
        add_box(glass, (0.1, 1.9, 0.8), (2.62, 0, 2.85))
        add_box(glass, (1.6, 0.06, 0.7), (1.4, 1.16, 2.85))
        add_box(glass, (1.6, 0.06, 0.7), (1.4, -1.16, 2.85))
        for wxk in (-2.2, 0.0, 2.2):
            for wyk in (-1.6, 1.6):
                add_cyl(wheels, 0.95, 0.75, (wxk, wyk, 0.95), rot=(math.pi / 2, 0, 0), seg=22)
                add_cyl(dark, 0.45, 0.8, (wxk, wyk, 0.95), rot=(math.pi / 2, 0, 0), seg=12)
                add_pipe(dark, (wxk, wyk * 0.75, 1.3), (wxk, wyk * 0.75, 0.95), 0.1, seg=6)
        for wyk in (-0.8, 0.8):
            add_box(lights, (0.08, 0.35, 0.22), (3.02, wyk, 1.7))
        add_pipe(cage, (-2.6, 0.9, 2.7), (-2.6, 0.9, 5.2), 0.05, seg=6)
        add_pipe(cage, (2.5, 1.1, 3.4), (-0.2, 1.1, 3.7), 0.05, seg=6)
        add_pipe(cage, (2.5, -1.1, 3.4), (-0.2, -1.1, 3.7), 0.05, seg=6)
        add_pipe(cage, (-0.2, 1.1, 3.7), (-0.2, -1.1, 3.7), 0.05, seg=6)
        add_cyl(cage, 0.5, 0.15, (-2.6, 0.9, 5.2), rot=(math.radians(40), 0, 0), seg=14, radius2=0.08)
        for bmx, mat, suffix, smooth in (
            (body, M["hull"], "", False), (dark, M["frame"], "_Chassis", True), (glass, M["window"], "_Glazing", False),
            (wheels, M["tire"], "_Wheels", True), (lights, M["warm"], "_Lights", False), (cage, M["yellow"], "_Frame", True),
        ):
            finish(name + suffix, bmx, mat, c_mob, smooth=smooth, loc=origin, yaw=yaw)
        lamps.append(tuple(to_world(origin, yaw, (4.6, 0, 1.4))))

    rover("Rover_1", (33.0, -33.0), math.radians(165))
    rover("Rover_2", (90.0, 14.0), math.radians(205))

    # ---- practical lights: one emissive mesh, a few real point lights ----
    bm, posts = bmesh.new(), bmesh.new()
    for p in lamps:
        add_sphere(bm, 0.2, p, seg=10)
        if p[2] <= 3.6:  # a lamp on a post; the higher ones hang from a structure
            add_pipe(posts, (p[0], p[1], mesh_z(p[0], p[1])), (p[0], p[1], p[2] - 0.15), 0.045, seg=6)
    for ob in (finish("Site_Lamps", bm, M["warm"], c_light), finish("Site_LampPosts", posts, M["frame"], c_light)):
        if hasattr(ob, "visible_shadow"):
            ob.visible_shadow = False  # a lamp must not cast the shadow of its own bulb
    for k, p in enumerate(lamps):
        data = bpy.data.lights.new(f"Lamp_{k:02d}", "POINT")
        data.energy = 900.0
        data.color = (1.0, 0.72, 0.4)
        data.shadow_soft_size = 0.4
        ob = bpy.data.objects.new(f"Lamp_{k:02d}", data)
        ob[TAG] = True
        ob.location = (p[0], p[1], p[2] + 0.35)
        c_light.objects.link(ob)

    # ---- sun, fill, world, Earth, camera ---------------------------------
    to_sun = Vector((0.80, 0.50, 0.34)).normalized()  # low, from the north-east
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 8.0
    sun.angle = math.radians(0.53)
    ob = bpy.data.objects.new("Sun", sun)
    ob[TAG] = True
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = (-to_sun).to_track_quat("-Z", "Y")
    c_light.objects.link(ob)
    fill = bpy.data.lights.new("Fill", "SUN")
    fill.energy = 0.9
    fill.color = (0.75, 0.82, 1.0)
    fill.use_shadow = False
    ob = bpy.data.objects.new("Fill", fill)
    ob[TAG] = True
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = Vector((0.45, 0.75, -0.5)).normalized().to_track_quat("-Z", "Y")
    c_light.objects.link(ob)

    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg is not None:
        bg.inputs["Color"].default_value = (0.002, 0.002, 0.004, 1.0)
        bg.inputs["Strength"].default_value = 1.0

    cam_loc = Vector((-4.0, -64.0, 23.0))
    target = Vector((12.0, -4.0, 3.0))
    cam = bpy.data.cameras.new("Camera")
    cam.lens = 22.0
    cam.clip_start, cam.clip_end = 0.5, 6000.0
    ob = bpy.data.objects.new("Camera", cam)
    ob[TAG] = True
    ob.location = cam_loc
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = (target - cam_loc).to_track_quat("-Z", "Y")
    c_light.objects.link(ob)
    scene.camera = ob

    # a second camera, close on the ECLSS deck, to look at the equipment
    close_loc, close_target = Vector((80.0, -27.0, 13.0)), Vector((50.0, -1.5, 4.6))
    close = bpy.data.cameras.new("Camera_ECLSS")
    close.lens = 32.0
    close.clip_start, close.clip_end = 0.3, 6000.0
    ob = bpy.data.objects.new("Camera_ECLSS", close)
    ob[TAG] = True
    ob.location = close_loc
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = (close_target - close_loc).to_track_quat("-Z", "Y")
    c_light.objects.link(ob)

    heading = math.atan2(target.y - cam_loc.y, target.x - cam_loc.x) - math.radians(5)
    earth_at = cam_loc + Vector((math.cos(heading) * 1650.0, math.sin(heading) * 1650.0, 82.0))
    bm = bmesh.new()
    add_sphere(bm, 26.0, (0, 0, 0), seg=40)
    finish("Earth", bm, M["earth"], c_site, smooth=True, loc=earth_at)

    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 1672, 941
    scene.unit_settings.system = "METRIC"
    for attr, value in (("taa_render_samples", 64), ("use_raytracing", True)):
        try:
            setattr(scene.eevee, attr, value)
        except Exception as exc:  # the names differ between Blender versions
            print("eevee setting skipped:", attr, exc)
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception as exc:
        print("view settings left at their defaults:", exc)

    counts = {c.name: len(c.objects) for c in bpy.data.collections if c.name.startswith("HELIOS_")}
    meshes = [o for o in bpy.data.objects if o.get(TAG) and o.type == "MESH"]
    tris = sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    terrain = sum(len(p.vertices) - 2 for p in bpy.data.objects["Terrain"].data.polygons)
    print("detail:", DETAIL, "| objects:", sum(counts.values()), "| triangles:", tris, "of which terrain:", terrain)
    print("built in %.1f s" % (time.time() - t_start), counts)


build()
