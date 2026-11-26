"""
================================================================================
CONTROLADOR VISUAL DEL MODELO BLENDER — ESTABLO LECHERO (DIN 18910 / TFG)
================================================================================
Archivos del modelo 3D (sincronizados y con texturas PBR empaquetadas):
  - Blender (.blend): C:/Users/Juan Antonio/establo_tfg_3d/establo_lechero_tfg_din18910.blend
  - Exportación (.glb): C:/Users/Juan Antonio/establo_tfg_3d/establo_lechero_tfg_din18910.glb

Dentro del archivo .blend ya está embebido y registrado el módulo Python
`controlador_establo.py` (en el Text Editor de Blender con `Register` activo).

1. USO EN BLENDER (desde Python o driver externo):
--------------------------------------------------------------------------------
    import bpy
    ctrl = bpy.data.texts["controlador_establo.py"].as_module()

    # u1 = 0% -> Aspas completamente paradas (0 rad/s) y lamas cerradas
    ctrl.set_ventilacion(u1=0)

    # u1 = 0..100% -> Giro de extractores y apertura de lamas proporcional a u1
    ctrl.set_ventilacion(u1=75, u2=0, u3=40, camara="cenital", mostrar_techo=False)

2. NOMBRES DE LOS NODOS EN EL ARCHIVO BLENDER (.blend / .glb) PARA TU HTML:
--------------------------------------------------------------------------------
  - Cámara cenital (activa por defecto):  "Camera_Cenital"
  - Cámara vista 3/4:                     "Camera"
  - Cámara interior pasillo:              "Camera_Interior"
  - Grupo del techo (oculto por defecto): "Grupo_Cubierta_Techo"
  - Rotores extractores axiales (u1):     "u1_Extractor_Rotor_Aspas_Sur"
                                          "u1_Extractor_Rotor_Aspas_Norte"
  - Rejillas de admisión Este (u1):       "u1_Rejilla_Admision_Este_01" .. "04"
  - Aerotermos 50 kW (u2):                "u2_Aerotermo_Calefactor_50kW_01" .. "02"
================================================================================
"""

import bpy

if "controlador_establo.py" in bpy.data.texts:
    ctrl = bpy.data.texts["controlador_establo.py"].as_module()
    print("Controlador cargado desde controlador_establo.py. Estado actual:", ctrl.ESTADO)
