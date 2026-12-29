// Posts aprovados à parte (conteudo/agendados.json) entram no plano do dia marcado.
// Os arquivos ficam em conteudo/agendados/ e são copiados para saida/AAAA-MM-DD/ na geração do dia.
const fs = require('fs');
const path = require('path');

module.exports = function agendados(D, pasta) {
  const raiz = path.join(__dirname, '..', 'conteudo');
  const arq = path.join(raiz, 'agendados.json');
  if (!fs.existsSync(arq)) return [];
  const lista = JSON.parse(fs.readFileSync(arq, 'utf8'));
  const itens = [];
  for (const a of lista) {
    if (a.data !== D) continue;
    const faltando = a.arquivos.filter((f) => !fs.existsSync(path.join(raiz, 'agendados', f)));
    if (faltando.length) { console.error(`AVISO agendado ${a.id}: faltam ${faltando.join(', ')}. Não entrou no plano.`); continue; }
    for (const f of a.arquivos) fs.copyFileSync(path.join(raiz, 'agendados', f), path.join(pasta, f));
    itens.push({ id: a.id, tipo: a.tipo, hora: a.hora, arquivos: a.arquivos, legenda: a.legenda, status: 'pendente' });
  }
  if (itens.length) console.log(`Agendados de ${D}: ${itens.map((i) => i.id).join(', ')}`);
  return itens;
};
