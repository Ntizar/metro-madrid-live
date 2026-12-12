# -*- coding: utf-8 -*-
"""
Estación completa de 12 m (sección transversal entera) + un coche de tren.
Todo construido y HORNEADO en Blender; exporta dos GLB que comparten atlas.

    blender -b -noaudio -P estacion.py [-- solo-luz]

Geometría en metros, Z arriba.
  y = 0 en la cara interior de la pared del andén A.
  Andén A: [0, 4.6] · lecho de vía: [4.6, 12.5] · Andén B: [12.5, 17.1]
  Ejes de vía a 6.35 y 10.71 (separación 4.36 m, dato de catálogo)
"""
import bpy
import math
import os
import sys

SOLO_LUZ = 'solo-luz' in sys.argv
PRUEBA = 'prueba' in sys.argv
SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "salida")
os.makedirs(SALIDA, exist_ok=True)
RES = 2048

bpy.ops.wm.read_factory_settings(use_empty=True)
esc = bpy.context.scene
esc.render.engine = 'CYCLES'
esc.cycles.device = 'CPU'
esc.cycles.samples = 96 if SOLO_LUZ else 64
esc.cycles.use_denoising = True
esc.render.bake.margin = 10
esc.render.bake.use_clear = True

# ---------------------------------------------------------------- materiales
def nodo(a, tipo, x, y):
    n = a.nodes.new(tipo)
    n.location = (x, y)
    return n


def mat_basico(nombre, color, rugosidad, metal=0.0):
    m = bpy.data.materials.new(nombre)
    m.use_nodes = True
    a = m.node_tree
    b = a.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rugosidad
    b.inputs["Metallic"].default_value = metal
    return m, a, b


