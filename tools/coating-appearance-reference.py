"""Regenerate the image reference for renderer.reference.test.ts with Mitsuba 3.9.0."""

import json
import math
from pathlib import Path

import mitsuba as mi

mi.set_variant("scalar_rgb")
T = mi.ScalarTransform4f
WIDTH, HEIGHT = 48, 36
RADIUS, THICKNESS = 35, 3
ROOM, PANEL = 0.012, 2.0
CAMERA_AZ, CAMERA_EL = 36, 12
LIGHT_AZ, LIGHT_EL, LIGHT_SIZE = -33, -14, 8
MIRROR = {"type": "conductor", "material": "none", "specular_reflectance": 0.5}


def position(azimuth, elevation, distance):
    a, e = map(math.radians, [azimuth, elevation])
    return [distance * math.sin(a) * math.cos(e), distance * math.sin(e),
            distance * math.cos(a) * math.cos(e)]


def studio(camera_az, camera_el, light_az, light_el):
    camera_distance = 3.6 * RADIUS
    lamp_distance = 12 * RADIUS
    lamp_frame = T.look_at(origin=position(light_az, light_el, lamp_distance),
                           target=[0, 0, 0], up=[0, 1, 0])
    lamp_half_width = lamp_distance * math.tan(math.radians(LIGHT_SIZE) / 2)
    return {
        "type": "scene",
        "integrator": {"type": "path", "max_depth": 4, "rr_depth": 5},
        "sensor": {
            "type": "perspective", "fov_axis": "y",
            "fov": math.degrees(2 * math.atan(1.35 * RADIUS / camera_distance)),
            "to_world": T.look_at(origin=position(camera_az, camera_el, camera_distance),
                                  target=[0, 0, 0], up=[0, 1, 0]),
            "film": {"type": "hdrfilm", "width": WIDTH, "height": HEIGHT},
        },
        "room": {"type": "constant", "radiance": ROOM},
        "lamp": {"type": "rectangle", "to_world": lamp_frame @ T.scale(lamp_half_width),
                 "emitter": {"type": "area", "radiance": PANEL}},
    }


def plate(bsdf, tilt=0):
    half = THICKNESS / 2
    rotation = T.rotate([1, 0, 0], -tilt)
    return {
        "front": {"type": "disk", "to_world": rotation @ T.translate([0, 0, half]) @ T.scale(RADIUS),
                  "bsdf": bsdf},
        "back": {"type": "disk", "to_world": rotation @ T.translate([0, 0, -half])
                 @ T.rotate([1, 0, 0], 180) @ T.scale(RADIUS), "bsdf": bsdf},
        "rim": {"type": "cylinder", "p0": rotation @ mi.Point3f(0, 0, -half),
                "p1": rotation @ mi.Point3f(0, 0, half), "radius": RADIUS, "bsdf": bsdf},
    }


def ray_at(scene, x, y):
    ray, _ = scene.sensors()[0].sample_ray(0, 0, [x / WIDTH, y / HEIGHT], [0.5, 0.5])
    return mi.RayDifferential3f(ray)


def mirror_pixel(scene, sampler, x, y, front_cap):
    ray = ray_at(scene, x + 0.5, y + 0.5)
    if front_cap:
        hit = scene.ray_intersect(ray)
        if not hit.is_valid() or math.hypot(hit.p.x, hit.p.y) > RADIUS:
            return " "
    radiance, _, _ = scene.integrator().sample(scene, sampler, ray)
    if radiance[0] > 0.1:
        return "#"
    return "o" if radiance[0] < ROOM * 0.75 else "."


def mirror_image(surfaces, camera_light=(CAMERA_AZ, CAMERA_EL, LIGHT_AZ, LIGHT_EL), front_cap=False):
    scene = mi.load_dict(studio(*camera_light) | surfaces)
    sampler = scene.sensors()[0].sampler()
    return ["".join(mirror_pixel(scene, sampler, x, y, front_cap) for x in range(WIDTH))
            for y in range(HEIGHT)]


def rear_reflection():
    # A black card catches transmitted rays. Four vertices include the front
    # reflection and the first reflection from the polished back surface.
    model = studio(0, 0, 0, 0) | plate({"type": "dielectric", "int_ior": 1.5, "ext_ior": 1.0})
    model["card"] = {"type": "rectangle", "to_world": T.translate([0, 0, -2 * RADIUS]) @ T.scale(1000),
                     "bsdf": {"type": "diffuse", "reflectance": 0.0}}
    scene = mi.load_dict(model)
    ray = ray_at(scene, WIDTH / 2, HEIGHT / 2)
    sampler = scene.sensors()[0].sampler()
    sampler.seed(1)
    count = 100000
    values = (scene.integrator().sample(scene, sampler, ray)[0][0] for _ in range(count))
    return sum(values) / count


def transmitted_coordinates():
    # Sample the transmitted lobe at both boundaries. This isolates Snell
    # refraction from the angular variation in the Fresnel weights.
    model = studio(CAMERA_AZ, CAMERA_EL, LIGHT_AZ, LIGHT_EL)
    model |= plate({"type": "dielectric", "int_ior": 1.5, "ext_ior": 1.0})
    model["card"] = {"type": "rectangle", "to_world": T.translate([0, 0, -2.2 * RADIUS])
                     @ T.scale(2.5 * RADIUS)}
    scene = mi.load_dict(model)
    probes = []
    for x, y in [(19, 13), (22, 23), (30, 16), (27, 11), (24, 18)]:
        ray = ray_at(scene, x + 0.5, y + 0.5)
        for expected in ["front", "back"]:
            hit = scene.ray_intersect(ray)
            assert hit.shape.id() == expected
            sample, _ = hit.bsdf().sample(mi.BSDFContext(), hit, 0.999, [0.5, 0.5])
            assert mi.has_flag(sample.sampled_type, mi.BSDFFlags.DeltaTransmission)
            ray = hit.spawn_ray(hit.to_world(sample.wo))
        card = scene.ray_intersect(ray)
        assert card.shape.id() == "card"
        probes.append([x, y, card.uv[0]])
    return probes


if __name__ == "__main__":
    curve_radius = 530 / 6
    curved = mirror_image({"front": {"type": "sphere", "radius": curve_radius,
                           "center": [0, 0, THICKNESS / 2 - curve_radius], "bsdf": MIRROR}}, front_cap=True)
    fixture = {
        "plate": mirror_image(plate(MIRROR)),
        "overhead": mirror_image(plate(MIRROR, tilt=60), camera_light=(0, 40, 0, 80)),
        "b6Interior": [row[17:31] for row in curved[11:25]],
        "glassReflection": rear_reflection(),
        "transmittedU": transmitted_coordinates(),
    }
    target = Path(__file__).resolve().parents[1] / "app/src/features/coatingAppearance/mitsuba-reference.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(fixture, indent=2) + "\n", encoding="utf-8")
