/* Draws Siklab, the mascot (npm run siklab): every pose side by side in one picture, src/siklab/siklab.webp, and the steps of his run in
   src/siklab/run.webp (what the page shows while something loads), and larger ones for the story picture in src/siklab/story.webp.
   Needed only after changing siklab.frag or the list of poses. The light and the clay are those of the 3D icons (clay.frag). */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { browser } from "./browser.mjs";
import { POSES, STEPS, STORY } from "../../src/siklab/poses.js";

const SIZE = 360, RUN = 240, BIG = 640;   // twice the largest size on screen
const COLOURS = ["#ff8038", "#ffc95c", "#a3174c", "#ffffff", "#3a0718", "#ff8f8f", "#8fd0ff", "#ff7f8c"];   // the same in every theme: this is a character, not decoration
const clay = fs.readFileSync("scripts/icons3d/clay.frag", "utf8");
const part = (from, to) => clay.slice(from ? clay.indexOf(from) : 0, to ? clay.indexOf(to) : undefined);
const change = (s, a, b) => { if (!s.includes(a)) throw new Error("clay.frag changed: " + a); return s.replace(a, b); };
let light = part("vec3 nor(vec3 p)");
light = change(light, "/R.y*1.28;", "/R.y*1.36;v.y+=.02;");
light = change(light, "ay=-.48,ax=-.34", "ay=-.24,ax=-.13");
light = change(light, "int m=int(h.y+.5);", "int m=paint(p,int(h.y+.5));");
const shader = change(part("", "vec2 map(vec3 p)"), "uniform vec3 C[5]", "uniform vec3 C[8]") + fs.readFileSync("scripts/icons3d/siklab.frag", "utf8") + light;

const page = `<!doctype html><pre id="out"></pre><script>
const S=${SIZE},FS=${JSON.stringify(shader)};
const cv=document.createElement("canvas");const g=cv.getContext("webgl2",{preserveDrawingBuffer:true}),P=g.createProgram();
for(const [t,s] of [[g.VERTEX_SHADER,"#version 300 es\\nvoid main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0,1);}"],[g.FRAGMENT_SHADER,FS]]){const x=g.createShader(t);g.shaderSource(x,s);g.compileShader(x);if(!g.getShaderParameter(x,g.COMPILE_STATUS))out.textContent="NOT DRAWN: "+g.getShaderInfoLog(x);g.attachShader(P,x);}
g.linkProgram(P);g.useProgram(P);const U=n=>g.getUniformLocation(P,n);
g.uniform3fv(U("C"),${JSON.stringify(COLOURS.flatMap((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)))});
const sheet=(n,size,pose,t)=>{const w=Math.max(S,size)*2;cv.width=cv.height=w;g.viewport(0,0,w,w);g.uniform2f(U("R"),w,w);const c=document.createElement("canvas");c.width=size*n;c.height=size;const x=c.getContext("2d");x.imageSmoothingQuality="high";
for(let i=0;i<n;i++){g.uniform1i(U("I"),pose(i));g.uniform1f(U("T"),t(i));g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.drawArrays(g.TRIANGLES,0,3);x.drawImage(cv,i*size,0,size,size);}return c.toDataURL("image/webp",.88);};
if(!out.textContent)out.textContent=sheet(${POSES.length},S,(i)=>i,()=>0)+" "+sheet(${STEPS},${RUN},()=>${POSES.length},(i)=>i*2*Math.PI/${STEPS})+" "+sheet(${STORY.length},${BIG},(i)=>${JSON.stringify(STORY.map((p) => (p === "run" ? POSES.length : POSES.indexOf(p))))}[i],()=>1.5*Math.PI);
</script>`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "siklab-"));
try {
  fs.writeFileSync(path.join(tmp, "page.html"), page);
  const dom = execFileSync(browser(), ["--headless", "--enable-gpu", ...(process.platform === "darwin" ? ["--use-angle=metal"] : []), "--user-data-dir=" + path.join(tmp, "profile"), "--dump-dom", "file://" + path.join(tmp, "page.html")], { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).toString();
  const made = dom.match(/<pre id="out">data:image\/webp;base64,([A-Za-z0-9+/=]+) data:image\/webp;base64,([A-Za-z0-9+/=]+) data:image\/webp;base64,([A-Za-z0-9+/=]+)/);
  if (!made) throw new Error((dom.match(/<pre id="out">(NOT DRAWN[^<]*)/) || ["", "Could not draw Siklab"])[1]);
  fs.writeFileSync("src/siklab/siklab.webp", Buffer.from(made[1], "base64"));
  fs.writeFileSync("src/siklab/run.webp", Buffer.from(made[2], "base64"));
  fs.writeFileSync("src/siklab/story.webp", Buffer.from(made[3], "base64"));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log("Drew Siklab: " + POSES.join(", ") + ", and running in " + STEPS + " steps.");