def mat_terrazzo():
    m, a, b = mat_basico("Terrazzo", (0.55, 0.56, 0.57), 0.30)
    co = nodo(a, "ShaderNodeTexCoord", -1000, 0)
    sep = nodo(a, "ShaderNodeSeparateXYZ", -820, 100)
    a.links.new(co.outputs["Object"], sep.inputs[0])

    def junta(eje, x, y):
        d = nodo(a, "ShaderNodeMath", x, y); d.operation = 'DIVIDE'
        d.inputs[1].default_value = 0.8
        a.links.new(sep.outputs[eje], d.inputs[0])
        f = nodo(a, "ShaderNodeMath", x + 160, y); f.operation = 'FRACT'
        a.links.new(d.outputs[0], f.inputs[0])
        return f

    def borde(fr, x, y):
        r1 = nodo(a, "ShaderNodeValToRGB", x, y)
        r1.color_ramp.interpolation = 'CONSTANT'
        r1.color_ramp.elements[0].position = 0.0
        r1.color_ramp.elements[0].color = (1, 1, 1, 1)
        r1.color_ramp.elements[1].position = 0.035
        r1.color_ramp.elements[1].color = (0, 0, 0, 1)
        a.links.new(fr.outputs[0], r1.inputs[0])
        r2 = nodo(a, "ShaderNodeValToRGB", x + 180, y)
        r2.color_ramp.interpolation = 'CONSTANT'
        r2.color_ramp.elements[0].position = 0.965
        r2.color_ramp.elements[0].color = (0, 0, 0, 1)
        r2.color_ramp.elements[1].position = 1.0
        r2.color_ramp.elements[1].color = (1, 1, 1, 1)
        a.links.new(fr.outputs[0], r2.inputs[0])
        mx = nodo(a, "ShaderNodeMath", x + 380, y); mx.operation = 'MAXIMUM'
        a.links.new(r1.outputs[0], mx.inputs[0])
        a.links.new(r2.outputs[0], mx.inputs[1])
        return mx

    jt = nodo(a, "ShaderNodeMath", -180, 60); jt.operation = 'MAXIMUM'
    a.links.new(borde(junta('X', -700, 200), -520, 200).outputs[0], jt.inputs[0])
    a.links.new(borde(junta('Y', -700, -20), -520, -20).outputs[0], jt.inputs[1])

    vor = nodo(a, "ShaderNodeTexVoronoi", -700, -320)
    vor.inputs["Scale"].default_value = 90.0
    co2 = nodo(a, "ShaderNodeTexCoord", -960, -320)
    a.links.new(co2.outputs["Object"], vor.inputs["Vector"])
    vor2 = nodo(a, "ShaderNodeTexVoronoi", -700, -560)
    vor2.inputs["Scale"].default_value = 340.0
    a.links.new(co2.outputs["Object"], vor2.inputs["Vector"])
    rampa = nodo(a, "ShaderNodeValToRGB", -340, -380)
    rampa.color_ramp.elements[0].color = (0.62, 0.63, 0.64, 1)
    rampa.color_ramp.elements[1].color = (0.36, 0.37, 0.38, 1)
    a.links.new(vor.outputs["Distance"], rampa.inputs[0])
    mez = nodo(a, "ShaderNodeMixRGB", 20, -200)
    mez.blend_type = 'MULTIPLY'
    mez.inputs[0].default_value = 0.35
    a.links.new(rampa.outputs[0], mez.inputs[1])
    a.links.new(vor2.outputs["Distance"], mez.inputs[2])
    oscu = nodo(a, "ShaderNodeMixRGB", 260, 0)
    oscu.inputs[2].default_value = (0.16, 0.16, 0.17, 1)
    a.links.new(jt.outputs[0], oscu.inputs[0])
    a.links.new(mez.outputs[0], oscu.inputs[1])
    a.links.new(oscu.outputs[0], b.inputs["Base Color"])
    inv = nodo(a, "ShaderNodeMath", 120, -320); inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    a.links.new(jt.outputs[0], inv.inputs[1])
    bump = nodo(a, "ShaderNodeBump", 460, -300)
    bump.inputs["Strength"].default_value = 0.45
    bump.inputs["Distance"].default_value = 0.02
    a.links.new(inv.outputs[0], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_ceramica():
    m, a, b = mat_basico("Ceramica", (0.90, 0.90, 0.89), 0.14)
    lad = nodo(a, "ShaderNodeTexBrick", -500, 0)
    lad.inputs["Scale"].default_value = 1.0
    lad.inputs["Brick Width"].default_value = 0.6
    lad.inputs["Row Height"].default_value = 0.3
    lad.inputs["Mortar Size"].default_value = 0.006
    lad.inputs["Color1"].default_value = (0.94, 0.94, 0.93, 1)
    lad.inputs["Color2"].default_value = (0.86, 0.86, 0.85, 1)
    lad.inputs["Mortar"].default_value = (0.58, 0.58, 0.56, 1)
    co = nodo(a, "ShaderNodeTexCoord", -800, 0)
    a.links.new(co.outputs["Object"], lad.inputs["Vector"])
    a.links.new(lad.outputs["Color"], b.inputs["Base Color"])
    bump = nodo(a, "ShaderNodeBump", -200, -200)
    bump.inputs["Strength"].default_value = 0.5
    bump.inputs["Distance"].default_value = 0.006
    a.links.new(lad.outputs["Fac"], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_granito(nombre, gris, rug=0.38):
    m, a, b = mat_basico(nombre, (gris, gris, gris), rug)
    ru = nodo(a, "ShaderNodeTexNoise", -500, 0)
    ru.inputs["Scale"].default_value = 420.0
    ru.inputs["Detail"].default_value = 6.0
    co = nodo(a, "ShaderNodeTexCoord", -750, 0)
    a.links.new(co.outputs["Object"], ru.inputs["Vector"])
    r = nodo(a, "ShaderNodeValToRGB", -250, 0)
    r.color_ramp.elements[0].color = (gris * 0.7, gris * 0.7, gris * 0.72, 1)
    r.color_ramp.elements[1].color = (min(1, gris * 1.2),) * 3 + (1,)
    a.links.new(ru.outputs["Fac"], r.inputs[0])
    a.links.new(r.outputs[0], b.inputs["Base Color"])
    bump = nodo(a, "ShaderNodeBump", 0, -200)
    bump.inputs["Strength"].default_value = 0.25
    a.links.new(ru.outputs["Fac"], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_podotactil():
    m, a, b = mat_basico("Podotactil", (0.80, 0.58, 0.05), 0.55)
    von = nodo(a, "ShaderNodeTexVoronoi", -500, 0)
    von.inputs["Scale"].default_value = 26.0
    co = nodo(a, "ShaderNodeTexCoord", -750, 0)
    a.links.new(co.outputs["Object"], von.inputs["Vector"])
    bump = nodo(a, "ShaderNodeBump", -200, -200)
    bump.inputs["Strength"].default_value = 0.9
    bump.inputs["Distance"].default_value = 0.012
    a.links.new(von.outputs["Distance"], bump.inputs["Height"])
    a.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def mat_madera():
    m, a, b = mat_basico("Madera", (0.34, 0.21, 0.11), 0.55)
    on = nodo(a, "ShaderNodeTexWave", -500, 0)
    on.inputs["Scale"].default_value = 8.0
    on.inputs["Distortion"].default_value = 6.0
    co = nodo(a, "ShaderNodeTexCoord", -750, 0)
    a.links.new(co.outputs["Object"], on.inputs["Vector"])
    r = nodo(a, "ShaderNodeValToRGB", -250, 0)
    r.color_ramp.elements[0].color = (0.26, 0.15, 0.08, 1)
    r.color_ramp.elements[1].color = (0.40, 0.26, 0.14, 1)
    a.links.new(on.outputs["Fac"], r.inputs[0])
    a.links.new(r.outputs[0], b.inputs["Base Color"])
    return m


M_TERRAZZO = mat_terrazzo()
M_CERAMICA = mat_ceramica()
M_GRANITO = mat_granito("Granito", 0.30)
M_HORMIGON = mat_granito("Hormigon", 0.22, 0.82)
M_TACTIL = mat_podotactil()
M_MADERA = mat_madera()
M_ACERO, _, _ = mat_basico("Acero", (0.55, 0.57, 0.60), 0.32, 0.9)
M_RAIL, _, _ = mat_basico("Rail", (0.42, 0.42, 0.44), 0.25, 1.0)
M_EMISOR, _, B_EMI = mat_basico("Emisor", (1, 1, 1), 1.0)
B_EMI.inputs["Emission Color"].default_value = (1.0, 0.97, 0.92, 1)
B_EMI.inputs["Emission Strength"].default_value = 5.0
M_BLANCO, _, B_BL = mat_basico("Coche", (0.82, 0.83, 0.84), 0.22, 0.1)
M_AZUL, _, _ = mat_basico("BandaAzul", (0.10, 0.45, 0.72), 0.28, 0.15)
M_VIDRIO, _, B_VI = mat_basico("Vidrio", (0.05, 0.07, 0.09), 0.06, 0.4)
M_NEGRO, _, _ = mat_basico("Bajo", (0.04, 0.05, 0.06), 0.75)

# ---------------------------------------------------------------- geometría
piezas_est = []
piezas_tren = []


def caja(lista, nombre, centro, tamanos, material, bisel=0.012, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=centro)
    ob = bpy.context.object
    ob.name = nombre
    ob.scale = tamanos
    if rot:
        ob.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bisel > 0:
        mod = ob.modifiers.new("bisel", 'BEVEL')
        mod.width = bisel
        mod.segments = 2
        mod.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.data.materials.append(material)
    lista.append(ob)
    return ob


L = 12.0                    # largo del módulo
HA, HB = 4.6, 17.1          # caras interiores de las dos paredes
Y_VIA0, Y_VIA1 = 4.6, 12.5  # lecho de vía
EJES = (6.35, 10.71)        # ejes de vía (separación 4.36)
Z_ANDEN = 0.0
Z_VIA = -1.05
Z_TECHO = 4.1

# ---- suelos
caja(piezas_est, "losa_A", (0, HA / 2, -0.10), (L, HA, 0.20), M_TERRAZZO, 0.006)
caja(piezas_est, "losa_B", (0, HB - HA / 2, -0.10), (L, HA, 0.20), M_TERRAZZO, 0.006)
caja(piezas_est, "lecho", (0, (Y_VIA0 + Y_VIA1) / 2, -1.70),
     (L, Y_VIA1 - Y_VIA0, 0.36), M_HORMIGON, 0.006)

# ---- paredes, zócalos y techo
caja(piezas_est, "pared_A", (0, -0.15, Z_TECHO / 2), (L, 0.30, Z_TECHO), M_CERAMICA)
caja(piezas_est, "pared_B", (0, HB + 0.15, Z_TECHO / 2), (L, 0.30, Z_TECHO), M_CERAMICA)
caja(piezas_est, "zocalo_A", (0, 0.02, 0.15), (L, 0.08, 0.30), M_GRANITO, 0.004)
caja(piezas_est, "zocalo_B", (0, HB - 0.02, 0.15), (L, 0.08, 0.30), M_GRANITO, 0.004)
caja(piezas_est, "techo", (0, (HA + HB) / 2, Z_TECHO + 0.12), (L, HB - HA + 1.0, 0.24),
     M_HORMIGON, 0.006)

# ---- andenes: nariz de granito y franja podotáctil (los dos, enfrentados)
for (y0, signo, nom) in ((HA, -1, "A"), (HB, +1, "B")):
    yn = y0 - 0.11 * signo
    caja(piezas_est, "nariz_" + nom, (0, yn, 0.02), (L, 0.22, 0.04), M_GRANITO, 0.008)
    yt = y0 - 0.52 * signo
    caja(piezas_est, "tactil_" + nom, (0, yt, 0.005), (L, 0.60, 0.02), M_TACTIL, 0.003)
    # pared de fondo del andén bajo el borde (canto visto)
    caja(piezas_est, "canto_" + nom, (0, y0 + 0.01 * signo, -0.55),
         (L, 0.02, 1.10), M_GRANITO, 0.004)

# ---- vía: balasto, traviesas, carriles
for i, eje in enumerate(EJES):
    caja(piezas_est, "balasto_%d" % i, (0, eje, -1.48), (L, 2.9, 0.24), M_HORMIGON, 0.005)
    nT = 18
    for k in range(nT):
        xk = -L / 2 + 0.35 + k * (L - 0.7) / (nT - 1)
        caja(piezas_est, "traviesa_%d_%d" % (i, k), (xk, eje, -1.285),
             (0.26, 2.30, 0.15), M_HORMIGON, 0.008)
    for s in (-0.72, 0.72):
        caja(piezas_est, "carril_%d_%d" % (i, int(s * 100)), (0, eje + s, -1.13),
             (L, 0.075, 0.16), M_RAIL, 0.006)
    # catenaria rígida
    caja(piezas_est, "catenaria_%d" % i, (0, eje, 3.45), (L, 0.09, 0.14), M_ACERO, 0.006)

# ---- luminarias
for y in (HA / 2, HB - HA / 2):
    caja(piezas_est, "luminaria_%.0f" % y, (0, y, Z_TECHO - 0.06), (L - 0.6, 0.24, 0.06),
         M_EMISOR, 0.004)
for eje in EJES:
    caja(piezas_est, "luz_via_%.0f" % eje, (0, eje, Z_TECHO - 0.10), (L - 1.2, 0.16, 0.05),
         M_EMISOR, 0.004)

# ---- bancos en los dos andenes
for (y_pared, signo) in ((0.30, 1), (HB - 0.30, -1)):
    for x in (-3.6, 3.6):
        caja(piezas_est, "banco_as_%.1f_%.1f" % (y_pared, x), (x, y_pared, 0.45),
             (1.80, 0.42, 0.07), M_MADERA, 0.008)
        caja(piezas_est, "banco_re_%.1f_%.1f" % (y_pared, x),
             (x, y_pared - 0.19 * signo, 0.66), (1.80, 0.06, 0.34), M_MADERA, 0.006)
        for dx in (-0.78, 0.78):
            caja(piezas_est, "pata_%.1f_%.1f_%.1f" % (y_pared, x, dx),
                 (x + dx, y_pared, 0.22), (0.06, 0.34, 0.44), M_ACERO, 0.004)

# ---- rótulos luminosos en las paredes
for (y_p, signo) in ((0.03, 1), (HB - 0.03, -1)):
    for x in (-4.0, 4.0):
        caja(piezas_est, "rotulo_%.1f_%.1f" % (x, y_p), (x, y_p, 2.55),
             (2.20, 0.06, 0.55), M_EMISOR, 0.004)

# ---- TREN: un coche de 12 m sobre la vía 1 (eje 6.35)
# cotas reales: carril a 1,05 m bajo el andén, rueda de 0,84 m, piso del coche a nivel de andén
Y_TREN = EJES[0]
Z_RT = -1.05                      # cabeza de carril
caja(piezas_tren, "bajo", (0, Y_TREN, -0.135), (11.6, 2.10, 0.31), M_NEGRO, 0.02)
caja(piezas_tren, "caja", (0, Y_TREN, 1.035), (11.8, 2.30, 2.03), M_BLANCO, 0.03)
caja(piezas_tren, "techo_coche", (0, Y_TREN, 2.16), (11.5, 2.06, 0.22), M_BLANCO, 0.05)
caja(piezas_tren, "banda", (0, Y_TREN, 0.55), (11.85, 2.32, 0.16), M_AZUL, 0.006)
for lado in (-1, 1):
    yv = Y_TREN + lado * 1.15
    for k in range(6):
        xv = -4.4 + k * 1.76
        caja(piezas_tren, "vent_%d_%d" % (lado, k), (xv, yv, 1.35),
             (1.15, 0.05, 0.85), M_VIDRIO, 0.01)
    for k, xd in enumerate((-3.2, 0.0, 3.2)):
        caja(piezas_tren, "puerta_%d_%d" % (lado, k), (xd, yv + lado * 0.015, 0.95),
             (1.34, 0.06, 1.75), M_NEGRO, 0.012)
        caja(piezas_tren, "puerta_v_%d_%d" % (lado, k), (xd, yv + lado * 0.03, 1.35),
             (0.92, 0.04, 0.80), M_VIDRIO, 0.008)
for xc, sgn in ((-5.92, -1), (5.92, 1)):
    caja(piezas_tren, "cabina_%d" % sgn, (xc, Y_TREN, 1.00), (0.10, 2.20, 1.95), M_BLANCO, 0.03)
    caja(piezas_tren, "parabrisas_%d" % sgn, (xc + sgn * 0.02, Y_TREN, 1.45),
         (0.12, 1.75, 0.80), M_VIDRIO, 0.01)
    caja(piezas_tren, "faro_%d" % sgn, (xc + sgn * 0.02, Y_TREN, 0.35),
         (0.10, 0.35, 0.16), M_EMISOR, 0.01)
for xb in (-3.9, 3.9):
    caja(piezas_tren, "bogie_%.1f" % xb, (xb, Y_TREN, -0.62), (2.60, 2.00, 0.66), M_NEGRO, 0.02)
    for xr in (xb - 0.85, xb + 0.85):
        for yr in (-0.72, 0.72):
            bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.42, depth=0.12,
                                                location=(xr, Y_TREN + yr, -0.63),
                                                rotation=(math.pi / 2, 0, 0))
            rueda = bpy.context.object
            rueda.name = "rueda_%.1f_%.1f" % (xr, yr)
            rueda.data.materials.append(M_RAIL)
            piezas_tren.append(rueda)

# ---------------------------------------------------------------- luces del horneado
def area(nombre, centro, tamanos, potencia, rot=(0, 0, 0)):
    bpy.ops.object.light_add(type='AREA', location=centro)
    l = bpy.context.object
    l.name = nombre
    l.data.shape = 'RECTANGLE'
    l.data.size, l.data.size_y = tamanos
    l.data.energy = potencia
    l.rotation_euler = rot
    return l


for i, x in enumerate((-4.0, 0.0, 4.0)):
    # fluorescentes sobre cada andén
    for y in (HA / 2, HB - HA / 2):
        area("luz_%d_%.0f" % (i, y), (x, y, Z_TECHO - 0.16), (3.2, 0.20), 60.0)
    # lavado de las dos paredes
    area("lav_a_%d" % i, (x, 0.75, Z_TECHO - 0.35), (3.2, 0.12), 26.0, (math.radians(-64), 0, 0))
    area("lav_b_%d" % i, (x, HB - 0.75, Z_TECHO - 0.35), (3.2, 0.12), 26.0,
         (math.radians(64), 0, 0))
    # luz tenue sobre la vía
    area("via_%d" % i, (x, (Y_VIA0 + Y_VIA1) / 2, Z_TECHO - 0.25), (3.0, 1.6), 30.0)

mundo = bpy.data.worlds.new("mundo")
mundo.use_nodes = True
mundo.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.06, 0.08, 1)
mundo.node_tree.nodes["Background"].inputs[1].default_value = 0.8
esc.world = mundo

# ---------------------------------------------------------------- unir y desplegar UV
def unir(lista, nombre):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in lista:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = lista[0]
    bpy.ops.object.join()
    ob = bpy.context.object
    ob.name = nombre
    return ob


est = unir(piezas_est, "Estacion")
tren = unir(piezas_tren, "Tren")

def exportar(ob, ruta):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(
        filepath=ruta, export_format='GLB', use_selection=True, export_apply=True,
        export_materials='NONE', export_texcoords=True, export_normals=True,
        export_lights=False, export_cameras=False)

bpy.ops.object.select_all(action='DESELECT')
est.select_set(True)
tren.select_set(True)
bpy.context.view_layer.objects.active = est
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.0, island_margin=0.003, area_weight=0.0,
                         correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')

img = bpy.data.images.new("atlas", RES, RES, alpha=False)
img.colorspace_settings.name = 'sRGB'
for ob in (est, tren):
    for m in ob.data.materials:
        a = m.node_tree
        n = a.nodes.new("ShaderNodeTexImage")
        n.image = img
        n.location = (-200, 500)
        n.select = True
        a.nodes.active = n

bpy.ops.object.select_all(action='DESELECT')
est.select_set(True)
tren.select_set(True)
bpy.context.view_layer.objects.active = est

if PRUEBA:
    SOLO_LUZ = True
if not SOLO_LUZ:
    esc.render.bake.use_pass_direct = False
    esc.render.bake.use_pass_indirect = False
    esc.render.bake.use_pass_color = True
    bpy.ops.object.bake(type='DIFFUSE')
    img.filepath_raw = os.path.join(SALIDA, "e_albedo.png"); img.file_format = 'PNG'; img.save()
    print("HORNEADO: albedo")

if 'foto' in sys.argv:
    bpy.ops.object.camera_add(location=(4.8, 2.1, 1.62),
                              rotation=(math.radians(87), 0, math.radians(66)))
    esc.camera = bpy.context.object
    esc.camera.data.lens = 20
    esc.render.resolution_x, esc.render.resolution_y = 900, 506
    esc.cycles.samples = 12
    esc.render.filepath = os.path.join(SALIDA, "foto.png")
    bpy.ops.render.render(write_still=True)
    print("FOTO lista")
    sys.exit(0)

if PRUEBA:
    exportar(est, os.path.join(SALIDA, "estacion.glb"))
    exportar(tren, os.path.join(SALIDA, "tren.glb"))
    print("PRUEBA est verts %d caras %d | tren verts %d caras %d" % (
        len(est.data.vertices), len(est.data.polygons),
        len(tren.data.vertices), len(tren.data.polygons)))
    sys.exit(0)

img.colorspace_settings.name = 'Non-Color'
esc.render.bake.use_pass_direct = True
esc.render.bake.use_pass_indirect = True
esc.render.bake.use_pass_color = False
bpy.ops.object.bake(type='DIFFUSE')
img.filepath_raw = os.path.join(SALIDA, "e_luz.png"); img.file_format = 'PNG'; img.save()
print("HORNEADO: luz")

if not SOLO_LUZ:
    bpy.ops.object.bake(type='ROUGHNESS')
    img.filepath_raw = os.path.join(SALIDA, "e_rugosidad.png"); img.file_format = 'PNG'; img.save()
    print("HORNEADO: rugosidad")
    esc.render.bake.normal_space = 'TANGENT'
    bpy.ops.object.bake(type='NORMAL')
    img.filepath_raw = os.path.join(SALIDA, "e_normal.png"); img.file_format = 'PNG'; img.save()
    print("HORNEADO: normal")

# ---------------------------------------------------------------- exportar

exportar(est, os.path.join(SALIDA, "estacion.glb"))
exportar(tren, os.path.join(SALIDA, "tren.glb"))
print("EXPORTADO estacion.glb y tren.glb")
print("ESTACION verts %d caras %d | TREN verts %d caras %d" %
      (len(est.data.vertices), len(est.data.polygons),
       len(tren.data.vertices), len(tren.data.polygons)))
