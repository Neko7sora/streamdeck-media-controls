import {plus, xl} from "./geometry.js";

// Render just the hardware. The live SDK feedback and accessible buttons share
// this orthographic projection, so they remain real DOM controls when tilted.
function shaders(geometry) {
  const {width, height, keyY, stripY, dialY, pitch} = geometry;
  const large = geometry === xl;
  const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
layout(location=2) in float material;
uniform mat4 view;
out vec3 pos;
out vec3 norm;
flat out int surface;
void main() {
  surface = int(material);
  pos = point / ${large ? 128 : 256}.;
  if (surface == 4) pos.x += float(gl_InstanceID)*${pitch};
  else {
    pos.x += float(gl_InstanceID % ${geometry.columns})*${geometry.columnX(1)-geometry.columnX(0)};
    pos.y -= float(gl_InstanceID / ${geometry.columns})*${keyY(0)-keyY(1)};
  }
  if (surface == 3 && pos.z < .02) surface = 0;
  norm = mat3(view)*normal;
  vec3 p = (view*vec4(pos,1.)).xyz;
  gl_Position = vec4(p / vec3(${width/2},${height/2},-200.),1.);
}`;

  const fragment = `#version 300 es
precision highp float;
in vec3 pos;
in vec3 norm;
flat in int surface;
out vec4 pixel;

float boxDistance(vec2 p,vec2 size,float r) {
  vec2 d = abs(p)-size+r;
  return min(max(d.x,d.y),0.)+length(max(d,0.))-r;
}
float grain(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z)-.5;
}

void main() {
  vec3 n = normalize(norm);
  vec3 light = normalize(vec3(-.45,.76,.65));
  float diffuse = max(0.,dot(n,light));
  float gloss = max(0.,dot(n,normalize(light+vec3(0,0,1))));
  float rim = pow(max(0.,1.-abs(n.z)),3.);
  float noise = grain(pos.xy*82.+pos.z);
  float column = clamp(floor(pos.x/${pitch}),-${geometry.dials/2}.,${geometry.dials/2-1}.)+.5;
  vec2 knob = pos.xy - vec2(column*${pitch},${dialY});
  float brightness = .055 + .14*diffuse + .17*pow(gloss,24.) + .1*rim;
  if (surface == 0 || surface == 6) {
    // Matte shell with contact shadows along the recessed controls.
    float falloff = (pos.y-pos.x)/140.;
    brightness += falloff*.078 + noise*.046;
    if (pos.z > -6.) {
      vec2 key = pos.xy + vec2(-.3,.55);
      ${large ? "key -= vec2(clamp(round(key.x/19.308),-4.,4.)*19.308,68.852-clamp(round((68.852-key.y)/19.308),0.,3.)*19.308);" :
        `key -= vec2(column*29.5,key.y>${(keyY(0)+keyY(1))/2} ? ${keyY(0)} : ${keyY(1)});`}
      float kd = boxDistance(key,vec2(${large ? 8.6 : 9.75}),3.4);
      float sd = boxDistance(pos.xy-vec2(0,${stripY}),vec2(${large ? "87.1,13.25" : "60.1,12.4"}),2.4);
      brightness *= .48+.52*smoothstep(0.,2.4,min(kd,sd));
      brightness *= .7+.3*smoothstep(-4.,0.,pos.z);
      brightness *= .23+.77*smoothstep(5.,14.,length(knob-vec2(1.6,-2.5)));
    }
  } else if (surface == 1 || surface == 2) {
    brightness = .018 + .025*diffuse + .5*pow(gloss,38.) + .12*rim;
  } else if (surface == 3) {
    brightness = .62+.32*diffuse;
  } else if (surface == 4) {
    // Radial machining marks on the metal caps and a dark diamond knurl.
    if (pos.z > ${geometry.depth.dials-.02}) {
      float theta = atan(knob.y,knob.x);
      float sheen = pow(abs(cos(theta+1.02)),5.);
      float detail = 1.-smoothstep(.11,.28,fwidth(length(knob)));
      brightness = .077 + .22*sheen + .08*diffuse + .04*detail*cos(length(knob)*18.) + noise*.035;
    } else {
      brightness = .044 + .115*diffuse + .24*pow(gloss,16.) + .08*rim;
      brightness *= .45+.55*smoothstep(.3,12.,pos.z);
    }
  } else {
    brightness = brightness*.78+noise*.024;
  }
  pixel = vec4(brightness*vec3(.97,.985,1.04),1.);
}`;

  return {vertex, fragment};
}

export function renderer(canvas, data, large = false) {
  const geometry = large ? xl : plus;
  const {vertex, fragment} = shaders(geometry);
  const gl = canvas.getContext("webgl2", {alpha:true, antialias:true});
  if (!gl) throw new Error("WebGL 2 unavailable");
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const view = gl.getUniformLocation(program, "view");
  const counts = new DataView(data);
  const body = counts.getUint32(0, true), key = counts.getUint32(4, true);
  const vertices = new Uint8Array(data, 8);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  for (const [location, size, type, offset] of [[0,3,gl.SHORT,0],[1,3,gl.BYTE,6],[2,1,gl.UNSIGNED_BYTE,9]]) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, type, type === gl.BYTE, 10, offset);
  }
  const draw = matrix => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(view, false, matrix.toFloat32Array());
    gl.drawArrays(gl.TRIANGLES, 0, body);
    gl.drawArraysInstanced(gl.TRIANGLES, body, key, geometry.columns*geometry.rows);
    gl.drawArraysInstanced(gl.TRIANGLES, body + key, vertices.length/10 - body - key, geometry.dials);
  };
  draw.dispose = () => {
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
  return draw;
}
