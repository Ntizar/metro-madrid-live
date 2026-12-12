# -*- coding: utf-8 -*-
"""
Módulo de andén de 12 m, construido y HORNEADO en Blender.
Salida: modulo.glb + albedo.png + luz.png + rugosidad.png + normal.png

Todo en metros, Z arriba. El módulo se repite por instancias.
    blender -b -P modulo.py
"""
import bpy
import bmesh
import math
import os
import sys

SOLO_LUZ = 'solo-luz' in sys.argv
from mathutils import Vector

SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "salida")
os.makedirs(SALIDA, exist_ok=True)
RES = 2048

# ---------------------------------------------------------------- escena limpia
bpy.ops.wm.read_factory_settings(use_empty=True)
esc = bpy.context.scene
esc.render.engine = 'CYCLES'
esc.cycles.device = 'CPU'
esc.cycles.samples = 96 if 'solo-luz' in sys.argv else 160
esc.cycles.use_denoising = True
esc.render.bake.margin = 12
esc.render.bake.use_clear = True

# ---------------------------------------------------------------- materiales
def nodo(arbol, tipo, x, y):
    n = arbol.nodes.new(tipo)
    n.location = (x, y)
    return n


def mat_basico(nombre, color, rugosidad, metal=0.0):
    m = bpy.data.materials.new(nombre)
    m.use_nodes = True
    a = m.node_tree
    bsdf = a.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rugosidad
    bsdf.inputs["Metallic"].default_value = metal
    return m, a, bsdf


