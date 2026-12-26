// Zeus da hero: a arte das placas ganha vida em WebGL, sem biblioteca.
// img/zeus.webp é a arte; img/zeus-mapa.webp guarda, em cima, movimento/raio/profundidade (B/G/R)
// e, embaixo, olhos/ouro/recorte (B/G/R). Sem WebGL ou com movimento reduzido, fica a imagem parada.
{
const box = document.getElementById('zeus'), img = document.getElementById('zeusImg'), cv = document.getElementById('zeusGl');
const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `
precision highp float;
uniform vec2 uRes;uniform vec4 uBox;uniform vec2 uMouse;uniform float uT,uHit,uSeed,uBoot,uZoom,uDark;
uniform sampler2D uImg,uMap;
const vec3 BG=vec3(.0392,.0392,.0431);
float h1(float n){return fract(sin(n*127.1)*43758.5453);}
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float n1(float x){float i=floor(x);return mix(h1(i),h1(i+1.),fract(x))-.5;}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n2(p);p=p*2.03+7.1;a*=.5;}return s;}
vec3 mapA(vec2 u){return texture2D(uMap,vec2(u.x,u.y*.498+.001)).rgb;}
vec3 mapB(vec2 u){return texture2D(uMap,vec2(u.x,u.y*.498+.501)).rgb;}
// raio quebrado que desce de a até b; a ponta b não se mexe
float bolt(vec2 p,vec2 a,vec2 b,float s,float amp,float w){
  float k=min(1.,(p.y-a.y)/(b.y-a.y));if(k<-.02)return 0.;
  float free=min(1.,(1.-k)*4.),mid=mix(a.x,b.x,k),bend=n1(k*5.+s)*1.5,below=max(0.,p.y-b.y);
  float x=mid+amp*free*(bend+n1(k*13.+s*3.)*.7+n1(k*34.+s*7.)*.28);
  float d=length(vec2(p.x-x,below*2.)),far=length(vec2(p.x-mid,below));
  return w/(d+w*.25)+.55*exp(-d/(w*4.))+.10*exp(-far/(w*30.));
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec2 face=uBox.xy+uBox.zw*vec2(.56,.3);
  px=face+(px-face)/uZoom;
  float S=uBox.w;
  // flutua: sobe e desce, deriva de lado e inclina um pouco
  vec2 mid=uBox.xy+uBox.zw*vec2(.5,.5),air=vec2(sin(uT*.47)*.006,sin(uT*.95)*.022)*S;
  float an=sin(uT*.62+.8)*.011,ca=cos(an),sa=sin(an);
  vec2 r=px-mid-air;
  vec2 uv=(vec2(ca*r.x+sa*r.y,-sa*r.x+ca*r.y)+mid-uBox.xy)/uBox.zw;
  float inside=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);

  // corpo: respira, balança de leve e acompanha o mouse em 3D
  vec2 look=uMouse*vec2(.021,.010)+vec2(sin(uT*.55)*.007,sin(uT*.41+1.)*.003);
  float up=1.-smoothstep(.25,.72,uv.y);
  vec2 q=uv;
  q.y+=sin(uT*1.15)*.0024*up;
  q.x-=(q.x-.5)*sin(uT*1.15)*.006*smoothstep(.2,.0,abs(uv.y-.5));
  float z=mapA(clamp(q,0.,1.)).r;
  z=mapA(clamp(q-look*(z-.42),0.,1.)).r;
  q-=look*(z-.42);
  // nuvens rolam; cabelo, barba e manto se mexem pouco
  float mv=mapA(clamp(q,0.,1.)).b;
  vec2 fl=vec2(fbm(q*vec2(5.,7.)+vec2(uT*.10,-uT*.05)),fbm(q*vec2(5.,7.)+vec2(9.-uT*.07,4.+uT*.09)))-.47;
  q+=fl*mv*vec2(.050,.036);
  q.y+=mv*sin(uT*.95-1.1)*.0045; // as nuvens chegam um pouco depois
  // os raios da arte tremem fora do corpo
  float cut0=mapB(clamp(q,0.,1.)).r;
  float st=floor(uT*9.);
  vec2 jit=vec2(n2(q*17.+st*3.7),n2(q*17.+st*5.3+40.))-.5;
  q+=jit*.017*(1.-cut0);
  vec2 c=clamp(q,0.,1.);
  vec3 A=mapA(c),B=mapB(c);
  vec3 art=texture2D(uImg,c).rgb*inside;
  float edge=smoothstep(0.,.05,uv.x)*smoothstep(1.,.95,uv.x)*smoothstep(0.,.02,uv.y);
  float cut=B.r*inside;

  // luz: normal tirada da profundidade, clarão vindo da lança
  float e=.004;
  vec2 g=vec2(mapA(c+vec2(e,0.)).r-mapA(c-vec2(e,0.)).r,mapA(c+vec2(0.,e*.66)).r-mapA(c-vec2(0.,e*.66)).r);
  vec3 N=normalize(vec3(-g*5.5,1.));
  vec2 tip=vec2(.129,.022);
  vec3 Lh=normalize(vec3((tip-q)*vec2(1.,1.5)+vec2(0.,-.12),.32));
  float key=max(dot(N,Lh),0.);
  vec3 body=art*(.86+.07*sin(uT*.8));
  body*=mix(.50,1.,uBoot)*(1.+uHit*(.25+1.0*key));
  body+=vec3(1.,.80,.42)*pow(key,3.)*uHit*.24*(1.-A.g)*smoothstep(.02,.25,dot(art,vec3(.33)));
  // brilho que corre pelo ouro
  float sw=fract(uT*.115)*2.6-.8;
  float ln=exp(-pow((q.x*.55+q.y-sw)*9.,2.));
  body+=B.g*vec3(1.,.82,.45)*ln*.55;
  // energia correndo pelos raios
  float zone=n2(q*5.+vec2(0.,st*1.7));
  float fk=.45+.95*zone*zone*1.6+.25*n2(vec2(st*.9,3.));
  float run=pow(.5+.5*sin(q.y*26.+q.x*9.+uT*5.),6.);
  float pw=fk+run*.55+uHit*1.05;
  float bp=clamp(pw,.55,2.);
  vec3 warm=max(max(body.r,body.g),body.b)*vec3(1.,.70,.30);
  body=mix(body,mix(warm,body,smoothstep(.6,1.05,bp)),A.g)*mix(1.,bp,A.g*.8);
  // olhos
  float eye=B.b*(.10+.10*sin(uT*1.7)+uHit*1.35);
  body+=vec3(1.,.74,.26)*eye;

  // atrás dele: tempestade, clarões e o raio que cai na lança
  vec2 sp=px/S;
  float cl=fbm(sp*2.1+vec2(uT*.030,uT*.012)+fbm(sp*3.4-uT*.025)*.7);
  float near=exp(-dot((uv-vec2(.45,.36))*vec2(1.05,1.5),(uv-vec2(.45,.36))*vec2(1.05,1.5))*2.1);
  vec3 back=BG+vec3(.50,.35,.14)*smoothstep(.38,.85,cl)*near*(.20+uHit*.85);
  back+=vec3(.60,.42,.17)*near*(.035+uHit*.10);
  float gl=clamp(pw,.25,2.2);
  back+=art*edge*mix(1.,gl,.9);
  // névoa e luz embaixo dele, que apertam quando ele desce
  vec2 fd=(px-uBox.xy)/uBox.zw-vec2(.46,.80);
  float low=.5+.5*sin(uT*.95);
  float mist=fbm(vec2(fd.x*3.2+uT*.05,fd.y*9.-uT*.03)+fbm(fd*6.+uT*.04));
  back+=vec3(.62,.46,.24)*exp(-dot(fd*vec2(2.3,13.),fd*vec2(2.3,13.)))*(.10+.30*mist)*(.55+.45*low+uHit*.7);
  vec2 tr=tip*uBox.zw+uBox.xy-look*.2*uBox.zw-mid;
  vec2 T=vec2(ca*tr.x-sa*tr.y,sa*tr.x+ca*tr.y)+mid+air;
  if(uHit>.01){
    float b=bolt(px,vec2(T.x+S*(h1(uSeed)*.34-.10),-S*.08),T,uSeed,S*.085,S*.0030);
    vec2 a2=vec2(T.x+S*(.36+.20*h1(uSeed+2.)),-S*.08);
    float b2=bolt(px,a2,vec2(a2.x+S*(.05+.10*h1(uSeed+5.)),S*.34),uSeed+9.,S*.10,S*.0016)*.5;
    float bb=(b+b2*(1.-smoothstep(.08,.30,px.y/S)))*uHit;
    vec3 bc=vec3(1.,.72,.30)*bb*.8+vec3(1.,.95,.82)*smoothstep(.9,2.4,bb);
    back+=bc;
    body+=vec3(1.,.84,.5)*exp(-length(px-T)/(S*.045))*uHit*.9;
    back+=vec3(1.,.82,.45)*exp(-length(px-T)/(S*.05))*uHit*.8;
  }
  vec3 col=mix(back,body,cut);
  // faíscas subindo
  for(int i=0;i<2;i++){
    float fi=float(i),gs=S*(.085+.05*fi);
    vec2 w=px;w.y+=uT*S*(.045+.03*fi);w.x+=sin(px.y/S*9.+uT*.7+fi*3.)*S*.012;
    vec2 id=floor(w/gs);float r=h2(id+fi*17.);
    if(r>.62){
      vec2 o=vec2(h2(id+3.1),h2(id+8.7))*.7+.15;
      float dd=length(w-(id+o)*gs)/S;
      float tw=.5+.5*sin(uT*(2.+4.*r)+r*40.);
      col+=vec3(1.,.70,.28)*exp(-dd*dd/(1.6e-6+2.2e-6*r))*tw*near*1.3;
    }
  }
  float on=uBoot*uDark;
  col=mix(BG,min(col,1.)*mix(vec3(1.,.70,.36),vec3(1.),smoothstep(.35,1.,on)),on); // acende em ouro
  col+=(h2(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`;

const still = () => { box.classList.add('parado'); };
const start = () => {
  const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return still();
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return still();
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; for (const n of ['uRes', 'uBox', 'uMouse', 'uT', 'uHit', 'uSeed', 'uBoot', 'uZoom', 'uDark', 'uImg', 'uMap']) U[n] = gl.getUniformLocation(pr, n);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const tex = (i, el) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, el);
  };
  tex(0, img); tex(1, map); gl.uniform1i(U.uImg, 0); gl.uniform1i(U.uMap, 1);

  // A posição do Zeus vem do CSS (#zeusImg); aqui só acompanha.
  let q = Math.min(devicePixelRatio || 1, 1.5), rect = [0, 0, 1, 1];
  const fit = () => {
    const w = box.clientWidth, h = box.clientHeight;
    cv.width = Math.round(w * q); cv.height = Math.round(h * q); gl.viewport(0, 0, cv.width, cv.height);
    const a = img.getBoundingClientRect(), b = box.getBoundingClientRect();
    rect = [a.left - b.left, a.top - b.top, a.width, a.height].map((v) => v * q);
  };
  new ResizeObserver(fit).observe(box); fit();

  const mouse = [0, 0], aim = [0, 0];
  if (matchMedia('(pointer:fine)').matches) addEventListener('pointermove', (e) => { aim[0] = e.clientX / innerWidth * 2 - 1; aim[1] = e.clientY / innerHeight * 2 - 1; }, { passive: true });

  // Raio: dois pulsos e apaga. No máximo um a cada 4 s, para não incomodar a vista.
  let hitAt = -9, seed = 1, next = 1.1;
  const strike = (t) => { hitAt = t; seed = 1 + Math.random() * 90; next = t + 4.2 + Math.random() * 3.6; };
  const flash = (d) => d < 0 ? 0 : Math.max(Math.exp(-d * 7) * Math.min(1, d * 40), d > .42 ? .7 * Math.exp(-(d - .42) * 3.4) : 0);

  let t = 0, last = 0, born = 0, seen = true, raf = 0, slow = 0, stuck = 0, count = 0, fired = false;
  const frame = (now) => {
    raf = 0; if (!seen || document.hidden) return;
    const dt = Math.min(.05, last ? (now - last) / 1000 : .016);
    born = born || now;
    // sem placa de vídeo de verdade: melhor a imagem parada do que travar a página
    stuck = last && now - last > 140 ? stuck + 1 : 0;
    if (stuck > 14) { box.classList.remove('vivo'); return still(); }
    // aparelho lento: desenha com menos pontos
    if (last && now - last > 27) slow++; if (++count === 50) { if (slow > 28 && q > .75) { q = Math.max(.75, q * .72); fit(); } count = slow = 0; }
    last = now; t += dt;
    const p = Math.min(1, Math.max(0, -box.getBoundingClientRect().top / box.clientHeight));
    if (p > .5 && !fired) { fired = true; strike(t); } else if (p < .3) fired = false;
    if (t > next) strike(t);
    mouse[0] += (aim[0] - mouse[0]) * Math.min(1, dt * 3); mouse[1] += (aim[1] - mouse[1]) * Math.min(1, dt * 3);
    gl.uniform2f(U.uRes, cv.width, cv.height); gl.uniform4f(U.uBox, ...rect); gl.uniform2f(U.uMouse, ...mouse);
    gl.uniform1f(U.uT, t); gl.uniform1f(U.uHit, flash(t - hitAt)); gl.uniform1f(U.uSeed, seed);
    const k = Math.min(1, Math.max(0, ((now - born) / 1000 - .15) / 1.9)); gl.uniform1f(U.uBoot, k * k * (3 - 2 * k));
    gl.uniform1f(U.uZoom, 1 + p * .5); gl.uniform1f(U.uDark, 1 - Math.max(0, p - .55) * 1.6);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!box.classList.contains('vivo')) box.classList.add('vivo');
    raf = requestAnimationFrame(frame);
  };
  const wake = () => { if (!raf && seen && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(box);
  document.addEventListener('visibilitychange', wake);
  cv.addEventListener('webglcontextlost', () => { seen = false; box.classList.remove('vivo'); still(); });
  wake();
};
const map = new Image();
if (matchMedia('(prefers-reduced-motion:reduce)').matches) still();
else { map.src = 'img/zeus-mapa.webp'; Promise.all([map.decode(), img.decode()]).then(start).catch(still); }
}
