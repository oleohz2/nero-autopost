// Desenha os criativos da Nero (HTML -> JPG) e o Reels (quadros -> MP4).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ASSETS = path.join(__dirname, '..', 'assets');
const b64 = (f) => fs.readFileSync(path.join(ASSETS, f)).toString('base64');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Pinta de laranja a parte "destaque" dentro do título.
function comDestaque(titulo, destaque) {
  const t = esc(titulo);
  if (!destaque) return t;
  const d = esc(destaque);
  const i = t.toLowerCase().indexOf(d.toLowerCase());
  if (i < 0) return t;
  return `${t.slice(0, i)}<span class="lj">${t.slice(i, i + d.length)}</span>${t.slice(i + d.length)}`;
}

function css(w, h) {
  return `
  @font-face{font-family:Anton;src:url(data:font/woff2;base64,${b64('anton.woff2')})}
  @font-face{font-family:Inter;font-weight:400;src:url(data:font/woff2;base64,${b64('inter-400.woff2')})}
  @font-face{font-family:Inter;font-weight:600;src:url(data:font/woff2;base64,${b64('inter-600.woff2')})}
  @font-face{font-family:Inter;font-weight:800;src:url(data:font/woff2;base64,${b64('inter-800.woff2')})}
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:${w}px;height:${h}px;background:#0c0c0c;color:#f2f1ec;font-family:Inter,sans-serif;overflow:hidden}
  .tela{position:relative;width:${w}px;height:${h}px;overflow:hidden}
  .brilho{position:absolute;width:900px;height:900px;border-radius:50%;background:radial-gradient(circle,rgba(255,106,19,.28),rgba(255,106,19,0) 65%);right:-380px;bottom:-380px}
  .logo{position:absolute;left:50%;transform:translateX(-50%);width:300px}
  .lj{color:#ff6a13}
  .rotulo{font-weight:800;font-size:30px;letter-spacing:.22em;text-transform:uppercase;color:#ff6a13}
  .titulo{font-family:Anton;text-transform:uppercase;line-height:1.13;letter-spacing:.01em}
  .card{background:#161616;border:2px solid #2a2a2a;border-radius:28px;padding:40px 44px}
  .corpo{font-size:38px;line-height:1.42;color:#f2f1ec}
  .fonte{font-size:22px;color:#8d8a83;margin-top:10px}
  .pilula{position:absolute;left:50%;transform:translateX(-50%);bottom:60px;border:2px solid #ff6a13;color:#ff6a13;border-radius:999px;padding:14px 36px;font-weight:600;font-size:28px;white-space:nowrap}
  .num{font-family:Anton;color:#ff6a13;font-size:64px;line-height:1;min-width:70px}
  .passo{display:flex;gap:28px;align-items:flex-start;margin-bottom:34px}
  .passo .corpo{font-size:40px}
  .handle{position:absolute;left:0;right:0;text-align:center;font-weight:600;font-size:28px;color:#8d8a83}
  `;
}