def mat_terrazzo():
    m, a, bsdf = mat_basico("Terrazzo", (0.55, 0.56, 0.57), 0.30)
    # losas: 0.8 m -> coordenada de objeto
    tex = nodo(a, "ShaderNodeTexCoord", -1100, 0)
    sep = nodo(a, "ShaderNodeSeparateXYZ", -900, 100)
    a.links.new(tex.outputs["Object"], sep.inputs[0])
    # juntas cada 0.8 m
    def junta(eje, x, y):
        mul = nodo(a, "ShaderNodeMath", x, y); mul.operation = 'DIVIDE'
        mul.inputs[1].default_value = 0.8
        a.links.new(sep.outputs[eje], mul.inputs[0])
        fr = nodo(a, "ShaderNodeMath", x + 180, y); fr.operation = 'FRACT'
        a.links.new(mul.outputs[0], fr.inputs[0])
        return fr
    fx = junta('X', -700, 150)
    fy = junta('Y', -700, -50)
    # máscara de junta: cerca de 0 o de 1
    def borde(fr, x, y):
        r = nodo(a, "ShaderNodeValToRGB", x, y)
        r.color_ramp.interpolation = 'CONSTANT'
        r.color_ramp.elements[0].position = 0.0
        r.color_ramp.elements[0].color = (1, 1, 1, 1)
        r.color_ramp.elements[1].position = 0.03
        r.color_ramp.elements[1].color = (0, 0, 0, 1)
        a.links.new(fr.outputs[0], r.inputs[0])
        r2 = nodo(a, "ShaderNodeValToRGB", x + 200, y)
        r2.color_ramp.interpolation = 'CONSTANT'
        r2.color_ramp.elements[0].position = 0.97
        r2.color_ramp.elements[0].color = (0, 0, 0, 1)
        r2.color_ramp.elements[1].position = 1.0
        r2.color_ramp.elements[1].color = (1, 1, 1, 1)
        a.links.new(fr.outputs[0], r2.inputs[0])
        mx = nodo(a, "ShaderNodeMath", x + 400, y); mx.operation = 'MAXIMUM'
        a.links.new(r.outputs[0], mx.inputs[0])
        a.links.new(r2.outputs[0], mx.inputs[1])
        return mx
    jx = borde(fx, -500, 150)
    jy = borde(fy, -500, -50)
    jtotal = nodo(a, "ShaderNodeMath", -100, 50); jtotal.operation = 'MAXIMUM'
    a.links.new(jx.outputs[0], jtotal.inputs[0])
    a.links.new(jy.outputs[0], jtotal.inputs[1])

    # árido: dos voronoi de escalas distintas
    vor = nodo(a, "ShaderNodeTexVoronoi", -700, -350)
    vor.inputs["Scale"].default_value = 90.0
    co = nodo(a, "ShaderNodeTexCoord", -1000, -350)
    a.links.new(co.outputs["Object"], vor.inputs["Vector"])
    vor2 = nodo(a, "ShaderNodeTexVoronoi", -700, -600)
    vor2.inputs["Scale"].default_value = 340.0
    a.links.new(co.outputs["Object"], vor2.inputs["Vector"])

    rampa = nodo(a, "ShaderNodeValToRGB", -300, -400)
    rampa.color_ramp.elements[0].color = (0.62, 0.63, 0.64, 1)
    rampa.color_ramp.elements[1].color = (0.36, 0.37, 0.38, 1)
    a.links.new(vor.outputs["Distance"], rampa.inputs[0])

    mezcla = nodo(a, "ShaderNodeMixRGB", 0, -200)
    mezcla.blend_type = 'MULTIPLY'
    mezcla.inputs[0].default_value = 0.35
    a.links.new(rampa.outputs[0], mezcla.inputs[1])
    a.links.new(vor2.outputs["Distance"], mezcla.inputs[2])

    # junta oscurece
    oscurece = nodo(a, "ShaderNodeMixRGB", 300, 0)
    oscurece.blend_type = 'MIX'
    oscurece.inputs[2].default_value = (0.16, 0.16, 0.17, 1)
    a.links.new(jtotal.outputs[0], oscurece.inputs[0])
    a.links.new(mezcla.outputs[0], oscurece.inputs[1])
    a.links.new(oscurece.outputs[0], bsdf.inputs["Base Color"])

    # relieve: junta hundida + árido
    altura = nodo(a, "ShaderNodeMath", 300, -300); altura.operation = 'SUBTRACT'
    altura.inputs[0].default_value = 0.35
    inv = nodo(a, "ShaderNodeMath", 120, -300); inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    a.links.new(jtotal.outputs[0], inv.inputs[1])
    a.links.new(inv.outputs[0], altura.inputs[1])
    bump = nodo(a, "ShaderNodeBump", 520, -300)
    bump.inputs["Strength"].default_value = 0.45
    bump.inputs["Distance"].default_value = 0.02
    a.links.new(altura.outputs[0], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def mat_ceramica():
    m, a, bsdf = mat_basico("Ceramica", (0.90, 0.90, 0.89), 0.14)
    ladrillo = nodo(a, "ShaderNodeTexBrick", -500, 0)
    ladrillo.inputs["Scale"].default_value = 1.0
    ladrillo.inputs["Brick Width"].default_value = 0.6
    ladrillo.inputs["Row Height"].default_value = 0.3
    ladrillo.inputs["Mortar Size"].default_value = 0.005
    ladrillo.inputs["Color1"].default_value = (0.93, 0.93, 0.92, 1)
    ladrillo.inputs["Color2"].default_value = (0.87, 0.87, 0.86, 1)
    ladrillo.inputs["Mortar"].default_value = (0.62, 0.62, 0.60, 1)
    co = nodo(a, "ShaderNodeTexCoord", -800, 0)
    map1 = nodo(a, "ShaderNodeMapping", -650, 0)
    a.links.new(co.outputs["Object"], map1.inputs["Vector"])
    a.links.new(map1.outputs[0], ladrillo.inputs["Vector"])
    a.links.new(ladrillo.outputs["Color"], bsdf.inputs["Base Color"])
    bump = nodo(a, "ShaderNodeBump", -200, -200)
    bump.inputs["Strength"].default_value = 0.5
    bump.inputs["Distance"].default_value = 0.006
    a.links.new(ladrillo.outputs["Fac"], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def mat_granito(nombre, gris):
    m, a, bsdf = mat_basico(nombre, (gris, gris, gris), 0.38)
    ruido = nodo(a, "ShaderNodeTexNoise", -500, 0)
    ruido.inputs["Scale"].default_value = 420.0
    ruido.inputs["Detail"].default_value = 6.0
    co = nodo(a, "ShaderNodeTexCoord", -750, 0)
    a.links.new(co.outputs["Object"], ruido.inputs["Vector"])
    rampa = nodo(a, "ShaderNodeValToRGB", -250, 0)
    rampa.color_ramp.elements[0].color = (gris * 0.7, gris * 0.7, gris * 0.72, 1)
    rampa.color_ramp.elements[1].color = (gris * 1.15, gris * 1.15, gris * 1.15, 1)
    a.links.new(ruido.outputs["Fac"], rampa.inputs[0])
    a.links.new(rampa.outputs[0], bsdf.inputs["Base Color"])
    bump = nodo(a, "ShaderNodeBump", 0, -200)
    bump.inputs["Strength"].default_value = 0.25
    a.links.new(ruido.outputs["Fac"], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def mat_podotactil():
    m, a, bsdf = mat_basico("Podotactil", (0.80, 0.58, 0.05), 0.55)
    von = nodo(a, "ShaderNodeTexVoronoi", -500, 0)
    von.inputs["Scale"].default_value = 26.0
    co = nodo(a, "ShaderNodeTexCoord", -750, 0)
    a.links.new(co.outputs["Object"], von.inputs["Vector"])
    bump = nodo(a, "ShaderNodeBump", -200, -200)
    bump.inputs["Strength"].default_value = 0.9
    bump.inputs["Distance"].default_value = 0.012
    a.links.new(von.outputs["Distance"], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def mat_madera():
    m, a, bsdf = mat_basico("Madera", (0.34, 0.21, 0.11), 0.55)
    onda = nodo(a, "ShaderNodeTexWave", -500, 0)
    onda.inputs["Scale"].default_value = 8.0
    onda.inputs["Distortion"].default_value = 6.0
    co = nodo(a, "ShaderNodeTexCoord", -750, 0)
    a.links.new(co.outputs["Object"], onda.inputs["Vector"])
    rampa = nodo(a, "ShaderNodeValToRGB", -250, 0)
    rampa.color_ramp.elements[0].color = (0.26, 0.15, 0.08, 1)
    rampa.color_ramp.elements[1].color = (0.40, 0.26, 0.14, 1)
    a.links.new(onda.outputs["Fac"], rampa.inputs[0])
    a.links.new(rampa.outputs[0], bsdf.inputs["Base Color"])
    return m


M_TERRAZZO = mat_terrazzo()
M_CERAMICA = mat_ceramica()
M_GRANITO = mat_granito("Granito", 0.30)
M_TACTIL = mat_podotactil()
M_MADERA = mat_madera()
M_ACERO, _, BS_ACERO = mat_basico("Acero", (0.55, 0.57, 0.60), 0.32, 0.9)
M_EMISOR, A_EMI, BS_EMI = mat_basico("Emisor", (1, 1, 1), 1.0)
BS_EMI.inputs["Emission Color"].default_value = (1.0, 0.96, 0.90, 1)
BS_EMI.inputs["Emission Strength"].default_value = 6.0

# ---------------------------------------------------------------- geometría
def caja(nombre, centro, tamanos, material, bisel=0.012):
    """Caja con bisel real: el bisel es lo que hace que la luz 'muerda' las aristas."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=centro)
    ob = bpy.context.object
    ob.name = nombre
    ob.scale = tamanos
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bisel > 0:
        mod = ob.modifiers.new("bisel", 'BEVEL')
        mod.width = bisel
        mod.segments = 2
        mod.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.data.materials.append(material)
    return ob


L, A, H = 12.0, 4.6, 4.1          # largo del módulo, ancho del andén, altura libre
piezas = []

# losa del andén (cara superior en z=0)
piezas.append(caja("losa", (0, A / 2, -0.10), (L, A, 0.20), M_TERRAZZO, 0.006))
# pared del fondo
piezas.append(caja("pared", (0, -0.15, H / 2), (L, 0.30, H), M_CERAMICA))
# zócalo
piezas.append(caja("zocalo", (0, 0.02, 0.15), (L, 0.08, 0.30), M_GRANITO, 0.004))
# techo
piezas.append(caja("techo", (0, A / 2 + 0.3, H + 0.12), (L, A + 0.6, 0.24), M_GRANITO, 0.006))
# nariz del andén (borde de granito)
piezas.append(caja("nariz", (0, A - 0.11, 0.02), (L, 0.22, 0.04), M_GRANITO, 0.008))
# franja podotáctil
piezas.append(caja("tactil", (0, A - 0.52, 0.005), (L, 0.60, 0.02), M_TACTIL, 0.003))
# banco contra la pared
piezas.append(caja("banco_asiento", (0, 0.30, 0.45), (1.80, 0.42, 0.07), M_MADERA, 0.008))
piezas.append(caja("banco_respaldo", (0, 0.11, 0.66), (1.80, 0.06, 0.34), M_MADERA, 0.006))
for dx in (-0.78, 0.78):
    piezas.append(caja("pata_%s" % dx, (dx, 0.30, 0.22), (0.06, 0.34, 0.44), M_ACERO, 0.004))
# luminaria: caja emisiva rehundida en el techo
piezas.append(caja("luminaria", (0, A / 2, H - 0.05), (L - 0.6, 0.22, 0.06), M_EMISOR, 0.004))

# ---------------------------------------------------------------- luces del horneado
def area(nombre, centro, tamanos, potencia, color=(1.0, 0.97, 0.93)):
    bpy.ops.object.light_add(type='AREA', location=centro)
    l = bpy.context.object
    l.name = nombre
    l.data.shape = 'RECTANGLE'
    l.data.size = tamanos[0]
    l.data.size_y = tamanos[1]
    l.data.energy = potencia
    l.data.color = color
    return l

# tres tramos de fluorescente = luz alargada y suave
for i, x in enumerate((-4.0, 0.0, 4.0)):
    area("luz_%d" % i, (x, A / 2, H - 0.10), (3.4, 0.20), 60.0)
# lavado de pared: en la realidad la cerámica va bañada por tubos cercanos
for i, x in enumerate((-4.0, 0.0, 4.0)):
    l = area("lavado_%d" % i, (x, 0.75, H - 0.30), (3.2, 0.12), 20.0)
    l.rotation_euler = (math.radians(-64), 0, 0)
# ambiente mínimo: sin él, las esquinas quedan negras
mundo = bpy.data.worlds.new("mundo")
mundo.use_nodes = True
mundo.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.06, 0.08, 1)
mundo.node_tree.nodes["Background"].inputs[1].default_value = 1.1
esc.world = mundo

# ---------------------------------------------------------------- unir y desplegar UV
bpy.ops.object.select_all(action='DESELECT')
for ob in piezas:
    ob.select_set(True)
bpy.context.view_layer.objects.active = piezas[0]
bpy.ops.object.join()
modulo = bpy.context.object
modulo.name = "ModuloAnden"
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
# islas grandes y juntas: un atlas limpio hornea mucho mejor
bpy.ops.uv.smart_project(angle_limit=1.0, island_margin=0.004, area_weight=0.0,
                         correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- textura destino del horneado
img = bpy.data.images.new("atlas", RES, RES, alpha=False)
img.colorspace_settings.name = 'sRGB'
for m in modulo.data.materials:
    a = m.node_tree
    n = a.nodes.new("ShaderNodeTexImage")
    n.image = img
    n.location = (-200, 500)
    n.select = True
    a.nodes.active = n

bpy.ops.object.select_all(action='DESELECT')
modulo.select_set(True)
bpy.context.view_layer.objects.active = modulo

def hornear(nombre, **kw):
    for k, v in kw.items():
        setattr(esc.render.bake, k, v)
    bpy.ops.object.bake(type='DIFFUSE')
    ruta = os.path.join(SALIDA, nombre)
    img.filepath_raw = ruta
    img.file_format = 'PNG'
    img.save()
    print("HORNEADO:", ruta)
    return ruta

if not SOLO_LUZ:
    # 1) albedo (color puro, sin luz)
    esc.render.bake.use_pass_direct = False
    esc.render.bake.use_pass_indirect = False
    esc.render.bake.use_pass_color = True
    bpy.ops.object.bake(type='DIFFUSE')
    img.filepath_raw = os.path.join(SALIDA, "albedo.png"); img.file_format = 'PNG'; img.save()
    print("HORNEADO: albedo")

# 2) luz (directa + indirecta, sin color) — siempre
img.colorspace_settings.name = 'Non-Color'
esc.render.bake.use_pass_direct = True
esc.render.bake.use_pass_indirect = True
esc.render.bake.use_pass_color = False
bpy.ops.object.bake(type='DIFFUSE')
img.filepath_raw = os.path.join(SALIDA, "luz.png"); img.file_format = 'PNG'; img.save()
print("HORNEADO: luz")

if not SOLO_LUZ:
    # 3) rugosidad
    bpy.ops.object.bake(type='ROUGHNESS')
    img.filepath_raw = os.path.join(SALIDA, "rugosidad.png"); img.file_format = 'PNG'; img.save()
    print("HORNEADO: rugosidad")

    # 4) normal tangente (recoge el relieve del bump)
    esc.render.bake.normal_space = 'TANGENT'
    bpy.ops.object.bake(type='NORMAL')
    img.filepath_raw = os.path.join(SALIDA, "normal.png"); img.file_format = 'PNG'; img.save()
    print("HORNEADO: normal")

# ---------------------------------------------------------------- exportar
bpy.ops.export_scene.gltf(
    filepath=os.path.join(SALIDA, "modulo.glb"),
    export_format='GLB',
    export_apply=True,
    export_materials='NONE',
    export_texcoords=True,
    export_normals=True,
    export_lights=False,
    export_cameras=False,
)
print("EXPORTADO: modulo.glb")
print("VÉRTICES:", len(modulo.data.vertices), "CARAS:", len(modulo.data.polygons))
