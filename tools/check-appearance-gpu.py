# /// script
# dependencies = ["moderngl>=5.10,<6"]
# ///
"""Run with uv run tools/check-appearance-gpu.py on a machine with OpenGL 3.3."""

from math import sqrt
from pathlib import Path
from struct import unpack

import moderngl

ANALYTIC = Path(__file__).resolve().parents[1] / "app/src/features/coatingAppearance/gpuAnalytic.glsl"
VERTEX = """#version 330
void main() { gl_PointSize = 1.; gl_Position = vec4(0., 0., 0., 1.); }
"""
HEADER = """#version 330
uniform float uAperture, uHalfThickness;
uniform vec2 uCurvature, uRim;
uniform int previous;
uniform vec3 origin, direction;
out vec2 result;
const float FAR_T = 1.e30;
struct Hit {float t; vec3 n; int face;};
Hit miss() {return Hit(FAR_T, vec3(0.), -1);}
"""
PROBE = """
void main() {
    Hit hit = intersectPart(origin, direction, 2.e-6 * uAperture, previous);
    result = vec2(hit.face, hit.t);
}
"""


def check(context, power):
    program = context.program(vertex_shader=VERTEX, fragment_shader=HEADER + ANALYTIC.read_text("utf8") + PROBE)
    vertex = context.vertex_array(program, [])
    target = context.simple_framebuffer((1, 1), components=2, dtype="f4")
    target.use()
    radius = 530 / power
    edge = sqrt(radius ** 2 - 25 ** 2) - radius
    program["uAperture"].value = 25
    program["uHalfThickness"].value = .5
    program["uCurvature"].value = (1 / radius, 1 / radius)
    program["uRim"].value = (edge - .5, edge + .5)

    def verify(previous, origin, direction, face, distance):
        if "previous" in program:
            program["previous"].value = previous
        program["origin"].value = origin
        program["direction"].value = direction
        vertex.render(mode=moderngl.POINTS, vertices=1)
        actual, travel = unpack("ff", target.read(components=2, dtype="f4"))
        if actual != face or abs(travel - distance) > .0002:
            raise AssertionError(f"{power} D from {origin} along {direction} expected face {face} "
                                 f"at {distance} mm, got face {actual} at {travel} mm")

    # A rounded hit 60 nm outside the face exceeds the 50 nm cutoff on a 50 mm lens.
    verify(0, (0, 0, .50006), (0, 0, -1), 1, 1)
    verify(1, (0, 0, -.50006), (0, 0, 1), 0, 1)
    # A grazing chord can return to the same face. Its length is the normal
    # component of the unit direction times the sphere or cylinder diameter.
    verify(0, (0, 0, .50006), (sqrt(1 - .08 ** 2), 0, -.08), 0, 2 * radius * .08)
    verify(2, (25.00006, 0, edge), (-.02, sqrt(1 - .02 ** 2), 0), 2, 1)


if __name__ == "__main__":
    ctx = moderngl.create_standalone_context()
    for diopters in (20.75, 8.5):
        check(ctx, diopters)
    print("Appearance lens and rim intersections passed on", ctx.info["GL_RENDERER"])