function doc(w, h, inner) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css(w, h)}</style></head><body><div class="tela"><div class="brilho"></div>${inner}</div></body></html>`;
}

const logo = (top) => `<img class="logo" style="top:${top}px" src="data:image/png;base64,${b64('logo.png')}">`;

// ---------- STORIES 1080x1920 (texto entre y=300 e y=1580) ----------
const S = { w: 1080, h: 1920 };
const area = (inner, extra = '') => `<div style="position:absolute;left:80px;right:80px;top:330px;bottom:340px;display:flex;flex-direction:column;justify-content:center;${extra}">${inner}</div>`;

const stories = {
  bomdia: (c) => doc(S.w, S.h, `${logo(150)}
    <div style="position:absolute;left:50%;top:430px;transform:translateX(-50%);width:260px;height:130px;overflow:hidden">
      <div style="width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,#ffb347,#ff6a13 70%);box-shadow:0 0 120px rgba(255,106,19,.6)"></div></div>
    <div style="position:absolute;left:80px;right:80px;top:560px;height:4px;background:linear-gradient(90deg,transparent,#ff6a13,transparent)"></div>
    ${area(`<div class="rotulo" style="text-align:center">${esc(c.data)}</div>
      <div class="titulo" style="font-size:150px;text-align:center;margin:30px 0">Bom dia,<br><span class="lj">doutor(a)</span></div>
      <div class="corpo" style="text-align:center;font-size:42px">O que você precisa saber antes de abrir a clínica hoje.</div>`, 'top:600px')}
    <div class="handle" style="bottom:380px">@assessorianero</div>`),

  lista: (c) => doc(S.w, S.h, `${logo(150)}${area(`
    <div class="rotulo">${esc(c.rotulo)}</div>
    <div class="titulo" style="font-size:92px;margin:22px 0 46px">${comDestaque(c.titulo, c.destaque)}</div>
    ${c.itens.map((it) => `<div class="card" style="margin-bottom:26px"><div class="corpo" style="font-size:36px">${esc(it.texto)}</div>${it.fonte ? `<div class="fonte">Fonte: ${esc(it.fonte)}</div>` : ''}</div>`).join('')}
  `)}`),

  texto: (c) => doc(S.w, S.h, `${logo(150)}${area(`
    <div class="rotulo">${esc(c.rotulo)}</div>
    <div class="titulo" style="font-size:${c.titulo.length > 45 ? 92 : 110}px;margin:22px 0 46px">${comDestaque(c.titulo, c.destaque)}</div>
    <div class="card"><div class="corpo">${esc(c.texto)}</div>${c.fonte ? `<div class="fonte">Fonte: ${esc(c.fonte)}</div>` : ''}</div>
    ${c.rodape ? `<div class="corpo" style="margin-top:44px;font-weight:600;color:#ff6a13">${esc(c.rodape)}</div>` : ''}
  `)}`),

  passos: (c) => doc(S.w, S.h, `${logo(150)}${area(`
    <div class="rotulo">${esc(c.rotulo)}</div>
    <div class="titulo" style="font-size:96px;margin:22px 0 56px">${comDestaque(c.titulo, c.destaque)}</div>
    ${c.passos.map((p, i) => `<div class="passo"><div class="num">${i + 1}</div><div class="corpo">${esc(p)}</div></div>`).join('')}
  `)}`),

  cta: (c) => doc(S.w, S.h, `${logo(150)}${area(`
    <div class="rotulo" style="text-align:center">${esc(c.rotulo)}</div>
    <div class="titulo" style="font-size:118px;text-align:center;margin:30px 0 50px">${comDestaque(c.titulo, c.destaque)}</div>
    <div class="card" style="text-align:center"><div class="corpo">${esc(c.texto)}</div></div>
    <div style="margin:60px auto 0;background:#ff6a13;color:#0c0c0c;border-radius:999px;padding:26px 56px;font-weight:800;font-size:40px">${esc(c.botao)}</div>
  `, 'align-items:stretch;text-align:center')}`),

  avisoFeed: (c) => doc(S.w, S.h, `${logo(150)}${area(`
    <div class="rotulo" style="text-align:center">Acabou de sair</div>
    <div class="titulo" style="font-size:120px;text-align:center;margin:20px 0 40px">Post novo<br>no <span class="lj">feed</span></div>
    <img src="data:image/jpeg;base64,${c.capaB64}" style="width:600px;height:750px;object-fit:cover;border-radius:28px;border:3px solid #ff6a13;margin:0 auto;display:block">
    <div class="corpo" style="text-align:center;margin-top:40px;font-weight:600">Toca no perfil e arrasta para o lado →</div>
  `, 'top:300px')}`),
};

// ---------- FEED 1080x1350 ----------
const F = { w: 1080, h: 1350 };
const feed = {
  capa: (c) => doc(F.w, F.h, `${logo(70)}
    <div style="position:absolute;left:80px;right:80px;top:330px">
      <div class="rotulo">${esc(c.rotulo)}</div>
      <div class="titulo" style="font-size:${c.titulo.length > 60 ? 92 : 108}px;margin:26px 0 40px">${comDestaque(c.titulo, c.destaque)}</div>
      <div class="corpo" style="font-size:40px">${esc(c.subtitulo)}</div>
    </div><div class="pilula">arrasta para o lado →</div>`),
  conteudo: (c) => doc(F.w, F.h, `${logo(70)}
    <div style="position:absolute;left:80px;right:80px;top:300px">
      <div class="num" style="font-size:110px">0${c.n}</div>
      <div class="titulo" style="font-size:84px;margin:20px 0 44px">${esc(c.titulo)}</div>
      <div class="card"><div class="corpo" style="font-size:42px">${esc(c.texto)}</div></div>
    </div><div class="pilula">arrasta para o lado →</div>`),
  final: (c) => doc(F.w, F.h, `${logo(70)}
    <div style="position:absolute;left:80px;right:80px;top:330px;text-align:center">
      <div class="rotulo">Assessoria Nero</div>
      <div class="titulo" style="font-size:96px;margin:26px 0 40px">Quer isso funcionando na <span class="lj">sua clínica?</span></div>
      <div class="corpo">${esc(c.pergunta)}</div>
      <div style="margin:56px auto 0;display:inline-block;background:#ff6a13;color:#0c0c0c;border-radius:999px;padding:24px 52px;font-weight:800;font-size:38px">Chama no direct</div>
    </div>`),
};

async function abrir() {
  const opts = {};
  if (process.env.CHROME_PATH) opts.executablePath = process.env.CHROME_PATH;
  return chromium.launch(opts);
}

async function salvarJpg(browser, html, w, h, arquivo) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: arquivo, type: 'jpeg', quality: 95 });
  await page.close();
}

// ---------- REELS: cenas animadas, no ritmo da narração ----------
// Áreas que o Instagram cobre no Reels ficam sem texto: topo (~240 px), rodapé (~500 px)
// e a faixa da direita onde ficam os botões (~200 px). Texto entre x=80 e x=880, de y=470 para baixo.
function reelHtml(cenas, duracoes) {
  // cada cena: {rotulo, titulo, destaque, texto}
  const blocos = cenas.map((c, i) => `
    <div class="cena" id="c${i}" style="position:absolute;left:80px;right:200px;top:470px;opacity:0;transform-origin:50% 30%">
      <div class="rotulo el">${esc(c.rotulo || '')}</div>
      <div class="titulo el" style="font-size:${(c.titulo || '').length > 50 ? 96 : 116}px;margin:26px 0 44px">${comDestaque(c.titulo || '', c.destaque)}</div>
      ${c.texto ? `<div class="card el"><div class="corpo" style="font-size:42px">${esc(c.texto)}</div></div>` : ''}
    </div>`).join('');
  return doc(S.w, S.h, `<div id="luz" style="position:absolute;width:1100px;height:1100px;border-radius:50%;background:radial-gradient(circle,rgba(255,106,19,.22),rgba(255,106,19,0) 62%);left:-300px;top:-300px"></div>
    ${logo(240)}${blocos}
    <div id="flash" style="position:absolute;inset:0;background:#ff6a13;opacity:0"></div>
    <div class="handle" style="bottom:520px;right:120px">@assessorianero</div>
    <div id="barra" style="position:absolute;left:0;bottom:0;height:12px;background:#ff6a13;width:0"></div>
    <script>
      const D=${JSON.stringify(duracoes)}, N=D.length, INI=[];
      let acc=0; for(const d of D){INI.push(acc); acc+=d;} window.DURATION=acc;
      const ease=(x)=>1-Math.pow(1-Math.min(1,Math.max(0,x)),3);
      window.render=function(t){
        for(let i=0;i<N;i++){
          const el=document.getElementById('c'+i); const lt=t-INI[i], dur=D[i];
          const ativo=lt>=0&&lt<dur; el.style.opacity=ativo?1:0;
          if(!ativo) continue;
          // zoom lento na cena inteira (sensação de câmera)
          el.style.transform='scale('+(1+0.04*lt/dur)+')';
          el.querySelectorAll('.el').forEach((e,k)=>{
            const p=ease((lt-0.1-k*0.22)/0.55);
            const sai=i<N-1?ease((lt-(dur-0.35))/0.35):0;
            e.style.opacity=p*(1-sai);
            e.style.transform='translateY('+((1-p)*60-sai*40)+'px)';
          });
        }
        // brilho laranja que passeia devagar
        const luz=document.getElementById('luz');
        luz.style.left=(-300+260*Math.sin(t/3))+'px'; luz.style.top=(-300+900*(t/window.DURATION))+'px';
        // "piscada" curta na troca de cena
        let f=0; for(let i=1;i<N;i++){const d=t-INI[i]; if(d>=0&&d<0.18) f=0.18*(1-d/0.18);} document.getElementById('flash').style.opacity=f;
        document.getElementById('barra').style.width=(100*t/window.DURATION)+'%';
      };
    </script>`);
}

async function renderReel(browser, cenas, arquivoMp4, tmpDir, { duracoes, trilha } = {}) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const durs = duracoes && duracoes.length === cenas.length ? duracoes : cenas.map(() => 4.5);
  const page = await browser.newPage({ viewport: { width: S.w, height: S.h } });
  await page.setContent(reelHtml(cenas, durs), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const dur = await page.evaluate(() => window.DURATION);
  const fps = 30;
  const total = Math.round(dur * fps);
  for (let i = 0; i < total; i++) {
    await page.evaluate((t) => window.render(t), i / fps);
    await page.screenshot({ path: path.join(tmpDir, `f${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 });
  }
  await page.close();
  const audio = trilha && fs.existsSync(trilha) ? ['-i', trilha] : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(tmpDir, 'f%05d.jpg'),
    ...audio, '-map', '0:v', '-map', '1:a', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', arquivoMp4]);
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

module.exports = { stories, feed, S, F, abrir, salvarJpg, renderReel };
