/*
 * Leitor minimo de .xlsx e .csv, 100% no navegador (nenhum dado sai do computador).
 * Usa DecompressionStream('deflate-raw') — Chrome/Edge 80+ e Firefox 113+.
 */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const X = (V.xlsx = {});

  const inflar = async (bytes) => {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };

  /** Le as entradas de um arquivo ZIP. Retorna {nome: Uint8Array-promise-factory}. */
  const lerZip = (buf) => {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('Arquivo não é um .xlsx válido.');
    const total = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const entradas = {};
    for (let i = 0; i < total; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true);
      const tamComp = dv.getUint32(p + 20, true);
      const nLen = dv.getUint16(p + 28, true);
      const eLen = dv.getUint16(p + 30, true);
      const cLen = dv.getUint16(p + 32, true);
      const offLocal = dv.getUint32(p + 42, true);
      const nome = dec.decode(new Uint8Array(buf, p + 46, nLen));
      const ln = dv.getUint16(offLocal + 26, true);
      const le = dv.getUint16(offLocal + 28, true);
      const ini = offLocal + 30 + ln + le;
      const dados = new Uint8Array(buf, ini, tamComp);
      entradas[nome] = async () => (metodo === 0 ? dados : inflar(dados));
      p += 46 + nLen + eLen + cLen;
    }
    return entradas;
  };

  const xmlDe = async (entradas, nome) => {
    if (!entradas[nome]) return null;
    const bytes = await entradas[nome]();
    return new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
  };
  const filhos = (el, tag) => Array.from(el.getElementsByTagName(tag));

  const colIndex = (ref) => {
    const letras = ref.replace(/\d+/g, '');
    let n = 0;
    for (const ch of letras) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };

  /** Retorna [{nome, linhas: [[valores...]]}] com linhas como arrays (indice = coluna). */
  X.lerXlsx = async (arrayBuffer) => {
    const ent = lerZip(arrayBuffer);
    const wb = await xmlDe(ent, 'xl/workbook.xml');
    const rels = await xmlDe(ent, 'xl/_rels/workbook.xml.rels');
    const ss = await xmlDe(ent, 'xl/sharedStrings.xml');
    const strings = ss ? filhos(ss, 'si').map((si) => filhos(si, 't').filter((t) => t.parentNode.nodeName !== 'rPh').map((t) => t.textContent).join('')) : [];
    const alvo = {};
    filhos(rels, 'Relationship').forEach((r) => (alvo[r.getAttribute('Id')] = r.getAttribute('Target')));
    const abas = [];
    for (const sh of filhos(wb, 'sheet')) {
      const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let caminho = alvo[rid] || '';
      caminho = caminho.startsWith('/') ? caminho.slice(1) : 'xl/' + caminho.replace(/^\.\//, '');
      const doc = await xmlDe(ent, caminho);
      if (!doc) continue;
      const linhas = [];
      filhos(doc, 'row').forEach((row) => {
        const n = Number(row.getAttribute('r')) - 1;
        const arr = [];
        filhos(row, 'c').forEach((c) => {
          const t = c.getAttribute('t');
          const vEl = filhos(c, 'v')[0];
          let v = vEl ? vEl.textContent : '';
          if (t === 's') v = strings[Number(v)] || '';
          else if (t === 'inlineStr') v = filhos(c, 't').map((x) => x.textContent).join('');
          arr[colIndex(c.getAttribute('r'))] = v;
        });
        linhas[n] = arr;
      });
      abas.push({ nome: sh.getAttribute('name'), linhas });
    }
    return abas;
  };

  /** CSV com separador ; ou , e aspas. */
  X.lerCsv = (texto) => {
    const t = texto.replace(/^\uFEFF/, '');
    const primeira = t.split(/\r?\n/)[0] || '';
    const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length ? ';' : ',';
    const linhas = [];
    let campo = '';
    let linha = [];
    let aspas = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (aspas) {
        if (ch === '"' && t[i + 1] === '"') {
          campo += '"';
          i++;
        } else if (ch === '"') aspas = false;
        else campo += ch;
      } else if (ch === '"') aspas = true;
      else if (ch === sep) {
        linha.push(campo);
        campo = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && t[i + 1] === '\n') i++;
        linha.push(campo);
        linhas.push(linha);
        linha = [];
        campo = '';
      } else campo += ch;
    }
    if (campo || linha.length) {
      linha.push(campo);
      linhas.push(linha);
    }
    return [{ nome: 'CSV', linhas }];
  };

  X.gerarCsv = (linhas) =>
    '\uFEFF' + // BOM: o Excel abre os acentos corretamente
    linhas
      .map((l) =>
        l
          .map((v) => {
            const s = v == null ? '' : String(v);
            return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
          })
          .join(';')
      )
      .join('\r\n');

  X.lerArquivo = async (arquivo) => {
    const nome = arquivo.name.toLowerCase();
    if (nome.endsWith('.csv') || nome.endsWith('.txt')) return X.lerCsv(await arquivo.text());
    if (nome.endsWith('.xlsx')) return X.lerXlsx(await arquivo.arrayBuffer());
    throw new Error('Formato não suportado. Use .xlsx ou .csv.');
  };
})(window.VDM);
